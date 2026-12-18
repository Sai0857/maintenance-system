from io import BytesIO
from typing import Optional
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse
from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy import and_, or_, update
from sqlalchemy.orm import Session, joinedload, selectinload

from app.complaint_categories import IT_COMPLAINT_CATEGORIES
from app.config import settings
from app.database import get_db
from app.models import (
    Asset,
    Assignment,
    Category,
    Complaint,
    ComplaintContact,
    ComplaintComment,
    ComplaintPhoto,
    ComplaintStatus,
    Department,
    Employee,
    Feedback,
    PhotoType,
    Priority,
    StatusHistory,
    UserRole,
    utcnow,
)
from app.schemas import (
    AssignRequest,
    ComplaintCommentCreate,
    ComplaintCommentOut,
    ComplaintCreate,
    ComplaintDetail,
    ComplaintPhotoOut,
    ComplaintSummary,
    EmployeeConfirmRequest,
    FeedbackCreate,
    FeedbackOut,
    InfoResponseRequest,
    PriorityUpdateRequest,
    TechnicianStatusRequest,
    TriageSuggestionRequest,
    TriageSuggestionResponse,
    VerifyActionRequest,
)
from app.security import get_current_user, require_roles
from app.services import (
    compute_sla_deadlines,
    find_managers_for_department,
    generate_complaint_code,
    notify_users,
    record_status_change,
    serialize_complaint_detail,
    serialize_complaint_summary,
    serialize_photo,
    suggest_triage,
)

router = APIRouter(prefix="/api/complaints", tags=["Complaints"])
upload_router = APIRouter(prefix="/api/uploads", tags=["Complaint Evidence"])
complaint_writer = require_roles(
    UserRole.EMPLOYEE.value, UserRole.TECHNICIAN.value, UserRole.DEPT_HEAD.value, UserRole.ADMIN.value
)

DEPARTMENT_QUEUE_STATUSES = (
    ComplaintStatus.APPROVED.value,
    ComplaintStatus.REOPENED.value,
)
PRIORITY_EDITABLE_STATUSES = {
    ComplaintStatus.SUBMITTED.value,
    ComplaintStatus.UNDER_VERIFICATION.value,
    ComplaintStatus.MORE_INFO_REQUIRED.value,
    ComplaintStatus.APPROVED.value,
    ComplaintStatus.ASSIGNED.value,
    ComplaintStatus.ACCEPTED.value,
    ComplaintStatus.IN_PROGRESS.value,
    ComplaintStatus.ON_HOLD.value,
    ComplaintStatus.WAITING_FOR_PARTS.value,
    ComplaintStatus.REOPENED.value,
}


def _assert_it_manager(complaint: Complaint, user: Employee) -> None:
    if not user.is_it_manager or user.department_id != complaint.target_department_id:
        raise HTTPException(status_code=403, detail="Only the IT department manager can review this complaint.")


def _update_priority(db: Session, complaint: Complaint, priority: Optional[Priority], actor: Employee) -> bool:
    if priority is None or priority.value == complaint.priority:
        return False
    previous_priority = complaint.priority
    complaint.priority = priority.value
    complaint.sla_verify_due_at, complaint.sla_resolve_due_at = compute_sla_deadlines(
        db, complaint.category_id, complaint.priority, complaint.created_at
    )
    record_status_change(
        db, complaint, complaint.status, actor,
        f"Priority changed from {previous_priority.title()} to {priority.value.title()}.",
    )
    return True


def _department_queue(technician: Employee):
    return and_(
        Complaint.assigned_technician_pk.is_(None),
        Complaint.target_department_id == technician.department_id,
        Complaint.status.in_(DEPARTMENT_QUEUE_STATUSES),
    )


def _department_technician_ids(db: Session, department_id: int) -> list[int]:
    return [
        employee_id for (employee_id,) in db.query(Employee.id).filter(
            Employee.department_id == department_id,
            Employee.role == UserRole.TECHNICIAN.value,
            Employee.is_active.is_(True),
        )
    ]


def _lock_current_dispatch_state(db: Session, complaint: Complaint) -> None:
    # Serialize manager actions with technician claims without locking unrelated jobs.
    locked = db.execute(
        update(Complaint)
        .where(
            Complaint.id == complaint.id,
            Complaint.status == complaint.status,
            Complaint.assigned_technician_pk == complaint.assigned_technician_pk,
            Complaint.target_department_id == complaint.target_department_id,
            Complaint.priority == complaint.priority,
        )
        .values(status=complaint.status)
    )
    if locked.rowcount != 1:
        raise HTTPException(status_code=409, detail="This job changed. Refresh its details and try again.")

IMAGE_FORMAT_META = {
    "JPEG": ("jpg", "image/jpeg"),
    "PNG": ("png", "image/png"),
    "WEBP": ("webp", "image/webp"),
}


def _load_complaint_query(db: Session):
    return db.query(Complaint).options(
        joinedload(Complaint.contact_override),
        joinedload(Complaint.reporter).joinedload(Employee.department),
        joinedload(Complaint.reporter_department),
        joinedload(Complaint.target_department),
        joinedload(Complaint.category).joinedload(Category.default_department),
        joinedload(Complaint.asset).joinedload(Asset.category),
        joinedload(Complaint.verified_by).joinedload(Employee.department),
        joinedload(Complaint.assigned_technician).joinedload(Employee.department),
        joinedload(Complaint.assigned_technician).joinedload(Employee.technician_profile),
        selectinload(Complaint.photos),
        selectinload(Complaint.assignments).joinedload(Assignment.technician).joinedload(Employee.department),
        selectinload(Complaint.assignments).joinedload(Assignment.assigned_by).joinedload(Employee.department),
        selectinload(Complaint.status_history).joinedload(StatusHistory.changed_by).joinedload(Employee.department),
        selectinload(Complaint.comments).joinedload(ComplaintComment.author).joinedload(Employee.department),
        joinedload(Complaint.feedback),
    )


def _get_complaint_or_404(db: Session, complaint_id: int) -> Complaint:
    complaint = _load_complaint_query(db).filter(Complaint.id == complaint_id).first()
    if complaint is None:
        raise HTTPException(status_code=404, detail="Complaint not found.")
    return complaint


def _assert_can_view_complaint(complaint: Complaint, user: Employee) -> None:
    if user.role in {UserRole.ADMIN.value, UserRole.DEPT_HEAD.value}:
        return
    if user.role == UserRole.EMPLOYEE.value:
        if complaint.employee_pk != user.id:
            raise HTTPException(status_code=403, detail="You may only view your own complaints.")
        return
    if user.role == UserRole.TECHNICIAN.value:
        if not (
            complaint.assigned_technician_pk == user.id
            or complaint.employee_pk == user.id
            or (
                complaint.assigned_technician_pk is None
                and complaint.target_department_id == user.department_id
                and complaint.status in DEPARTMENT_QUEUE_STATUSES
            )
        ):
            raise HTTPException(
                status_code=403,
                detail="This complaint is outside your department queue and assigned jobs.",
            )
        return
    if user.role == UserRole.MANAGER.value:
        if (
            complaint.target_department_id == user.department_id
            or complaint.employee_pk == user.id
        ):
            return
        raise HTTPException(
            status_code=403,
            detail="This complaint belongs to another department.",
        )
    raise HTTPException(status_code=403, detail="This role cannot view complaints.")


@upload_router.get("/{file_name}")
def serve_uploaded_image(
    file_name: str,
    current_user: Employee = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if "/" in file_name or "\\" in file_name or ".." in file_name:
        raise HTTPException(status_code=400, detail="Invalid filename.")
    photo = db.query(ComplaintPhoto).options(joinedload(ComplaintPhoto.complaint)).filter_by(file_name=file_name).first()
    if photo is None:
        raise HTTPException(status_code=404, detail="Image not found.")
    _assert_can_view_complaint(photo.complaint, current_user)
    upload_root = settings.upload_path.resolve()
    target = (upload_root / file_name).resolve()
    if target.parent != upload_root or not target.is_file():
        raise HTTPException(status_code=404, detail="Image not found.")
    return FileResponse(
        target,
        media_type=photo.mime_type,
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.post("/suggest-triage", response_model=TriageSuggestionResponse)
def get_triage_suggestion(
    payload: TriageSuggestionRequest,
    _user: Employee = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return suggest_triage(db, payload.title, payload.description)


@router.get("", response_model=list[ComplaintSummary])
def list_complaints(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    category_id: Optional[int] = None,
    priority: Optional[str] = None,
    department_id: Optional[int] = None,
    overdue_only: bool = False,
    mine_only: bool = False,
    search: Optional[str] = None,
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    current_user: Employee = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(Complaint).options(
        joinedload(Complaint.reporter).joinedload(Employee.department),
        joinedload(Complaint.reporter_department),
        joinedload(Complaint.target_department),
        joinedload(Complaint.category).joinedload(Category.default_department),
        joinedload(Complaint.asset).joinedload(Asset.category),
        joinedload(Complaint.assigned_technician).joinedload(Employee.department),
        joinedload(Complaint.assigned_technician).joinedload(Employee.technician_profile),
        selectinload(Complaint.photos),
    )

    # Role-based visibility (Proposal Section 13)
    if current_user.role == UserRole.EMPLOYEE.value or mine_only:
        query = query.filter(Complaint.employee_pk == current_user.id)
    elif current_user.role == UserRole.TECHNICIAN.value:
        query = query.filter(
            or_(
                Complaint.assigned_technician_pk == current_user.id,
                Complaint.employee_pk == current_user.id,
                _department_queue(current_user),
            )
        )
    elif current_user.role == UserRole.MANAGER.value:
        query = query.filter(
            or_(
                Complaint.target_department_id == current_user.department_id,
                Complaint.employee_pk == current_user.id,
            )
        )

    if status_filter:
        statuses = [s.strip() for s in status_filter.split(",") if s.strip()]
        query = query.filter(Complaint.status.in_(statuses))
    if category_id:
        query = query.filter(Complaint.category_id == category_id)
    if priority:
        priorities = [p.strip() for p in priority.split(",") if p.strip()]
        query = query.filter(Complaint.priority.in_(priorities))
    if department_id:
        query = query.filter(
            or_(
                Complaint.target_department_id == department_id,
                Complaint.reporter_department_id == department_id,
            )
        )
    if search:
        term = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Complaint.complaint_code.ilike(term),
                Complaint.title.ilike(term),
                Complaint.description.ilike(term),
                Complaint.location_building.ilike(term),
                Complaint.location_room.ilike(term),
                Complaint.location_workstation.ilike(term),
            )
        )

    query = query.order_by(Complaint.created_at.desc(), Complaint.id.desc())
    if overdue_only:
        rows = query.all()
        now = utcnow()
        summaries = [serialize_complaint_summary(c, now) for c in rows]
        summaries = [s for s in summaries if s.is_overdue]
        return summaries[offset : offset + limit]

    rows = query.offset(offset).limit(limit).all()
    now = utcnow()
    return [serialize_complaint_summary(c, now) for c in rows]


@router.post("", response_model=ComplaintDetail, status_code=status.HTTP_201_CREATED)
def create_complaint(
    payload: ComplaintCreate,
    current_user: Employee = Depends(complaint_writer),
    db: Session = Depends(get_db),
):
    category = db.query(Category).filter(Category.id == payload.category_id, Category.is_active.is_(True)).first()
    if category is None:
        raise HTTPException(status_code=404, detail="Selected complaint category was not found or is inactive.")
    if category.slug not in IT_COMPLAINT_CATEGORIES:
        raise HTTPException(status_code=422, detail="Choose an IT complaint category.")

    asset = None
    if payload.asset_id is not None:
        asset = db.query(Asset).filter(Asset.id == payload.asset_id).first()
        if asset is None:
            raise HTTPException(status_code=404, detail="Selected QR asset was not found.")
        if asset.category.slug not in (*IT_COMPLAINT_CATEGORIES, "it_computer"):
            raise HTTPException(status_code=422, detail="Only IT equipment can be linked to a new complaint.")

    target_dept_id = category.default_department_id or current_user.department_id
    now = utcnow()
    verify_due, resolve_due = compute_sla_deadlines(db, category.id, payload.priority.value, now)
    code = generate_complaint_code(db, now.year)

    complaint = Complaint(
        complaint_code=code,
        employee_pk=current_user.id,
        reporter_department_id=current_user.department_id,
        target_department_id=target_dept_id,
        category_id=category.id,
        asset_id=asset.id if asset else None,
        title=payload.title.strip(),
        description=payload.description.strip(),
        priority=payload.priority.value,
        location_building=payload.location_building.strip(),
        location_floor=payload.location_floor.strip(),
        location_room=payload.location_room.strip(),
        location_workstation=payload.location_workstation.strip() if payload.location_workstation else None,
        location_notes=payload.location_notes.strip() if payload.location_notes else None,
        gps_lat=payload.gps_lat,
        gps_lng=payload.gps_lng,
        status=ComplaintStatus.SUBMITTED.value,
        sla_verify_due_at=verify_due,
        sla_resolve_due_at=resolve_due,
        created_at=now,
        updated_at=now,
    )
    complaint.contact_override = ComplaintContact(
        email=payload.contact_email, phone=payload.contact_phone,
    )
    db.add(complaint)
    db.flush()

    db.add(
        ComplaintComment(
            complaint_id=complaint.id,
            author_pk=current_user.id,
            comment_type="note",
            is_internal=False,
            body=f"Complaint registered under {category.name} ({payload.priority.value.upper()} priority).",
            created_at=now,
        )
    )
    db.add(
        StatusHistory(
            complaint_id=complaint.id,
            previous_status=None,
            new_status=ComplaintStatus.SUBMITTED.value,
            changed_by_pk=current_user.id,
            comments="Complaint submitted by employee.",
            created_at=now,
        )
    )

    mgr_pks = find_managers_for_department(db, target_dept_id)
    notify_users(
        db,
        mgr_pks,
        complaint,
        event_type="complaint_pending_approval",
        title=f"Approval Needed: {code} ({payload.priority.value.upper()})",
        message=f"{current_user.full_name} ({current_user.employee_id}) reported: {complaint.title} at {complaint.location_building}, {complaint.location_room}.",
    )
    if not mgr_pks:
        administrators = db.query(Employee.id).filter_by(role=UserRole.ADMIN.value, is_active=True)
        notify_users(
            db, (employee_id for (employee_id,) in administrators), complaint,
            event_type="dispatch_attention",
            title=f"No manager configured: {code}",
            message="Assign a manager to this complaint's department so the complaint can be reviewed.",
        )
    db.commit()
    loaded = _get_complaint_or_404(db, complaint.id)
    return serialize_complaint_detail(loaded, current_user)


@router.get("/{complaint_id}", response_model=ComplaintDetail)
def get_complaint_detail(
    complaint_id: int,
    current_user: Employee = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    complaint = _get_complaint_or_404(db, complaint_id)
    _assert_can_view_complaint(complaint, current_user)
    return serialize_complaint_detail(complaint, current_user)


@router.post("/{complaint_id}/photos", response_model=ComplaintPhotoOut, status_code=status.HTTP_201_CREATED)
async def upload_complaint_photo(
    complaint_id: int,
    file: UploadFile = File(...),
    photo_type: PhotoType = Form(PhotoType.BEFORE),
    caption: Optional[str] = Form(default=None),
    current_user: Employee = Depends(complaint_writer),
    db: Session = Depends(get_db),
):
    complaint = _get_complaint_or_404(db, complaint_id)
    _assert_can_view_complaint(complaint, current_user)

    if current_user.role == UserRole.TECHNICIAN.value and current_user.id not in {
        complaint.employee_pk, complaint.assigned_technician_pk
    }:
        raise HTTPException(status_code=403, detail="Claim this job before adding photos.")
    if current_user.role == UserRole.EMPLOYEE.value or (
        current_user.role == UserRole.TECHNICIAN.value and current_user.id != complaint.assigned_technician_pk
    ):
        if complaint.employee_pk != current_user.id:
            raise HTTPException(status_code=403, detail="Cannot upload photos to another employee's complaint.")
        if photo_type not in {PhotoType.BEFORE, PhotoType.INFO}:
            raise HTTPException(status_code=403, detail="Employees can only upload initial or requested-info photos.")

    raw_bytes = await file.read()
    max_bytes = settings.max_upload_mb * 1024 * 1024
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(raw_bytes) > max_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"Image exceeds maximum allowed size of {settings.max_upload_mb} MB.",
        )

    try:
        probe = Image.open(BytesIO(raw_bytes))
        fmt = probe.format
        probe.verify()
    except (UnidentifiedImageError, Exception):
        raise HTTPException(
            status_code=400,
            detail="Invalid image file. Only valid JPEG, PNG, or WEBP images are accepted.",
        )

    if fmt not in IMAGE_FORMAT_META:
        raise HTTPException(
            status_code=400,
            detail="Unsupported image format. Allowed formats: JPEG, PNG, WEBP.",
        )

    ext, clean_mime = IMAGE_FORMAT_META[fmt]
    clean_img = ImageOps.exif_transpose(Image.open(BytesIO(raw_bytes)))
    clean_img.thumbnail((1920, 1920), Image.Resampling.LANCZOS)
    if fmt == "JPEG" and clean_img.mode not in ("RGB", "L"):
        clean_img = clean_img.convert("RGB")

    upload_dir = settings.upload_path
    upload_dir.mkdir(parents=True, exist_ok=True)
    stored_name = f"{complaint.complaint_code.lower()}-{uuid4().hex[:10]}.{ext}"
    dest = upload_dir / stored_name
    save_kwargs = {"optimize": True}
    if fmt in ("JPEG", "WEBP"):
        save_kwargs["quality"] = 85
    clean_img.save(dest, format=fmt, **save_kwargs)
    stored_size = dest.stat().st_size

    photo = ComplaintPhoto(
        complaint_id=complaint.id,
        uploaded_by_pk=current_user.id,
        photo_type=photo_type.value,
        file_name=stored_name,
        original_name=(file.filename or stored_name)[:250],
        mime_type=clean_mime,
        file_size_bytes=stored_size,
        caption=caption.strip() if caption else None,
    )
    db.add(photo)
    complaint.updated_at = utcnow()
    db.commit()
    db.refresh(photo)
    return serialize_photo(photo)


@router.patch("/{complaint_id}/priority", response_model=ComplaintDetail)
def change_complaint_priority(
    complaint_id: int,
    payload: PriorityUpdateRequest,
    current_user: Employee = Depends(require_roles(UserRole.MANAGER.value)),
    db: Session = Depends(get_db),
):
    complaint = _get_complaint_or_404(db, complaint_id)
    _assert_it_manager(complaint, current_user)
    if complaint.status not in PRIORITY_EDITABLE_STATUSES:
        raise HTTPException(status_code=400, detail="Priority can only be changed on active complaints.")
    _lock_current_dispatch_state(db, complaint)
    if _update_priority(db, complaint, payload.priority, current_user):
        recipients = [complaint.employee_pk]
        if complaint.assigned_technician_pk is not None:
            recipients.append(complaint.assigned_technician_pk)
        notify_users(
            db, recipients, complaint,
            event_type="priority_changed",
            title=f"Priority Updated: {complaint.complaint_code}",
            message=f"The priority for '{complaint.title}' is now {complaint.priority.title()}.",
        )
    db.commit()
    return serialize_complaint_detail(_get_complaint_or_404(db, complaint.id), current_user)


@router.post("/{complaint_id}/verify", response_model=ComplaintDetail)
def verify_complaint(
    complaint_id: int,
    payload: VerifyActionRequest,
    current_user: Employee = Depends(require_roles(UserRole.MANAGER.value, UserRole.ADMIN.value)),
    db: Session = Depends(get_db),
):
    complaint = _get_complaint_or_404(db, complaint_id)
    if current_user.role == UserRole.MANAGER.value:
        _assert_it_manager(complaint, current_user)
    if payload.action == "approve" and current_user.role != UserRole.MANAGER.value:
        raise HTTPException(status_code=403, detail="A manager must approve this complaint.")

    verifiable_statuses = {
        ComplaintStatus.SUBMITTED.value,
        ComplaintStatus.UNDER_VERIFICATION.value,
        ComplaintStatus.MORE_INFO_REQUIRED.value,
    }
    if complaint.status not in verifiable_statuses:
        raise HTTPException(
            status_code=400,
            detail=f"Complaint in '{complaint.status}' state cannot be verified/rejected.",
        )

    _lock_current_dispatch_state(db, complaint)
    now = utcnow()
    _update_priority(db, complaint, payload.priority, current_user)

    if payload.target_department_id:
        if current_user.role == UserRole.MANAGER.value or complaint.category.slug in IT_COMPLAINT_CATEGORIES:
            raise HTTPException(status_code=403, detail="This review cannot change the support department.")
        dept = db.query(Department).filter(Department.id == payload.target_department_id).first()
        if dept is None:
            raise HTTPException(status_code=404, detail="Target department not found.")
        complaint.target_department_id = dept.id

    if payload.action == "start_review":
        if complaint.status != ComplaintStatus.UNDER_VERIFICATION.value:
            record_status_change(
                db, complaint, ComplaintStatus.UNDER_VERIFICATION.value, current_user,
                payload.comments or "Manager started verification review.",
            )
    elif payload.action == "approve":
        complaint.verified_by_pk = current_user.id
        complaint.verified_at = now
        record_status_change(
            db, complaint, ComplaintStatus.APPROVED.value, current_user,
            (payload.comments or "").strip() or "Manager approved this complaint for technical support.",
        )
        technician_ids = _department_technician_ids(db, complaint.target_department_id)
        notify_users(
            db, technician_ids, complaint,
            event_type="new_complaint",
            title=f"Approved Job: {complaint.complaint_code}",
            message=f"{complaint.title} is available in your department queue.",
        )
        notify_users(
            db, [complaint.employee_pk], complaint,
            event_type="complaint_approved",
            title=f"Approved: {complaint.complaint_code}",
            message="Your manager approved the complaint for technical support.",
        )
        if not technician_ids:
            administrators = db.query(Employee.id).filter_by(role=UserRole.ADMIN.value, is_active=True)
            notify_users(
                db, [current_user.id] + [employee_id for (employee_id,) in administrators], complaint,
                event_type="dispatch_attention",
                title=f"No department technicians: {complaint.complaint_code}",
                message="The complaint was approved. An administrator can assign support.",
            )
    elif payload.action == "reject":
        reason = (payload.rejection_reason or payload.comments or "").strip()
        if len(reason) < 5:
            raise HTTPException(
                status_code=400,
                detail="A mandatory rejection reason (at least 5 characters) is required.",
            )
        complaint.verified_by_pk = current_user.id
        complaint.verified_at = now
        complaint.rejection_reason = reason
        record_status_change(
            db, complaint, ComplaintStatus.REJECTED.value, current_user, reason
        )
        notify_users(
            db,
            [complaint.employee_pk],
            complaint,
            event_type="complaint_rejected",
            title=f"Rejected: {complaint.complaint_code}",
            message=f"Complaint '{complaint.title}' was rejected. Reason: {reason}",
        )
    elif payload.action == "request_info":
        msg = (payload.comments or "").strip()
        if len(msg) < 4:
            raise HTTPException(
                status_code=400,
                detail="Please specify what additional information is required from the employee.",
            )
        record_status_change(
            db, complaint, ComplaintStatus.MORE_INFO_REQUIRED.value, current_user, msg
        )
        db.add(
            ComplaintComment(
                complaint_id=complaint.id,
                author_pk=current_user.id,
                comment_type="info_request",
                is_internal=False,
                body=msg,
                created_at=now,
            )
        )
        notify_users(
            db,
            [complaint.employee_pk],
            complaint,
            event_type="more_info_required",
            title=f"Information Requested: {complaint.complaint_code}",
            message=f"{current_user.full_name} asked: {msg}",
        )

    db.commit()
    return serialize_complaint_detail(_get_complaint_or_404(db, complaint.id), current_user)


@router.post("/{complaint_id}/respond-info", response_model=ComplaintDetail)
def respond_to_info_request(
    complaint_id: int,
    payload: InfoResponseRequest,
    current_user: Employee = Depends(complaint_writer),
    db: Session = Depends(get_db),
):
    complaint = _get_complaint_or_404(db, complaint_id)
    if current_user.id != complaint.employee_pk and current_user.role != UserRole.ADMIN.value:
        raise HTTPException(status_code=403, detail="Only the reporting employee can respond to this information request.")
    if complaint.status != ComplaintStatus.MORE_INFO_REQUIRED.value:
        raise HTTPException(status_code=400, detail="This complaint is not awaiting additional information.")

    now = utcnow()
    msg = payload.message.strip()
    db.add(
        ComplaintComment(
            complaint_id=complaint.id,
            author_pk=current_user.id,
            comment_type="info_response",
            is_internal=False,
            body=msg,
            created_at=now,
        )
    )
    record_status_change(
        db,
        complaint,
        ComplaintStatus.UNDER_VERIFICATION.value,
        current_user,
        f"Employee provided requested info: {msg}",
    )
    mgr_pks = find_managers_for_department(db, complaint.target_department_id)
    notify_users(
        db,
        mgr_pks,
        complaint,
        event_type="info_provided",
        title=f"Info Updated: {complaint.complaint_code}",
        message=f"{current_user.full_name} replied with additional information.",
    )
    db.commit()
    return serialize_complaint_detail(_get_complaint_or_404(db, complaint.id), current_user)


@router.post("/{complaint_id}/assign", response_model=ComplaintDetail)
def assign_complaint(
    complaint_id: int,
    payload: AssignRequest,
    current_user: Employee = Depends(require_roles(UserRole.ADMIN.value)),
    db: Session = Depends(get_db),
):
    complaint = _get_complaint_or_404(db, complaint_id)

    assignable = {
        *DEPARTMENT_QUEUE_STATUSES,
        ComplaintStatus.ASSIGNED.value,
        ComplaintStatus.ACCEPTED.value,
        ComplaintStatus.ON_HOLD.value,
        ComplaintStatus.WAITING_FOR_PARTS.value,
    }
    if complaint.status not in assignable:
        raise HTTPException(
            status_code=400,
            detail="This complaint is unavailable for assignment in its current state.",
        )

    tech = (
        db.query(Employee)
        .options(joinedload(Employee.technician_profile))
        .filter(
            Employee.id == payload.technician_pk,
            Employee.role == UserRole.TECHNICIAN.value,
            Employee.is_active.is_(True),
        )
        .first()
    )
    if tech is None:
        raise HTTPException(status_code=404, detail="Selected technician not found or inactive.")
    if complaint.category.slug in IT_COMPLAINT_CATEGORIES and tech.department_id != complaint.target_department_id:
        raise HTTPException(status_code=422, detail="Choose a technician from the complaint's support department.")

    _lock_current_dispatch_state(db, complaint)
    now = utcnow()
    for prev_a in complaint.assignments:
        if prev_a.is_active:
            prev_a.is_active = False
            prev_a.unassigned_at = now

    team_name = payload.team_name or (
        tech.technician_profile.team_name if tech.technician_profile else "Technical Support"
    )
    _update_priority(db, complaint, payload.priority, current_user)

    assignment = Assignment(
        complaint_id=complaint.id,
        technician_pk=tech.id,
        assigned_by_pk=current_user.id,
        team_name=team_name,
        notes=payload.notes.strip() if payload.notes else None,
        is_active=True,
        assigned_at=now,
    )
    db.add(assignment)
    complaint.assigned_technician_pk = tech.id
    complaint.assigned_team = team_name
    complaint.assigned_at = now
    complaint.accepted_at = None

    comment_text = f"Assigned to {tech.full_name} ({team_name})."
    if payload.notes:
        comment_text += f" Notes: {payload.notes.strip()}"
    record_status_change(db, complaint, ComplaintStatus.ASSIGNED.value, current_user, comment_text)

    notify_users(
        db,
        [tech.id],
        complaint,
        event_type="complaint_assigned",
        title=f"New Task Assigned: {complaint.complaint_code}",
        message=f"You were assigned '{complaint.title}' ({complaint.priority.upper()}) at {complaint.location_building}, {complaint.location_room}.",
    )
    notify_users(
        db,
        [complaint.employee_pk],
        complaint,
        event_type="complaint_assigned",
        title=f"Technician Assigned: {complaint.complaint_code}",
        message=f"{tech.full_name} ({team_name}) has been assigned to resolve your complaint.",
    )

    db.commit()
    return serialize_complaint_detail(_get_complaint_or_404(db, complaint.id), current_user)


@router.post("/{complaint_id}/claim", response_model=ComplaintDetail)
def claim_complaint(
    complaint_id: int,
    current_user: Employee = Depends(require_roles(UserRole.TECHNICIAN.value)),
    db: Session = Depends(get_db),
):
    now = utcnow()
    team = current_user.technician_profile
    team_name = team.team_name if team else "Technical Support"
    complaint = _get_complaint_or_404(db, complaint_id)
    if complaint.target_department_id != current_user.department_id:
        raise HTTPException(status_code=403, detail="You can only claim jobs in your department.")
    if complaint.assigned_technician_pk == current_user.id:
        return serialize_complaint_detail(complaint, current_user)

    claimed = db.execute(
        update(Complaint)
        .where(
            Complaint.id == complaint_id,
            Complaint.status == complaint.status,
            _department_queue(current_user),
        )
        .values(
            assigned_technician_pk=current_user.id,
            assigned_team=team_name,
            assigned_at=now,
            accepted_at=now,
        )
    )
    if claimed.rowcount != 1:
        raise HTTPException(status_code=409, detail="This job is no longer available. Refresh your queue.")
    db.add(Assignment(
        complaint_id=complaint_id,
        technician_pk=current_user.id,
        assigned_by_pk=current_user.id,
        team_name=team_name,
        assigned_at=now,
        accepted_at=now,
    ))
    record_status_change(
        db, complaint, ComplaintStatus.ACCEPTED.value, current_user,
        f"{current_user.full_name} accepted this job from the department queue.",
    )
    notify_users(
        db, [complaint.employee_pk], complaint,
        event_type="complaint_assigned",
        title=f"Technician Accepted: {complaint.complaint_code}",
        message=f"{current_user.full_name} accepted '{complaint.title}'.",
    )
    db.commit()
    return serialize_complaint_detail(_get_complaint_or_404(db, complaint_id), current_user)


@router.post("/{complaint_id}/technician-status", response_model=ComplaintDetail)
def update_technician_status(
    complaint_id: int,
    payload: TechnicianStatusRequest,
    current_user: Employee = Depends(
        require_roles(UserRole.TECHNICIAN.value, UserRole.ADMIN.value)
    ),
    db: Session = Depends(get_db),
):
    complaint = _get_complaint_or_404(db, complaint_id)
    if current_user.role == UserRole.TECHNICIAN.value and complaint.assigned_technician_pk != current_user.id:
        raise HTTPException(
            status_code=403,
            detail="You can only update complaints assigned to you.",
        )
    target = payload.status.value
    allowed_transitions = {
        ComplaintStatus.ASSIGNED.value: {
            ComplaintStatus.ACCEPTED.value,
            ComplaintStatus.IN_PROGRESS.value,
        },
        ComplaintStatus.ACCEPTED.value: {
            ComplaintStatus.IN_PROGRESS.value,
            ComplaintStatus.ON_HOLD.value,
            ComplaintStatus.WAITING_FOR_PARTS.value,
            ComplaintStatus.RESOLVED.value,
        },
        ComplaintStatus.IN_PROGRESS.value: {
            ComplaintStatus.ON_HOLD.value,
            ComplaintStatus.WAITING_FOR_PARTS.value,
            ComplaintStatus.RESOLVED.value,
        },
        ComplaintStatus.ON_HOLD.value: {
            ComplaintStatus.IN_PROGRESS.value,
            ComplaintStatus.WAITING_FOR_PARTS.value,
            ComplaintStatus.RESOLVED.value,
        },
        ComplaintStatus.WAITING_FOR_PARTS.value: {
            ComplaintStatus.IN_PROGRESS.value,
            ComplaintStatus.ON_HOLD.value,
            ComplaintStatus.RESOLVED.value,
        },
        ComplaintStatus.REOPENED.value: {
            ComplaintStatus.ACCEPTED.value,
            ComplaintStatus.IN_PROGRESS.value,
        },
    }
    valid_targets = allowed_transitions.get(complaint.status, set())
    if target not in valid_targets and not (target == ComplaintStatus.NOT_RESOLVED.value and valid_targets):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot transition complaint from '{complaint.status}' to '{target}'.",
        )

    _lock_current_dispatch_state(db, complaint)
    now = utcnow()
    if payload.parts_required is not None:
        complaint.parts_required = payload.parts_required.strip()

    if target == ComplaintStatus.ACCEPTED.value:
        complaint.accepted_at = now
        for a in complaint.assignments:
            if a.is_active and a.technician_pk == complaint.assigned_technician_pk:
                a.accepted_at = now
    elif target == ComplaintStatus.IN_PROGRESS.value:
        if complaint.accepted_at is None:
            complaint.accepted_at = now
            for a in complaint.assignments:
                if a.is_active and a.technician_pk == complaint.assigned_technician_pk:
                    a.accepted_at = now
        if complaint.started_at is None:
            complaint.started_at = now
    elif target == ComplaintStatus.RESOLVED.value:
        notes = (payload.resolution_notes or payload.comments or "").strip()
        if len(notes) < 5:
            raise HTTPException(
                status_code=400,
                detail="Resolution remarks (at least 5 characters) are required when marking resolved.",
            )
        complaint.resolution_notes = notes
        complaint.resolved_at = now
    elif target == ComplaintStatus.NOT_RESOLVED.value:
        remarks = (payload.comments or "").strip()
        if len(remarks) < 5:
            raise HTTPException(status_code=400, detail="Enter at least 5 characters explaining why the complaint cannot be resolved.")
        complaint.resolution_notes = remarks

    comment_summary = (payload.comments or payload.resolution_notes or "").strip() or f"Status updated to {target}."
    if target == ComplaintStatus.WAITING_FOR_PARTS.value and complaint.parts_required:
        comment_summary = f"Waiting for parts: {complaint.parts_required}. {comment_summary}"

    record_status_change(db, complaint, target, current_user, comment_summary)

    # Notify employee & managers
    mgr_pks = find_managers_for_department(db, complaint.target_department_id)
    if target == ComplaintStatus.RESOLVED.value:
        notify_users(
            db,
            [complaint.employee_pk],
            complaint,
            event_type="complaint_resolved",
            title=f"Resolved: {complaint.complaint_code}",
            message=f"{current_user.full_name} resolved '{complaint.title}'. You can raise a dispute if the issue persists.",
        )
        notify_users(
            db,
            mgr_pks,
            complaint,
            event_type="complaint_resolved",
            title=f"Work Resolved: {complaint.complaint_code}",
            message=f"{current_user.full_name} resolved '{complaint.title}'.",
        )
    elif target == ComplaintStatus.NOT_RESOLVED.value:
        notify_users(
            db, [complaint.employee_pk] + mgr_pks, complaint,
            event_type="complaint_not_resolved",
            title=f"Cannot Resolve: {complaint.complaint_code}",
            message=f"{current_user.full_name}: {complaint.resolution_notes}",
        )
    else:
        notify_users(
            db,
            [complaint.employee_pk] + mgr_pks,
            complaint,
            event_type="status_changed",
            title=f"Status Update ({target.replace('_', ' ').title()}): {complaint.complaint_code}",
            message=f"{current_user.full_name}: {comment_summary}",
        )

    db.commit()
    return serialize_complaint_detail(_get_complaint_or_404(db, complaint.id), current_user)


@router.post("/{complaint_id}/confirm", response_model=ComplaintDetail)
def employee_confirm_resolution(
    complaint_id: int,
    payload: EmployeeConfirmRequest,
    current_user: Employee = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    complaint = _get_complaint_or_404(db, complaint_id)
    if current_user.id != complaint.employee_pk:
        raise HTTPException(status_code=403, detail="Only the original reporter can act on this resolution.")
    if payload.confirmed and complaint.status != ComplaintStatus.EMPLOYEE_CONFIRMATION.value:
        raise HTTPException(status_code=400, detail="This complaint does not require confirmation.")
    if not payload.confirmed and complaint.status not in {
        ComplaintStatus.RESOLVED.value, ComplaintStatus.EMPLOYEE_CONFIRMATION.value
    }:
        raise HTTPException(status_code=400, detail="Only resolved complaints can be disputed.")

    _lock_current_dispatch_state(db, complaint)
    now = utcnow()
    mgr_pks = find_managers_for_department(db, complaint.target_department_id)

    if payload.confirmed:
        complaint.closed_at = now
        record_status_change(
            db,
            complaint,
            ComplaintStatus.CLOSED.value,
            current_user,
            payload.comments or "Employee confirmed resolution and closed complaint.",
        )
        if payload.rating is not None and complaint.feedback is None:
            db.add(
                Feedback(
                    complaint_id=complaint.id,
                    employee_pk=complaint.employee_pk,
                    rating=payload.rating,
                    timeliness_rating=payload.timeliness_rating,
                    quality_rating=payload.quality_rating,
                    comments=payload.feedback_comments or payload.comments,
                    created_at=now,
                )
            )
        targets = mgr_pks + ([complaint.assigned_technician_pk] if complaint.assigned_technician_pk else [])
        notify_users(
            db,
            targets,
            complaint,
            event_type="complaint_closed",
            title=f"Closed by Employee: {complaint.complaint_code}",
            message=f"{current_user.full_name} confirmed resolution for '{complaint.title}'.",
        )
    else:
        reason = (payload.comments or "").strip()
        if len(reason) < 5:
            raise HTTPException(
                status_code=400,
                detail="Enter at least 5 characters explaining why you dispute the resolution.",
            )
        complaint.reopened_count += 1
        complaint.resolved_at = None
        record_status_change(
            db,
            complaint,
            ComplaintStatus.REOPENED.value,
            current_user,
            f"Resolution disputed by the reporter: {reason}",
        )
        db.add(
            ComplaintComment(
                complaint_id=complaint.id,
                author_pk=current_user.id,
                comment_type="reopen_reason",
                is_internal=False,
                body=reason,
                created_at=now,
            )
        )
        targets = mgr_pks + ([complaint.assigned_technician_pk] if complaint.assigned_technician_pk else
                            _department_technician_ids(db, complaint.target_department_id))
        notify_users(
            db,
            targets,
            complaint,
            event_type="complaint_reopened",
            title=f"Dispute Raised: {complaint.complaint_code}",
            message=f"{current_user.full_name} disputed the resolution of '{complaint.title}': {reason}",
        )

    db.commit()
    return serialize_complaint_detail(_get_complaint_or_404(db, complaint.id), current_user)


@router.post("/{complaint_id}/feedback", response_model=FeedbackOut, status_code=status.HTTP_201_CREATED)
def submit_feedback(
    complaint_id: int,
    payload: FeedbackCreate,
    current_user: Employee = Depends(complaint_writer),
    db: Session = Depends(get_db),
):
    complaint = _get_complaint_or_404(db, complaint_id)
    if current_user.id != complaint.employee_pk and current_user.role != UserRole.ADMIN.value:
        raise HTTPException(status_code=403, detail="Only the reporting employee can submit service feedback.")
    if complaint.status != ComplaintStatus.CLOSED.value:
        raise HTTPException(status_code=400, detail="Feedback can only be submitted after closure.")
    if complaint.feedback is not None:
        raise HTTPException(status_code=409, detail="Feedback has already been submitted for this complaint.")

    fb = Feedback(
        complaint_id=complaint.id,
        employee_pk=complaint.employee_pk,
        rating=payload.rating,
        timeliness_rating=payload.timeliness_rating,
        quality_rating=payload.quality_rating,
        comments=payload.comments.strip() if payload.comments else None,
    )
    db.add(fb)
    db.commit()
    db.refresh(fb)
    return FeedbackOut.model_validate(fb)


@router.post("/{complaint_id}/comments", response_model=ComplaintCommentOut, status_code=status.HTTP_201_CREATED)
def add_comment(
    complaint_id: int,
    payload: ComplaintCommentCreate,
    current_user: Employee = Depends(complaint_writer),
    db: Session = Depends(get_db),
):
    complaint = _get_complaint_or_404(db, complaint_id)
    _assert_can_view_complaint(complaint, current_user)

    is_internal = payload.is_internal and current_user.role != UserRole.EMPLOYEE.value
    comment = ComplaintComment(
        complaint_id=complaint.id,
        author_pk=current_user.id,
        comment_type=payload.comment_type,
        is_internal=is_internal,
        body=payload.body.strip(),
    )
    db.add(comment)
    complaint.updated_at = utcnow()
    db.commit()
    db.refresh(comment)
    # Reload with author
    loaded = (
        db.query(ComplaintComment)
        .options(joinedload(ComplaintComment.author).joinedload(Employee.department))
        .filter(ComplaintComment.id == comment.id)
        .first()
    )
    return ComplaintCommentOut.model_validate(loaded)
