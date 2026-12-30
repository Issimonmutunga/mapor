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
