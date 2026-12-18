import re
from datetime import datetime, timedelta
from typing import Iterable, Optional

from sqlalchemy.orm import Session

from app.models import (
    Category,
    Complaint,
    ComplaintComment,
    ComplaintStatus,
    Employee,
    Notification,
    Priority,
    SlaRule,
    StatusHistory,
    UserRole,
    utcnow,
)
from app.schemas import (
    ComplaintCommentOut,
    ComplaintDetail,
    ComplaintPhotoOut,
    ComplaintSummary,
    TriageSuggestionResponse,
)

PASSWORD_RESET_EVENT = "password_reset_requested"
PASSWORD_RESET_PREFIX = "Employee "
PASSWORD_RESET_SUFFIX = " requested a password reset. Verify their identity before resetting it."


def complete_password_reset_requests(db: Session, employee_id: str) -> None:
    db.query(Notification).filter_by(
        event_type=PASSWORD_RESET_EVENT,
        message=f"{PASSWORD_RESET_PREFIX}{employee_id}{PASSWORD_RESET_SUFFIX}",
    ).filter(Notification.delivery_status != "resolved").update({
        "delivery_status": "resolved", "is_read": True, "read_at": utcnow(),
    })

TERMINAL_OR_PAUSED_SLA_STATUSES = {
    ComplaintStatus.REJECTED.value,
    ComplaintStatus.CLOSED.value,
    ComplaintStatus.RESOLVED.value,
    ComplaintStatus.NOT_RESOLVED.value,
    ComplaintStatus.EMPLOYEE_CONFIRMATION.value,
}

VERIFICATION_PENDING_STATUSES = {
    ComplaintStatus.SUBMITTED.value,
    ComplaintStatus.UNDER_VERIFICATION.value,
    ComplaintStatus.MORE_INFO_REQUIRED.value,
    ComplaintStatus.REOPENED.value,
}

DEFAULT_SLA_BY_PRIORITY = {
    Priority.CRITICAL.value: (1.0, 4.0),
    Priority.HIGH.value: (2.0, 12.0),
    Priority.MEDIUM.value: (4.0, 24.0),
    Priority.LOW.value: (8.0, 72.0),
}


def generate_complaint_code(db: Session, year: Optional[int] = None) -> str:
    yr = year or utcnow().year
    prefix = f"ECM-{yr}-"
    existing_codes = (
        db.query(Complaint.complaint_code)
        .filter(Complaint.complaint_code.like(f"{prefix}%"))
        .all()
    )
    max_seq = 0
    for (code,) in existing_codes:
        try:
            seq = int(code.split("-")[-1])
            if seq > max_seq:
                max_seq = seq
        except (ValueError, IndexError):
            continue
    return f"{prefix}{max_seq + 1:04d}"


def compute_sla_deadlines(
    db: Session,
    category_id: int,
    priority: str,
    base_time: Optional[datetime] = None,
) -> tuple[datetime, datetime]:
    now = base_time or utcnow()
    rule = (
        db.query(SlaRule)
        .filter(
            SlaRule.category_id == category_id,
            SlaRule.priority == priority,
            SlaRule.is_active.is_(True),
        )
        .first()
    )
    if rule is None:
        rule = (
            db.query(SlaRule)
            .filter(
                SlaRule.category_id.is_(None),
                SlaRule.priority == priority,
                SlaRule.is_active.is_(True),
            )
            .first()
        )
    if rule is not None:
        verify_hrs = rule.verify_within_hours
        resolve_hrs = rule.resolve_within_hours
    else:
        verify_hrs, resolve_hrs = DEFAULT_SLA_BY_PRIORITY.get(priority, (4.0, 24.0))

    return now + timedelta(hours=verify_hrs), now + timedelta(hours=resolve_hrs)


def is_complaint_overdue(complaint: Complaint, now: Optional[datetime] = None) -> bool:
    if complaint.status in TERMINAL_OR_PAUSED_SLA_STATUSES:
        return False
    ref = now or utcnow()
    if complaint.status in VERIFICATION_PENDING_STATUSES and complaint.sla_verify_due_at:
        if ref > complaint.sla_verify_due_at:
            return True
    if complaint.sla_resolve_due_at and ref > complaint.sla_resolve_due_at:
        return True
    return False


def record_status_change(
    db: Session,
    complaint: Complaint,
    new_status: str,
    actor: Employee,
    comments: Optional[str] = None,
) -> StatusHistory:
    prev = complaint.status
    complaint.status = new_status
    complaint.updated_at = utcnow()
    entry = StatusHistory(
        complaint_id=complaint.id,
        previous_status=prev,
        new_status=new_status,
        changed_by_pk=actor.id,
        comments=comments,
    )
    db.add(entry)
    return entry


def notify_users(
    db: Session,
    recipient_pks: Iterable[int],
    complaint: Optional[Complaint],
    event_type: str,
    title: str,
    message: str,
    channel: str = "in_app",
) -> list[Notification]:
    seen = set()
    created: list[Notification] = []
    for pk in recipient_pks:
        if pk is None or pk in seen:
            continue
        seen.add(pk)
        n = Notification(
            recipient_pk=pk,
            complaint_id=complaint.id if complaint else None,
            event_type=event_type,
            title=title,
            message=message,
            channel=channel,
            delivery_status="delivered",
            is_read=False,
        )
        db.add(n)
        created.append(n)
    return created


def find_managers_for_department(db: Session, department_id: int) -> list[int]:
    return [
        row[0]
        for row in db.query(Employee.id)
        .filter(
            Employee.is_active.is_(True),
            Employee.role == UserRole.MANAGER.value,
            Employee.department_id == department_id,
            Employee.department.has(code="IT", is_active=True),
        )
        .all()
    ]


def find_escalation_recipients(db: Session, complaint: Complaint) -> list[int]:
    pks = set(find_managers_for_department(db, complaint.target_department_id))
    dept_heads = [
        row[0]
        for row in db.query(Employee.id)
        .filter(
            Employee.role == UserRole.DEPT_HEAD.value,
            Employee.is_active.is_(True),
        )
        .all()
    ]
    pks.update(dept_heads)
    if complaint.assigned_technician_pk:
        pks.add(complaint.assigned_technician_pk)
    return list(pks)


def run_escalation_sweep(db: Session) -> list[str]:
    now = utcnow()
    candidates = (
        db.query(Complaint)
        .filter(
            Complaint.status.notin_(list(TERMINAL_OR_PAUSED_SLA_STATUSES)),
            Complaint.is_escalated.is_(False),
        )
        .all()
    )
    escalated_codes: list[str] = []
    for c in candidates:
        if is_complaint_overdue(c, now):
            c.is_escalated = True
            c.escalated_at = now
            c.updated_at = now
            recipients = find_escalation_recipients(db, c)
            notify_users(
                db,
                recipients,
                c,
                event_type="complaint_overdue",
                title=f"SLA Overdue Escalation: {c.complaint_code}",
                message=(
                    f"{c.complaint_code} ({c.title}) in {c.location_building} / {c.location_room} "
                    f"has exceeded its target SLA deadline and has been escalated."
                ),
            )
            escalated_codes.append(c.complaint_code)
    if escalated_codes:
        db.commit()
    return escalated_codes


def serialize_photo(photo) -> ComplaintPhotoOut:
    out = ComplaintPhotoOut.model_validate(photo)
    out.url = f"/api/uploads/{photo.file_name}"
    return out


def serialize_complaint_summary(complaint: Complaint, now: Optional[datetime] = None) -> ComplaintSummary:
    summary = ComplaintSummary.model_validate(complaint)
    summary.photo_count = len(complaint.photos)
    summary.is_overdue = is_complaint_overdue(complaint, now)
    return summary


def serialize_complaint_detail(
    complaint: Complaint,
    viewer: Employee,
    now: Optional[datetime] = None,
) -> ComplaintDetail:
    detail = ComplaintDetail.model_validate(complaint)
    detail.photo_count = len(complaint.photos)
    detail.is_overdue = is_complaint_overdue(complaint, now)
    detail.photos = [serialize_photo(p) for p in complaint.photos]
    if viewer.role == UserRole.EMPLOYEE.value:
        detail.comments = [
            ComplaintCommentOut.model_validate(cm)
            for cm in complaint.comments
            if not cm.is_internal
        ]
    else:
        detail.comments = [ComplaintCommentOut.model_validate(cm) for cm in complaint.comments]
    return detail


CATEGORY_KEYWORD_MAP = {
    "it_sap_erp": ["sap", "erp", "s/4hana", "sap gui", "transaction code", "t-code"],
    "it_cisco_phone": ["ip phone", "cisco phone", "desk phone", "voip", "call quality", "dial tone"],
    "it_barcode_printer": ["barcode", "barcode printer", "label printer", "zebra", "thermal ribbon"],
    "it_laser_printer": ["laser", "laserjet", "printer", "printers", "toner", "paper jam", "duplex"],
    "it_server": ["server", "servers", "virtual machine", "hypervisor", "hosted service"],
    "it_network": ["wifi", "wi-fi", "network", "internet", "vpn", "ethernet", "router", "access point"],
    "it_laptop_desktop": ["laptop", "desktop", "computer", "keyboard", "mouse", "monitor", "blue screen", "workstation"],
    "it_software": ["software", "application", "app", "installer", "installation", "licensing", "update error"],
}

CRITICAL_KEYWORDS = [
    "fire", "smoke", "spark", "short circuit", "shock", "gas leak", "blocked exit",
    "emergency", "flood", "collapse", "exposed wire", "burning", "injury",
]
HIGH_KEYWORDS = [
    "outage", "broken", "leakage", "not working", "down", "no power", "no internet",
    "unsafe", "security", "lock broken", "overflow",
]


def suggest_triage(db: Session, title: str, description: str) -> TriageSuggestionResponse:
    text = f"{title} {description}".lower().strip()
    categories = db.query(Category).filter(
        Category.is_active.is_(True), Category.slug.in_(CATEGORY_KEYWORD_MAP)
    ).all()
    by_slug = {c.slug: c for c in categories}

    best_slug = None
    best_hits = 0
    for slug, keywords in CATEGORY_KEYWORD_MAP.items():
        if slug not in by_slug:
            continue
        hits = sum(1 for keyword in keywords if re.search(rf"(?<!\w){re.escape(keyword)}(?!\w)", text))
        if hits > best_hits:
            best_hits = hits
            best_slug = slug

    suggested_cat = by_slug.get(best_slug) if best_slug else None
    has_critical = any(kw in text for kw in CRITICAL_KEYWORDS)
    has_high = any(kw in text for kw in HIGH_KEYWORDS)

    if has_critical:
        priority = Priority.CRITICAL.value
    elif has_high:
        priority = Priority.HIGH.value
    elif text:
        priority = Priority.MEDIUM.value
    else:
        priority = Priority.MEDIUM.value

    safety_alert = bool(
        has_critical
        or (suggested_cat and suggested_cat.requires_safety_notice and priority in {Priority.HIGH.value, Priority.CRITICAL.value})
    )
    safety_message = (
        "CRITICAL SAFETY / ELECTRICAL NOTICE: If there is immediate danger (fire, sparks, electric shock, "
        "gas leak, or blocked emergency exit), follow the company Emergency Reporting Procedure and contact "
        "Security/EHS Hotline (Ext. 911 / +1-555-0199) immediately — do not rely solely on a digital ticket."
        if safety_alert
        else None
    )

    note = (
        f"Suggested '{suggested_cat.name}' ({best_hits} keyword match{'es' if best_hits != 1 else ''}) — please review before submitting."
        if suggested_cat
        else "No strong category keyword match yet; select the closest category manually."
    )

    return TriageSuggestionResponse(
        suggested_category_id=suggested_cat.id if suggested_cat else None,
        suggested_category_name=suggested_cat.name if suggested_cat else None,
        suggested_priority=priority,
        safety_alert=safety_alert,
        safety_message=safety_message,
        confidence_note=note,
    )
