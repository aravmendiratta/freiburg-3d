"""Shared geospatial coordinate transforms, caching HTTP client, and terrain sampler."""

from __future__ import annotations

import gzip
import hashlib
import math
import struct
import threading
import time
from pathlib import Path
from typing import Any, Optional, Union

import numpy as np
import pyproj
import requests

# Origin at Freiburg Minster (src/types/city.ts)
ORIGIN_LAT = 47.9959
ORIGIN_LON = 7.8522

# Inner urban basin & outer Black Forest skirt grid bounds (meters in Three.js XZ)
INNER_X0, INNER_X1 = -4800.0, 4800.0
INNER_Z0, INNER_Z1 = -4500.0, 4500.0
INNER_STEP = 12.0

OUTER_X0, OUTER_X1 = -12000.0, 12000.0
OUTER_Z0, OUTER_Z1 = -12000.0, 12000.0
OUTER_STEP = 60.0

REPO_ROOT = Path(__file__).resolve().parents[2]
RAW_DIR = REPO_ROOT / "data" / "raw"
PUBLIC_DATA_DIR = REPO_ROOT / "public" / "data"

_WGS84_TO_ECEF = pyproj.Transformer.from_crs("EPSG:4326", "EPSG:4978", always_xy=True)
_ECEF_TO_WGS84 = pyproj.Transformer.from_crs("EPSG:4978", "EPSG:4326", always_xy=True)

_OX, _OY, _OZ = _WGS84_TO_ECEF.transform(ORIGIN_LON, ORIGIN_LAT, 0.0)
ORIGIN_ECEF = np.array([_OX, _OY, _OZ], dtype=np.float64)

_PHI = math.radians(ORIGIN_LAT)
_LAM = math.radians(ORIGIN_LON)
_SIN_PHI, _COS_PHI = math.sin(_PHI), math.cos(_PHI)
_SIN_LAM, _COS_LAM = math.sin(_LAM), math.cos(_LAM)

# Rows are East, North, Up unit vectors in ECEF
R_ECEF_TO_ENU = np.array(
    [
        [-_SIN_LAM, _COS_LAM, 0.0],
        [-_SIN_PHI * _COS_LAM, -_SIN_PHI * _SIN_LAM, _COS_PHI],
        [_COS_PHI * _COS_LAM, _COS_PHI * _SIN_LAM, _SIN_PHI],
    ],
    dtype=np.float64,
)


def maybe_gunzip(raw: bytes) -> bytes:
    """Decompress gzipped payloads transparently when magic header matches."""
    if len(raw) >= 2 and raw[:2] == b"\x1f\x8b":
        return gzip.decompress(raw)
    return raw


def wgs84_to_ecef(
    lon: Union[float, np.ndarray],
    lat: Union[float, np.ndarray],
    h: Union[float, np.ndarray] = 0.0,
) -> tuple[Union[float, np.ndarray], Union[float, np.ndarray], Union[float, np.ndarray]]:
    """Convert WGS84 (lon_deg, lat_deg, ellip_h_m) to ECEF (X, Y, Z)."""
    return _WGS84_TO_ECEF.transform(lon, lat, h)


def ecef_to_wgs84(
    x: Union[float, np.ndarray],
    y: Union[float, np.ndarray],
    z: Union[float, np.ndarray],
) -> tuple[Union[float, np.ndarray], Union[float, np.ndarray], Union[float, np.ndarray]]:
    """Convert ECEF (X, Y, Z) to WGS84 (lon_deg, lat_deg, ellip_h_m)."""
    return _ECEF_TO_WGS84.transform(x, y, z)


def ecef_to_enu(ecef: np.ndarray) -> np.ndarray:
    """Convert (..., 3) ECEF coordinates to local ENU (east, north, up) meters."""
    arr = np.asarray(ecef, dtype=np.float64)
    return (arr - ORIGIN_ECEF) @ R_ECEF_TO_ENU.T


def ecef_to_three(ecef: np.ndarray) -> np.ndarray:
    """Convert (..., 3) ECEF coordinates to Three.js (x=+east, y=+up, z=-north)."""
    enu = ecef_to_enu(ecef)
    out = np.empty_like(enu)
    out[..., 0] = enu[..., 0]
    out[..., 1] = enu[..., 2]
    out[..., 2] = -enu[..., 1]
    return out


def enu_to_ecef(enu: np.ndarray) -> np.ndarray:
    """Convert (..., 3) local ENU (east, north, up) meters to ECEF."""
    arr = np.asarray(enu, dtype=np.float64)
    return arr @ R_ECEF_TO_ENU + ORIGIN_ECEF


def wgs84_to_xz(
    lon: Union[float, np.ndarray],
    lat: Union[float, np.ndarray],
) -> tuple[Union[float, np.ndarray], Union[float, np.ndarray]]:
    """Convert WGS84 (lon, lat) at h=0 to Three.js (x=+east, z=+south=-north)."""
    ex, ey, ez = _WGS84_TO_ECEF.transform(lon, lat, np.zeros_like(lon, dtype=np.float64) if isinstance(lon, np.ndarray) else 0.0)
    dx = ex - _OX
    dy = ey - _OY
    dz = ez - _OZ
    east = -_SIN_LAM * dx + _COS_LAM * dy
    north = -_SIN_PHI * _COS_LAM * dx - _SIN_PHI * _SIN_LAM * dy + _COS_PHI * dz
    return east, -north


def xz_to_wgs84(
    x_east: Union[float, np.ndarray],
    z_south: Union[float, np.ndarray],
) -> tuple[Union[float, np.ndarray], Union[float, np.ndarray]]:
    """Convert Three.js (x=+east, z=+south=-north) at up=0 to WGS84 (lon, lat)."""
    north = -z_south
    dx = -_SIN_LAM * x_east - _SIN_PHI * _COS_LAM * north
    dy = _COS_LAM * x_east - _SIN_PHI * _SIN_LAM * north
    dz = _COS_PHI * north
    lon, lat, _ = _ECEF_TO_WGS84.transform(_OX + dx, _OY + dy, _OZ + dz)
    return lon, lat


_THREAD_LOCAL = threading.local()


def _get_session() -> requests.Session:
    sess = getattr(_THREAD_LOCAL, "session", None)
    if sess is None:
        sess = requests.Session()
        sess.headers.update({"User-Agent": "Freiburg3DTourETL/1.0"})
        _THREAD_LOCAL.session = sess
    return sess


def fetch_cached(
    url: str,
    cache_path: Path,
    *,
    method: str = "GET",
    data: Optional[dict[str, Any]] = None,
    timeout: float = 60.0,
    retries: int = 4,
    decompress_gzip: bool = True,
    force: bool = False,
) -> bytes:
    """Download URL (or POST data) with thread-safe local disk caching under data/raw/."""
    if not force and cache_path.exists() and cache_path.stat().st_size > 0:
        raw = cache_path.read_bytes()
        return maybe_gunzip(raw) if decompress_gzip else raw

    cache_path.parent.mkdir(parents=True, exist_ok=True)
    last_err: Optional[Exception] = None
    for attempt in range(retries):
        try:
            sess = _get_session()
            if method.upper() == "POST":
                resp = sess.post(url, data=data, timeout=timeout)
            else:
                resp = sess.get(url, timeout=timeout)
            if resp.status_code in (429, 500, 502, 503, 504):
                raise requests.HTTPError(f"HTTP {resp.status_code} for {url}", response=resp)
            resp.raise_for_status()
            raw = resp.content
            if decompress_gzip:
                raw = maybe_gunzip(raw)
            tmp_path = cache_path.with_suffix(cache_path.suffix + f".{threading.get_ident()}.tmp")
            tmp_path.write_bytes(raw)
            tmp_path.replace(cache_path)
            return raw
        except Exception as exc:
            last_err = exc
            if attempt + 1 < retries:
                time.sleep(1.5 * (2**attempt))
    raise RuntimeError(f"Failed fetching {url} after {retries} attempts: {last_err}") from last_err


def cache_key_for(text: str) -> str:
    """Return deterministic short SHA-256 hex digest for cache filenames."""
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


class TerrainSampler:
    """Bilinear terrain sampler reading public/data/terrain.bin.gz."""

    HEADER_FMT = "<12f4I"
    HEADER_SIZE = struct.calcsize(HEADER_FMT)  # 64 bytes

    def __init__(self, path: Optional[Path] = None) -> None:
        terrain_path = path or (PUBLIC_DATA_DIR / "terrain.bin.gz")
        raw = gzip.decompress(terrain_path.read_bytes())
        header = struct.unpack(self.HEADER_FMT, raw[: self.HEADER_SIZE])
        (
            self.inner_x0,
            self.inner_x1,
            self.inner_z0,
            self.inner_z1,
            self.inner_step,
            self.outer_x0,
            self.outer_x1,
            self.outer_z0,
            self.outer_z1,
            self.outer_step,
            self.origin_lat,
            self.origin_lon,
            self.inner_nx,
            self.inner_nz,
            self.outer_nx,
            self.outer_nz,
        ) = header

        inner_count = self.inner_nx * self.inner_nz
        outer_count = self.outer_nx * self.outer_nz
        inner_end = self.HEADER_SIZE + inner_count * 4
        outer_end = inner_end + outer_count * 4
        self.inner = np.frombuffer(raw, dtype="<f4", count=inner_count, offset=self.HEADER_SIZE).reshape(
            self.inner_nz, self.inner_nx
        )
        self.outer = np.frombuffer(raw, dtype="<f4", count=outer_count, offset=inner_end).reshape(
            self.outer_nz, self.outer_nx
        )
        if len(raw) != outer_end:
            raise ValueError(f"Unexpected terrain.bin size {len(raw)} != {outer_end}")

    @staticmethod
    def _sample_grid(
        grid: np.ndarray,
        x0: float,
        z0: float,
        step: float,
        nx: int,
        nz: int,
        x: np.ndarray,
        z: np.ndarray,
    ) -> np.ndarray:
        fx = np.clip((x - x0) / step, 0.0, nx - 1.0 - 1e-6)
        fz = np.clip((z - z0) / step, 0.0, nz - 1.0 - 1e-6)
        ix = np.floor(fx).astype(np.int64)
        iz = np.floor(fz).astype(np.int64)
        tx = fx - ix
        tz = fz - iz
        h00 = grid[iz, ix]
        h10 = grid[iz, ix + 1]
        h01 = grid[iz + 1, ix]
        h11 = grid[iz + 1, ix + 1]
        return (h00 * (1.0 - tx) + h10 * tx) * (1.0 - tz) + (h01 * (1.0 - tx) + h11 * tx) * tz

    def sample(self, x: Union[float, np.ndarray], z: Union[float, np.ndarray]) -> Union[float, np.ndarray]:
        """Bilinearly sample terrain elevation (meters) at Three.js (x, z)."""
        scalar = np.isscalar(x) and np.isscalar(z)
        xa = np.atleast_1d(np.asarray(x, dtype=np.float64))
        za = np.atleast_1d(np.asarray(z, dtype=np.float64))

        in_inner = (
            (xa >= self.inner_x0)
            & (xa <= self.inner_x1)
            & (za >= self.inner_z0)
            & (za <= self.inner_z1)
        )
        out = np.empty_like(xa, dtype=np.float64)
        if np.any(in_inner):
            out[in_inner] = self._sample_grid(
                self.inner,
                self.inner_x0,
                self.inner_z0,
                self.inner_step,
                self.inner_nx,
                self.inner_nz,
                xa[in_inner],
                za[in_inner],
            )
        if np.any(~in_inner):
            out[~in_inner] = self._sample_grid(
                self.outer,
                self.outer_x0,
                self.outer_z0,
                self.outer_step,
                self.outer_nx,
                self.outer_nz,
                xa[~in_inner],
                za[~in_inner],
            )
        return float(out[0]) if scalar else out

    def __call__(self, x: Union[float, np.ndarray], z: Union[float, np.ndarray]) -> Union[float, np.ndarray]:
        return self.sample(x, z)
