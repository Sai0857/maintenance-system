from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, literal, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.complaint_categories import IT_COMPLAINT_CATEGORIES
from app.database import get_db
from app.models import (
    AccountRegistration,
    Asset,
    AssetRegistrationRequest,
    Category,
    Complaint,
    ComplaintStatus,
    Department,
    Employee,
    Manager,
    Notification,
    SlaRule,
    StatusHistory,
    Technician,
    UserRole,
    utcnow,
)
from app.schemas import (
    AssetCreate,
    AssetOut,
    AssetRegistrationRequestOut,
    CategoryCreate,
    CategoryOut,
    CategoryUpdate,
    DepartmentCreate,
    DepartmentOut,
    EmployeeCreate,
    EmployeeSummary,
    EmployeeUpdate,
    NewPasswordRequest,
    PasswordResetRequestOut,
    SlaRuleOut,
    SlaRuleUpdate,
)
from app.security import get_current_user, hash_password, require_roles
from app.services import (
    PASSWORD_RESET_EVENT, PASSWORD_RESET_PREFIX, PASSWORD_RESET_SUFFIX,
    complete_password_reset_requests, notify_users,
)

meta_router = APIRouter(prefix="/api/meta", tags=["Reference Data"])
admin_router = APIRouter(prefix="/api/admin", tags=["Super Admin"])


# --- Reference / Meta Endpoints ---

@meta_router.get("/categories", response_model=list[CategoryOut])
def list_categories(
    include_inactive: bool = False,
    for_complaints: bool = False,
    current_user: Employee = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(Category).options(joinedload(Category.default_department))
    if for_complaints:
        q = q.filter(Category.slug.in_(IT_COMPLAINT_CATEGORIES))
    if not include_inactive or current_user.role != UserRole.ADMIN.value:
        q = q.filter(Category.is_active.is_(True))
    return [
        CategoryOut.model_validate(c)
        for c in q.order_by(Category.sort_order.asc(), Category.name.asc()).all()
    ]


@meta_router.get("/departments", response_model=list[DepartmentOut])
def list_departments(
    _user: Employee = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = db.query(Department).filter(Department.is_active.is_(True)).order_by(Department.name.asc()).all()
    return [DepartmentOut.model_validate(d) for d in rows]


@meta_router.get("/technicians")
def list_technicians(
    _user: Employee = Depends(
        require_roles(
            UserRole.MANAGER.value,
            UserRole.DEPT_HEAD.value,
            UserRole.ADMIN.value,
            UserRole.TECHNICIAN.value,
        )
    ),
    db: Session = Depends(get_db),
):
    techs = (
        db.query(Employee)
        .options(joinedload(Employee.department), joinedload(Employee.technician_profile))
        .filter(Employee.role == UserRole.TECHNICIAN.value, Employee.is_active.is_(True))
        .order_by(Employee.full_name.asc())
        .all()
    )
    active_statuses = {
        ComplaintStatus.ASSIGNED.value,
        ComplaintStatus.ACCEPTED.value,
        ComplaintStatus.IN_PROGRESS.value,
        ComplaintStatus.ON_HOLD.value,
        ComplaintStatus.WAITING_FOR_PARTS.value,
    }
    counts = dict(
        db.query(Complaint.assigned_technician_pk, func.count(Complaint.id))
        .filter(Complaint.status.in_(active_statuses))
        .group_by(Complaint.assigned_technician_pk)
        .all()
    )
    result = []
    for t in techs:
        item = EmployeeSummary.model_validate(t).model_dump()
        item["active_task_count"] = counts.get(t.id, 0)
        result.append(item)
    return result


@meta_router.get("/assets", response_model=list[AssetOut])
def list_assets(
    _user: Employee = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    assets = (
        db.query(Asset)
        .options(joinedload(Asset.category).joinedload(Category.default_department))
        .order_by(Asset.asset_code.asc())
        .all()
    )
    return [AssetOut.model_validate(a) for a in assets]


@meta_router.get("/assets/lookup", response_model=AssetOut)
def lookup_asset(
    code: str = Query(..., min_length=2),
    _user: Employee = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    raw = code.strip().upper()
    if raw.startswith("ECMM-ASSET:"):
        raw = raw.split("ECMM-ASSET:", 1)[1].strip()
    asset = (
        db.query(Asset)
        .options(joinedload(Asset.category).joinedload(Category.default_department))
        .filter(
            (func.upper(Asset.asset_code) == raw) | (func.upper(Asset.qr_payload) == code.strip().upper())
        )
        .first()
    )
    if asset is None:
        raise HTTPException(status_code=404, detail=f"No registered asset matched QR/code '{code}'.")
    return AssetOut.model_validate(asset)


@meta_router.get("/sla-rules", response_model=list[SlaRuleOut])
def list_sla_rules(
    _user: Employee = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rules = (
        db.query(SlaRule)
        .options(joinedload(SlaRule.category).joinedload(Category.default_department))
        .order_by(SlaRule.category_id.asc(), SlaRule.id.asc())
        .all()
    )
    return [SlaRuleOut.model_validate(r) for r in rules]


# --- Super Admin Endpoints ---

@admin_router.get("/employees", response_model=list[EmployeeSummary])
def admin_list_employees(
    _admin: Employee = Depends(require_roles(UserRole.ADMIN.value)),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(Employee)
        .options(
            joinedload(Employee.department),
            joinedload(Employee.manager_profile),
            joinedload(Employee.technician_profile),
        )
        .order_by(Employee.is_active.asc(), Employee.id.desc())
        .all()
    )
    return [EmployeeSummary.model_validate(u) for u in rows]


def _legacy_registration():
    return (
        Notification.event_type == "account_registration_requested",
        Notification.message == "Verify the identity of employee " + Employee.employee_id + " before enabling their account.",
    )


@admin_router.get("/employee-requests", response_model=list[EmployeeSummary])
def admin_list_employee_requests(
    _admin: Employee = Depends(require_roles(UserRole.ADMIN.value)),
    db: Session = Depends(get_db),
):
    legacy = db.query(Notification.id).filter(*_legacy_registration()).exists()
    return (
        db.query(Employee)
        .join(AccountRegistration, AccountRegistration.employee_pk == Employee.id, isouter=True)
        .options(joinedload(Employee.department))
        .filter(
            Employee.is_active.is_(False),
            AccountRegistration.reviewed_at.is_(None),
            or_(AccountRegistration.employee_pk.is_not(None), legacy),
        )
        .order_by(Employee.created_at.desc(), Employee.id.desc())
        .all()
    )


@admin_router.post("/employees", response_model=EmployeeSummary, status_code=status.HTTP_201_CREATED)
def admin_create_employee(
    payload: EmployeeCreate,
    _admin: Employee = Depends(require_roles(UserRole.ADMIN.value)),
    db: Session = Depends(get_db),
):
    emp_code = payload.employee_id.strip().upper()
    if db.query(Employee).filter(Employee.employee_id == emp_code).first():
        raise HTTPException(status_code=409, detail=f"Employee ID '{emp_code}' already exists.")
    if db.query(Employee).filter(Employee.email == payload.email.strip().lower()).first():
        raise HTTPException(status_code=409, detail="An employee with this email already exists.")
    dept = db.query(Department).filter(Department.id == payload.department_id).first()
    if dept is None:
        raise HTTPException(status_code=404, detail="Department not found.")
    _validate_manager_department(payload.role.value, dept, payload.managed_department_id)

    emp = Employee(
        employee_id=emp_code,
        full_name=payload.full_name.strip(),
        email=payload.email.strip().lower(),
        phone=payload.phone.strip() if payload.phone else None,
        department_id=dept.id,
        designation=payload.designation.strip(),
        role=payload.role.value,
        password_hash=hash_password(payload.password),
        is_active=True,
    )
    db.add(emp)
    db.flush()

    if payload.role == UserRole.MANAGER:
        db.add(
            Manager(
                employee_pk=emp.id,
                managed_department_id=payload.managed_department_id,
                escalation_level=payload.escalation_level,
            )
        )
    elif payload.role == UserRole.TECHNICIAN:
        db.add(
            Technician(
                employee_pk=emp.id,
                team_name=(payload.team_name or f"{dept.name} Support").strip(),
                specialty=(payload.specialty or "General Maintenance").strip(),
            )
        )

    db.commit()
    loaded = (
        db.query(Employee)
        .options(
            joinedload(Employee.department),
            joinedload(Employee.manager_profile),
            joinedload(Employee.technician_profile),
        )
        .filter(Employee.id == emp.id)
        .first()
    )
    return EmployeeSummary.model_validate(loaded)


@admin_router.patch("/employees/{emp_pk}", response_model=EmployeeSummary)
def admin_update_employee(
    emp_pk: int,
    payload: EmployeeUpdate,
    _admin: Employee = Depends(require_roles(UserRole.ADMIN.value)),
    db: Session = Depends(get_db),
):
    emp = (
        db.query(Employee)
        .options(
            joinedload(Employee.department),
            joinedload(Employee.manager_profile),
            joinedload(Employee.technician_profile),
        )
        .filter(Employee.id == emp_pk)
        .first()
    )
    if emp is None:
        raise HTTPException(status_code=404, detail="Employee not found.")

    previous_role = emp.role
    next_role = payload.role.value if payload.role is not None else previous_role
    scope_supplied = "managed_department_id" in payload.model_fields_set
    department = emp.department
    if payload.department_id is not None:
        department = db.get(Department, payload.department_id)
        if department is None:
            raise HTTPException(status_code=404, detail="Department not found.")
    if scope_supplied or payload.role is not None or payload.department_id is not None:
        _validate_manager_department(next_role, department, payload.managed_department_id)

    if payload.full_name is not None:
        emp.full_name = payload.full_name.strip()
    if payload.email is not None:
        emp.email = payload.email.strip().lower()
    if payload.phone is not None:
        emp.phone = payload.phone.strip()
    if payload.department_id is not None:
        emp.department_id = department.id
    if payload.designation is not None:
        emp.designation = payload.designation.strip()
    if payload.role is not None:
        emp.role = payload.role.value
        if payload.role == UserRole.TECHNICIAN and emp.technician_profile is None:
            db.add(
                Technician(
                    employee_pk=emp.id,
                    team_name=payload.team_name or "Technical Support",
                    specialty=payload.specialty or "General Maintenance",
                )
            )
    if next_role == UserRole.MANAGER.value and (scope_supplied or previous_role != next_role):
        if emp.manager_profile is None:
            emp.manager_profile = Manager(managed_department_id=payload.managed_department_id)
        else:
            emp.manager_profile.managed_department_id = payload.managed_department_id
    if payload.is_active is not None:
        emp.is_active = payload.is_active
        if payload.is_active:
            registration = db.get(AccountRegistration, emp.id)
            if registration:
                registration.reviewed_at = utcnow()
            elif db.query(Notification.id).join(Employee, Employee.id == emp.id).filter(*_legacy_registration()).first():
                db.add(AccountRegistration(employee_pk=emp.id, reviewed_at=utcnow()))
    if emp.technician_profile is not None:
        if payload.team_name is not None:
            emp.technician_profile.team_name = payload.team_name.strip()
        if payload.specialty is not None:
            emp.technician_profile.specialty = payload.specialty.strip()
        if payload.is_available is not None:
            emp.technician_profile.is_available = payload.is_available

    db.commit()
    db.refresh(emp)
    return EmployeeSummary.model_validate(emp)


def _validate_manager_department(role: str, department: Department, managed_department_id: Optional[int]) -> None:
    if role == UserRole.MANAGER.value:
        if department.code != "IT" or not department.is_active or managed_department_id not in (None, department.id):
            raise HTTPException(status_code=422, detail="New manager assignments are limited to the IT department.")
    elif managed_department_id is not None:
        raise HTTPException(status_code=422, detail="Only IT managers can have a review department.")


@admin_router.get("/password-reset-requests", response_model=list[PasswordResetRequestOut])
def admin_list_password_reset_requests(
    _admin: Employee = Depends(require_roles(UserRole.ADMIN.value)),
    db: Session = Depends(get_db),
):
    account_message = literal(PASSWORD_RESET_PREFIX) + Employee.employee_id + literal(PASSWORD_RESET_SUFFIX)
    latest = func.max(Notification.created_at)
    return [
        {"employee": EmployeeSummary.model_validate(employee), "requested_at": requested_at}
        for employee, requested_at in (
            db.query(Employee, latest)
            .join(Notification, Notification.message == account_message)
            .filter(
                Employee.is_active.is_(True),
                Notification.event_type == PASSWORD_RESET_EVENT,
                Notification.delivery_status != "resolved",
            )
            .group_by(Employee.id)
            .order_by(latest.desc(), Employee.id.desc())
            .all()
        )
    ]


@admin_router.post("/employees/{emp_pk}/reset-password")
def admin_reset_password(
    emp_pk: int,
    payload: NewPasswordRequest,
    admin: Employee = Depends(require_roles(UserRole.ADMIN.value)),
    db: Session = Depends(get_db),
):
    if emp_pk == admin.id:
        raise HTTPException(status_code=400, detail="Use Change Password in your profile.")
    employee = db.get(Employee, emp_pk)
    if employee is None:
        raise HTTPException(status_code=404, detail="Employee not found.")
    employee.password_hash = hash_password(payload.password)
    complete_password_reset_requests(db, employee.employee_id)
    db.commit()
    return {"message": "Password reset. Share the new password with the verified employee."}


@admin_router.post("/departments", response_model=DepartmentOut, status_code=status.HTTP_201_CREATED)
def admin_create_department(
    payload: DepartmentCreate,
    _admin: Employee = Depends(require_roles(UserRole.ADMIN.value)),
    db: Session = Depends(get_db),
):
    code = payload.code.strip().upper()
    if db.query(Department).filter((Department.code == code) | (Department.name == payload.name.strip())).first():
        raise HTTPException(status_code=409, detail="Department code or name already exists.")
    dept = Department(
        code=code,
        name=payload.name.strip(),
        description=payload.description.strip() if payload.description else None,
        escalation_email=payload.escalation_email.strip() if payload.escalation_email else None,
    )
    db.add(dept)
    db.commit()
    db.refresh(dept)
    return DepartmentOut.model_validate(dept)


@admin_router.post("/categories", response_model=CategoryOut, status_code=status.HTTP_201_CREATED)
def admin_create_category(
    payload: CategoryCreate,
    _admin: Employee = Depends(require_roles(UserRole.ADMIN.value)),
    db: Session = Depends(get_db),
):
    slug = payload.slug.strip().lower().replace(" ", "_")
    if db.query(Category).filter((Category.slug == slug) | (Category.name == payload.name.strip())).first():
        raise HTTPException(status_code=409, detail="Category slug or name already exists.")
    cat = Category(
        slug=slug,
        name=payload.name.strip(),
        description=payload.description.strip() if payload.description else None,
        icon=payload.icon,
        default_department_id=payload.default_department_id,
        default_team_name=payload.default_team_name.strip() if payload.default_team_name else None,
        requires_safety_notice=payload.requires_safety_notice,
        sort_order=payload.sort_order,
    )
    db.add(cat)
    db.commit()
    loaded = (
        db.query(Category)
        .options(joinedload(Category.default_department))
        .filter(Category.id == cat.id)
        .first()
    )
    return CategoryOut.model_validate(loaded)


@admin_router.patch("/categories/{category_id}", response_model=CategoryOut)
def admin_update_category(
    category_id: int,
    payload: CategoryUpdate,
    _admin: Employee = Depends(require_roles(UserRole.ADMIN.value)),
    db: Session = Depends(get_db),
):
    cat = db.query(Category).filter(Category.id == category_id).first()
    if cat is None:
        raise HTTPException(status_code=404, detail="Category not found.")
    for field, val in payload.model_dump(exclude_unset=True).items():
        setattr(cat, field, val)
    db.commit()
    loaded = (
        db.query(Category)
        .options(joinedload(Category.default_department))
        .filter(Category.id == cat.id)
        .first()
    )
    return CategoryOut.model_validate(loaded)


@admin_router.put("/sla-rules/{rule_id}", response_model=SlaRuleOut)
def admin_update_sla_rule(
    rule_id: int,
    payload: SlaRuleUpdate,
    _admin: Employee = Depends(require_roles(UserRole.ADMIN.value)),
    db: Session = Depends(get_db),
):
    rule = db.query(SlaRule).filter(SlaRule.id == rule_id).first()
    if rule is None:
        raise HTTPException(status_code=404, detail="SLA rule not found.")
    rule.verify_within_hours = payload.verify_within_hours
    rule.resolve_within_hours = payload.resolve_within_hours
    rule.escalate_to_role = payload.escalate_to_role
    rule.is_active = payload.is_active
    db.commit()
    loaded = (
        db.query(SlaRule)
        .options(joinedload(SlaRule.category).joinedload(Category.default_department))
        .filter(SlaRule.id == rule.id)
        .first()
    )
    return SlaRuleOut.model_validate(loaded)


def _validate_asset_registration(db: Session, payload: AssetCreate) -> str:
    code = payload.asset_code.upper()
    if db.query(Asset).filter(func.upper(Asset.asset_code) == code).first():
        raise HTTPException(status_code=409, detail=f"Asset code '{code}' already exists.")
    if not db.query(Category.id).filter(Category.id == payload.category_id, Category.is_active.is_(True)).first():
        raise HTTPException(status_code=422, detail="Choose an active equipment category.")
    return code


@meta_router.post("/asset-requests", response_model=AssetRegistrationRequestOut, status_code=status.HTTP_201_CREATED)
def request_asset_registration(
    payload: AssetCreate,
    current_user: Employee = Depends(require_roles(
        UserRole.EMPLOYEE.value, UserRole.TECHNICIAN.value, UserRole.DEPT_HEAD.value, UserRole.ADMIN.value
    )),
    db: Session = Depends(get_db),
):
    code = _validate_asset_registration(db, payload)
    registration = AssetRegistrationRequest(
        asset_code=code,
        details=payload.model_dump() | {"asset_code": code},
        requester_id=current_user.id,
    )
    db.add(registration)
    administrators = db.query(Employee.id).filter_by(role=UserRole.ADMIN.value, is_active=True)
    notify_users(
        db, (employee_id for (employee_id,) in administrators), None,
        event_type="asset_registration_requested",
        title=f"QR registration requested: {code}",
        message=f"{current_user.full_name} requested a QR asset for {payload.name}. Review it in QR Assets.",
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail=f"Registration for '{code}' is already pending.")
    return AssetRegistrationRequestOut.model_validate(registration)


@admin_router.get("/asset-requests", response_model=list[AssetRegistrationRequestOut])
def admin_list_asset_requests(
    _admin: Employee = Depends(require_roles(UserRole.ADMIN.value)),
    db: Session = Depends(get_db),
):
    return (
        db.query(AssetRegistrationRequest)
        .options(joinedload(AssetRegistrationRequest.requester).joinedload(Employee.department))
        .filter(~db.query(Asset.id).filter(
            func.upper(Asset.asset_code) == AssetRegistrationRequest.asset_code
        ).exists())
        .order_by(AssetRegistrationRequest.created_at.desc(), AssetRegistrationRequest.id.desc())
        .all()
    )


@admin_router.post("/assets", response_model=AssetOut, status_code=status.HTTP_201_CREATED)
def admin_create_asset(
    payload: AssetCreate,
    _user: Employee = Depends(require_roles(UserRole.ADMIN.value, UserRole.TECHNICIAN.value)),
    db: Session = Depends(get_db),
):
    code = _validate_asset_registration(db, payload)
    asset = Asset(
        asset_code=code,
        qr_payload=f"ECMM-ASSET:{code}",
        name=payload.name.strip(),
        category_id=payload.category_id,
        building=payload.building.strip(),
        floor=payload.floor.strip(),
        room=payload.room.strip(),
        workstation=payload.workstation.strip() if payload.workstation else None,
        serial_number=payload.serial_number.strip() if payload.serial_number else None,
    )
    db.add(asset)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail=f"Asset code '{code}' could not be registered. Refresh and try again.")
    loaded = (
        db.query(Asset)
        .options(joinedload(Asset.category).joinedload(Category.default_department))
        .filter(Asset.id == asset.id)
        .first()
    )
    return AssetOut.model_validate(loaded)


@admin_router.get("/audit-logs")
def admin_audit_logs(
    limit: int = 80,
    _admin: Employee = Depends(require_roles(UserRole.ADMIN.value, UserRole.DEPT_HEAD.value)),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(StatusHistory)
        .options(
            joinedload(StatusHistory.changed_by),
            joinedload(StatusHistory.complaint),
        )
        .order_by(StatusHistory.created_at.desc())
        .limit(min(limit, 200))
        .all()
    )
    return [
        {
            "id": r.id,
            "complaint_id": r.complaint_id,
            "complaint_code": r.complaint.complaint_code if r.complaint else "",
            "complaint_title": r.complaint.title if r.complaint else "",
            "previous_status": r.previous_status,
            "new_status": r.new_status,
            "changed_by": r.changed_by.full_name if r.changed_by else "",
            "changed_by_id": r.changed_by.employee_id if r.changed_by else "",
            "comments": r.comments,
            "created_at": r.created_at,
        }
        for r in rows
    ]
