import csv
import io
import json
from collections import Counter

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response

from ..geography import get_catalogue
from ..models import AssignmentBatch, ClassIn, ClassPatch, ProjectIn, ProjectPatch
from ..security import CurrentUser, csv_safe, owned_class, owned_project
from ..storage import get_storage

router = APIRouter(prefix="/api", tags=["projects"])


# ---- projects ---------------------------------------------------------
@router.get("/projects")
def list_projects(user: dict = CurrentUser):
    return get_storage().list_projects(user["user_id"])


@router.post("/projects", status_code=201)
def create_project(body: ProjectIn, user: dict = CurrentUser):
    return get_storage().create_project(user["user_id"], body.project_name, body.description, body.geographic_level)


@router.get("/projects/{project_id}")
def get_project(project_id: str, user: dict = CurrentUser):
    return owned_project(project_id, user)


@router.patch("/projects/{project_id}")
def patch_project(project_id: str, body: ProjectPatch, user: dict = CurrentUser):
    owned_project(project_id, user)
    return get_storage().update_project(project_id, user["user_id"], body.model_dump(exclude_none=True))


@router.delete("/projects/{project_id}")
def delete_project(project_id: str, user: dict = CurrentUser):
    owned_project(project_id, user)
    get_storage().archive_project(project_id, user["user_id"])
    return {"ok": True, "archived": True}


# ---- classes ----------------------------------------------------------
@router.get("/projects/{project_id}/classes")
def list_classes(project_id: str, user: dict = CurrentUser):
    owned_project(project_id, user)
    return get_storage().get_classes(project_id)


@router.post("/projects/{project_id}/classes", status_code=201)
def create_class(project_id: str, body: ClassIn, user: dict = CurrentUser):
    owned_project(project_id, user)
    return get_storage().create_class(project_id, user["user_id"], body.class_name, body.colour_hex.lower(), body.description)


@router.patch("/classes/{class_id}")
def patch_class(class_id: str, body: ClassPatch, user: dict = CurrentUser):
    owned_class(class_id, user)
    return get_storage().update_class(class_id, user["user_id"], body.model_dump(exclude_none=True))


@router.delete("/classes/{class_id}")
def delete_class(class_id: str, user: dict = CurrentUser):
    owned_class(class_id, user)
    return {"ok": True, "unclassified_units": get_storage().delete_class(class_id, user["user_id"])}


# ---- assignments ------------------------------------------------------
@router.get("/projects/{project_id}/assignments")
def list_assignments(project_id: str, user: dict = CurrentUser):
    owned_project(project_id, user)
    return get_storage().get_assignments(project_id)


@router.post("/projects/{project_id}/assignments")
def apply_assignments(project_id: str, body: AssignmentBatch, user: dict = CurrentUser):
    owned_project(project_id, user)
    store, cat = get_storage(), get_catalogue()
    class_ids = {c["class_id"] for c in store.get_classes(project_id)}
    for op in body.operations:
        if op.class_id is not None and op.class_id not in class_ids:
            raise HTTPException(422, f"Class {op.class_id} does not belong to this project")
        bad = [u for u in op.unit_ids if not cat.is_ward(u)]
        if bad:
            raise HTTPException(422, f"Unknown geographic units: {bad[:5]}")
    return store.apply_assignment_operations(project_id, user["user_id"], [op.model_dump() for op in body.operations])


# ---- analytics (free) -------------------------------------------------
@router.get("/projects/{project_id}/analytics/basic")
def basic_analytics(project_id: str, user: dict = CurrentUser):
    owned_project(project_id, user)
    store = get_storage()
    classes = store.get_classes(project_id)
    counts = Counter(a["class_id"] for a in store.get_assignments(project_id))
    return {
        "classified_units": sum(counts.values()),
        "classes": [{"class_id": c["class_id"], "class_name": c["class_name"],
                     "colour_hex": c["colour_hex"], "units": counts.get(c["class_id"], 0)} for c in classes],
    }


# ---- export -----------------------------------------------------------
@router.get("/projects/{project_id}/export")
def export(project_id: str, format: str = Query("csv", pattern="^(csv|json|geojson)$"), user: dict = CurrentUser):
    project = owned_project(project_id, user)
    store, cat = get_storage(), get_catalogue()
    classes = {c["class_id"]: c for c in store.get_classes(project_id)}
    assignments = store.get_assignments(project_id)
    slug = "".join(ch if ch.isalnum() else "-" for ch in project["project_name"].lower()).strip("-") or "project"

    def rows():
        for a in assignments:
            unit = cat.units.get(a["geographic_unit_id"], {})
            cls = classes.get(a["class_id"], {})
            yield {
                "geographic_unit_id": a["geographic_unit_id"], "unit_name": unit.get("name", ""),
                "level": unit.get("level", ""), "parent_id": unit.get("parent_id", ""),
                "class_id": a["class_id"], "class_name": cls.get("class_name", ""),
                "colour_hex": cls.get("colour_hex", ""), "updated_at": a["updated_at"],
            }

    if format == "csv":
        buf = io.StringIO()
        fields = ["geographic_unit_id", "unit_name", "level", "parent_id", "class_id", "class_name", "colour_hex", "updated_at"]
        writer = csv.DictWriter(buf, fieldnames=fields)
        writer.writeheader()
        for r in rows():
            writer.writerow({k: csv_safe(str(v)) for k, v in r.items()})
        body, media, ext = buf.getvalue(), "text/csv", "csv"
    elif format == "json":
        body = json.dumps({"project": project, "classes": list(classes.values()), "assignments": assignments,
                           "sources": cat.sources}, indent=2)
        media, ext = "application/json", "json"
    else:
        by_unit = {r["geographic_unit_id"]: r for r in rows()}
        features = []
        for f in cat.ward_features(set(by_unit)):
            features.append({**f, "properties": {**f["properties"], **by_unit[f["properties"]["unit_id"]]}})
        body = json.dumps({"type": "FeatureCollection", "features": features,
                           "mapor": {"project": project["project_name"], "sources": cat.sources}})
        media, ext = "application/geo+json", "geojson"

    return Response(body, media_type=media,
                    headers={"Content-Disposition": f'attachment; filename="mapor-{slug}.{ext}"'})
