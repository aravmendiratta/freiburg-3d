"""Orchestrate the complete Freiburg 3D ETL pipeline and validate all public/data outputs."""

from __future__ import annotations

import gzip
import json
import math
import struct
import time
from pathlib import Path
from typing import Any

import numpy as np

from build_buildings import build_buildings
from build_terrain import build_terrain
from build_vectors import build_vectors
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
    TerrainSampler,
)

VALID_AREA_KINDS = {"green", "wood", "plaza", "pitch", "water", "vineyard"}
VALID_LINE_KINDS = {"road", "cycle", "walk", "path", "tram", "rail", "water", "baechle"}


def _validate_terrain() -> dict[str, Any]:
    p = PUBLIC_DATA_DIR / "terrain.bin.gz"
    raw = gzip.decompress(p.read_bytes())
    hdr_fmt = "<12f4I"
    hdr_size = struct.calcsize(hdr_fmt)
    hdr = struct.unpack(hdr_fmt, raw[:hdr_size])
    (
        ix0, ix1, iz0, iz1, istep,
        ox0, ox1, oz0, oz1, ostep,
        olat, olon, inx, inz, onx, onz,
    ) = hdr
    assert (ix0, ix1, iz0, iz1, istep) == (INNER_X0, INNER_X1, INNER_Z0, INNER_Z1, INNER_STEP)
    assert (ox0, ox1, oz0, oz1, ostep) == (OUTER_X0, OUTER_X1, OUTER_Z0, OUTER_Z1, OUTER_STEP)
    assert math.isclose(olat, ORIGIN_LAT, abs_tol=1e-4) and math.isclose(olon, ORIGIN_LON, abs_tol=1e-4)
    assert (inx, inz) == (801, 751) and (onx, onz) == (401, 401)
    expected_len = hdr_size + 4 * (inx * inz + onx * onz)
    assert len(raw) == expected_len, f"terrain.bin size {len(raw)} != {expected_len}"

    inner = np.frombuffer(raw, dtype="<f4", count=inx * inz, offset=hdr_size)
    outer = np.frombuffer(raw, dtype="<f4", count=onx * onz, offset=hdr_size + 4 * inx * inz)
    assert np.all(np.isfinite(inner)) and np.all(np.isfinite(outer)), "NaN/Inf in terrain!"

    ts = TerrainSampler(p)
    return {
        "gz_mb": p.stat().st_size / (1024 * 1024),
        "inner_min": float(inner.min()),
        "inner_max": float(inner.max()),
        "outer_min": float(outer.min()),
        "outer_max": float(outer.max()),
        "origin_y": ts(0.0, 0.0),
    }


def _validate_vectors() -> dict[str, Any]:
    p = PUBLIC_DATA_DIR / "city.json.gz"
    gz_bytes = p.read_bytes()
    assert len(gz_bytes) < 2.5 * 1024 * 1024, f"city.json.gz too large: {len(gz_bytes)} bytes"
    city = json.loads(gzip.decompress(gz_bytes).decode("utf-8"))

    assert len(city["bounds"]) == 4 and all(math.isfinite(v) for v in city["bounds"])
    area_counts: dict[str, int] = {}
    for a in city["areas"]:
        assert a["k"] in VALID_AREA_KINDS, f"Invalid area kind {a['k']}"
        area_counts[a["k"]] = area_counts.get(a["k"], 0) + 1
        assert len(a["r"]) >= 1
        for ring in a["r"]:
            assert len(ring) >= 4
            for x, z in ring:
                assert math.isfinite(x) and math.isfinite(z)

    line_counts: dict[str, int] = {}
    for ln in city["lines"]:
        assert ln["k"] in VALID_LINE_KINDS, f"Invalid line kind {ln['k']}"
        assert math.isfinite(ln["w"]) and ln["w"] > 0
        line_counts[ln["k"]] = line_counts.get(ln["k"], 0) + 1
        assert len(ln["p"]) >= 2
        for x, z in ln["p"]:
            assert math.isfinite(x) and math.isfinite(z)

    trees = city["trees"]
    assert len(trees) % 4 == 0
    for i in range(0, len(trees), 4):
        x, z, s, k = trees[i], trees[i + 1], trees[i + 2], trees[i + 3]
        assert math.isfinite(x) and math.isfinite(z) and math.isfinite(s) and s > 0
        assert k in (0, 1)

    for nb in city["notableBuildings"]:
        assert all(math.isfinite(nb[f]) for f in ("x", "z", "h", "r"))
        assert nb["name"] and nb["category"]

    return {
        "gz_mb": len(gz_bytes) / (1024 * 1024),
        "areas": len(city["areas"]),
        "area_counts": area_counts,
        "lines": len(city["lines"]),
        "line_counts": line_counts,
        "trees": len(trees) // 4,
        "notables": len(city["notableBuildings"]),
    }


def _validate_buildings() -> dict[str, Any]:
    mp = PUBLIC_DATA_DIR / "manifest.json"
    manifest = json.loads(mp.read_text(encoding="utf-8"))
    chunks = manifest["chunks"]
    assert len(chunks) >= 1, "No building chunks in manifest.json"

    prev_dist = -1.0
    total_verts = 0
    total_gz_bytes = mp.stat().st_size
    style_hist = np.zeros(8, dtype=np.int64)
    landmark_hist = np.zeros(9, dtype=np.int64)

    for idx, ch in enumerate(chunks):
        d = math.hypot(ch["cx"], ch["cz"])
        assert d + 1e-6 >= prev_dist, "Manifest chunks not ordered by distance to (0, 0)!"
        prev_dist = d
        fp = PUBLIC_DATA_DIR / ch["file"]
        assert fp.exists(), f"Missing chunk file {fp}"
        gz_raw = fp.read_bytes()
        total_gz_bytes += len(gz_raw)
        raw = gzip.decompress(gz_raw)
        n_verts, ox, oy, oz = struct.unpack("<I3f", raw[:16])
        assert n_verts == ch["vertexCount"]
        assert n_verts > 0 and n_verts % 3 == 0
        assert all(math.isfinite(v) for v in (ox, oy, oz))
        assert len(raw) == 16 + 10 * n_verts

        qpos = np.frombuffer(raw, dtype="<i2", count=n_verts * 3, offset=16).reshape(n_verts, 3)
        meta = np.frombuffer(raw, dtype=np.uint8, count=n_verts * 4, offset=16 + 6 * n_verts).reshape(n_verts, 4)
        assert int(qpos.min()) >= -32767 and int(qpos.max()) <= 32767
        assert int(meta[:, 0].max()) <= 7, f"Invalid surfaceStyle > 7 in {ch['file']}"
        assert int(meta[:, 2].max()) <= 8, f"Invalid landmarkId > 8 in {ch['file']}"

        style_hist += np.bincount(meta[:, 0], minlength=8)
        landmark_hist += np.bincount(meta[:, 2], minlength=9)
        total_verts += n_verts

    assert chunks[0]["id"] == "0" and math.hypot(chunks[0]["cx"], chunks[0]["cz"]) < 500.0
    return {
        "chunks": len(chunks),
        "total_verts": total_verts,
        "total_tris": total_verts // 3,
        "gz_mb": total_gz_bytes / (1024 * 1024),
        "style_hist": style_hist.tolist(),
        "landmark_hist": landmark_hist.tolist(),
    }


def main() -> None:
    t0 = time.perf_counter()
    print("=== Freiburg im Breisgau 3D Geospatial ETL Pipeline ===")
    build_terrain()
    build_vectors()
    b_stats = build_buildings()

    print("\n=== Validating all runtime outputs under public/data/ ===")
    t_val = _validate_terrain()
    v_val = _validate_vectors()
    b_val = _validate_buildings()

    all_files = sorted(PUBLIC_DATA_DIR.iterdir())
    total_bytes = sum(f.stat().st_size for f in all_files if f.is_file())
    total_mb = total_bytes / (1024 * 1024)
    assert total_mb < 45.0, f"public/data exceeds 45 MB max limit ({total_mb:.2f} MB)"

    elapsed = time.perf_counter() - t0
    print("\n=== ETL Summary & Verification Report ===")
    print(f"Elapsed:           {elapsed:.1f} s")
    print(f"Total public/data: {total_mb:.2f} MB ({len(all_files)} files)")
    print(f"  terrain.bin.gz:  {t_val['gz_mb']:.2f} MB | inner [{t_val['inner_min']:.1f}, {t_val['inner_max']:.1f}] m | outer [{t_val['outer_min']:.1f}, {t_val['outer_max']:.1f}] m")
    print(f"  city.json.gz:    {v_val['gz_mb']:.2f} MB | areas={v_val['areas']} | lines={v_val['lines']} | trees={v_val['trees']} | notables={v_val['notables']}")
    print(f"    area kinds:    {v_val['area_counts']}")
    print(f"    line kinds:    {v_val['line_counts']}")
    print(f"  buildings:       {b_val['gz_mb']:.2f} MB | {b_val['chunks']} chunks | {b_stats['building_count']:,} buildings | {b_val['total_verts']:,} verts ({b_val['total_tris']:,} tris)")
    print(f"    styles (0..7): {b_val['style_hist']}")
    print(f"    landmarks(1-8):{b_val['landmark_hist'][1:]}")
    print("Checks:            ZERO NaNs/Infs, Int16 bounds verified, schemas verified!")


if __name__ == "__main__":
    main()
