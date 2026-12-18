from datetime import timedelta
from io import BytesIO
from pathlib import Path
import sys

from fastapi.testclient import TestClient
from openpyxl import load_workbook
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
from app.models import Complaint, Department, Employee, utcnow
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
        yield tc, TestingSession
    app.dependency_overrides.clear()


def _login(tc: TestClient, employee_id: str, password: str = "Pass@123") -> dict:
    resp = tc.post("/api/auth/login", json={"employee_id": employee_id, "password": password})
    assert resp.status_code == 200, resp.text
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def _make_png_bytes(color=(37, 99, 235)) -> bytes:
    buf = BytesIO()
    Image.new("RGB", (120, 90), color=color).save(buf, format="PNG")
    return buf.getvalue()


def test_rbac_and_employee_isolation(client):
    tc, _ = client
    emp1 = _login(tc, "EMP-1001")
    emp2 = _login(tc, "EMP-1002")
    tech1 = _login(tc, "TECH-3001")

    # EMP-1001 cannot list EMP-1002's complaints
    r1 = tc.get("/api/complaints", headers=emp1)
    assert r1.status_code == 200
    emp1_codes = {c["complaint_code"] for c in r1.json()}
    assert "ECM-2026-0001" in emp1_codes
    assert "ECM-2026-0006" not in emp1_codes  # owned by EMP-1002

    # EMP-1002 cannot directly fetch EMP-1001's complaint detail
    c1 = next(c for c in r1.json() if c["complaint_code"] == "ECM-2026-0001")
    forbidden = tc.get(f"/api/complaints/{c1['id']}", headers=emp2)
    assert forbidden.status_code == 403

    # Employees cannot perform manager actions or update another employee's complaint.
    r_verify = tc.post(
        f"/api/complaints/{c1['id']}/verify",
        json={"action": "request_info", "comments": "More details please."},
        headers=emp1,
    )
    assert r_verify.status_code == 403

    assert tc.post(
        f"/api/complaints/{c1['id']}/comments",
        json={"body": "This update should be rejected."},
        headers=emp2,
    ).status_code == 403

    # Technicians see their own work and the available jobs in their department.
    r_tech = tc.get("/api/complaints", headers=tech1)
    assert r_tech.status_code == 200
    item_department_id = tc.get("/api/auth/me", headers=tech1).json()["department_id"]
    assert all(
        (item["assigned_technician"] and item["assigned_technician"]["employee_id"] == "TECH-3001")
        or (not item["assigned_technician"] and item["status"] in {"approved", "reopened"}
            and item["target_department"]["id"] == item_department_id)
        for item in r_tech.json()
    )


def test_legacy_non_it_manager_cannot_sign_in_or_reuse_a_session(client):
    tc, session_factory = client
    previous_session = _login(tc, "MGR-2002")
    with session_factory() as db:
        manager = db.query(Employee).filter_by(employee_id="MGR-2002").one()
        facilities = db.query(Department).filter_by(code="FAC").one()
        manager.department_id = facilities.id
        db.commit()

    login = tc.post("/api/auth/login", json={"employee_id": "MGR-2002", "password": "Pass@123"})
    assert login.status_code == 403
    assert tc.get("/api/auth/me", headers=previous_session).status_code == 403
    assert tc.get("/api/analytics/overview", headers=previous_session).status_code == 403


def test_new_it_categories_route_to_manager(client):
    tc, _ = client
    reporter = _login(tc, "EMP-1001")
    manager = _login(tc, "MGR-2002")
    technician = _login(tc, "TECH-3002")
    categories = tc.get("/api/meta/categories?for_complaints=true", headers=reporter).json()
    by_name = {category["name"]: category for category in categories}
    examples = {
        "SAP (ERP System)": "SAP GUI application shows an ERP transaction error",
        "Server": "Virtual machine server outage",
        "Software": "Software installation fails",
        "Cisco IP Phone": "Cisco IP phone has no dial tone",
        "Other IT Issue": "Unusual behavior during scheduled maintenance",
    }

    for name, title in examples.items():
        category = by_name[name]
        assert category["description"]
        assert category["default_department"]["code"] == "IT"
        assert category["default_team_name"] == "IT Support"
        suggestion = tc.post("/api/complaints/suggest-triage", json={"title": title}, headers=reporter)
        assert suggestion.status_code == 200
        expected = None if name == "Other IT Issue" else category["id"]
        assert suggestion.json()["suggested_category_id"] == expected

        created = tc.post("/api/complaints", json={
            "category_id": category["id"],
            "title": title,
            "contact_email": "reporter@example.com",
            "contact_phone": "+91 98765 43210",
            "location_building": "Head Office",
            "location_floor": "1",
            "location_room": "101",
        }, headers=reporter)
        assert created.status_code == 201, created.text
        complaint = created.json()
        assert complaint["status"] == "submitted"
        assert complaint["target_department"]["code"] == "IT"
        url = f"/api/complaints/{complaint['id']}"
        assert tc.get(url, headers=manager).status_code == 200
        assert tc.post(f"{url}/claim", headers=technician).status_code == 409


def test_full_end_to_end_complaint_workflow(client):
    tc, _ = client
    emp = _login(tc, "EMP-1001")
    mgr = _login(tc, "MGR-2002")
    admin = _login(tc, "ADM-0001")
    tech = _login(tc, "TECH-3002")
    other_department = _login(tc, "TECH-3001")
    other_reporter = _login(tc, "EMP-1002")

    # 1. IT categories and compatibility with an existing IT QR label.
    categories = tc.get("/api/meta/categories?for_complaints=true", headers=emp).json()
    assert [category["name"] for category in categories] == [
        "Laptop/Desktop", "Laser Printer", "Network", "Barcode Printer",
        "SAP (ERP System)", "Server", "Software", "Cisco IP Phone", "Other IT Issue",
    ]
    laser_printer = categories[1]
    qr_res = tc.get("/api/meta/assets/lookup?code=ECMM-ASSET:AST-PRN-03", headers=emp)
    assert qr_res.status_code == 200
    asset = qr_res.json()
    assert asset["asset_code"] == "AST-PRN-03"
    employees = tc.get("/api/admin/employees", headers=admin).json()
    teammate_id = next(item["id"] for item in employees if item["employee_id"] == "TECH-3003")
    move = tc.patch(
        f"/api/admin/employees/{teammate_id}", json={"department_id": laser_printer["default_department_id"]}, headers=admin
    )
    assert move.status_code == 200
    teammate = _login(tc, "TECH-3003")

    triage = tc.post(
        "/api/complaints/suggest-triage",
        json={"title": "Exposed sparking wire on electrical panel", "description": "Smoke near socket"},
        headers=emp,
    )
    assert triage.status_code == 200
    assert triage.json()["safety_alert"] is True
    assert triage.json()["suggested_priority"] == "critical"
    barcode = tc.post("/api/complaints/suggest-triage", json={"title": "Barcode printer jam"}, headers=emp)
    assert barcode.json()["suggested_category_name"] == "Barcode Printer"

    # 2. Submit complaint
    submission = {
        "category_id": laser_printer["id"],
        "contact_email": "reporter@example.com",
        "contact_phone": "+91 98765 43210",
        "title": "Laser printer jams in the print room",
        "priority": "high",
        "location_building": asset["building"],
        "location_floor": asset["floor"],
        "location_room": asset["room"],
        "location_workstation": "WS-310",
        "asset_id": asset["id"],
    }
    for field in ("contact_email", "contact_phone"):
        missing_contact = submission.copy()
        del missing_contact[field]
        for payload in (missing_contact, {**submission, field: " "}):
            invalid = tc.post("/api/complaints", json=payload, headers=emp)
            assert invalid.status_code == 422
            assert any(error["loc"] == ["body", field] for error in invalid.json()["detail"])
    legacy_category = tc.post("/api/complaints", json={**submission, "category_id": asset["category_id"]}, headers=emp)
    assert legacy_category.status_code == 422
    create_res = tc.post("/api/complaints", json=submission, headers=emp)
    assert create_res.status_code == 201, create_res.text
    comp = create_res.json()
    cid = comp["id"]
    assert comp["status"] == "submitted"
    assert comp["description"] == ""
    assert comp["complaint_code"].startswith("ECM-")
    for recipient in (tech, teammate):
        assert cid not in {item["id"] for item in tc.get("/api/complaints", headers=recipient).json()}
        notifications = tc.get("/api/notifications", headers=recipient).json()["items"]
        assert all(item["complaint_id"] != cid for item in notifications)
    assert tc.post(f"/api/complaints/{cid}/claim", headers=tech).status_code == 409
    assert tc.get(f"/api/complaints/{cid}", headers=other_department).status_code == 403
    assert tc.post(f"/api/complaints/{cid}/claim", headers=other_department).status_code == 403

    # 3. Upload valid PNG evidence + reject invalid text payload
    bad_upload = tc.post(
        f"/api/complaints/{cid}/photos",
        files={"file": ("malware.png", b"not-a-real-image", "image/png")},
        data={"photo_type": "before"},
        headers=emp,
    )
    assert bad_upload.status_code == 400

    good_upload = tc.post(
        f"/api/complaints/{cid}/photos",
        files={"file": ("drip.png", _make_png_bytes(), "image/png")},
        data={"photo_type": "before", "caption": "Ceiling tile wet spot"},
        headers=emp,
    )
    assert good_upload.status_code == 201
    photo_url = good_upload.json()["url"]
    assert tc.get(photo_url).status_code == 401
    assert tc.get(photo_url, headers=other_reporter).status_code == 403
    assert tc.get(photo_url, headers=other_department).status_code == 403
    assert tc.get(photo_url, headers=tech).status_code == 403
    assert tc.get(photo_url, headers=mgr).status_code == 200
    authorized_photo = tc.get(photo_url, headers=emp)
    assert authorized_photo.status_code == 200
    assert authorized_photo.headers["cache-control"] == "private, no-store"

    # 4. Manager review gates dispatch.
    assert tc.get(f"/api/complaints/{cid}", headers=mgr).status_code == 200
    verify_payload = {"action": "request_info", "comments": "What paper size jams?"}
    req_info = tc.post(
        f"/api/complaints/{cid}/verify",
        json=verify_payload,
        headers=mgr,
    )
    assert req_info.status_code == 200
    assert req_info.json()["status"] == "more_info_required"

    resp_info = tc.post(
        f"/api/complaints/{cid}/respond-info",
        json={"message": "A4 sheets jam in the first tray."},
        headers=emp,
    )
    assert resp_info.status_code == 200
    assert resp_info.json()["status"] == "under_verification"

    # Reject without reason must fail
    bad_reject = tc.post(
        f"/api/complaints/{cid}/verify",
        json={"action": "reject", "rejection_reason": "no"},
        headers=admin,
    )
    assert bad_reject.status_code == 400

    assert tc.post(f"/api/complaints/{cid}/verify", json={"action": "approve"}, headers=admin).status_code == 403
    approve = tc.post(
        f"/api/complaints/{cid}/verify",
        json={"action": "approve", "comments": "Approved for IT support."},
        headers=mgr,
    )
    assert approve.status_code == 200, approve.text
    assert approve.json()["status"] == "approved"
    assert tc.get(photo_url, headers=tech).status_code == 200
    for recipient in (tech, teammate):
        assert cid in {item["id"] for item in tc.get("/api/complaints", headers=recipient).json()}
        notifications = tc.get("/api/notifications", headers=recipient).json()["items"]
        assert any(item["complaint_id"] == cid and item["event_type"] == "new_complaint" for item in notifications)

    # 5. A single technician claims the approved job.
    accepted = tc.post(f"/api/complaints/{cid}/claim", headers=tech)
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["status"] == "accepted"
    assert accepted.json()["assigned_technician"]["employee_id"] == "TECH-3002"
    assert tc.get(photo_url, headers=tech).status_code == 200
    assert tc.get(photo_url, headers=teammate).status_code == 403
    assert tc.post(f"/api/complaints/{cid}/claim", headers=teammate).status_code == 409
    assert tc.get(f"/api/complaints/{cid}", headers=teammate).status_code == 403
    retry = tc.post(f"/api/complaints/{cid}/claim", headers=tech)
    assert len(retry.json()["assignments"]) == 1

    outcome = f"/api/complaints/{cid}/technician-status"
    assert tc.post(outcome, json={"status": "not_resolved", "comments": "Blocked"}, headers=mgr).status_code == 403
    assert tc.post(outcome, json={"status": "not_resolved", "comments": " "}, headers=tech).status_code == 400
    unfinished_dispute = tc.post(f"/api/complaints/{cid}/confirm", json={"confirmed": False, "comments": "Still broken."}, headers=emp)
    assert unfinished_dispute.status_code == 400

    assert tc.post(
        f"/api/complaints/{cid}/technician-status",
        json={"status": "in_progress", "comments": "Opened the printer and inspected the tray."},
        headers=tech,
    ).json()["status"] == "in_progress"

    parts_res = tc.post(
        f"/api/complaints/{cid}/technician-status",
        json={
            "status": "waiting_for_parts",
            "parts_required": "Paper feed roller",
            "comments": "Ordered the roller.",
        },
        headers=tech,
    )
    assert parts_res.status_code == 200
    assert parts_res.json()["status"] == "waiting_for_parts"

    after_photo = tc.post(
        f"/api/complaints/{cid}/photos",
        files={"file": ("fixed.png", _make_png_bytes((13, 148, 136)), "image/png")},
        data={"photo_type": "after", "caption": "New roller installed"},
        headers=tech,
    )
    assert after_photo.status_code == 201

    resolved = tc.post(
        f"/api/complaints/{cid}/technician-status",
        json={
            "status": "resolved",
            "resolution_notes": "Replaced the roller and tested the printer.",
        },
        headers=tech,
    )
    assert resolved.status_code == 200
    assert resolved.json()["status"] == "resolved"

    report_scope = {"category_id": laser_printer["id"]}
    analytics = tc.get("/api/analytics/overview", params=report_scope, headers=admin).json()
    assert analytics["kpis"]["total_complaints"] == 1
    assert analytics["kpis"]["open_complaints"] == 0
    assert analytics["kpis"]["resolved_complaints"] == 1
    assert analytics["kpis"]["awaiting_confirmation"] == 0
    assert analytics["by_category"][0]["open"] == 0
    assert analytics["by_department"][0]["open"] == 0
    assert analytics["repeat_hotspots"][0]["open_count"] == 0

    # 7. Resolution is immediate and only the reporter can dispute it.
    assert tc.post(f"/api/complaints/{cid}/confirm", json={"confirmed": True}, headers=emp).status_code == 400
    for recipient in (other_reporter, mgr, admin, tech):
        assert tc.post(f"/api/complaints/{cid}/confirm",
                       json={"confirmed": False, "comments": "Still jams."}, headers=recipient).status_code == 403
    reopen = tc.post(
        f"/api/complaints/{cid}/confirm",
        json={"confirmed": False, "comments": "The printer still jams on duplex jobs."},
        headers=emp,
    )
    assert reopen.status_code == 200
    assert reopen.json()["status"] == "reopened"
    assert reopen.json()["reopened_count"] == 1
    assert reopen.json()["assigned_technician"]["employee_id"] == "TECH-3002"
    reopened_analytics = tc.get("/api/analytics/overview", params=report_scope, headers=admin).json()
    assert reopened_analytics["kpis"]["open_complaints"] == 1
    assert reopened_analytics["kpis"]["resolved_complaints"] == 0

    tc.post(
        f"/api/complaints/{cid}/technician-status",
        json={"status": "in_progress", "comments": "Inspecting the duplex path."},
        headers=tech,
    )
    resolved_again = tc.post(
        f"/api/complaints/{cid}/technician-status",
        json={"status": "resolved", "resolution_notes": "Cleared the duplex path and verified ten pages."},
        headers=tech,
    )

    assert resolved_again.status_code == 200
    data = resolved_again.json()
    assert data["status"] == "resolved"
    assert len(data["status_history"]) >= 10

    technician_detail = tc.get(f"/api/complaints/{cid}", headers=tech)
    assert technician_detail.status_code == 200
    for field in ("contact_email", "contact_phone"):
        assert technician_detail.json()[field] == submission[field]

    exported = tc.get("/api/analytics/export?format=xlsx", headers=mgr)
    assert exported.status_code == 200
    workbook = load_workbook(BytesIO(exported.content), read_only=True)
    try:
        rows = workbook.active.values
        headers = next(rows)
        row = next(row for row in rows if row[0] == comp["complaint_code"])
        report = dict(zip(headers, row))
        assert report["Reporter Email"] == submission["contact_email"]
        assert report["Reporter Phone"] == submission["contact_phone"]
        assert report["Accepted At (UTC)"]
        assert report["Resolved At (UTC)"]
    finally:
        workbook.close()


def test_qr_registration_requests_and_permissions(client):
    tc, _ = client
    employee = _login(tc, "EMP-1001")
    manager = _login(tc, "MGR-2002")
    technician = _login(tc, "TECH-3001")
    admin = _login(tc, "ADM-0001")
    category = tc.get("/api/meta/categories", headers=employee).json()[0]
    details = {
        "asset_code": "ast-new-1",
        "name": "New UPS unit",
        "category_id": category["id"],
        "building": "HQ",
        "floor": "1",
        "room": "Server room",
    }

    for headers in (employee, manager):
        assert tc.post("/api/admin/assets", json=details, headers=headers).status_code == 403
        assert tc.get("/api/admin/asset-requests", headers=headers).status_code == 403

    first = tc.post("/api/meta/asset-requests", json=details, headers=employee)
    assert first.status_code == 201, first.text
    duplicate = tc.post("/api/meta/asset-requests", json=details, headers=employee)
    assert duplicate.status_code == 409
    second_details = {**details, "asset_code": "ast-new-2"}
    assert tc.post("/api/meta/asset-requests", json=second_details, headers=employee).status_code == 201
    pending = tc.get("/api/admin/asset-requests", headers=admin).json()
    assert [item["details"]["asset_code"] for item in pending] == ["AST-NEW-2", "AST-NEW-1"]
    assert pending[0]["requester"]["employee_id"] == "EMP-1001"

    for headers, request in zip((admin, technician), pending):
        registered = tc.post("/api/admin/assets", json=request["details"], headers=headers)
        assert registered.status_code == 201, registered.text
        code = registered.json()["qr_payload"]
        lookup = tc.get("/api/meta/assets/lookup", params={"code": code.lower()}, headers=employee)
        assert lookup.json()["id"] == registered.json()["id"]
    assert tc.get("/api/admin/asset-requests", headers=admin).json() == []


def test_escalation_analytics_export_and_admin(client):
    tc, SessionMaker = client
    mgr = _login(tc, "MGR-2002")
    head = _login(tc, "HEAD-4001")
    admin = _login(tc, "ADM-0001")

    # Force ECM-2026-0006 past SLA deadline and trigger escalation sweep
    db = SessionMaker()
    c6 = db.query(Complaint).filter(Complaint.complaint_code == "ECM-2026-0006").first()
    c6.sla_verify_due_at = utcnow() - timedelta(hours=2)
    c6.sla_resolve_due_at = utcnow() - timedelta(hours=1)
    c6.is_escalated = False
    db.commit()
    db.close()

    assert tc.post("/api/notifications/escalate", headers=mgr).status_code == 403
    esc = tc.post("/api/notifications/escalate", headers=admin)
    assert esc.status_code == 200
    assert "ECM-2026-0006" in esc.json()["escalated_complaint_codes"]

    # Department Head analytics & exports
    ov = tc.get("/api/analytics/overview", headers=head)
    assert ov.status_code == 200
    kpis = ov.json()["kpis"]
    assert kpis["total_complaints"] == 8
    assert kpis["avg_satisfaction_rating"] == 5.0

    csv_exp = tc.get("/api/analytics/export?format=csv", headers=head)
    assert csv_exp.status_code == 200
    assert "ECM-2026-0001" in csv_exp.text

    xlsx_exp = tc.get("/api/analytics/export?format=xlsx", headers=head)
    assert xlsx_exp.status_code == 200
    assert len(xlsx_exp.content) > 500

    # Super Admin creates new department & category
    dept_res = tc.post(
        "/api/admin/departments",
        json={"code": "SEC", "name": "Physical Security", "description": "Access badges & CCTV"},
        headers=admin,
    )
    assert dept_res.status_code == 201
    cat_res = tc.post(
        "/api/admin/categories",
        json={
            "slug": "security_access",
            "name": "Security & Access",
            "default_department_id": dept_res.json()["id"],
            "default_team_name": "Security Desk",
            "sort_order": 7,
        },
        headers=admin,
    )
    assert cat_res.status_code == 201
