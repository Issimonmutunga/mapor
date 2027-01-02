import hashlib

from fastapi import APIRouter, HTTPException

from ..credits import MAP_DOWNLOAD_COST
from ..geography import get_catalogue
from ..mapposter import render
from ..models import MapExport
from ..security import CurrentUser, owned_project
from ..storage import get_storage
from ..storage.repository import InsufficientCredits

router = APIRouter(prefix="/api/projects", tags=["maps"])


def _poster(project_id: str, body: MapExport, user: dict, preview: bool) -> str:
    owned_project(project_id, user)
    cat = get_catalogue()
    unit = cat.units.get(body.constituency_id)
    if not cat.available or not unit or unit["level"] != "constituency" or not cat.ward_file(body.constituency_id):
        raise HTTPException(404, "Unknown constituency")
    storage = get_storage()
    assignments = {a["geographic_unit_id"]: a["class_id"] for a in storage.get_assignments(project_id)}
    return render(cat, body.constituency_id, storage.get_classes(project_id), assignments,
                  title=body.title, subtitle=body.subtitle, style=body.style, labels=body.labels, preview=preview)


@router.post("/{project_id}/map/preview")
def map_preview(project_id: str, body: MapExport, user: dict = CurrentUser):
    """Free: coarse geometry with a watermark."""
    return {"svg": _poster(project_id, body, user, preview=True)}


@router.post("/{project_id}/map/download")
def map_download(project_id: str, body: MapExport, user: dict = CurrentUser):
    """Paid: full-detail poster. Charges MAP_DOWNLOAD_COST once per export_id and map settings,
    so retries and re-downloads of the same map are free; a different map costs again."""
    svg = _poster(project_id, body, user, preview=False)  # validate and render before charging
    settings_key = f"{project_id}|{body.constituency_id}|{body.title}|{body.subtitle}|{body.style}|{body.labels}"
    reference = f"map:{body.export_id}:{hashlib.sha256(settings_key.encode()).hexdigest()[:12]}"
    storage = get_storage()
    try:
        _, charged = storage.spend_credits(user["user_id"], MAP_DOWNLOAD_COST, reference)
    except InsufficientCredits as e:
        raise HTTPException(402, {"message": "Not enough credits", "balance": e.balance, "needed": e.needed})
    return {"svg": svg, "charged": charged, "balance": storage.credit_balance(user["user_id"])}
