"""Build public/data/terrain.bin.gz from Mapzen/AWS Terrarium elevation tiles."""

from __future__ import annotations

import gzip
import io
import math
import struct
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

from common import (
    INNER_STEP,
    INNER_X0,
    INNER_X1,
    INNER_Z0,
    INNER_Z1,
    ORIGIN_LAT,
    ORIGIN_LON,
    OUTER_STEP,
    OUTER_X0,
    OUTER_X1,
    OUTER_Z0,
    OUTER_Z1,
    PUBLIC_DATA_DIR,
    RAW_DIR,
    TerrainSampler,
    fetch_cached,
    xz_to_wgs84,
)

TERRARIUM_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"


def _lonlat_to_tile(lon: float, lat: float, zoom: int) -> tuple[int, int]:
    n = 1 << zoom
    xtile = int(math.floor((lon + 180.0) / 360.0 * n))
    lat_r = math.radians(lat)
    ytile = int(math.floor((1.0 - math.asinh(math.tan(lat_r)) / math.pi) / 2.0 * n))
    return xtile, ytile


def _tile_bounds_for_xz_box(x0: float, x1: float, z0: float, z1: float, zoom: int) -> tuple[int, int, int, int]:
    xs = np.array([x0, x1, x0, x1], dtype=np.float64)
    zs = np.array([z0, z0, z1, z1], dtype=np.float64)
    lons, lats = xz_to_wgs84(xs, zs)
    lon_min, lon_max = float(np.min(lons)), float(np.max(lons))
    lat_min, lat_max = float(np.min(lats)), float(np.max(lats))
    tx0, ty0 = _lonlat_to_tile(lon_min, lat_max, zoom)
    tx1, ty1 = _lonlat_to_tile(lon_max, lat_min, zoom)
    return tx0, tx1, ty0, ty1


def _fetch_tile(args: tuple[int, int, int]) -> tuple[int, int, np.ndarray]:
    zoom, tx, ty = args
    url = TERRARIUM_URL.format(z=zoom, x=tx, y=ty)
    cache_path = RAW_DIR / "terrarium" / str(zoom) / str(tx) / f"{ty}.png"
    raw = fetch_cached(url, cache_path, decompress_gzip=False)
    img = Image.open(io.BytesIO(raw)).convert("RGB")
    rgb = np.asarray(img, dtype=np.float64)
    elev = (rgb[:, :, 0] * 256.0 + rgb[:, :, 1] + rgb[:, :, 2] / 256.0) - 32768.0
    return tx, ty, elev


def _build_mosaic_and_sample(
    x0: float,
    x1: float,
    z0: float,
    z1: float,
    step: float,
    zoom: int,
    pad_m: float,
) -> np.ndarray:
    tx0, tx1, ty0, ty1 = _tile_bounds_for_xz_box(x0 - pad_m, x1 + pad_m, z0 - pad_m, z1 + pad_m, zoom)
    coords = [(zoom, tx, ty) for ty in range(ty0, ty1 + 1) for tx in range(tx0, tx1 + 1)]
    print(f"  Zoom {zoom}: fetching/loading {len(coords)} Terrarium tiles ({tx0}..{tx1}, {ty0}..{ty1})...")

    cols = tx1 - tx0 + 1
    rows = ty1 - ty0 + 1
    mosaic = np.empty((rows * 256, cols * 256), dtype=np.float64)

    with ThreadPoolExecutor(max_workers=8) as pool:
        for tx, ty, tile_elev in pool.map(_fetch_tile, coords):
            r = (ty - ty0) * 256
            c = (tx - tx0) * 256
            mosaic[r : r + 256, c : c + 256] = tile_elev

    nx = int(round((x1 - x0) / step)) + 1
    nz = int(round((z1 - z0) / step)) + 1
    gx_vals = x0 + np.arange(nx, dtype=np.float64) * step
    gz_vals = z0 + np.arange(nz, dtype=np.float64) * step
    xx, zz = np.meshgrid(gx_vals, gz_vals)  # shape (nz, nx)

    lons, lats = xz_to_wgs84(xx, zz)
    world_px = 256.0 * (1 << zoom)
    px = (lons + 180.0) / 360.0 * world_px - tx0 * 256.0 - 0.5
    lat_rad = np.radians(lats)
    py = (1.0 - np.arcsinh(np.tan(lat_rad)) / math.pi) / 2.0 * world_px - ty0 * 256.0 - 0.5

    px = np.clip(px, 0.0, mosaic.shape[1] - 1.0 - 1e-6)
    py = np.clip(py, 0.0, mosaic.shape[0] - 1.0 - 1e-6)

    ix = np.floor(px).astype(np.int64)
    iy = np.floor(py).astype(np.int64)
    fx = px - ix
    fy = py - iy

    h00 = mosaic[iy, ix]
    h10 = mosaic[iy, ix + 1]
    h01 = mosaic[iy + 1, ix]
    h11 = mosaic[iy + 1, ix + 1]
    return (h00 * (1.0 - fx) + h10 * fx) * (1.0 - fy) + (h01 * (1.0 - fx) + h11 * fx) * fy


def build_terrain() -> dict[str, object]:
    """Download Terrarium tiles, resample inner & outer grids, and write terrain.bin.gz."""
    print("[terrain] Building Freiburg terrain grids...")
    inner = _build_mosaic_and_sample(
        INNER_X0, INNER_X1, INNER_Z0, INNER_Z1, INNER_STEP, zoom=14, pad_m=200.0
    )
    inner = gaussian_filter(inner, sigma=0.6)

    outer = _build_mosaic_and_sample(
        OUTER_X0, OUTER_X1, OUTER_Z0, OUTER_Z1, OUTER_STEP, zoom=12, pad_m=500.0
    )

    inner_nz, inner_nx = inner.shape
    outer_nz, outer_nx = outer.shape
    if (inner_nx, inner_nz) != (801, 751):
        raise ValueError(f"Unexpected inner grid dimensions {(inner_nx, inner_nz)}")
    if (outer_nx, outer_nz) != (401, 401):
        raise ValueError(f"Unexpected outer grid dimensions {(outer_nx, outer_nz)}")

    if not (np.all(np.isfinite(inner)) and np.all(np.isfinite(outer))):
        raise ValueError("Non-finite elevation values detected in terrain grids")

    header = struct.pack(
        "<12f4I",
        INNER_X0,
        INNER_X1,
        INNER_Z0,
        INNER_Z1,
        INNER_STEP,
        OUTER_X0,
        OUTER_X1,
        OUTER_Z0,
        OUTER_Z1,
        OUTER_STEP,
        ORIGIN_LAT,
        ORIGIN_LON,
        inner_nx,
        inner_nz,
        outer_nx,
        outer_nz,
    )
    payload = header + inner.astype("<f4").tobytes() + outer.astype("<f4").tobytes()

    PUBLIC_DATA_DIR.mkdir(parents=True, exist_ok=True)
    out_path = PUBLIC_DATA_DIR / "terrain.bin.gz"
    out_path.write_bytes(gzip.compress(payload, compresslevel=9))

    sampler = TerrainSampler(out_path)
    stats = {
        "file": str(out_path),
        "gz_bytes": out_path.stat().st_size,
        "raw_bytes": len(payload),
        "inner_shape": (inner_nz, inner_nx),
        "outer_shape": (outer_nz, outer_nx),
        "inner_min_m": float(np.min(inner)),
        "inner_max_m": float(np.max(inner)),
        "outer_min_m": float(np.min(outer)),
        "outer_max_m": float(np.max(outer)),
        "origin_elev_m": sampler(0.0, 0.0),
        "muenster_elev_m": sampler(53.0, 38.9),
        "schlossbergturm_elev_m": sampler(712.7, 92.2),
        "seepark_elev_m": sampler(-2611.4, -1590.6),
    }
    print(
        f"[terrain] Wrote {out_path.name} ({stats['gz_bytes'] / 1024:.1f} KB) | "
        f"inner [{stats['inner_min_m']:.1f}, {stats['inner_max_m']:.1f}] m | "
        f"outer [{stats['outer_min_m']:.1f}, {stats['outer_max_m']:.1f}] m | "
        f"origin={stats['origin_elev_m']:.1f} m, Schlossbergturm={stats['schlossbergturm_elev_m']:.1f} m"
    )
    return stats


if __name__ == "__main__":
    build_terrain()
