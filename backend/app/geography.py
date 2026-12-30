"""Read-only geographic catalogue, built by scripts/fetch_geodata.py.

Boundaries live in static GeoJSON files, never in the spreadsheet. Assignments
store only the stable geographic unit IDs listed in catalogue.json.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

from .config import settings


class GeoCatalogue:
    def __init__(self, geo_dir: Path):
        self.dir = Path(geo_dir)
        path = self.dir / "catalogue.json"
        self.available = path.exists()
        data = json.loads(path.read_text(encoding="utf-8")) if self.available else {"units": {}, "sources": []}
        self.units: dict[str, dict] = data["units"]
        self.sources: list[dict] = data.get("sources", [])

    def file(self, relative: str) -> Path | None:
        path = (self.dir / relative).resolve()
        if self.dir.resolve() not in path.parents or not path.exists():
            return None
        return path

    def ward_file(self, constituency_id: str) -> Path | None:
        if not constituency_id.replace("-", "").replace("_", "").isalnum():
            return None
        return self.file(f"wards/{constituency_id}.geojson")

    def is_ward(self, unit_id: str) -> bool:
        unit = self.units.get(unit_id)
        return bool(unit and unit["level"] == "ward")

    def ward_features(self, unit_ids: set[str]) -> list[dict]:
        by_parent: dict[str, set[str]] = {}
        for uid in unit_ids:
            unit = self.units.get(uid)
            if unit:
                by_parent.setdefault(unit.get("parent_id") or "", set()).add(uid)
        features = []
        for parent, ids in by_parent.items():
            path = self.ward_file(parent)
            if not path:
                continue
            for f in json.loads(path.read_text(encoding="utf-8"))["features"]:
                if f["properties"]["unit_id"] in ids:
                    features.append(f)
        return features


@lru_cache
def get_catalogue() -> GeoCatalogue:
    return GeoCatalogue(settings.geo_dir)
