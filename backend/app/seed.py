from datetime import timedelta
from pathlib import Path

from PIL import Image, ImageDraw
from sqlalchemy.orm import Session

from app.complaint_categories import ensure_it_complaint_categories
from app.config import settings
from app.models import (
    Asset,
    Assignment,
    Category,
    Complaint,
    ComplaintComment,
    ComplaintPhoto,
    ComplaintStatus,
    Department,
    Employee,
    Feedback,
    Manager,
    Notification,
    PhotoType,
    Priority,
    SlaRule,
    StatusHistory,
    Technician,
    UserRole,
    utcnow,
)
from app.security import hash_password


def _create_sample_evidence_image(
    file_name: str,
    title: str,
    subtitle: str,
    bg_color: tuple[int, int, int],
    accent_color: tuple[int, int, int],
) -> tuple[str, int]:
    upload_dir = settings.upload_path
    upload_dir.mkdir(parents=True, exist_ok=True)
    path = upload_dir / file_name
    if not path.exists():
        img = Image.new("RGB", (800, 520), color=bg_color)
        draw = ImageDraw.Draw(img)
        draw.rectangle([28, 28, 772, 492], outline=accent_color, width=4)
        draw.rectangle([28, 28, 772, 108], fill=accent_color)
        draw.text((52, 56), title, fill=(255, 255, 255))
        draw.text((52, 148), subtitle, fill=(241, 245, 249))
        # Draw subtle technical grid lines to look like an inspection snapshot
        for x in range(80, 740, 80):
            draw.line([(x, 200), (x, 450)], fill=(71, 85, 105), width=1)
        for y in range(200, 460, 50):
            draw.line([(60, y), (740, y)], fill=(71, 85, 105), width=1)
        draw.rectangle([240, 245, 560, 415], outline=accent_color, width=3)
        draw.text((265, 315), "ECMMS VERIFIED EVIDENCE SNAPSHOT", fill=(226, 232, 240))
        img.save(path, format="PNG")
    return file_name, path.stat().st_size


def seed_database(db: Session) -> None:
    if db.query(Department).count() > 0:
        ensure_it_complaint_categories(db)
        return

    now = utcnow()

    # 1. Departments
    dept_fac = Department(
        code="FAC",
        name="Facilities & Infrastructure",
        description="HVAC, plumbing, building structure, electrical power & physical maintenance.",
        escalation_email="facilities-head@ecmms.local",
    )
    dept_it = Department(
        code="IT",
        name="Information Technology",
        description="Workstations, printers, Wi-Fi, network infrastructure and enterprise software.",
        escalation_email="it-head@ecmms.local",
    )
    dept_ops = Department(
        code="OPS",
        name="Workplace Operations",
        description="Housekeeping, sanitation, pantry services and general office logistics.",
        escalation_email="ops-head@ecmms.local",
    )
    dept_ehs = Department(
        code="EHS",
        name="Health & Safety",
        description="Workplace hazards, fire safety compliance and emergency preparedness.",
        escalation_email="ehs-head@ecmms.local",
    )
    dept_eng = Department(
        code="ENG",
        name="Product Engineering",
        description="Software & systems engineering teams.",
        escalation_email="eng-head@ecmms.local",
    )
    db.add_all([dept_fac, dept_it, dept_ops, dept_ehs, dept_eng])
    db.flush()

    # 2. Employees across all 5 roles
    default_pw_hash = hash_password("Pass@123")

    emp_aarav = Employee(
        employee_id="EMP-1001",
        full_name="Aarav Patel",
        email="aarav.patel@ecmms.local",
        phone="+1-555-0101",
        department_id=dept_eng.id,
        designation="Senior Software Engineer",
        role=UserRole.EMPLOYEE.value,
        password_hash=default_pw_hash,
    )
    emp_maya = Employee(
        employee_id="EMP-1002",
        full_name="Maya Lin",
        email="maya.lin@ecmms.local",
        phone="+1-555-0102",
        department_id=dept_ops.id,
        designation="People Operations Specialist",
        role=UserRole.EMPLOYEE.value,
        password_hash=default_pw_hash,
    )
    mgr_priya = Employee(
        employee_id="MGR-2001",
        full_name="Priya Nair",
        email="priya.nair@ecmms.local",
        phone="+1-555-0201",
        department_id=dept_fac.id,
        designation="Facilities & Workplace Staff",
        role=UserRole.EMPLOYEE.value,
        password_hash=default_pw_hash,
    )
    mgr_david = Employee(
        employee_id="MGR-2002",
        full_name="David Chen",
        email="david.chen@ecmms.local",
        phone="+1-555-0202",
        department_id=dept_it.id,
        designation="IT Service Delivery Manager",
        role=UserRole.MANAGER.value,
        password_hash=default_pw_hash,
    )
    tech_rohan = Employee(
        employee_id="TECH-3001",
        full_name="Rohan Verma",
        email="rohan.verma@ecmms.local",
        phone="+1-555-0301",
        department_id=dept_fac.id,
        designation="Senior HVAC & Plumbing Technician",
        role=UserRole.TECHNICIAN.value,
        password_hash=default_pw_hash,
    )
    tech_elena = Employee(
        employee_id="TECH-3002",
        full_name="Elena Rostova",
        email="elena.rostova@ecmms.local",
        phone="+1-555-0302",
        department_id=dept_it.id,
        designation="Systems & Network Engineer",
        role=UserRole.TECHNICIAN.value,
        password_hash=default_pw_hash,
    )
    tech_marcus = Employee(
        employee_id="TECH-3003",
        full_name="Marcus Brooks",
        email="marcus.brooks@ecmms.local",
        phone="+1-555-0303",
        department_id=dept_fac.id,
        designation="Master Electrician & Safety Tech",
        role=UserRole.TECHNICIAN.value,
        password_hash=default_pw_hash,
    )
    head_sophia = Employee(
        employee_id="HEAD-4001",
        full_name="Sophia Vance",
        email="sophia.vance@ecmms.local",
        phone="+1-555-0401",
        department_id=dept_fac.id,
        designation="Department Head - Workplace & Facilities",
        role=UserRole.DEPT_HEAD.value,
        password_hash=default_pw_hash,
    )
    adm_vikram = Employee(
        employee_id="ADM-0001",
        full_name="Vikram Rao",
        email="vikram.rao@ecmms.local",
        phone="+1-555-0001",
        department_id=dept_it.id,
        designation="Platform Super Administrator",
        role=UserRole.ADMIN.value,
        password_hash=default_pw_hash,
    )

    db.add_all([
        emp_aarav, emp_maya, mgr_priya, mgr_david,
        tech_rohan, tech_elena, tech_marcus, head_sophia, adm_vikram,
    ])
    db.flush()

    db.add_all([
        Manager(employee_pk=mgr_david.id, managed_department_id=dept_it.id, escalation_level=1, can_approve_critical=True),
        Technician(employee_pk=tech_rohan.id, team_name="Facilities Rapid Response", specialty="HVAC, Plumbing & Carpentry", is_available=True, max_active_tasks=8),
        Technician(employee_pk=tech_elena.id, team_name="IT Field Support", specialty="Workstations, Printers & Wi-Fi", is_available=True, max_active_tasks=8),
        Technician(employee_pk=tech_marcus.id, team_name="Electrical & Safety Crew", specialty="Switchboards, Lighting & EHS", is_available=True, max_active_tasks=6),
    ])

    # 3. Complaint Categories (Proposal Section 4)
    cat_it = Category(
        slug="it_computer",
        name="IT & Computer",
        description="Laptop/desktop issues, peripherals, printers, Wi-Fi/internet and software/login problems.",
        icon="monitor",
        default_department_id=dept_it.id,
        default_team_name="IT Field Support",
        requires_safety_notice=False,
        sort_order=1,
    )
    cat_elec = Category(
        slug="electrical",
        name="Electrical",
        description="Power connection failure, damaged switchboards, loose sockets, lighting and fans.",
        icon="zap",
        default_department_id=dept_fac.id,
        default_team_name="Electrical & Safety Crew",
        requires_safety_notice=True,
        sort_order=2,
    )
    cat_fac = Category(
        slug="facilities_maintenance",
        name="Facilities & Maintenance",
        description="Air-conditioning, water leakage, plumbing, damaged doors/windows and furniture repair.",
        icon="wrench",
        default_department_id=dept_fac.id,
        default_team_name="Facilities Rapid Response",
        requires_safety_notice=False,
        sort_order=3,
    )
    cat_hk = Category(
        slug="housekeeping",
        name="Housekeeping",
        description="Cleaning requests, washroom upkeep, garbage disposal, drinking water and pest control.",
        icon="sparkles",
        default_department_id=dept_ops.id,
        default_team_name="Facilities Rapid Response",
        requires_safety_notice=False,
        sort_order=4,
    )
    cat_safety = Category(
        slug="safety",
        name="Safety",
        description="Damaged safety equipment, blocked emergency exits, unsafe conditions and hazards.",
        icon="shield-alert",
        default_department_id=dept_ehs.id,
        default_team_name="Electrical & Safety Crew",
        requires_safety_notice=True,
        sort_order=5,
    )
    cat_other = Category(
        slug="other",
        name="Other",
        description="General workplace issues not covered by predefined categories.",
        icon="help-circle",
        default_department_id=dept_ops.id,
        default_team_name="Facilities Rapid Response",
        requires_safety_notice=False,
        sort_order=6,
    )
    db.add_all([cat_it, cat_elec, cat_fac, cat_hk, cat_safety, cat_other])
    db.flush()

    # 4. SLA Rules
    db.add_all([
        SlaRule(category_id=None, priority=Priority.LOW.value, verify_within_hours=8.0, resolve_within_hours=72.0, escalate_to_role="dept_head"),
        SlaRule(category_id=None, priority=Priority.MEDIUM.value, verify_within_hours=4.0, resolve_within_hours=24.0, escalate_to_role="dept_head"),
        SlaRule(category_id=None, priority=Priority.HIGH.value, verify_within_hours=2.0, resolve_within_hours=12.0, escalate_to_role="dept_head"),
        SlaRule(category_id=None, priority=Priority.CRITICAL.value, verify_within_hours=1.0, resolve_within_hours=4.0, escalate_to_role="dept_head"),
        SlaRule(category_id=cat_safety.id, priority=Priority.CRITICAL.value, verify_within_hours=0.5, resolve_within_hours=2.0, escalate_to_role="dept_head"),
    ])

    # 5. QR Equipment Assets
    asset_hvac = Asset(
        asset_code="AST-HVAC-01",
        qr_payload="ECMM-ASSET:AST-HVAC-01",
        name="Daikin VRF Zone B Chiller Unit",
        category_id=cat_fac.id,
        building="HQ Tower A",
        floor="Floor 3",
        room="Conf Room B-302",
        workstation="Ceiling Zone B",
        serial_number="DK-VRF-88219",
    )
    asset_prn = Asset(
        asset_code="AST-PRN-03",
        qr_payload="ECMM-ASSET:AST-PRN-03",
        name="HP LaserJet Enterprise MFP M635",
        category_id=cat_it.id,
        building="HQ Tower A",
        floor="Floor 2",
        room="Finance Print Alcove",
        workstation="PRN-Bay-204",
        serial_number="HP-M635-44102",
    )
    asset_elc = Asset(
        asset_code="AST-ELC-09",
        qr_payload="ECMM-ASSET:AST-ELC-09",
        name="Pantry Sub-Distribution Board DB-2B",
        category_id=cat_elec.id,
        building="HQ Tower B",
        floor="Floor 1",
        room="East Pantry Corridor",
        workstation="Panel DB-2B",
        serial_number="SCH-DB2B-9903",
    )
    asset_net = Asset(
        asset_code="AST-NET-14",
        qr_payload="ECMM-ASSET:AST-NET-14",
        name="Cisco Meraki MR46 Access Point",
        category_id=cat_it.id,
        building="HQ Tower A",
        floor="Floor 4",
        room="Summit Boardroom",
        workstation="AV-Rack-01",
        serial_number="CSC-MR46-7120",
    )
    asset_saf = Asset(
        asset_code="AST-SAF-02",
        qr_payload="ECMM-ASSET:AST-SAF-02",
        name="East Stairwell Emergency Exit E2",
        category_id=cat_safety.id,
        building="HQ Tower B",
        floor="Ground Floor",
        room="East Loading Corridor",
        workstation="Exit Door E2",
        serial_number="SAF-EX-002",
    )
    db.add_all([asset_hvac, asset_prn, asset_elc, asset_net, asset_saf])
    db.flush()

    # Sample evidence PNGs
    f1_before, s1_before = _create_sample_evidence_image(
        "seed-hvac-before.png",
        "BEFORE REPAIR - HVAC ERROR E4",
        "Thermostat showing 29C ambient / compressor trip fault",
        (30, 41, 59),
        (220, 38, 38),
    )
    f1_after, s1_after = _create_sample_evidence_image(
        "seed-hvac-after.png",
        "AFTER REPAIR - HVAC NOMINAL 21C",
        "Replaced thermal relay & flushed condensate drain line",
        (15, 42, 42),
        (13, 148, 136),
    )
    f2_before, s2_before = _create_sample_evidence_image(
        "seed-av-before.png",
        "BEFORE REPAIR - HDMI NO SIGNAL",
        "Boardroom ceiling splitter port 2 bent pins & AP offline",
        (30, 41, 59),
        (217, 119, 6),
    )
    f2_after, s2_after = _create_sample_evidence_image(
        "seed-av-after.png",
        "AFTER REPAIR - 4K DISPLAY + WI-FI OK",
        "Replaced active HDMI coupler and re-provisioned Meraki AP",
        (15, 42, 42),
        (13, 148, 136),
    )
    f3_before, s3_before = _create_sample_evidence_image(
        "seed-socket-before.png",
        "SAFETY EVIDENCE - SCORCHED OUTLET",
        "Socket #4 showing loose faceplate and thermal discoloration",
        (45, 22, 26),
        (220, 38, 38),
    )

    # 6. Seeded Complaints across full lifecycle
    # C1: Closed with 5-star feedback
    c1_created = now - timedelta(days=4, hours=3)
    c1 = Complaint(
        complaint_code="ECM-2026-0001",
        employee_pk=emp_aarav.id,
        reporter_department_id=dept_eng.id,
        target_department_id=dept_fac.id,
        category_id=cat_fac.id,
        asset_id=asset_hvac.id,
        title="Conference Room B-302 AC blowing warm air",
        description="Air-conditioning unit stopped cooling around 09:30 AM and displays E4 fault code on wall panel.",
        priority=Priority.HIGH.value,
        location_building="HQ Tower A",
        location_floor="Floor 3",
        location_room="Conf Room B-302",
        location_workstation="Ceiling Zone B",
        status=ComplaintStatus.CLOSED.value,
        verified_by_pk=mgr_priya.id,
        verified_at=c1_created + timedelta(minutes=35),
        assigned_technician_pk=tech_rohan.id,
        assigned_team="Facilities Rapid Response",
        assigned_at=c1_created + timedelta(minutes=45),
        accepted_at=c1_created + timedelta(minutes=65),
        started_at=c1_created + timedelta(hours=1, minutes=30),
        resolved_at=c1_created + timedelta(hours=5),
        closed_at=c1_created + timedelta(hours=6),
        resolution_notes="Replaced faulty compressor thermal relay and cleared clogged condensate drain line. Verified stable 21C airflow.",
        parts_required="Thermal overload relay (1x), Drain cleaning kit",
        sla_verify_due_at=c1_created + timedelta(hours=2),
        sla_resolve_due_at=c1_created + timedelta(hours=12),
        created_at=c1_created,
        updated_at=c1_created + timedelta(hours=6),
    )

    # C2: Resolved awaiting Employee Confirmation
    c2_created = now - timedelta(hours=18)
    c2 = Complaint(
        complaint_code="ECM-2026-0002",
        employee_pk=emp_aarav.id,
        reporter_department_id=dept_eng.id,
        target_department_id=dept_it.id,
        category_id=cat_it.id,
        asset_id=asset_net.id,
        title="Summit Boardroom projector HDMI & Wi-Fi dropping intermittently",
        description="During client sprint demo the overhead projector lost HDMI sync twice and Wi-Fi dropped every 10 minutes.",
        priority=Priority.HIGH.value,
        location_building="HQ Tower A",
        location_floor="Floor 4",
        location_room="Summit Boardroom",
        location_workstation="AV-Rack-01",
        status=ComplaintStatus.RESOLVED.value,
        verified_by_pk=mgr_david.id,
        verified_at=c2_created + timedelta(minutes=40),
        assigned_technician_pk=tech_elena.id,
        assigned_team="IT Field Support",
        assigned_at=c2_created + timedelta(minutes=50),
        accepted_at=c2_created + timedelta(hours=1, minutes=10),
        started_at=c2_created + timedelta(hours=2),
        resolved_at=now - timedelta(hours=2),
        resolution_notes="Swapped damaged HDMI table box coupler and updated Meraki MR46 firmware with dedicated 5GHz channel.",
        parts_required="Active 4K HDMI Coupler (1x)",
        sla_verify_due_at=c2_created + timedelta(hours=2),
        sla_resolve_due_at=c2_created + timedelta(hours=12),
        created_at=c2_created,
        updated_at=now - timedelta(hours=2),
    )

    # C3: Critical In Progress & Overdue + Escalated
    c3_created = now - timedelta(hours=8)
    c3 = Complaint(
        complaint_code="ECM-2026-0003",
        employee_pk=emp_maya.id,
        reporter_department_id=dept_ops.id,
        target_department_id=dept_fac.id,
        category_id=cat_elec.id,
        asset_id=asset_elc.id,
        title="Loose power socket sparking near East Pantry kettle station",
        description="Wall socket #4 emitted visible sparks when kettle plug moved; slight burnt plastic odor noticed.",
        priority=Priority.CRITICAL.value,
        location_building="HQ Tower B",
        location_floor="Floor 1",
        location_room="East Pantry Corridor",
        location_workstation="Panel DB-2B",
        status=ComplaintStatus.IN_PROGRESS.value,
        verified_by_pk=mgr_priya.id,
        verified_at=c3_created + timedelta(minutes=15),
        assigned_technician_pk=tech_marcus.id,
        assigned_team="Electrical & Safety Crew",
        assigned_at=c3_created + timedelta(minutes=20),
        accepted_at=c3_created + timedelta(minutes=30),
        started_at=c3_created + timedelta(minutes=45),
        parts_required="20A Industrial GFCI Socket + Sub-breaker lock",
        sla_verify_due_at=c3_created + timedelta(hours=1),
        sla_resolve_due_at=c3_created + timedelta(hours=4),
        is_escalated=True,
        escalated_at=now - timedelta(hours=3),
        created_at=c3_created,
        updated_at=now - timedelta(hours=1),
    )

    # C4: Waiting for Spare Parts
    c4_created = now - timedelta(hours=14)
    c4 = Complaint(
        complaint_code="ECM-2026-0004",
        employee_pk=emp_maya.id,
        reporter_department_id=dept_ops.id,
        target_department_id=dept_fac.id,
        category_id=cat_fac.id,
        title="Water leakage under 2nd Floor West washroom sink #2",
        description="Slow steady drip from P-trap joint pooling under the vanity cabinet; housekeeping placed temporary bucket.",
        priority=Priority.MEDIUM.value,
        location_building="HQ Tower A",
        location_floor="Floor 2",
        location_room="West Washroom",
        location_workstation="Sink Bay #2",
        status=ComplaintStatus.WAITING_FOR_PARTS.value,
        verified_by_pk=mgr_priya.id,
        verified_at=c4_created + timedelta(hours=1),
        assigned_technician_pk=tech_rohan.id,
        assigned_team="Facilities Rapid Response",
        assigned_at=c4_created + timedelta(hours=1, minutes=15),
        accepted_at=c4_created + timedelta(hours=2),
        started_at=c4_created + timedelta(hours=3),
        parts_required="1.5-inch Brass P-Trap Compression Assembly (Ordered from central store)",
        sla_verify_due_at=c4_created + timedelta(hours=4),
        sla_resolve_due_at=c4_created + timedelta(hours=24),
        created_at=c4_created,
        updated_at=now - timedelta(hours=4),
    )

    # C5: More Information Required
    c5_created = now - timedelta(hours=6)
    c5 = Complaint(
        complaint_code="ECM-2026-0005",
        employee_pk=emp_aarav.id,
        reporter_department_id=dept_eng.id,
        target_department_id=dept_it.id,
        category_id=cat_it.id,
        asset_id=asset_prn.id,
        title="Finance Alcove MFP printer showing recurring jam error",
        description="Multi-function printer stops every 5 pages when duplex printing.",
        priority=Priority.LOW.value,
        location_building="HQ Tower A",
        location_floor="Floor 2",
        location_room="Finance Print Alcove",
        location_workstation="PRN-Bay-204",
        status=ComplaintStatus.MORE_INFO_REQUIRED.value,
        sla_verify_due_at=c5_created + timedelta(hours=8),
        sla_resolve_due_at=c5_created + timedelta(hours=72),
        created_at=c5_created,
        updated_at=now - timedelta(hours=2),
    )

    # C6: Newly Submitted Safety Complaint
    c6_created = now - timedelta(minutes=35)
    c6 = Complaint(
        complaint_code="ECM-2026-0006",
        employee_pk=emp_maya.id,
        reporter_department_id=dept_ops.id,
        target_department_id=dept_ehs.id,
        category_id=cat_safety.id,
        asset_id=asset_saf.id,
        title="East Stairwell emergency exit corridor partially blocked by pallets",
        description="Six wooden delivery pallets stacked right in front of Exit E2 crash bar, narrowing egress path.",
        priority=Priority.CRITICAL.value,
        location_building="HQ Tower B",
        location_floor="Ground Floor",
        location_room="East Loading Corridor",
        location_workstation="Exit Door E2",
        status=ComplaintStatus.SUBMITTED.value,
        sla_verify_due_at=c6_created + timedelta(minutes=30),
        sla_resolve_due_at=c6_created + timedelta(hours=2),
        created_at=c6_created,
        updated_at=c6_created,
    )

    # C7: Approved awaiting Assignment
    c7_created = now - timedelta(hours=3)
    c7 = Complaint(
        complaint_code="ECM-2026-0007",
        employee_pk=emp_aarav.id,
        reporter_department_id=dept_eng.id,
        target_department_id=dept_fac.id,
        category_id=cat_elec.id,
        title="Flickering LED ceiling panel above Engineering Bay 4C",
        description="Overhead 2x2 LED troffer flickers continuously causing eye strain across rows 4C-4D.",
        priority=Priority.MEDIUM.value,
        location_building="HQ Tower A",
        location_floor="Floor 4",
        location_room="Engineering Bay 4C",
        location_workstation="Row 4C Desks 12-16",
        status=ComplaintStatus.APPROVED.value,
        verified_by_pk=mgr_priya.id,
        verified_at=c7_created + timedelta(hours=1),
        sla_verify_due_at=c7_created + timedelta(hours=4),
        sla_resolve_due_at=c7_created + timedelta(hours=24),
        created_at=c7_created,
        updated_at=c7_created + timedelta(hours=1),
    )

    # C8: Rejected with mandatory reason
    c8_created = now - timedelta(days=2)
    c8 = Complaint(
        complaint_code="ECM-2026-0008",
        employee_pk=emp_aarav.id,
        reporter_department_id=dept_eng.id,
        target_department_id=dept_ops.id,
        category_id=cat_other.id,
        title="Install dedicated 15A power line at workstation for personal espresso maker",
        description="Requesting Facilities to run a personal appliance circuit at desk WS-411.",
        priority=Priority.LOW.value,
        location_building="HQ Tower A",
        location_floor="Floor 4",
        location_room="Engineering Bay 4A",
        location_workstation="WS-411",
        status=ComplaintStatus.REJECTED.value,
        verified_by_pk=mgr_priya.id,
        verified_at=c8_created + timedelta(hours=3),
        rejection_reason="Company electrical safety policy prohibits high-wattage heating appliances at individual desks. Please use the Floor 4 breakroom espresso bar.",
        sla_verify_due_at=c8_created + timedelta(hours=8),
        sla_resolve_due_at=c8_created + timedelta(hours=72),
        created_at=c8_created,
        updated_at=c8_created + timedelta(hours=3),
    )

    db.add_all([c1, c2, c3, c4, c5, c6, c7, c8])
    db.flush()

    # Photos
    db.add_all([
        ComplaintPhoto(complaint_id=c1.id, uploaded_by_pk=emp_aarav.id, photo_type=PhotoType.BEFORE.value, file_name=f1_before, original_name="ac_fault_panel.png", mime_type="image/png", file_size_bytes=s1_before, caption="Thermostat fault E4 reading 29C", created_at=c1_created),
        ComplaintPhoto(complaint_id=c1.id, uploaded_by_pk=tech_rohan.id, photo_type=PhotoType.AFTER.value, file_name=f1_after, original_name="ac_repaired.png", mime_type="image/png", file_size_bytes=s1_after, caption="Cooling restored to 21C", created_at=c1_created + timedelta(hours=5)),
        ComplaintPhoto(complaint_id=c2.id, uploaded_by_pk=emp_aarav.id, photo_type=PhotoType.BEFORE.value, file_name=f2_before, original_name="hdmi_no_signal.png", mime_type="image/png", file_size_bytes=s2_before, caption="Projector displaying No Signal", created_at=c2_created),
        ComplaintPhoto(complaint_id=c2.id, uploaded_by_pk=tech_elena.id, photo_type=PhotoType.AFTER.value, file_name=f2_after, original_name="hdmi_ok.png", mime_type="image/png", file_size_bytes=s2_after, caption="4K presentation & Wi-Fi verified", created_at=now - timedelta(hours=2)),
        ComplaintPhoto(complaint_id=c3.id, uploaded_by_pk=emp_maya.id, photo_type=PhotoType.BEFORE.value, file_name=f3_before, original_name="socket_scorch.png", mime_type="image/png", file_size_bytes=s3_before, caption="Scorch mark on socket #4", created_at=c3_created),
    ])

    # Assignments
    db.add_all([
        Assignment(complaint_id=c1.id, technician_pk=tech_rohan.id, assigned_by_pk=mgr_priya.id, team_name="Facilities Rapid Response", notes="Check Zone B chiller & drain trap.", is_active=True, assigned_at=c1_created + timedelta(minutes=45), accepted_at=c1_created + timedelta(minutes=65)),
        Assignment(complaint_id=c2.id, technician_pk=tech_elena.id, assigned_by_pk=mgr_david.id, team_name="IT Field Support", notes="Inspect table HDMI hub and Meraki AP logs.", is_active=True, assigned_at=c2_created + timedelta(minutes=50), accepted_at=c2_created + timedelta(hours=1, minutes=10)),
        Assignment(complaint_id=c3.id, technician_pk=tech_marcus.id, assigned_by_pk=mgr_priya.id, team_name="Electrical & Safety Crew", notes="URGENT: Isolate circuit DB-2B immediately.", is_active=True, assigned_at=c3_created + timedelta(minutes=20), accepted_at=c3_created + timedelta(minutes=30)),
        Assignment(complaint_id=c4.id, technician_pk=tech_rohan.id, assigned_by_pk=mgr_priya.id, team_name="Facilities Rapid Response", notes="Inspect washroom sink trap & shutoff valve.", is_active=True, assigned_at=c4_created + timedelta(hours=1, minutes=15), accepted_at=c4_created + timedelta(hours=2)),
    ])

    # Status History
    db.add_all([
        StatusHistory(complaint_id=c1.id, previous_status=None, new_status=ComplaintStatus.SUBMITTED.value, changed_by_pk=emp_aarav.id, comments="Complaint submitted via mobile app.", created_at=c1_created),
        StatusHistory(complaint_id=c1.id, previous_status=ComplaintStatus.SUBMITTED.value, new_status=ComplaintStatus.APPROVED.value, changed_by_pk=mgr_priya.id, comments="Verified HVAC fault in B-302.", created_at=c1_created + timedelta(minutes=35)),
        StatusHistory(complaint_id=c1.id, previous_status=ComplaintStatus.APPROVED.value, new_status=ComplaintStatus.ASSIGNED.value, changed_by_pk=mgr_priya.id, comments="Assigned to Rohan Verma.", created_at=c1_created + timedelta(minutes=45)),
        StatusHistory(complaint_id=c1.id, previous_status=ComplaintStatus.ASSIGNED.value, new_status=ComplaintStatus.ACCEPTED.value, changed_by_pk=tech_rohan.id, comments="Accepted task.", created_at=c1_created + timedelta(minutes=65)),
        StatusHistory(complaint_id=c1.id, previous_status=ComplaintStatus.ACCEPTED.value, new_status=ComplaintStatus.IN_PROGRESS.value, changed_by_pk=tech_rohan.id, comments="Diagnosing rooftop VRF compressor.", created_at=c1_created + timedelta(hours=1, minutes=30)),
        StatusHistory(complaint_id=c1.id, previous_status=ComplaintStatus.IN_PROGRESS.value, new_status=ComplaintStatus.RESOLVED.value, changed_by_pk=tech_rohan.id, comments="Thermal relay replaced and airflow verified.", created_at=c1_created + timedelta(hours=5)),
        StatusHistory(complaint_id=c1.id, previous_status=ComplaintStatus.RESOLVED.value, new_status=ComplaintStatus.CLOSED.value, changed_by_pk=emp_aarav.id, comments="Confirmed cooling is back to normal.", created_at=c1_created + timedelta(hours=6)),

        StatusHistory(complaint_id=c2.id, previous_status=None, new_status=ComplaintStatus.SUBMITTED.value, changed_by_pk=emp_aarav.id, comments="Submitted via mobile app.", created_at=c2_created),
        StatusHistory(complaint_id=c2.id, previous_status=ComplaintStatus.SUBMITTED.value, new_status=ComplaintStatus.APPROVED.value, changed_by_pk=mgr_david.id, comments="Confirmed boardroom priority before client meeting.", created_at=c2_created + timedelta(minutes=40)),
        StatusHistory(complaint_id=c2.id, previous_status=ComplaintStatus.APPROVED.value, new_status=ComplaintStatus.ASSIGNED.value, changed_by_pk=mgr_david.id, comments="Assigned to Elena Rostova.", created_at=c2_created + timedelta(minutes=50)),
        StatusHistory(complaint_id=c2.id, previous_status=ComplaintStatus.ASSIGNED.value, new_status=ComplaintStatus.ACCEPTED.value, changed_by_pk=tech_elena.id, comments="On my way to Summit Boardroom.", created_at=c2_created + timedelta(hours=1, minutes=10)),
        StatusHistory(complaint_id=c2.id, previous_status=ComplaintStatus.ACCEPTED.value, new_status=ComplaintStatus.IN_PROGRESS.value, changed_by_pk=tech_elena.id, comments="Testing HDMI splitter & Meraki AP.", created_at=c2_created + timedelta(hours=2)),
        StatusHistory(complaint_id=c2.id, previous_status=ComplaintStatus.IN_PROGRESS.value, new_status=ComplaintStatus.RESOLVED.value, changed_by_pk=tech_elena.id, comments="Coupler replaced and AP updated. Ready for confirmation.", created_at=now - timedelta(hours=2)),

        StatusHistory(complaint_id=c3.id, previous_status=None, new_status=ComplaintStatus.SUBMITTED.value, changed_by_pk=emp_maya.id, comments="Critical electrical hazard reported.", created_at=c3_created),
        StatusHistory(complaint_id=c3.id, previous_status=ComplaintStatus.SUBMITTED.value, new_status=ComplaintStatus.APPROVED.value, changed_by_pk=mgr_priya.id, comments="Approved immediately as Critical.", created_at=c3_created + timedelta(minutes=15)),
        StatusHistory(complaint_id=c3.id, previous_status=ComplaintStatus.APPROVED.value, new_status=ComplaintStatus.ASSIGNED.value, changed_by_pk=mgr_priya.id, comments="Dispatched Marcus Brooks.", created_at=c3_created + timedelta(minutes=20)),
        StatusHistory(complaint_id=c3.id, previous_status=ComplaintStatus.ASSIGNED.value, new_status=ComplaintStatus.ACCEPTED.value, changed_by_pk=tech_marcus.id, comments="Breaker isolated.", created_at=c3_created + timedelta(minutes=30)),
        StatusHistory(complaint_id=c3.id, previous_status=ComplaintStatus.ACCEPTED.value, new_status=ComplaintStatus.IN_PROGRESS.value, changed_by_pk=tech_marcus.id, comments="Replacing wall receptacle and inspecting conduit.", created_at=c3_created + timedelta(minutes=45)),

        StatusHistory(complaint_id=c4.id, previous_status=None, new_status=ComplaintStatus.SUBMITTED.value, changed_by_pk=emp_maya.id, comments="Reported leak in West Washroom.", created_at=c4_created),
        StatusHistory(complaint_id=c4.id, previous_status=ComplaintStatus.SUBMITTED.value, new_status=ComplaintStatus.APPROVED.value, changed_by_pk=mgr_priya.id, comments="Verified leak.", created_at=c4_created + timedelta(hours=1)),
        StatusHistory(complaint_id=c4.id, previous_status=ComplaintStatus.APPROVED.value, new_status=ComplaintStatus.ASSIGNED.value, changed_by_pk=mgr_priya.id, comments="Assigned to Rohan Verma.", created_at=c4_created + timedelta(hours=1, minutes=15)),
        StatusHistory(complaint_id=c4.id, previous_status=ComplaintStatus.ASSIGNED.value, new_status=ComplaintStatus.ACCEPTED.value, changed_by_pk=tech_rohan.id, comments="Accepted.", created_at=c4_created + timedelta(hours=2)),
        StatusHistory(complaint_id=c4.id, previous_status=ComplaintStatus.ACCEPTED.value, new_status=ComplaintStatus.IN_PROGRESS.value, changed_by_pk=tech_rohan.id, comments="Shut off angle valve and inspected P-trap.", created_at=c4_created + timedelta(hours=3)),
        StatusHistory(complaint_id=c4.id, previous_status=ComplaintStatus.IN_PROGRESS.value, new_status=ComplaintStatus.WAITING_FOR_PARTS.value, changed_by_pk=tech_rohan.id, comments="Waiting for 1.5-inch Brass P-Trap Compression Assembly.", created_at=now - timedelta(hours=4)),

        StatusHistory(complaint_id=c5.id, previous_status=None, new_status=ComplaintStatus.SUBMITTED.value, changed_by_pk=emp_aarav.id, comments="Printer issue submitted.", created_at=c5_created),
        StatusHistory(complaint_id=c5.id, previous_status=ComplaintStatus.SUBMITTED.value, new_status=ComplaintStatus.MORE_INFO_REQUIRED.value, changed_by_pk=mgr_david.id, comments="Please share the exact error code shown on the MFP touchscreen and tray number.", created_at=now - timedelta(hours=2)),

        StatusHistory(complaint_id=c6.id, previous_status=None, new_status=ComplaintStatus.SUBMITTED.value, changed_by_pk=emp_maya.id, comments="Urgent safety hazard logged.", created_at=c6_created),

        StatusHistory(complaint_id=c7.id, previous_status=None, new_status=ComplaintStatus.SUBMITTED.value, changed_by_pk=emp_aarav.id, comments="Submitted lighting complaint.", created_at=c7_created),
        StatusHistory(complaint_id=c7.id, previous_status=ComplaintStatus.SUBMITTED.value, new_status=ComplaintStatus.APPROVED.value, changed_by_pk=mgr_priya.id, comments="Verified flickering panel; ready for electrical assignment.", created_at=c7_created + timedelta(hours=1)),

        StatusHistory(complaint_id=c8.id, previous_status=None, new_status=ComplaintStatus.SUBMITTED.value, changed_by_pk=emp_aarav.id, comments="Submitted request.", created_at=c8_created),
        StatusHistory(complaint_id=c8.id, previous_status=ComplaintStatus.SUBMITTED.value, new_status=ComplaintStatus.REJECTED.value, changed_by_pk=mgr_priya.id, comments="Rejected per desk appliance electrical policy.", created_at=c8_created + timedelta(hours=3)),
    ])

    # Comments
    db.add_all([
        ComplaintComment(complaint_id=c5.id, author_pk=mgr_david.id, comment_type="info_request", is_internal=False, body="Could you note the exact 5-digit error code on the HP MFP screen (e.g., 13.B9.FF) and whether it happens on Tray 2 or Tray 3?", created_at=now - timedelta(hours=2)),
        ComplaintComment(complaint_id=c3.id, author_pk=tech_marcus.id, comment_type="tech_update", is_internal=True, body="Internal note: Isolated breaker #14 on DB-2B; testing continuity across downstream outlets.", created_at=now - timedelta(hours=1)),
    ])

    # Feedback on C1
    db.add(
        Feedback(
            complaint_id=c1.id,
            employee_pk=emp_aarav.id,
            rating=5,
            timeliness_rating=5,
            quality_rating=5,
            comments="Quick turnaround before our afternoon architecture review. Room cools great now!",
            created_at=c1_created + timedelta(hours=6),
        )
    )

    # Seed initial notifications
    db.add_all([
        Notification(recipient_pk=emp_aarav.id, complaint_id=c2.id, event_type="complaint_resolved", title="Resolution Ready: ECM-2026-0002", message="Elena Rostova marked Summit Boardroom projector/Wi-Fi issue as Resolved. Please confirm or reopen.", is_read=False, created_at=now - timedelta(hours=2)),
        Notification(recipient_pk=emp_aarav.id, complaint_id=c5.id, event_type="more_info_required", title="Info Requested: ECM-2026-0005", message="David Chen requested the MFP error code and tray number.", is_read=False, created_at=now - timedelta(hours=2)),
        Notification(recipient_pk=mgr_priya.id, complaint_id=c6.id, event_type="new_complaint", title="CRITICAL Safety Report: ECM-2026-0006", message="East Stairwell emergency exit blocked by pallets — immediate verification required.", is_read=False, created_at=c6_created),
        Notification(recipient_pk=head_sophia.id, complaint_id=c3.id, event_type="complaint_overdue", title="SLA Overdue Escalation: ECM-2026-0003", message="Critical electrical hazard at East Pantry exceeded 4h SLA target.", is_read=False, created_at=now - timedelta(hours=3)),
        Notification(recipient_pk=tech_marcus.id, complaint_id=c3.id, event_type="complaint_overdue", title="SLA Overdue Escalation: ECM-2026-0003", message="Assigned critical electrical repair has exceeded its 4h resolution deadline.", is_read=False, created_at=now - timedelta(hours=3)),
    ])

    db.commit()
    ensure_it_complaint_categories(db)
