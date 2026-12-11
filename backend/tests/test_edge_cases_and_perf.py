from io import BytesIO
from pathlib import Path
import sys
import time

from fastapi.testclient import TestClient
from PIL import Image
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import settings
from app.database import Base, get_db
from app.main import app
from app.seed import seed_database


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "upload_dir", str(tmp_path / "uploads"))

    test_engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)
    Base.metadata.create_all(bind=test_engine)

    db = TestingSession()
    seed_database(db)
    db.close()

    def override_get_db():
        session = TestingSession()
        try:
            yield session
        finally:
            session.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as tc:
        yield tc
    app.dependency_overrides.clear()


def _login(tc: TestClient, employee_id: str, password: str = "Pass@123") -> dict:
    resp = tc.post("/api/auth/login", json={"employee_id": employee_id, "password": password})
    assert resp.status_code == 200, resp.text
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def test_auth_security_and_password_change(client: TestClient):
    # Unauthenticated access rejected
    assert client.get("/api/complaints").status_code == 401
    assert client.get("/api/auth/me").status_code == 401

    # Invalid password rejected
    bad = client.post("/api/auth/login", json={"employee_id": "EMP-1001", "password": "wrong"})
    assert bad.status_code == 401

    # Change password flow
    headers = _login(client, "EMP-1002", "Pass@123")
    wrong_cur = client.post(
        "/api/auth/change-password",
        json={"current_password": "wrong", "new_password": "NewPass@456"},
        headers=headers,
    )
    assert wrong_cur.status_code == 400

    ok_change = client.post(
        "/api/auth/change-password",
        json={"current_password": "Pass@123", "new_password": "NewPass@456"},
        headers=headers,
    )
    assert ok_change.status_code == 200

    # Old password fails, new password succeeds
    assert client.post("/api/auth/login", json={"employee_id": "EMP-1002", "password": "Pass@123"}).status_code == 401
    assert client.post("/api/auth/login", json={"employee_id": "EMP-1002", "password": "NewPass@456"}).status_code == 200


def test_registration_approval_and_admin_password_recovery(client: TestClient):
    options = client.get("/api/auth/options").json()
    assert options["demo"]["employee_id"] == "EMP-1001"
    account = {
        "employee_id": "EMP-TEST",
        "full_name": "New Employee",
        "email": "new.employee@example.com",
        "department_id": options["departments"][0]["id"],
        "password": "InitialPass123",
        "role": "admin",
    }
    login = {key: account[key] for key in ("employee_id", "password")}
    identity = {key: account[key] for key in ("employee_id", "email")}
    assert client.post("/api/auth/register", json=account).status_code == 201
    assert client.post("/api/auth/register", json=account).status_code == 409
    assert client.post("/api/auth/login", json=login).status_code == 403

    admin = _login(client, "ADM-0001")
    employees = client.get("/api/admin/employees", headers=admin).json()
    employee = next(row for row in employees if row["employee_id"] == account["employee_id"])
    assert employees[0]["id"] == employee["id"]
    requests = client.get("/api/admin/employee-requests", headers=admin)
    assert [item["id"] for item in requests.json()] == [employee["id"]]
    assert employee["role"] == "employee"
    path = f"/api/admin/employees/{employee['id']}"
    assert client.patch(path, headers=admin, json={"is_active": True}).status_code == 200
    assert client.get("/api/admin/employee-requests", headers=admin).json() == []
    employee_session = _login(client, account["employee_id"], account["password"])

    unknown = client.post("/api/auth/forgot-password", json={**identity, "email": "wrong@example.com"})
    matched = client.post("/api/auth/forgot-password", json=identity)
    repeated = client.post("/api/auth/forgot-password", json=identity)
    assert unknown.status_code == matched.status_code == repeated.status_code == 202
    assert unknown.json() == matched.json() == repeated.json()
    notifications = client.get("/api/notifications", headers=admin).json()["items"]
    assert sum(n["event_type"] == "password_reset_requested" for n in notifications) == 1
    assert any(n["event_type"] == "account_registration_requested" for n in notifications)

    replacement = {"password": "Replacement123"}
    assert client.post(f"{path}/reset-password", headers=employee_session, json=replacement).status_code == 403
    assert client.post(f"{path}/reset-password", headers=admin, json=replacement).status_code == 200
    assert client.get("/api/auth/me", headers=employee_session).status_code == 401
    assert client.post("/api/auth/login", json=login).status_code == 401
    assert client.post("/api/auth/login", json={**login, **replacement}).status_code == 200


def test_department_scoped_manager_and_internal_comments(client: TestClient):
    it_mgr = _login(client, "MGR-2002")
    emp = _login(client, "EMP-1001")

    # MGR-2002 manages IT department only: should see IT complaint ECM-2026-0002, not Facilities/Safety ECM-2026-0006
    mgr_list = client.get("/api/complaints", headers=it_mgr).json()
    codes = {c["complaint_code"] for c in mgr_list}
    assert "ECM-2026-0002" in codes
    assert "ECM-2026-0006" not in codes

    # Manager cannot verify Facilities complaint
    fac_mgr = _login(client, "MGR-2001")
    fac_list = client.get("/api/complaints", headers=fac_mgr).json()
    c6 = next(c for c in fac_list if c["complaint_code"] == "ECM-2026-0006")
    assert client.post(
        f"/api/complaints/{c6['id']}/verify",
        json={"action": "request_info", "comments": "More details please."},
        headers=it_mgr,
    ).status_code == 403

    # Internal comment on EMP-1001's complaint (ECM-2026-0002) hidden from employee
    c2 = next(c for c in mgr_list if c["complaint_code"] == "ECM-2026-0002")
    assert client.post(
        f"/api/complaints/{c2['id']}/comments", json={"body": "Manager update"}, headers=it_mgr
    ).status_code == 403
    admin = _login(client, "ADM-0001")
    c_post = client.post(
        f"/api/complaints/{c2['id']}/comments",
        json={"body": "Vendor warranty ticket #9981", "is_internal": True},
        headers=admin,
    )
    assert c_post.status_code == 201
    assert c_post.json()["is_internal"] is True

    emp_detail = client.get(f"/api/complaints/{c2['id']}", headers=emp).json()
    assert all(not cm["is_internal"] for cm in emp_detail["comments"])
    assert not any("9981" in cm["body"] for cm in emp_detail["comments"])

    mgr_detail = client.get(f"/api/complaints/{c2['id']}", headers=it_mgr).json()
    assert any("9981" in cm["body"] for cm in mgr_detail["comments"])


def test_invalid_transitions_and_oversized_photo_downscale(client: TestClient):
    emp = _login(client, "EMP-1001")
    mgr = _login(client, "MGR-2001")
    admin = _login(client, "ADM-0001")

    cats = client.get("/api/meta/categories", headers=emp).json()
    cat_id = cats[0]["id"]

    created = client.post(
        "/api/complaints",
        json={
            "category_id": cat_id,
            "contact_email": "reporter@example.com",
            "contact_phone": "+1-555-0101",
            "title": "Broken workstation chair pneumatic cylinder",
            "description": "Chair drops abruptly whenever seated.",
            "priority": "medium",
            "location_building": "HQ Tower A",
            "location_floor": "Floor 2",
            "location_room": "Bay 2B",
        },
        headers=emp,
    ).json()
    cid = created["id"]

    # Employee cannot confirm before resolved
    assert client.post(
        f"/api/complaints/{cid}/confirm",
        json={"confirmed": True},
        headers=emp,
    ).status_code == 400

    # start_review is idempotent
    r1 = client.post(f"/api/complaints/{cid}/verify", json={"action": "start_review"}, headers=admin)
    r2 = client.post(f"/api/complaints/{cid}/verify", json={"action": "start_review"}, headers=admin)
    assert r1.status_code == 200 and r2.status_code == 200
    assert len(r2.json()["status_history"]) == len(r1.json()["status_history"])

    # Admin can manually dispatch an unclaimed job without approval.
    techs = client.get("/api/meta/technicians", headers=admin).json()
    assert client.post(f"/api/complaints/{cid}/assign",
                       json={"technician_pk": techs[0]["id"]}, headers=mgr).status_code == 403
    assigned = client.post(
        f"/api/complaints/{cid}/assign",
        json={"technician_pk": techs[0]["id"]},
        headers=admin,
    )
    assert assigned.status_code == 200
    assert assigned.json()["status"] == "assigned"

    # Oversized 3000x2000 JPEG is downscaled cleanly to <= 1920px and served with cache header
    big_img = Image.new("RGB", (3000, 2000), color=(29, 78, 216))
    buf = BytesIO()
    big_img.save(buf, format="JPEG", quality=92)
    up = client.post(
        f"/api/complaints/{cid}/photos",
        files={"file": ("huge_phone.jpg", buf.getvalue(), "image/jpeg")},
        data={"photo_type": "before"},
        headers=emp,
    )
    assert up.status_code == 201
    img_res = client.get(up.json()["url"])
    assert img_res.status_code == 200
    assert "max-age=86400" in img_res.headers.get("cache-control", "")
    saved_img = Image.open(BytesIO(img_res.content))
    assert max(saved_img.size) <= 1920

    # Path traversal blocked on uploads
    assert client.get("/api/uploads/..%2Fecmms.db").status_code in (400, 404)

    # Employee cannot mark technician status
    assert client.post(
        f"/api/complaints/{cid}/technician-status",
        json={"status": "resolved", "resolution_notes": "Attempted bypass"},
        headers=emp,
    ).status_code == 403

    # Inactive user blocked from login
    admin = _login(client, "ADM-0001")
    emps = client.get("/api/admin/employees", headers=admin).json()
    emp1 = next(e for e in emps if e["employee_id"] == "EMP-1001")
    client.patch(f"/api/admin/employees/{emp1['id']}", json={"is_active": False}, headers=admin)
    assert client.post("/api/auth/login", json={"employee_id": "EMP-1001", "password": "Pass@123"}).status_code == 403

def test_pagination_and_query_latency(client: TestClient):
    emp = _login(client, "EMP-1001")
    head = _login(client, "HEAD-4001")
    cats = client.get("/api/meta/categories", headers=emp).json()
    cat_id = cats[0]["id"]

    for i in range(25):
        res = client.post(
            "/api/complaints",
            json={
                "category_id": cat_id,
                "contact_email": "reporter@example.com",
                "contact_phone": "+1-555-0101",
                "title": f"Load test issue #{i}",
                "description": "Automated batch latency verification complaint entry.",
                "priority": "low",
                "location_building": "HQ Tower A",
                "location_floor": "Floor 1",
                "location_room": "Lobby",
            },
            headers=emp,
        )
        assert res.status_code == 201

    page1 = client.get("/api/complaints?limit=10&offset=0", headers=head).json()
    page2 = client.get("/api/complaints?limit=10&offset=10", headers=head).json()
    assert len(page1) == 10
    assert len(page2) == 10
    assert {c["id"] for c in page1}.isdisjoint({c["id"] for c in page2})

    t0 = time.perf_counter()
    ov = client.get("/api/analytics/overview", headers=head)
    elapsed_ms = (time.perf_counter() - t0) * 1000
    assert ov.status_code == 200
    assert ov.json()["kpis"]["total_complaints"] == 33
    assert elapsed_ms < 1000.0
