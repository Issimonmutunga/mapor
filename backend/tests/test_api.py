"""API tests: ownership checks, idempotent saves, conflict detection, class deletion.

Uses a temporary JSON store and a tiny synthetic geographic catalogue (test fixture only).
"""

import json
import os
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))


@pytest.fixture()
def client(tmp_path, monkeypatch):
    geo = tmp_path / "geo"
    (geo / "wards").mkdir(parents=True)
    units = {f"w{i}": {"name": f"Ward {i}", "level": "ward", "parent_id": "k1"} for i in range(3)}
    units["k1"] = {"name": "K", "level": "constituency", "parent_id": ""}
    (geo / "catalogue.json").write_text(json.dumps({"units": units, "sources": []}))
    monkeypatch.setenv("MAPOR_JSON_PATH", str(tmp_path / "store.json"))
    monkeypatch.setenv("MAPOR_GEO_DIR", str(geo))
    for mod in [m for m in sys.modules if m.startswith("app")]:
        del sys.modules[mod]
    from fastapi.testclient import TestClient
    from app.main import app
    return TestClient(app)


H = {"X-Mapor": "1"}


def login(client, email):
    from fastapi.testclient import TestClient
    c = TestClient(client.app)
    assert c.post("/api/auth/dev-login", json={"email": email}, headers=H).status_code == 200
    return c


def test_requires_auth_and_csrf_header(client):
    assert client.get("/api/projects").status_code == 401
    assert client.post("/api/auth/dev-login", json={"email": "a@x.io"}).status_code == 403


def test_cross_user_isolation(client):
    alice, bob = login(client, "alice@x.io"), login(client, "bob@x.io")
    pid = alice.post("/api/projects", json={"project_name": "A"}, headers=H).json()["project_id"]
    cid = alice.post(f"/api/projects/{pid}/classes", json={"class_name": "High", "colour_hex": "#aabbcc"}, headers=H).json()["class_id"]
    assert bob.get(f"/api/projects/{pid}").status_code == 404
    assert bob.get(f"/api/projects/{pid}/assignments").status_code == 404
    assert bob.patch(f"/api/classes/{cid}", json={"class_name": "x"}, headers=H).status_code == 404
    assert bob.delete(f"/api/classes/{cid}", headers=H).status_code == 404
    op = {"operations": [{"operation_id": "op_bob_00001", "unit_ids": ["w0"], "class_id": cid}]}
    assert bob.post(f"/api/projects/{pid}/assignments", json=op, headers=H).status_code == 404
    # Bob cannot use Alice's class in his own project either
    bpid = bob.post("/api/projects", json={"project_name": "B"}, headers=H).json()["project_id"]
    assert bob.post(f"/api/projects/{bpid}/assignments", json=op, headers=H).status_code == 422
    assert bob.get("/api/projects").json()[0]["project_id"] == bpid


def test_idempotent_save_conflict_and_class_delete(client):
    a = login(client, "alice@x.io")
    pid = a.post("/api/projects", json={"project_name": "A"}, headers=H).json()["project_id"]
    cid = a.post(f"/api/projects/{pid}/classes", json={"class_name": "=HYPERLINK(1)", "colour_hex": "#aabbcc"}, headers=H).json()["class_id"]
    op = {"operations": [{"operation_id": "op_000000001", "unit_ids": ["w0", "w1"], "class_id": cid}]}
    r1 = a.post(f"/api/projects/{pid}/assignments", json=op, headers=H).json()
    r2 = a.post(f"/api/projects/{pid}/assignments", json=op, headers=H).json()
    assert r1["results"][0]["status"] == "applied"
    assert r2["results"][0]["status"] == "duplicate"
    assert len(a.get(f"/api/projects/{pid}/assignments").json()) == 2

    stale = {"operations": [{"operation_id": "op_000000002", "unit_ids": ["w0"], "class_id": None,
                             "expected": {"w0": "2000-01-01T00:00:00+00:00"}}]}
    assert a.post(f"/api/projects/{pid}/assignments", json=stale, headers=H).json()["results"][0]["status"] == "conflict"

    bad = {"operations": [{"operation_id": "op_000000003", "unit_ids": ["nope"], "class_id": cid}]}
    assert a.post(f"/api/projects/{pid}/assignments", json=bad, headers=H).status_code == 422

    csv_text = a.get(f"/api/projects/{pid}/export?format=csv").text
    assert "'=HYPERLINK(1)" in csv_text  # formula neutralised in export

    assert a.delete(f"/api/classes/{cid}", headers=H).json()["unclassified_units"] == 2
    assert a.get(f"/api/projects/{pid}/assignments").json() == []


def _square(uid, name, x, y, level="ward", parent="k1"):
    ring = [[x, y], [x + 0.1, y], [x + 0.1, y + 0.1], [x, y + 0.1], [x, y]]
    return {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring]},
            "properties": {"unit_id": uid, "name": name, "level": level, "parent_id": parent,
                           "code": name[:3].upper(), "lx": x + 0.05, "ly": y + 0.05}}


def _poster_geo():
    geo = Path(os.environ["MAPOR_GEO_DIR"])
    wards = [_square(f"w{i}", f"Ward {i}", 36.8 + i * 0.1, -1.3) for i in range(3)]
    (geo / "wards" / "k1.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": wards}))
    consts = [_square("k1", "K", 36.8, -1.3, "constituency", ""), _square("k2", "Next Door", 37.1, -1.3, "constituency", "")]
    (geo / "constituencies.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": consts}))


def test_credits_topup_is_idempotent_and_map_download_charges_once(client):
    _poster_geo()
    a = login(client, "a@x.org")
    pid = a.post("/api/projects", json={"project_name": "P"}, headers=H).json()["project_id"]
    body = {"constituency_id": "k1", "export_id": "exp_12345678", "title": "<b>T</b>"}

    # Preview is free, watermarked, and escapes user text.
    svg = a.post(f"/api/projects/{pid}/map/preview", json=body, headers=H).json()["svg"]
    assert "PREVIEW" in svg and "<b>" not in svg

    # No credits: refused. A repeated top-up reference adds credits once.
    assert a.post(f"/api/projects/{pid}/map/download", json=body, headers=H).status_code == 402
    for _ in range(2):
        r = a.post("/api/credits/test-topup", json={"pack_id": "starter", "reference": "ref_00000001"}, headers=H)
    assert r.json()["balance"] == 3

    # Same map twice: charged once. Changed settings: charged again.
    first = a.post(f"/api/projects/{pid}/map/download", json=body, headers=H).json()
    again = a.post(f"/api/projects/{pid}/map/download", json=body, headers=H).json()
    other = a.post(f"/api/projects/{pid}/map/download", json={**body, "style": "dark"}, headers=H).json()
    assert (first["charged"], again["charged"], other["charged"]) == (True, False, True)
    assert other["balance"] == 1 and "PREVIEW" not in first["svg"]


def test_map_download_needs_project_owner(client):
    _poster_geo()
    a, b = login(client, "a@x.org"), login(client, "b@x.org")
    pid = a.post("/api/projects", json={"project_name": "P"}, headers=H).json()["project_id"]
    b.post("/api/credits/test-topup", json={"pack_id": "starter", "reference": "ref_00000002"}, headers=H)
    body = {"constituency_id": "k1", "export_id": "exp_12345678"}
    assert b.post(f"/api/projects/{pid}/map/download", json=body, headers=H).status_code in (403, 404)
    assert b.get("/api/credits").json()["balance"] == 3
