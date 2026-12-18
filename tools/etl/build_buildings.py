"""Build public/data/manifest.json and buildings-<id>.bin.gz from Stadt Freiburg LoD2 3D Tiles."""

from __future__ import annotations

import gzip
import hashlib
import json
import math
import struct
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Optional
from urllib.parse import urljoin

import numpy as np

from common import (
    INNER_X0,
    INNER_X1,
    INNER_Z0,
    INNER_Z1,
    PUBLIC_DATA_DIR,
    RAW_DIR,
    TerrainSampler,
    ecef_to_three,
    fetch_cached,
)

TILESET_BASE = "https://3d.freiburg.de/datasource-data/fb8c16e3-1216-446a-8418-ad0f6e2a0e83/"
TILESET_ROOT_URL = urljoin(TILESET_BASE, "tileset.json")

# Geographic pruning bounds (radians) covering [-4800..4800, -4500..4500] + margin
LON_MIN_RAD = math.radians(7.780)
LON_MAX_RAD = math.radians(7.915)
LAT_MIN_RAD = math.radians(47.955)
LAT_MAX_RAD = math.radians(48.036)

# glTF Y-up -> 3D Tiles Z-up: (x, y, z) -> (x, -z, y)
C_YUP_TO_ZUP = np.array(
    [
        [1.0, 0.0, 0.0, 0.0],
        [0.0, 0.0, -1.0, 0.0],
        [0.0, 1.0, 0.0, 0.0],
        [0.0, 0.0, 0.0, 1.0],
    ],
    dtype=np.float64,
)

# Landmark definitions: (x, z, radius_m, landmarkId)
LANDMARKS: list[tuple[float, float, float, int]] = [
    (53.0, 38.9, 75.0, 1),      # Freiburger Münster
    (34.3, 97.8, 35.0, 2),      # Historisches Kaufhaus
    (-246.3, 251.3, 28.0, 3),   # Martinstor
    (158.2, 334.7, 28.0, 4),    # Schwabentor
    (712.7, 92.2, 25.0, 5),     # Schlossbergturm
    (-753.8, -49.0, 40.0, 6),   # Wiwilíbrücke
    (-544.8, 133.4, 55.0, 7),   # UB Freiburg
    (-985.1, -131.3, 45.0, 8),  # Herz-Jesu-Kirche
]

QUANT_SCALE = 0.05
CHUNK_MAX_HALF_SPAN = 1630.0  # Safe margin inside Int16 * 0.05 = +/-1638.35 m


def _region_intersects(bv: dict[str, Any]) -> bool:
    reg = bv.get("region")
    if not reg:
        return True
    w, s, e, n = reg[0], reg[1], reg[2], reg[3]
    return not (e < LON_MIN_RAD or w > LON_MAX_RAD or n < LAT_MIN_RAD or s > LAT_MAX_RAD)


def _node_matrix(node: dict[str, Any]) -> Optional[np.ndarray]:
    tr = node.get("transform")
    if tr:
        return np.array(tr, dtype=np.float64).reshape(4, 4).T
    return None


def _collect_leaf_tiles() -> list[tuple[str, str, np.ndarray]]:
    """Traverse 3D Tiles 1.1 JSON hierarchy and collect leaf GLBs with accumulated ECEF transforms."""
    visited: set[str] = set()
    leaves: list[tuple[str, str, np.ndarray]] = []

    def fetch_json(url: str) -> dict[str, Any]:
        rel = url[len(TILESET_BASE) :] if url.startswith(TILESET_BASE) else url.split("/")[-1]
        raw = fetch_cached(url, RAW_DIR / "freiburg_3dtiles" / rel, timeout=45)
        return json.loads(raw)

    def walk(url: str, parent_m: np.ndarray) -> None:
        if url in visited:
            return
        visited.add(url)
        data = fetch_json(url)
        rec(data.get("root", data), url, parent_m)

    def rec(node: dict[str, Any], base_u: str, m_parent: np.ndarray) -> None:
        if not _region_intersects(node.get("boundingVolume") or {}):
            return
        m_node = _node_matrix(node)
        m_cur = m_parent @ m_node if m_node is not None else m_parent

        content = node.get("content")
        uri = content.get("uri") if content else None
        children = node.get("children") or []
        ge = float(node.get("geometricError", 0.0))

        if uri and uri.endswith(".json"):
            walk(urljoin(base_u, uri), m_cur)
            for ch in children:
                rec(ch, base_u, m_cur)
            return

        if children and ge != 0.0:
            for ch in children:
                rec(ch, base_u, m_cur)
        elif uri and uri.endswith(".glb"):
            full_url = urljoin(base_u, uri)
            rel = full_url[len(TILESET_BASE) :] if full_url.startswith(TILESET_BASE) else uri
            leaves.append((full_url, rel, m_cur))

    walk(TILESET_ROOT_URL, np.eye(4, dtype=np.float64))
    return leaves


def _gltf_node_matrix(node: dict[str, Any]) -> np.ndarray:
    if "matrix" in node:
        return np.array(node["matrix"], dtype=np.float64).reshape(4, 4).T
    m = np.eye(4, dtype=np.float64)
    if "scale" in node:
        sx, sy, sz = node["scale"]
        s = np.diag([sx, sy, sz, 1.0])
        m = s @ m
    if "rotation" in node:
        qx, qy, qz, qw = node["rotation"]
        r = np.eye(4, dtype=np.float64)
        r[0, 0] = 1.0 - 2.0 * (qy * qy + qz * qz)
        r[0, 1] = 2.0 * (qx * qy - qz * qw)
        r[0, 2] = 2.0 * (qx * qz + qy * qw)
        r[1, 0] = 2.0 * (qx * qy + qz * qw)
        r[1, 1] = 1.0 - 2.0 * (qx * qx + qz * qz)
        r[1, 2] = 2.0 * (qy * qz - qx * qw)
        r[2, 0] = 2.0 * (qx * qz - qy * qw)
        r[2, 1] = 2.0 * (qy * qz + qx * qw)
        r[2, 2] = 1.0 - 2.0 * (qx * qx + qy * qy)
        m = r @ m
    if "translation" in node:
        tx, ty, tz = node["translation"]
        t = np.eye(4, dtype=np.float64)
        t[:3, 3] = [tx, ty, tz]
        m = t @ m
    return m


_COMP_DTYPE = {
    5120: np.dtype("i1"),
    5121: np.dtype("u1"),
    5122: np.dtype("<i2"),
    5123: np.dtype("<u2"),
    5125: np.dtype("<u4"),
    5126: np.dtype("<f4"),
}

_TYPE_NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def _read_accessor(gltf: dict[str, Any], bin_buf: bytes, acc_idx: int) -> np.ndarray:
    acc = gltf["accessors"][acc_idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    comp_dt = _COMP_DTYPE[acc["componentType"]]
    ncomp = _TYPE_NCOMP[acc["type"]]
    count = int(acc["count"])
    byte_off = int(bv.get("byteOffset", 0)) + int(acc.get("byteOffset", 0))
    elem_bytes = comp_dt.itemsize * ncomp
    stride = int(bv.get("byteStride") or elem_bytes)

    if ncomp == 1:
        return np.ndarray(shape=(count,), dtype=comp_dt, buffer=bin_buf, offset=byte_off, strides=(stride,))
    return np.ndarray(
        shape=(count, ncomp),
        dtype=comp_dt,
        buffer=bin_buf,
        offset=byte_off,
        strides=(stride, comp_dt.itemsize),
    )


def _parse_glb(raw: bytes, m_tile: np.ndarray) -> dict[int, list[np.ndarray]]:
    """Parse a GLB into per-feature Three.js triangle arrays (shape (T, 3, 3))."""
    if len(raw) < 20:
        return {}
    magic, version, _ = struct.unpack("<4sII", raw[:12])
    if magic != b"glTF" or version != 2:
        raise ValueError(f"Unsupported GLB header: {magic} v{version}")

    offset = 12
    gltf: Optional[dict[str, Any]] = None
    bin_buf = b""
    while offset + 8 <= len(raw):
        chunk_len, chunk_type = struct.unpack("<II", raw[offset : offset + 8])
        chunk_data = raw[offset + 8 : offset + 8 + chunk_len]
        offset += 8 + chunk_len
        if chunk_type == 0x4E4F534A:
            gltf = json.loads(chunk_data.decode("utf-8"))
        elif chunk_type == 0x004E4942:
            bin_buf = chunk_data

    if gltf is None or not gltf.get("meshes"):
        return {}

    nodes = gltf.get("nodes") or []
    scenes = gltf.get("scenes") or []
    if scenes:
        scene_idx = int(gltf.get("scene", 0))
        root_nodes = scenes[scene_idx].get("nodes") or []
    else:
        referenced = {c for n in nodes for c in (n.get("children") or [])}
        root_nodes = [i for i in range(len(nodes)) if i not in referenced]

    mesh_instances: list[tuple[int, np.ndarray]] = []

    def walk_gltf(node_idx: int, m_parent: np.ndarray) -> None:
        node = nodes[node_idx]
        m_cur = m_parent @ _gltf_node_matrix(node)
        if "mesh" in node:
            mesh_instances.append((int(node["mesh"]), m_cur))
        for ch_idx in node.get("children") or []:
            walk_gltf(int(ch_idx), m_cur)

    for rn in root_nodes:
        walk_gltf(int(rn), np.eye(4, dtype=np.float64))

    if not mesh_instances:
        for mi in range(len(gltf["meshes"])):
            mesh_instances.append((mi, np.eye(4, dtype=np.float64)))

    by_feature: dict[int, list[np.ndarray]] = {}

    for mesh_idx, m_gltf in mesh_instances:
        m_ecef = m_tile @ C_YUP_TO_ZUP @ m_gltf
        flip_winding = np.linalg.det(m_gltf[:3, :3]) < 0.0
        mesh = gltf["meshes"][mesh_idx]
        for prim in mesh.get("primitives") or []:
            if prim.get("mode", 4) != 4:
                continue
            attrs = prim.get("attributes") or {}
            if "POSITION" not in attrs:
                continue

            pos = _read_accessor(gltf, bin_buf, int(attrs["POSITION"])).astype(np.float64)
            n_verts = len(pos)
            if n_verts == 0:
                continue

            if "indices" in prim:
                idx = _read_accessor(gltf, bin_buf, int(prim["indices"])).astype(np.int64)
            else:
                idx = np.arange(n_verts, dtype=np.int64)
            n_tris = len(idx) // 3
            if n_tris == 0:
                continue
            idx = idx[: n_tris * 3]

            if "_FEATURE_ID_0" in attrs:
                fids_raw = _read_accessor(gltf, bin_buf, int(attrs["_FEATURE_ID_0"]))
                fids = np.rint(fids_raw).astype(np.int64)
            else:
                fids = np.zeros(n_verts, dtype=np.int64)

            ones = np.ones((n_verts, 4), dtype=np.float64)
            ones[:, :3] = pos
            ecef = (ones @ m_ecef.T)[:, :3]
            xyz_three = ecef_to_three(ecef)

            tris = xyz_three[idx].reshape(n_tris, 3, 3)
            if flip_winding:
                tris = tris[:, [0, 2, 1], :]
            tri_fids = fids[idx[0::3]]

            if len(tri_fids) == 0:
                continue
            order = np.argsort(tri_fids, kind="mergesort")
            sorted_fids = tri_fids[order]
            sorted_tris = tris[order]
            uniq_fids, start_idx = np.unique(sorted_fids, return_index=True)
            splits = np.split(sorted_tris, start_idx[1:])
            for fid, chunk in zip(uniq_fids, splits):
                by_feature.setdefault(int(fid), []).append(chunk)

    return by_feature


def _building_seed(rel_path: str, fid: int) -> int:
    digest = hashlib.md5(f"{rel_path}:{fid}".encode("utf-8")).digest()
    return digest[0]


def _landmark_for_point(x: float, z: float) -> int:
    best_id = 0
    best_d = 1e9
    for lx, lz, rad, lid in LANDMARKS:
        d = math.hypot(x - lx, z - lz)
        if d <= rad and d < best_d:
            best_d = d
            best_id = lid
    return best_id


def _classify_building(
    rel_path: str,
    fid: int,
    tris_raw: np.ndarray,
    terrain: TerrainSampler,
) -> Optional[tuple[float, float, np.ndarray, np.ndarray]]:
    """Snap building to terrain and classify per-triangle/per-vertex attributes."""
    cx = float(0.5 * (tris_raw[:, :, 0].min() + tris_raw[:, :, 0].max()))
    cz = float(0.5 * (tris_raw[:, :, 2].min() + tris_raw[:, :, 2].max()))
    if not (INNER_X0 <= cx <= INNER_X1 and INNER_Z0 <= cz <= INNER_Z1):
        return None

    # Remove degenerate zero-area triangles & invisible buried base footprint faces
    e1 = tris_raw[:, 1] - tris_raw[:, 0]
    e2 = tris_raw[:, 2] - tris_raw[:, 0]
    fn = np.cross(e1, e2)
    area2 = np.linalg.norm(fn, axis=1)
    valid = area2 > 1e-4
    if not np.any(valid):
        return None
    tris_raw = tris_raw[valid]
    fn = fn[valid] / area2[valid, None]

    y_min = float(tris_raw[:, :, 1].min())
    y_max = float(tris_raw[:, :, 1].max())
    b_height = y_max - y_min

    # Drop buried flat floor triangles facing straight down at y_min (never visible above ground)
    tri_y_max = tris_raw[:, :, 1].max(axis=1)
    keep = ~((fn[:, 1] < -0.95) & (tri_y_max <= y_min + 0.30))
    if not np.any(keep):
        return None
    tris = tris_raw[keep].copy()
    fn = fn[keep]

    ground_y = float(terrain(cx, cz))
    tris[:, :, 1] = (tris[:, :, 1] - y_min) + ground_y - 0.25

    t_count = len(tris)
    ny = fn[:, 1]
    nz = fn[:, 2]

    tri_cx = tris[:, :, 0].mean(axis=1)
    tri_cz = tris[:, :, 2].mean(axis=1)
    tri_cy = tris[:, :, 1].mean(axis=1)

    seed = _building_seed(rel_path, fid)
    b_landmark = _landmark_for_point(cx, cz)
    # Assign landmarkId per triangle so wide footprints (e.g., Minster) vs neighbors stay exact
    landmark_arr = np.zeros(t_count, dtype=np.uint8)
    for lx, lz, rad, lid in LANDMARKS:
        dist = np.hypot(tri_cx - lx, tri_cz - lz)
        if lid == 1:
            # Avoid catching low street kiosks outside Minster footprint
            mask = (dist <= rad) & ((b_height > 20.0) | (dist <= 62.0))
        else:
            mask = dist <= rad
        landmark_arr[mask] = lid

    # SurfaceStyle (0..7) matching src/shaders/facades.ts
    styles = np.full(t_count, 2, dtype=np.uint8)  # default: standard residential/commercial wall
    is_roof = ny > 0.35
    is_flat_roof = ny > 0.94
    is_pitched_roof = is_roof & ~is_flat_roof

    styles[is_flat_roof] = 1
    styles[is_pitched_roof] = 0

    # Vauban solar roofs: ~65% of flat roofs (ny > 0.96) and south-facing pitched roofs (nz > 0.25 & ny > 0.35)
    in_vauban = (-2500.0 <= cx <= -1300.0) and (1450.0 <= cz <= 2450.0)
    if in_vauban and (seed % 100) < 65:
        vauban_solar = (ny > 0.96) | ((nz > 0.25) & (ny > 0.35))
        styles[vauban_solar] = 7

    # Wall / architectural style classification
    is_wall = ~is_roof
    dist_center = math.hypot(cx, cz)

    # 4 = Gothic / church / medieval tower sandstone wall
    is_church_spire = (
        b_landmark != 7
        and b_height >= 34.0
        and dist_center <= 1900.0
        and t_count >= 50
        and int(np.sum(is_pitched_roof)) > int(np.sum(is_flat_roof))
    )
    if b_landmark in (1, 3, 4, 8) or is_church_spire:
        styles[is_wall | ((landmark_arr == 1) & ((tri_cy - ground_y) > 42.0))] = 4
        # Keep Minster main pitched nave roof as slate/clay if below spire height
        if b_landmark == 1:
            nave_roof = is_pitched_roof & ((tri_cy - ground_y) <= 42.0)
            styles[nave_roof] = 0
    # 6 = Ground-floor merchant shopfront / arcade + townhouse upper floors
    elif (
        b_landmark == 2
        or (math.hypot(cx - 40.0, cz - 75.0) <= 155.0)
        or (-215.0 <= cx <= -25.0 and -320.0 <= cz <= 240.0)
        or (-450.0 <= cx <= -50.0 and -25.0 <= cz <= 80.0)
    ) and (6.0 <= b_height <= 28.0):
        styles[is_wall] = 6
    # 5 = Classical / civic / university pilaster wall (KG I/II/III, Rathaus, Theater, Konzerthaus, Colombi)
    elif b_landmark != 7 and (
        (-620.0 <= cx <= -260.0 and 40.0 <= cz <= 350.0 and b_height >= 10.0)
        or (-280.0 <= cx <= -160.0 and -100.0 <= cz <= 20.0)
        or (-780.0 <= cx <= -420.0 and -240.0 <= cz <= 120.0 and b_height >= 12.0 and t_count >= 55)
        or (dist_center <= 1100.0 and b_height >= 14.0 and t_count >= 75 and (seed % 3 == 0))
    ):
        styles[is_wall] = 5
    # 3 = Old-Town Fachwerk timber wall (~650m center on non-modern low/mid buildings)
    elif dist_center <= 650.0 and 4.5 <= b_height <= 21.0 and (seed % 10 < 5):
        styles[is_wall] = 3

    # Build vertex-level arrays: (T * 3, 3) positions and (T * 3, 4) uint8 meta
    pos_v = tris.reshape(-1, 3)
    v_up_q = np.clip(np.rint((pos_v[:, 1] - ground_y) * 4.0), 0, 255).astype(np.uint8)

    meta_tri = np.empty((t_count, 4), dtype=np.uint8)
    meta_tri[:, 0] = styles
    meta_tri[:, 1] = seed
    meta_tri[:, 2] = landmark_arr
    meta_tri[:, 3] = 0
    meta_v = np.repeat(meta_tri, 3, axis=0)
    meta_v[:, 3] = v_up_q

    return cx, cz, pos_v, meta_v


def _split_oversized_chunk(
    pos: np.ndarray,
    meta: np.ndarray,
) -> list[tuple[np.ndarray, np.ndarray]]:
    """Split a chunk recursively if any axis exceeds safe Int16 quantized range (+/-1630m)."""
    min_xyz = pos.min(axis=0)
    max_xyz = pos.max(axis=0)
    half_spans = 0.5 * (max_xyz - min_xyz)
    if np.all(half_spans <= CHUNK_MAX_HALF_SPAN):
        return [(pos, meta)]

    # Split along longest horizontal axis at building triangle centroids
    axis = 0 if half_spans[0] >= half_spans[2] else 2
    mid = float(0.5 * (min_xyz[axis] + max_xyz[axis]))
    tri_pos = pos.reshape(-1, 3, 3)
    tri_meta = meta.reshape(-1, 3, 4)
    tri_mid = tri_pos[:, :, axis].mean(axis=1)
    left_mask = tri_mid <= mid
    if np.all(left_mask) or not np.any(left_mask):
        return [(pos, meta)]

    out: list[tuple[np.ndarray, np.ndarray]] = []
    out.extend(_split_oversized_chunk(tri_pos[left_mask].reshape(-1, 3), tri_meta[left_mask].reshape(-1, 4)))
    out.extend(_split_oversized_chunk(tri_pos[~left_mask].reshape(-1, 3), tri_meta[~left_mask].reshape(-1, 4)))
    return out


def build_buildings() -> dict[str, Any]:
    """Fetch Freiburg LoD2 3D Tiles, process buildings, and write chunked binary outputs."""
    print("[buildings] Traversing Stadt Freiburg LoD2 3D Tiles hierarchy...")
    leaves = _collect_leaf_tiles()
    print(f"[buildings] Found {len(leaves)} leaf GLB tiles in Freiburg bounds. Downloading/caching...")

    def _dl(item: tuple[str, str, np.ndarray]) -> tuple[str, np.ndarray, bytes]:
        url, rel, m_tile = item
        raw = fetch_cached(url, RAW_DIR / "freiburg_3dtiles" / rel, timeout=45)
        return rel, m_tile, raw

    terrain = TerrainSampler()

    # 3 x 3 spatial chunk buckets across [-4800..4800, -4500..4500]
    dx = (INNER_X1 - INNER_X0) / 3.0  # 3200 m
    dz = (INNER_Z1 - INNER_Z0) / 3.0  # 3000 m
    buckets_pos: dict[tuple[int, int], list[np.ndarray]] = {(ix, iz): [] for iz in range(3) for ix in range(3)}
    buckets_meta: dict[tuple[int, int], list[np.ndarray]] = {(ix, iz): [] for iz in range(3) for ix in range(3)}

    building_count = 0
    landmark_verts: dict[int, int] = {}
    style_counts = np.zeros(8, dtype=np.int64)

    with ThreadPoolExecutor(max_workers=12) as pool:
        for rel, m_tile, raw in pool.map(_dl, leaves):
            by_feat = _parse_glb(raw, m_tile)
            for fid, tri_chunks in by_feat.items():
                tris_raw = np.concatenate(tri_chunks, axis=0)
                res = _classify_building(rel, fid, tris_raw, terrain)
                if res is None:
                    continue
                cx, cz, pos_v, meta_v = res
                building_count += 1

                ix = min(2, max(0, int((cx - INNER_X0) / dx)))
                iz = min(2, max(0, int((cz - INNER_Z0) / dz)))
                buckets_pos[(ix, iz)].append(pos_v)
                buckets_meta[(ix, iz)].append(meta_v)

                style_counts += np.bincount(meta_v[:, 0], minlength=8)
                lids = np.unique(meta_v[:, 2])
                for lid in lids:
                    if lid > 0:
                        landmark_verts[int(lid)] = landmark_verts.get(int(lid), 0) + int(np.sum(meta_v[:, 2] == lid))

    # Build final chunk records, validate Int16 spans, and sort by distance to (0, 0)
    raw_chunks: list[dict[str, Any]] = []
    for key in buckets_pos:
        if not buckets_pos[key]:
            continue
        pos_all = np.vstack(buckets_pos[key])
        meta_all = np.vstack(buckets_meta[key])
        for sub_pos, sub_meta in _split_oversized_chunk(pos_all, meta_all):
            min_xyz = sub_pos.min(axis=0)
            max_xyz = sub_pos.max(axis=0)
            origin = 0.5 * (min_xyz + max_xyz)
            cx = float(origin[0])
            cz = float(origin[2])
            radius = float(np.max(np.linalg.norm(sub_pos - origin[None, :], axis=1)))
            dist0 = math.hypot(cx, cz)
            raw_chunks.append(
                {
                    "dist0": dist0,
                    "cx": cx,
                    "cz": cz,
                    "radius": radius,
                    "origin": origin,
                    "pos": sub_pos,
                    "meta": sub_meta,
                }
            )

    raw_chunks.sort(key=lambda c: c["dist0"])

    PUBLIC_DATA_DIR.mkdir(parents=True, exist_ok=True)
    # Remove stale buildings-*.bin.gz before writing fresh chunks
    for stale in PUBLIC_DATA_DIR.glob("buildings-*.bin.gz"):
        stale.unlink()

    manifest_chunks: list[dict[str, Any]] = []
    total_vertices = 0
    total_gz_bytes = 0
    clamped_count = 0

    for cid, ch in enumerate(raw_chunks):
        pos = ch["pos"]
        meta = ch["meta"]
        origin = ch["origin"].astype(np.float32)
        origin_f64 = origin.astype(np.float64)

        q = np.rint((pos - origin_f64[None, :]) / QUANT_SCALE)
        over = int(np.sum((q < -32767) | (q > 32767)))
        if over > 0:
            clamped_count += over
            q = np.clip(q, -32767, 32767)
        qpos = q.astype("<i2")

        n_verts = len(qpos)
        total_vertices += n_verts
        header = struct.pack("<I3f", n_verts, float(origin[0]), float(origin[1]), float(origin[2]))
        payload = header + qpos.tobytes() + meta.astype(np.uint8).tobytes()
        expected_len = 16 + 10 * n_verts
        if len(payload) != expected_len:
            raise ValueError(f"Chunk {cid} payload length mismatch: {len(payload)} != {expected_len}")

        fname = f"buildings-{cid}.bin.gz"
        gz = gzip.compress(payload, compresslevel=9)
        (PUBLIC_DATA_DIR / fname).write_bytes(gz)
        total_gz_bytes += len(gz)

        manifest_chunks.append(
            {
                "id": str(cid),
                "file": fname,
                "cx": round(ch["cx"], 1),
                "cz": round(ch["cz"], 1),
                "radius": round(ch["radius"], 1),
                "vertexCount": n_verts,
            }
        )

    manifest_path = PUBLIC_DATA_DIR / "manifest.json"
    manifest_path.write_text(json.dumps({"chunks": manifest_chunks}, indent=2), encoding="utf-8")

    stats = {
        "leaf_glbs": len(leaves),
        "building_count": building_count,
        "chunk_count": len(manifest_chunks),
        "total_vertices": total_vertices,
        "total_triangles": total_vertices // 3,
        "total_gz_mb": total_gz_bytes / (1024 * 1024),
        "clamped_coords": clamped_count,
        "style_counts": style_counts.tolist(),
        "landmark_verts": landmark_verts,
    }
    print(
        f"[buildings] Wrote {len(manifest_chunks)} chunks ({stats['total_gz_mb']:.2f} MB gz) | "
        f"buildings={building_count:,} | vertices={total_vertices:,} ({total_vertices // 3:,} tris) | "
        f"clamped={clamped_count}"
    )
    print(f"  SurfaceStyle vertex counts (0..7): {stats['style_counts']}")
    print(f"  Landmark vertices (1..8):          {landmark_verts}")
    return stats


if __name__ == "__main__":
    build_buildings()
