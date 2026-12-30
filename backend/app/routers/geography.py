import json

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse

from ..geography import get_catalogue

router = APIRouter(prefix="/api/geography", tags=["geography"])
CACHE = {"Cache-Control": "public, max-age=86400"}


def _need_data():
    cat = get_catalogue()
    if not cat.available:
        raise HTTPException(503, "Geographic data is not installed. Run backend/scripts/fetch_geodata.py.")
    return cat


def _geojson(relative: str):
    path = _need_data().file(relative)
    if not path:
        raise HTTPException(404, "Not found")
    return FileResponse(path, media_type="application/geo+json", headers=CACHE)


@router.get("/counties")
def counties():
    return _geojson("counties.geojson")


@router.get("/constituencies")
def constituencies():
    return _geojson("constituencies.geojson")


@router.get("/wards")
def wards(constituency_id: str = Query(min_length=1, max_length=64)):
    path = _need_data().ward_file(constituency_id)
    if not path:
        raise HTTPException(404, "Unknown constituency")
    return FileResponse(path, media_type="application/geo+json", headers=CACHE)


@router.get("/units/{unit_id}")
def unit(unit_id: str):
    cat = _need_data()
    u = cat.units.get(unit_id)
    if not u:
        raise HTTPException(404, "Unknown unit")
    return {"unit_id": unit_id, **u}


@router.get("/sources")
def sources():
    return _need_data().sources


@router.get("/outline")
def outline():
    """National outline; public so the sign-in page can show the relief map."""
    return _geojson("kenya.geojson")


@router.get("/index")
def index():
    """Compact list of every place (no geometry) for client-side search."""
    cat = _need_data()
    return [
        {"id": uid, "name": u["name"], "level": u["level"], "parent_id": u.get("parent_id", ""),
         "code": u.get("code", ""), "iso_code": u.get("iso_code", "")}
        for uid, u in cat.units.items()
    ]
