"""Build Mapor's Kenya geographic catalogue.

Default source: geoBoundaries (gbOpen) KEN ADM1/ADM2/ADM3 simplified boundaries.
You can replace any level with a local, more authoritative file (e.g. IEBC wards):

    python scripts/fetch_geodata.py
    python scripts/fetch_geodata.py --wards-file path/to/wards.geojson --name-field WARD_NAME

Output (backend/data/geo/):
    counties.geojson, constituencies.geojson, wards/<constituency_id>.geojson,
    catalogue.json (unit_id -> name, level, parent_id, source...), PROVENANCE.md

Parent links are derived from the largest area overlap (validation_status="derived_spatial"),
or the nearest parent where nothing overlaps ("derived_nearest"), until checked officially.
Missing boundaries are never invented: units that do not fall in a parent are reported.

Requires: pip install -r requirements-dev.txt   (shapely, requests)
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import defaultdict
from datetime import date
from pathlib import Path

import requests
from shapely.geometry import mapping, shape
from shapely.ops import unary_union
from shapely.strtree import STRtree

OUT = Path(__file__).resolve().parent.parent / "data" / "geo"
API = "https://www.geoboundaries.org/api/current/gbOpen/KEN/{level}/"
LEVELS = {"county": "ADM1", "constituency": "ADM2", "ward": "ADM3"}
PREFIX = {"county": "ke-c", "constituency": "ke-k", "ward": "ke-w"}


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-") or "unnamed"


ROMAN = {"i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"}


def title(text: str) -> str:
    def word(w: str) -> str:
        if w.lower() in ROMAN:
            return w.upper()
        return w.capitalize() if w.isupper() or w.islower() else w
    return " ".join(word(w) for w in text.split())


def fetch_geoboundaries(level: str) -> tuple[dict, dict]:
    meta = requests.get(API.format(level=level), timeout=60).json()
    url = meta.get("simplifiedGeometryGeoJSON") or meta["gjDownloadURL"]
    print(f"  {level}: {url}")
    data = requests.get(url, timeout=300).json()
    source = {
        "name": f"geoBoundaries gbOpen KEN {level}",
        "url": url,
        "license": meta.get("boundaryLicense", ""),
        "original_source": meta.get("boundarySource", ""),
        "year_represented": meta.get("boundaryYearRepresented", ""),
        "source_date": meta.get("sourceDataUpdateDate", "") or meta.get("buildDate", ""),
    }
    return data, source


def load_local(path: str) -> tuple[dict, dict]:
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    return data, {"name": Path(path).name, "url": str(path), "license": "CHECK BEFORE COMMERCIAL USE",
                  "source_date": ""}


def write_outline(out: Path) -> None:
    """Kenya's national outline (union of counties), used to mask the landing-page relief map."""
    counties = json.loads((out / "counties.geojson").read_text(encoding="utf-8"))["features"]
    union = unary_union([shape(f["geometry"]).buffer(0) for f in counties]).buffer(0.002).buffer(-0.002)
    union = union.simplify(0.005, preserve_topology=True)
    fc = {"type": "FeatureCollection", "features": [
        {"type": "Feature", "geometry": mapping(union), "properties": {"unit_id": "ke", "name": "Kenya", "level": "country"}}]}
    (out / "kenya.geojson").write_text(json.dumps(fc), encoding="utf-8")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--counties-file")
    ap.add_argument("--constituencies-file")
    ap.add_argument("--wards-file")
    ap.add_argument("--name-field", default="shapeName", help="name property for local files")
    args = ap.parse_args()

    local = {"county": args.counties_file, "constituency": args.constituencies_file, "ward": args.wards_file}
    raw, sources = {}, []
    print("Loading boundaries")
    for lvl, adm in LEVELS.items():
        raw[lvl], src = load_local(local[lvl]) if local[lvl] else fetch_geoboundaries(adm)
        src["level"] = lvl
        sources.append(src)

    units: dict[str, dict] = {}
    feats: dict[str, list[dict]] = {}
    parents_geom: list = []
    parents_ids: list[str] = []
    problems: list[str] = []

    for lvl in ("county", "constituency", "ward"):
        src = next(s for s in sources if s["level"] == lvl)
        tree = STRtree(parents_geom) if parents_geom else None
        out, geoms, ids, used = [], [], [], set()
        for f in raw[lvl]["features"]:
            props = f.get("properties") or {}
            name = title(str(props.get("shapeName") or props.get(args.name_field) or "").strip())
            if not name or not f.get("geometry"):
                problems.append(f"{lvl}: feature without name/geometry skipped")
                continue
            geom = shape(f["geometry"])
            if not geom.is_valid:
                geom = geom.buffer(0)
            parent_id, status = "", "source"
            if tree is not None:
                # Parent = the polygon covering most of this unit's area. Sources differ
                # (e.g. IEBC constituencies vs. a separate ward dataset), so edges rarely match.
                overlaps = sorted(
                    ((geom.intersection(parents_geom[i]).area / geom.area, i) for i in tree.query(geom)),
                    reverse=True,
                )
                if overlaps and overlaps[0][0] > 0:
                    share, i = overlaps[0]
                    parent_id, status = parents_ids[i], "derived_spatial"
                    if share < 0.6:
                        problems.append(f"{lvl} '{name}': only {share:.0%} inside parent {parent_id}")
                else:
                    # e.g. coastal wards outside simplified coastlines: take the nearest parent
                    i = int(tree.query_nearest(geom)[0])
                    parent_id, status = parents_ids[i], "derived_nearest"
                    problems.append(f"{lvl} '{name}': no overlap with any parent; assigned nearest {parent_id}")
            base = f"{PREFIX[lvl]}-{(parent_id.split('-', 2)[-1] + '-') if parent_id else ''}{slug(name)}"
            uid, n = base, 2
            if uid in used:
                problems.append(f"{lvl} '{name}': name repeated within {parent_id or 'Kenya'}; kept as separate unit")
            while uid in used:
                uid, n = f"{base}-{n}", n + 1
            used.add(uid)
            units[uid] = {
                "name": name, "level": lvl, "parent_id": parent_id,
                "source": src["name"], "source_date": src.get("source_date", ""),
                "source_feature_id": str(props.get("shapeID", "")),
                "validation_status": status,
            }
            out.append({"type": "Feature", "geometry": mapping(geom),
                        "properties": {"unit_id": uid, "name": name, "level": lvl, "parent_id": parent_id}})
            geoms.append(geom)
            ids.append(uid)
        feats[lvl] = out
        parents_geom, parents_ids = geoms, ids
        print(f"  {lvl}: {len(out)} units")

    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "wards").mkdir(exist_ok=True)
    for old in (OUT / "wards").glob("*.geojson"):
        old.unlink()
    fc = lambda fs: {"type": "FeatureCollection", "features": fs}
    (OUT / "counties.geojson").write_text(json.dumps(fc(feats["county"])), encoding="utf-8")
    (OUT / "constituencies.geojson").write_text(json.dumps(fc(feats["constituency"])), encoding="utf-8")
    by_parent = defaultdict(list)
    for f in feats["ward"]:
        by_parent[f["properties"]["parent_id"]].append(f)
    for parent, fs in by_parent.items():
        (OUT / "wards" / f"{parent}.geojson").write_text(json.dumps(fc(fs)), encoding="utf-8")
    write_outline(OUT)
    (OUT / "catalogue.json").write_text(json.dumps({"units": units, "sources": sources}, indent=1), encoding="utf-8")

    lines = [f"# Geographic data provenance\n\nBuilt {date.today().isoformat()} by scripts/fetch_geodata.py\n"]
    for s in sources:
        lines.append(f"- **{s['level']}**: {s['name']} — license: {s.get('license') or 'unknown'}; "
                     f"original source: {s.get('original_source', '')}; date: {s.get('source_date', '')}; {s['url']}")
    lines.append("\nParent links are derived from largest area overlap (validation_status=derived_spatial) or, "
                 "where there is no overlap, the nearest parent (derived_nearest). Verify against official lists.")
    lines.append("Check licensing and boundary accuracy before commercial use.\n")
    if problems:
        lines.append("## Problems\n")
        lines += [f"- {p}" for p in problems]
    (OUT / "PROVENANCE.md").write_text("\n".join(lines), encoding="utf-8")
    print(f"Wrote {OUT} ({len(problems)} problems, see PROVENANCE.md)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
