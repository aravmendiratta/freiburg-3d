"""Build public/data/city.json.gz from Freiburg WFS, OSM Overpass, and terrain.bin.gz."""

from __future__ import annotations

import gzip
import hashlib
import json
import math
from pathlib import Path
from typing import Any, Iterable, Optional

import numpy as np
from shapely import simplify
from shapely.geometry import GeometryCollection, LineString, MultiLineString, MultiPolygon, Point, Polygon, box
from shapely.ops import linemerge, polygonize, unary_union
from shapely.strtree import STRtree

from common import (
    OUTER_X0,
    OUTER_X1,
    OUTER_Z0,
    OUTER_Z1,
    PUBLIC_DATA_DIR,
    RAW_DIR,
    TerrainSampler,
    fetch_cached,
    wgs84_to_xz,
)

OVERPASS_ENDPOINTS = [
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://z.overpass-api.de/api/interpreter",
]

WFS_LAYERS = {
    "fliessgew_o12": "https://geoportal.freiburg.de/wfs/uwsa_wasser/uwsa_wasser?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=ms:fliessgew_o12&SRSNAME=EPSG:4326&OUTPUTFORMAT=application/json;%20subtype=geojson;%20charset=utf-8",
    "graeben": "https://geoportal.freiburg.de/wfs/uwsa_wasser/uwsa_wasser?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=ms:graeben&SRSNAME=EPSG:4326&OUTPUTFORMAT=application/json;%20subtype=geojson;%20charset=utf-8",
    "gleisachsen": "https://geoportal.freiburg.de/wfs/vag_infra/vag_infra?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=ms:gleisachsen&SRSNAME=EPSG:4326&OUTPUTFORMAT=application/json;%20subtype=geojson;%20charset=utf-8",
    "streckenachse": "https://geoportal.freiburg.de/wfs/vag_infra/vag_infra?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=ms:streckenachse&SRSNAME=EPSG:4326&OUTPUTFORMAT=application/json;%20subtype=geojson;%20charset=utf-8",
}

OSM_QUERIES = {
    "transport": """[out:json][timeout:60];
(
  way["highway"](47.954,7.778,48.038,7.918);
  way["railway"~"^(tram|rail|light_rail)$"](47.954,7.778,48.038,7.918);
);
out geom;""",
    "landuse_water": """[out:json][timeout:60];
(
  way["waterway"](47.954,7.778,48.038,7.918);
  relation["waterway"](47.954,7.778,48.038,7.918);
  way["natural"="water"](47.954,7.778,48.038,7.918);
  relation["natural"="water"](47.954,7.778,48.038,7.918);
  way["landuse"~"^(park|grass|meadow|recreation_ground|village_green|cemetery|allotments|vineyard|forest)$"](47.954,7.778,48.038,7.918);
  relation["landuse"~"^(park|grass|meadow|recreation_ground|village_green|cemetery|allotments|vineyard|forest)$"](47.954,7.778,48.038,7.918);
  way["natural"~"^(wood|grassland)$"](47.954,7.778,48.038,7.918);
  relation["natural"~"^(wood|grassland)$"](47.954,7.778,48.038,7.918);
  way["leisure"~"^(park|pitch|garden|playground|stadium)$"](47.954,7.778,48.038,7.918);
  relation["leisure"~"^(park|pitch|garden|playground|stadium)$"](47.954,7.778,48.038,7.918);
  way["highway"="pedestrian"]["area"="yes"](47.954,7.778,48.038,7.918);
  relation["highway"="pedestrian"]["area"="yes"](47.954,7.778,48.038,7.918);
  way["place"="square"](47.954,7.778,48.038,7.918);
  relation["place"="square"](47.954,7.778,48.038,7.918);
);
out geom;""",
    "outer_forest": """[out:json][timeout:60];
(
  way["landuse"="forest"](47.89,7.70,48.10,8.00);
  relation["landuse"="forest"](47.89,7.70,48.10,8.00);
  way["natural"="wood"](47.89,7.70,48.10,8.00);
  relation["natural"="wood"](47.89,7.70,48.10,8.00);
  way["landuse"="vineyard"](47.89,7.70,48.10,8.00);
  relation["landuse"="vineyard"](47.89,7.70,48.10,8.00);
  way["natural"="water"](47.89,7.70,48.10,8.00);
  relation["natural"="water"](47.89,7.70,48.10,8.00);
  way["waterway"="river"](47.89,7.70,48.10,8.00);
);
out geom;""",
    "trees_notables": """[out:json][timeout:60];
(
  node["natural"="tree"](47.960,7.790,48.030,7.905);
  way["building"]["name"](47.965,7.800,48.025,7.890);
  relation["building"]["name"](47.965,7.800,48.025,7.890);
);
out center;""",
    "notables_geom": """[out:json][timeout:60];
(
  way["building"]["name"]["historic"](47.965,7.800,48.025,7.890);
  relation["building"]["name"]["historic"](47.965,7.800,48.025,7.890);
  way["building"]["name"]["tourism"](47.965,7.800,48.025,7.890);
  relation["building"]["name"]["tourism"](47.965,7.800,48.025,7.890);
  way["building"]["name"]["amenity"](47.965,7.800,48.025,7.890);
  relation["building"]["name"]["amenity"](47.965,7.800,48.025,7.890);
  way["building"~"^(church|cathedral|university|civic|public|stadium|train_station)$"]["name"](47.965,7.800,48.025,7.890);
  relation["building"~"^(church|cathedral|university|civic|public|stadium|train_station)$"]["name"](47.965,7.800,48.025,7.890);
  way["man_made"="tower"]["name"](47.985,7.845,48.005,7.880);
  way["leisure"="stadium"]["name"](47.980,7.810,48.030,7.900);
  relation["leisure"="stadium"]["name"](47.980,7.810,48.030,7.900);
);
out geom;""",
}

CLIP_BOX = box(OUTER_X0, OUTER_Z0, OUTER_X1, OUTER_Z1)
INNER_CLIP_BOX = box(-5200.0, -4900.0, 5200.0, 4900.0)


def _fetch_overpass(name: str, query: str) -> dict[str, Any]:
    cache_path = RAW_DIR / "osm" / f"{name}.json"
    if cache_path.exists() and cache_path.stat().st_size > 0:
        return json.loads(cache_path.read_bytes())
    last_err: Optional[Exception] = None
    for ep in OVERPASS_ENDPOINTS:
        try:
            raw = fetch_cached(ep, cache_path, method="POST", data={"data": query}, timeout=90)
            return json.loads(raw)
        except Exception as exc:
            last_err = exc
    raise RuntimeError(f"All Overpass endpoints failed for {name}: {last_err}") from last_err


def _fetch_wfs(name: str, url: str) -> dict[str, Any]:
    cache_path = RAW_DIR / "wfs" / f"{name}.geojson"
    raw = fetch_cached(url, cache_path, timeout=90)
    return json.loads(raw)


def _round_coords(coords: Iterable[tuple[float, ...]]) -> list[list[float]]:
    out: list[list[float]] = []
    for pt in coords:
        rx, rz = round(float(pt[0]), 1), round(float(pt[1]), 1)
        if not out or out[-1][0] != rx or out[-1][1] != rz:
            out.append([rx, rz])
    return out


def _osm_geom_to_xz(geom_list: list[dict[str, float]]) -> np.ndarray:
    lons = np.array([g["lon"] for g in geom_list], dtype=np.float64)
    lats = np.array([g["lat"] for g in geom_list], dtype=np.float64)
    xs, zs = wgs84_to_xz(lons, lats)
    return np.column_stack([xs, zs])


def _extract_linestrings(geom: Any) -> list[LineString]:
    if geom is None or geom.is_empty:
        return []
    if isinstance(geom, LineString):
        return [geom] if len(geom.coords) >= 2 else []
    if isinstance(geom, (MultiLineString, GeometryCollection)):
        out: list[LineString] = []
        for g in geom.geoms:
            out.extend(_extract_linestrings(g))
        return out
    return []


def _extract_polygons(geom: Any) -> list[Polygon]:
    if geom is None or geom.is_empty:
        return []
    if isinstance(geom, Polygon):
        return [geom] if geom.area > 0 else []
    if isinstance(geom, (MultiPolygon, GeometryCollection)):
        out: list[Polygon] = []
        for g in geom.geoms:
            out.extend(_extract_polygons(g))
        return out
    return []


def _polygon_to_rings(poly: Polygon, tol: float) -> Optional[list[list[list[float]]]]:
    sp = simplify(poly, tol, preserve_topology=True)
    if sp.is_empty or not isinstance(sp, Polygon) or sp.area < 20.0:
        return None
    ext = _round_coords(sp.exterior.coords)
    if len(ext) < 4:
        return None
    if ext[0] != ext[-1]:
        ext.append(ext[0])
    rings = [ext]
    for hole in sp.interiors:
        if Polygon(hole).area < 20.0:
            continue
        hr = _round_coords(hole.coords)
        if len(hr) >= 4:
            if hr[0] != hr[-1]:
                hr.append(hr[0])
            rings.append(hr)
    return rings


def _assemble_osm_polygons(elem: dict[str, Any]) -> list[Polygon]:
    etype = elem.get("type")
    if etype == "way":
        g = elem.get("geometry") or []
        if len(g) < 3:
            return []
        xz = _osm_geom_to_xz(g)
        if not np.allclose(xz[0], xz[-1]):
            if np.linalg.norm(xz[0] - xz[-1]) > 5.0:
                return []
            xz = np.vstack([xz, xz[0]])
        poly = Polygon(xz)
        if not poly.is_valid:
            poly = poly.buffer(0)
        return _extract_polygons(poly)

    if etype == "relation":
        outer_lines: list[LineString] = []
        inner_lines: list[LineString] = []
        for m in elem.get("members", []):
            if m.get("type") != "way" or not m.get("geometry"):
                continue
            xz = _osm_geom_to_xz(m["geometry"])
            if len(xz) < 2:
                continue
            ls = LineString(xz)
            if m.get("role") == "inner":
                inner_lines.append(ls)
            else:
                outer_lines.append(ls)
        if not outer_lines:
            return []
        outers = list(polygonize(linemerge(outer_lines)))
        if not outers:
            return []
        outer_union = unary_union([p if p.is_valid else p.buffer(0) for p in outers])
        if inner_lines:
            inners = list(polygonize(linemerge(inner_lines)))
            if inners:
                inner_union = unary_union([p if p.is_valid else p.buffer(0) for p in inners])
                outer_union = outer_union.difference(inner_union)
        return _extract_polygons(outer_union)
    return []


def _classify_highway_or_rail(tags: dict[str, str]) -> Optional[tuple[str, float]]:
    if tags.get("tunnel") in ("yes", "building_passage") or tags.get("covered") == "yes":
        return None
    rw = tags.get("railway")
    if rw == "tram":
        return ("tram", 1.3)
    if rw in ("rail", "light_rail"):
        svc = tags.get("service")
        w = 2.2 if svc in ("yard", "siding", "spur") else 3.2
        return ("rail", w)

    hw = tags.get("highway")
    if not hw or tags.get("area") == "yes":
        return None
    if hw in ("platform", "construction", "proposed", "abandoned", "raceway", "elevator", "corridor", "bus_guideway"):
        return None

    if hw in ("motorway", "trunk"):
        return ("road", 10.5)
    if hw in ("motorway_link", "trunk_link"):
        return ("road", 7.0)
    if hw == "primary":
        return ("road", 9.0)
    if hw == "primary_link":
        return ("road", 6.0)
    if hw == "secondary":
        return ("road", 7.5)
    if hw == "secondary_link":
        return ("road", 5.5)
    if hw == "tertiary":
        return ("road", 6.5)
    if hw == "tertiary_link":
        return ("road", 5.0)
    if hw in ("residential", "unclassified", "road"):
        return ("road", 5.2)
    if hw == "living_street":
        return ("road", 4.5)
    if hw == "service":
        if tags.get("service") in ("driveway", "parking_aisle"):
            return None
        return ("road", 3.4)

    bicycle = tags.get("bicycle")
    if hw == "cycleway" or (
        hw in ("path", "footway", "track") and bicycle in ("designated", "official")
    ):
        return ("cycle", 2.2)

    if hw == "pedestrian":
        return ("walk", 2.8)
    if hw in ("footway", "steps"):
        if tags.get("footway") == "crossing":
            return None
        return ("walk", 1.6)
    if hw == "track":
        return ("path", 2.4)
    if hw in ("path", "bridleway"):
        return ("path", 1.4)
    return None


def _classify_area(tags: dict[str, str]) -> Optional[str]:
    nat = tags.get("natural", "")
    lu = tags.get("landuse", "")
    lei = tags.get("leisure", "")
    ww = tags.get("waterway", "")
    if nat == "water" or ww == "riverbank" or lu in ("reservoir", "basin"):
        return "water"
    if lei in ("pitch", "stadium"):
        return "pitch"
    if (tags.get("highway") == "pedestrian" and tags.get("area") == "yes") or tags.get("place") == "square":
        return "plaza"
    if lu == "vineyard":
        return "vineyard"
    if lu == "forest" or nat == "wood":
        return "wood"
    if lu in ("park", "grass", "meadow", "recreation_ground", "village_green", "cemetery", "allotments"):
        return "green"
    if nat == "grassland" or lei in ("park", "garden", "playground"):
        return "green"
    return None


def _wfs_geom_to_lines(geom: dict[str, Any]) -> list[LineString]:
    gtype = geom.get("type")
    coords = geom.get("coordinates") or []
    lines: list[LineString] = []
    if gtype == "LineString":
        parts = [coords]
    elif gtype == "MultiLineString":
        parts = coords
    else:
        return []
    for part in parts:
        if len(part) < 2:
            continue
        arr = np.asarray(part, dtype=np.float64)
        xs, zs = wgs84_to_xz(arr[:, 0], arr[:, 1])
        ls = LineString(np.column_stack([xs, zs]))
        if ls.length >= 1.0:
            lines.append(ls)
    return lines


def _append_line_entry(
    lines_out: list[dict[str, Any]],
    kind: str,
    width: float,
    ls: LineString,
    tol: float = 0.4,
    oneway: bool = False,
    bridge: bool = False,
) -> None:
    sls = simplify(ls, tol, preserve_topology=False)
    for seg in _extract_linestrings(sls):
        if seg.length < 1.5:
            continue
        pts = _round_coords(seg.coords)
        if len(pts) < 2:
            continue
        entry: dict[str, Any] = {"k": kind, "w": round(width, 2), "p": pts}
        if oneway:
            entry["o"] = 1
        if bridge:
            entry["b"] = 1
        lines_out.append(entry)


def _build_transport_lines(
    transport_osm: dict[str, Any],
    gleisachsen_wfs: dict[str, Any],
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    lines_out: list[dict[str, Any]] = []
    counts: dict[str, int] = {}
    vag_geoms: list[LineString] = []

    # Official VAG Freiburg tram rails first
    for feat in gleisachsen_wfs.get("features", []):
        geom = feat.get("geometry")
        if not geom:
            continue
        props = feat.get("properties") or {}
        oneway = bool(props.get("fahrtrichtung"))
        for ls in _wfs_geom_to_lines(geom):
            clipped = ls.intersection(INNER_CLIP_BOX)
            for seg in _extract_linestrings(clipped):
                vag_geoms.append(seg)
                _append_line_entry(lines_out, "tram", 1.3, seg, tol=0.3, oneway=oneway)
                counts["tram"] = counts.get("tram", 0) + 1

    vag_tree = STRtree([g.buffer(7.0) for g in vag_geoms]) if vag_geoms else None

    for elem in transport_osm.get("elements", []):
        if elem.get("type") != "way" or not elem.get("geometry"):
            continue
        tags = elem.get("tags") or {}
        classified = _classify_highway_or_rail(tags)
        if classified is None:
            continue
        kind, width = classified
        xz = _osm_geom_to_xz(elem["geometry"])
        if len(xz) < 2:
            continue
        ls = LineString(xz).intersection(INNER_CLIP_BOX)
        oneway = (
            tags.get("oneway") in ("yes", "1", "true")
            or tags.get("junction") == "roundabout"
            or tags.get("highway") == "motorway"
        )
        bridge = tags.get("bridge") not in (None, "", "no")

        for seg in _extract_linestrings(ls):
            if kind == "tram" and vag_tree is not None:
                # Only keep OSM tram segments outside VAG buffer (sidings/depots/extensions)
                hits = vag_tree.query(seg)
                if len(hits) > 0:
                    covered = unary_union([vag_tree.geometries[i] for i in hits])
                    diff = seg.difference(covered)
                    for dseg in _extract_linestrings(diff):
                        _append_line_entry(lines_out, kind, width, dseg, tol=0.4, oneway=oneway, bridge=bridge)
                        counts[kind] = counts.get(kind, 0) + 1
                    continue
            _append_line_entry(lines_out, kind, width, seg, tol=0.4, oneway=oneway, bridge=bridge)
            counts[kind] = counts.get(kind, 0) + 1

    return lines_out, counts


def _build_areas_and_water_lines(
    landuse_osm: dict[str, Any],
    outer_forest_osm: dict[str, Any],
    fliess_wfs: dict[str, Any],
    graeben_wfs: dict[str, Any],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[Polygon], list[Polygon], list[Polygon], dict[str, int]]:
    areas_out: list[dict[str, Any]] = []
    water_lines_out: list[dict[str, Any]] = []
    area_counts: dict[str, int] = {}
    line_counts: dict[str, int] = {}

    green_polys: list[Polygon] = []
    wood_polys: list[Polygon] = []
    excluded_polys: list[Polygon] = []

    seen_osm: set[tuple[str, int]] = set()
    all_elements: list[dict[str, Any]] = []
    for src in (landuse_osm, outer_forest_osm):
        for elem in src.get("elements", []):
            key = (elem.get("type", ""), int(elem.get("id", 0)))
            if key in seen_osm:
                continue
            seen_osm.add(key)
            all_elements.append(elem)

    osm_water_geoms: list[LineString] = []

    for elem in all_elements:
        tags = elem.get("tags") or {}
        # 1. Line waterways
        ww = tags.get("waterway")
        if elem.get("type") == "way" and ww and ww != "riverbank" and elem.get("geometry"):
            if tags.get("tunnel") != "yes" and tags.get("covered") != "yes":
                xz = _osm_geom_to_xz(elem["geometry"])
                if len(xz) >= 2:
                    ls = LineString(xz).intersection(CLIP_BOX)
                    name_low = (tags.get("name", "") + " " + tags.get("description", "")).lower()
                    for seg in _extract_linestrings(ls):
                        c = seg.centroid
                        dist0 = math.hypot(c.x, c.y)
                        is_dreisam = "dreisam" in name_low or ww == "river"
                        is_baechle = (not is_dreisam) and (
                            "bächle" in name_low
                            or "baechle" in name_low
                            or (dist0 <= 850.0 and ww in ("canal", "drain", "stream", "ditch"))
                        )
                        if is_baechle:
                            w = 0.65 if ww in ("drain", "ditch") else 1.5
                            _append_line_entry(water_lines_out, "baechle", w, seg, tol=0.3)
                            line_counts["baechle"] = line_counts.get("baechle", 0) + 1
                        else:
                            w = 14.0 if is_dreisam else (3.0 if ww == "stream" else 1.8)
                            _append_line_entry(water_lines_out, "water", w, seg, tol=0.5)
                            line_counts["water"] = line_counts.get("water", 0) + 1
                        osm_water_geoms.append(seg)

        # 2. Area polygons
        kind = _classify_area(tags)
        if kind is not None:
            for poly in _assemble_osm_polygons(elem):
                clipped = poly.intersection(CLIP_BOX)
                for p in _extract_polygons(clipped):
                    c = p.centroid
                    is_outer = abs(c.x) > 5000.0 or abs(c.y) > 4800.0
                    min_area = 500.0 if is_outer else 30.0
                    if p.area < min_area:
                        continue
                    tol = 2.5 if is_outer else 0.4
                    rings = _polygon_to_rings(p, tol=tol)
                    if not rings:
                        continue
                    areas_out.append({"k": kind, "r": rings})
                    area_counts[kind] = area_counts.get(kind, 0) + 1
                    if kind == "green":
                        green_polys.append(p)
                    elif kind == "wood":
                        wood_polys.append(p)
                    elif kind in ("water", "pitch", "plaza"):
                        excluded_polys.append(p)

    # Merge official Freiburg WFS surface waterways where not already covered by OSM
    osm_water_tree = STRtree([g.buffer(8.0) for g in osm_water_geoms]) if osm_water_geoms else None
    for layer_name, wfs_data in (("graeben", graeben_wfs), ("fliessgew_o12", fliess_wfs)):
        for feat in wfs_data.get("features", []):
            props = feat.get("properties") or {}
            verdolung = str(props.get("verdolung") or "0")
            if verdolung not in ("0", ""):
                continue
            geom = feat.get("geometry")
            if not geom:
                continue
            name_low = (
                (props.get("gew_name") or "")
                + " "
                + (props.get("gew_name1") or "")
                + " "
                + (props.get("bemerkung") or "")
            ).lower()
            is_dreisam = "dreisam" in name_low
            for ls in _wfs_geom_to_lines(geom):
                clipped = ls.intersection(CLIP_BOX)
                for seg in _extract_linestrings(clipped):
                    if osm_water_tree is not None:
                        hits = osm_water_tree.query(seg)
                        if len(hits) > 0:
                            covered = unary_union([osm_water_tree.geometries[i] for i in hits])
                            rem = seg.difference(covered)
                            segs = _extract_linestrings(rem)
                        else:
                            segs = [seg]
                    else:
                        segs = [seg]
                    for rseg in segs:
                        if rseg.length < 4.0:
                            continue
                        c = rseg.centroid
                        dist0 = math.hypot(c.x, c.y)
                        is_baechle = (not is_dreisam) and (
                            "bächle" in name_low
                            or "baechle" in name_low
                            or (dist0 <= 850.0 and layer_name == "graeben")
                        )
                        if is_baechle:
                            _append_line_entry(water_lines_out, "baechle", 0.65, rseg, tol=0.35)
                            line_counts["baechle"] = line_counts.get("baechle", 0) + 1
                        else:
                            w = 13.0 if is_dreisam else (1.2 if layer_name == "graeben" else 2.6)
                            _append_line_entry(water_lines_out, "water", w, rseg, tol=0.6)
                            line_counts["water"] = line_counts.get("water", 0) + 1

    return areas_out, water_lines_out, green_polys, wood_polys, excluded_polys, {
        **{f"area_{k}": v for k, v in area_counts.items()},
        **{f"line_{k}": v for k, v in line_counts.items()},
    }


def _det_hash01(seed_val: int) -> float:
    h = hashlib.md5(seed_val.to_bytes(8, "little", signed=True)).digest()
    return int.from_bytes(h[:4], "little") / 4294967296.0


def _build_trees(
    trees_notables_osm: dict[str, Any],
    green_polys: list[Polygon],
    wood_polys: list[Polygon],
    excluded_polys: list[Polygon],
    terrain: TerrainSampler,
    max_trees: int = 32000,
) -> tuple[list[float], dict[str, int]]:
    trees_flat: list[float] = []
    counts = {"osm": 0, "park": 0, "conifer": 0}

    # 1. OSM street & urban trees (spatially thinned outside core to preserve budget for Black Forest)
    occupied: set[tuple[int, int]] = set()
    osm_nodes = [e for e in trees_notables_osm.get("elements", []) if e.get("type") == "node"]
    # Sort deterministically so core trees take priority
    lons = np.array([n["lon"] for n in osm_nodes], dtype=np.float64)
    lats = np.array([n["lat"] for n in osm_nodes], dtype=np.float64)
    xs, zs = wgs84_to_xz(lons, lats)
    dists = np.hypot(xs, zs)
    order = np.argsort(dists, kind="mergesort")

    osm_cap = 14500
    for idx in order:
        if counts["osm"] >= osm_cap:
            break
        x = float(xs[idx])
        z = float(zs[idx])
        if not (OUTER_X0 <= x <= OUTER_X1 and OUTER_Z0 <= z <= OUTER_Z1):
            continue
        cell_size = 7.5 if dists[idx] <= 1800.0 else 15.0
        cell = (int(math.floor(x / cell_size)), int(math.floor(z / cell_size)))
        if cell in occupied:
            continue
        occupied.add(cell)

        node = osm_nodes[int(idx)]
        tags = node.get("tags") or {}
        scale = 0.85 + 0.45 * _det_hash01(int(node.get("id", idx)))
        h_str = tags.get("height", "")
        if h_str:
            try:
                h_val = float(str(h_str).split()[0].replace("m", ""))
                if 2.0 <= h_val <= 40.0:
                    scale = max(0.65, min(1.65, h_val / 11.0))
            except ValueError:
                pass
        trees_flat.extend([round(x, 1), round(z, 1), round(scale, 2), 0])
        counts["osm"] += 1

    excl_tree = STRtree(excluded_polys) if excluded_polys else None

    def _in_excluded(x: float, z: float) -> bool:
        if excl_tree is None:
            return False
        pt = Point(x, z)
        for i in excl_tree.query(pt):
            if excl_tree.geometries[i].contains(pt):
                return True
        return False

    # 2. Jittered broadleaf trees inside green parks (kind=0)
    green_tree = STRtree(green_polys) if green_polys else None
    park_cap = 3200
    if green_tree is not None:
        step = 32.0
        gx = np.arange(-4600.0, 4600.0, step)
        gz = np.arange(-4400.0, 4400.0, step)
        for ix, bx in enumerate(gx):
            if counts["park"] >= park_cap:
                break
            for iz, bz in enumerate(gz):
                if counts["park"] >= park_cap:
                    break
                seed = ix * 73856093 ^ iz * 19349663 ^ 101
                jx = float(bx + (_det_hash01(seed) - 0.5) * step * 0.85)
                jz = float(bz + (_det_hash01(seed + 1) - 0.5) * step * 0.85)
                pt = Point(jx, jz)
                hits = green_tree.query(pt)
                if not any(green_tree.geometries[i].contains(pt) for i in hits):
                    continue
                if _in_excluded(jx, jz):
                    continue
                cell = (int(math.floor(jx / 14.0)), int(math.floor(jz / 14.0)))
                if cell in occupied:
                    continue
                occupied.add(cell)
                scale = 0.8 + 0.55 * _det_hash01(seed + 2)
                trees_flat.extend([round(jx, 1), round(jz, 1), round(scale, 2), 0])
                counts["park"] += 1

    # 3. Dense Black Forest conifers (kind=1) across wood polygons & slopes where elev > 315 m
    wood_tree = STRtree(wood_polys) if wood_polys else None
    remaining = max_trees - (counts["osm"] + counts["park"])

    def _scatter_conifers(x0: float, x1: float, z0: float, z1: float, step: float, require_wood: bool, min_elev: float) -> None:
        gx = np.arange(x0, x1, step)
        gz = np.arange(z0, z1, step)
        for ix, bx in enumerate(gx):
            if counts["conifer"] >= remaining:
                return
            for iz, bz in enumerate(gz):
                if counts["conifer"] >= remaining:
                    return
                seed = ix * 83492791 ^ iz * 2971215073 ^ int(step * 10)
                jx = float(bx + (_det_hash01(seed) - 0.5) * step * 0.9)
                jz = float(bz + (_det_hash01(seed + 3) - 0.5) * step * 0.9)
                elev = float(terrain(jx, jz))
                if elev < min_elev:
                    continue
                pt = Point(jx, jz)
                in_wood = False
                if wood_tree is not None:
                    hits = wood_tree.query(pt)
                    in_wood = any(wood_tree.geometries[i].contains(pt) for i in hits)
                if require_wood and not in_wood:
                    continue
                if not require_wood and not in_wood and elev < 355.0:
                    continue
                if _in_excluded(jx, jz):
                    continue
                scale = 0.9 + 0.65 * _det_hash01(seed + 7)
                trees_flat.extend([round(jx, 1), round(jz, 1), round(scale, 2), 1])
                counts["conifer"] += 1

    # Dense inner Black Forest slopes (Schlossberg, Bromberg, Rosskopf, Sternwald)
    _scatter_conifers(-4700.0, 4700.0, -4400.0, 4400.0, step=42.0, require_wood=True, min_elev=260.0)
    # Outer Black Forest hills & slopes where elev > 315 m
    _scatter_conifers(-11600.0, 11600.0, -11600.0, 11600.0, step=95.0, require_wood=False, min_elev=315.0)

    return trees_flat, counts


def _parse_height(tags: dict[str, str], category: str) -> float:
    h_raw = tags.get("height")
    if h_raw:
        try:
            v = float(str(h_raw).split()[0].replace("m", "").replace(",", "."))
            if 3.0 <= v <= 160.0:
                return round(v, 1)
        except ValueError:
            pass
    lvl_raw = tags.get("building:levels")
    if lvl_raw:
        try:
            lvl = float(str(lvl_raw).split(";")[0].replace(",", "."))
            if 1.0 <= lvl <= 40.0:
                return round(lvl * 3.8 + 3.0, 1)
        except ValueError:
            pass
    defaults = {
        "cathedral": 116.0,
        "church": 38.0,
        "tower": 35.0,
        "gatehouse": 36.0,
        "stadium": 28.0,
        "university": 22.0,
        "civic": 18.0,
        "historic": 20.0,
        "museum": 19.0,
    }
    return defaults.get(category, 16.0)


def _build_notable_buildings(notables_geom_osm: dict[str, Any]) -> list[dict[str, Any]]:
    skip_amenities = {
        "parking",
        "kindergarten",
        "toilets",
        "waste_disposal",
        "bicycle_parking",
        "shelter",
        "recycling",
        "bench",
        "fast_food",
        "restaurant",
        "cafe",
        "pub",
        "bar",
        "pharmacy",
        "bank",
        "atm",
        "post_office",
        "childcare",
    }
    out: list[dict[str, Any]] = []
    seen_names: set[str] = set()

    for elem in notables_geom_osm.get("elements", []):
        tags = elem.get("tags") or {}
        name = (tags.get("name") or "").strip()
        if not name or name in seen_names:
            continue
        bldg = tags.get("building", "")
        amen = tags.get("amenity", "")
        tour = tags.get("tourism", "")
        hist = tags.get("historic", "")
        if bldg in ("parking", "construction", "garage", "garages", "shed", "roof"):
            continue
        if amen in skip_amenities:
            continue
        if tour in ("information", "hotel", "hostel", "guest_house") and not hist:
            continue
        if name.startswith(("Gebäude ", "Haus ", "Pavillon ")):
            continue

        pts_list: list[np.ndarray] = []
        if elem.get("type") == "way" and elem.get("geometry"):
            pts_list.append(_osm_geom_to_xz(elem["geometry"]))
        elif elem.get("type") == "relation":
            for m in elem.get("members", []):
                if m.get("geometry"):
                    pts_list.append(_osm_geom_to_xz(m["geometry"]))
        if not pts_list:
            continue
        pts = np.vstack(pts_list)
        cx = float(np.mean(pts[:, 0]))
        cz = float(np.mean(pts[:, 1]))
        radius = float(np.max(np.hypot(pts[:, 0] - cx, pts[:, 1] - cz)))
        radius = round(max(10.0, min(140.0, radius)), 1)

        if bldg == "cathedral":
            cat = "cathedral"
        elif bldg == "church" or amen == "place_of_worship":
            cat = "church"
        elif tags.get("man_made") == "tower":
            cat = "tower"
        elif bldg == "gatehouse" or hist == "city_gate":
            cat = "gatehouse"
        elif tags.get("leisure") == "stadium" or bldg == "stadium":
            cat = "stadium"
        elif bldg == "university" or amen == "university":
            cat = "university"
        elif tour == "museum" or amen == "arts_centre":
            cat = "museum"
        elif hist:
            cat = "historic"
        else:
            cat = bldg if bldg and bldg != "yes" else (amen or tour or "civic")

        facts: list[list[str]] = []
        if tags.get("architect"):
            facts.append(["Architect", tags["architect"][:64]])
        if tags.get("start_date"):
            facts.append(["Built", tags["start_date"][:24]])
        h = _parse_height(tags, cat)
        facts.append(["Height", f"{h:.0f} m"])
        if tags.get("addr:street"):
            addr = tags["addr:street"]
            if tags.get("addr:housenumber"):
                addr += f" {tags['addr:housenumber']}"
            facts.append(["Address", addr[:48]])

        seen_names.add(name)
        out.append(
            {
                "x": round(cx, 1),
                "z": round(cz, 1),
                "h": h,
                "r": radius,
                "name": name,
                "category": cat,
                "facts": facts,
            }
        )

    # Ensure key Freiburg tour landmarks are always present with crisp coordinates & rich facts
    curated = [
        (
            "münster unser",
            {
                "x": 53.0,
                "z": 38.9,
                "h": 116.0,
                "r": 69.7,
                "name": "Freiburger Münster",
                "category": "cathedral",
                "facts": [["Built", "1200–1513"], ["Height", "116 m"], ["Style", "High Gothic red sandstone"]],
            },
        ),
        (
            "historisches kaufhaus",
            {
                "x": 34.3,
                "z": 97.8,
                "h": 22.0,
                "r": 24.0,
                "name": "Historisches Kaufhaus",
                "category": "historic",
                "facts": [["Built", "1520–1532"], ["Height", "22 m"], ["Role", "Late Gothic Merchants' Hall"]],
            },
        ),
        (
            "martinstor",
            {
                "x": -246.3,
                "z": 251.3,
                "h": 60.0,
                "r": 16.0,
                "name": "Martinstor",
                "category": "gatehouse",
                "facts": [["Built", "c. 1202"], ["Height", "60 m"], ["Role", "Medieval Southern City Gate"]],
            },
        ),
        (
            "schwabentor",
            {
                "x": 158.2,
                "z": 334.7,
                "h": 48.0,
                "r": 16.0,
                "name": "Schwabentor",
                "category": "gatehouse",
                "facts": [["Built", "c. 1250"], ["Height", "48 m"], ["Role", "Medieval Eastern City Gate"]],
            },
        ),
        (
            "schlossbergturm",
            {
                "x": 712.7,
                "z": 92.2,
                "h": 35.0,
                "r": 12.0,
                "name": "Schlossbergturm",
                "category": "tower",
                "facts": [["Built", "2002"], ["Height", "35 m"], ["Summit", "456 m NN"]],
            },
        ),
        (
            "universitätsbibliothek",
            {
                "x": -544.8,
                "z": 133.4,
                "h": 37.0,
                "r": 55.0,
                "name": "Universitätsbibliothek Freiburg",
                "category": "university",
                "facts": [["Architect", "Heinrich Degelo (2015)"], ["Height", "37 m"]],
            },
        ),
        (
            "herz-jesu",
            {
                "x": -985.1,
                "z": -131.3,
                "h": 48.0,
                "r": 32.0,
                "name": "Herz-Jesu-Kirche",
                "category": "church",
                "facts": [["Built", "1892–1897"], ["Height", "48 m"], ["Style", "Romanesque Revival"]],
            },
        ),
        (
            "europa-park",
            {
                "x": -1693.3,
                "z": -2802.2,
                "h": 28.0,
                "r": 130.0,
                "name": "Europa-Park Stadion",
                "category": "stadium",
                "facts": [["Opened", "2021"], ["Capacity", "34,700"], ["Home", "SC Freiburg"]],
            },
        ),
    ]
    for token, item in curated:
        matched = next((b for b in out if token in b["name"].lower()), None)
        if matched is not None:
            matched["h"] = max(matched["h"], item["h"])
            matched["facts"] = item["facts"]
        else:
            too_close = any(math.hypot(b["x"] - item["x"], b["z"] - item["z"]) < 40.0 for b in out)
            if not too_close:
                out.append(item)

    return out


def build_vectors() -> dict[str, Any]:
    """Fetch WFS + OSM vectors, assemble areas/lines/trees/notables, and write city.json.gz."""
    print("[vectors] Loading official Freiburg WFS and OSM Overpass datasets...")
    wfs_data = {k: _fetch_wfs(k, u) for k, u in WFS_LAYERS.items()}
    osm_data = {k: _fetch_overpass(k, q) for k, q in OSM_QUERIES.items()}

    terrain = TerrainSampler()

    lines_transport, transport_counts = _build_transport_lines(
        osm_data["transport"], wfs_data["gleisachsen"]
    )
    areas, lines_water, green_polys, wood_polys, excluded_polys, lw_counts = _build_areas_and_water_lines(
        osm_data["landuse_water"],
        osm_data["outer_forest"],
        wfs_data["fliessgew_o12"],
        wfs_data["graeben"],
    )
    lines = lines_transport + lines_water

    trees, tree_counts = _build_trees(
        osm_data["trees_notables"],
        green_polys,
        wood_polys,
        excluded_polys,
        terrain,
        max_trees=32000,
    )
    notable_buildings = _build_notable_buildings(osm_data["notables_geom"])

    city = {
        "bounds": [OUTER_X0, OUTER_Z0, OUTER_X1, OUTER_Z1],
        "areas": areas,
        "lines": lines,
        "trees": trees,
        "notableBuildings": notable_buildings,
    }

    PUBLIC_DATA_DIR.mkdir(parents=True, exist_ok=True)
    out_path = PUBLIC_DATA_DIR / "city.json.gz"
    raw_json = json.dumps(city, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    gz_bytes = gzip.compress(raw_json, compresslevel=9)
    out_path.write_bytes(gz_bytes)

    stats = {
        "file": str(out_path),
        "raw_mb": len(raw_json) / (1024 * 1024),
        "gz_mb": len(gz_bytes) / (1024 * 1024),
        "areas_total": len(areas),
        "lines_total": len(lines),
        "trees_total": len(trees) // 4,
        "notable_buildings": len(notable_buildings),
        "transport_counts": transport_counts,
        "landuse_water_counts": lw_counts,
        "tree_counts": tree_counts,
    }
    print(
        f"[vectors] Wrote {out_path.name} ({stats['gz_mb']:.2f} MB gz / {stats['raw_mb']:.2f} MB raw) | "
        f"areas={stats['areas_total']} lines={stats['lines_total']} trees={stats['trees_total']} "
        f"notables={stats['notable_buildings']}"
    )
    print(f"  Transport lines: {transport_counts}")
    print(f"  Water/Areas:     {lw_counts}")
    print(f"  Trees:           {tree_counts}")
    return stats


if __name__ == "__main__":
    build_vectors()
