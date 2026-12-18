from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.config import settings
from app.database import get_db
from app.models import AccountRegistration, Department, Employee, Notification, UserRole, utcnow
from app.schemas import AccountIdentity, ChangePasswordRequest, EmployeeSummary, LoginRequest, RegistrationRequest, TokenResponse
from app.security import create_access_token, get_current_user, hash_password, password_fingerprint, verify_password
from app.services import PASSWORD_RESET_EVENT, PASSWORD_RESET_PREFIX, PASSWORD_RESET_SUFFIX, complete_password_reset_requests

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


@router.get("/options")
def auth_options(db: Session = Depends(get_db)):
    departments = db.query(Department).filter(Department.is_active.is_(True)).order_by(Department.name).all()
    demo = None
    if settings.environment == "development":
        account = db.query(Employee).filter_by(
            employee_id="EMP-1001", email="aarav.patel@ecmms.local", is_active=True,
        ).first()
        if account and account.role == UserRole.EMPLOYEE.value and verify_password("Pass@123", account.password_hash):
            demo = {"employee_id": account.employee_id, "password": "Pass@123"}
    return {"departments": [{"id": d.id, "name": d.name} for d in departments], "demo": demo}


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(payload: RegistrationRequest, db: Session = Depends(get_db)):
    department = db.query(Department).filter_by(id=payload.department_id, is_active=True).first()
    if department is None:
        raise HTTPException(status_code=422, detail="Select an active department.")
    employee_id = payload.employee_id.upper()
    email = payload.email.lower()
    employee = Employee(
        employee_id=employee_id,
        full_name=payload.full_name,
        email=email,
        department_id=department.id,
        designation="Staff",
        role=UserRole.EMPLOYEE.value,
        password_hash=hash_password(payload.password),
        is_active=False,
    )
    db.add(employee)
    try:
        db.flush()
        db.add(AccountRegistration(employee_pk=employee.id))
        admins = db.query(Employee.id).filter_by(role=UserRole.ADMIN.value, is_active=True).all()
        db.add_all([
            Notification(recipient_pk=admin.id, event_type="account_registration_requested",
                         title="New account awaiting approval",
                         message=f"Verify the identity of employee {employee_id} before enabling their account.")
            for admin in admins
        ])
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="That Employee ID or email is already in use.") from exc
    return {"message": "Registration submitted. An administrator must enable your account before you can sign in."}


@router.post("/forgot-password", status_code=status.HTTP_202_ACCEPTED)
def forgot_password(payload: AccountIdentity, db: Session = Depends(get_db)):
    account = db.query(Employee).filter_by(
        employee_id=payload.employee_id.upper(), email=payload.email.lower(), is_active=True,
    ).first()
    if account:
        message = f"{PASSWORD_RESET_PREFIX}{account.employee_id}{PASSWORD_RESET_SUFFIX}"
        recent = db.query(Notification.id).filter(
            Notification.event_type == PASSWORD_RESET_EVENT,
            Notification.message == message,
            Notification.delivery_status != "resolved",
            Notification.created_at >= utcnow() - timedelta(hours=1),
        ).first()
        if recent is None:
            admins = db.query(Employee.id).filter_by(role=UserRole.ADMIN.value, is_active=True).all()
            db.add_all([
                Notification(recipient_pk=admin.id, event_type=PASSWORD_RESET_EVENT,
                             title="Password reset requested", message=message)
                for admin in admins
            ])
            db.commit()
    return {"message": "If the details match an active account, an administrator will receive your reset request."}


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    emp_code = payload.employee_id.strip().upper()
    user = (
        db.query(Employee)
        .options(
            joinedload(Employee.department),
            joinedload(Employee.manager_profile),
            joinedload(Employee.technician_profile),
        )
        .filter(Employee.employee_id == emp_code)
        .first()
    )
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Employee ID or password.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This employee account has been deactivated. Contact System Admin.",
        )
    if user.role == UserRole.MANAGER.value and not user.is_it_manager:
        raise HTTPException(status_code=403, detail="Manager access is limited to the IT department.")

    token = create_access_token({
        "sub": user.employee_id, "role": user.role, "pwd": password_fingerprint(user.password_hash),
    })
    return TokenResponse(
        access_token=token,
        user=EmployeeSummary.model_validate(user),
    )


@router.get("/me", response_model=EmployeeSummary)
def get_me(
    current_user: Employee = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user = (
        db.query(Employee)
        .options(
            joinedload(Employee.department),
            joinedload(Employee.manager_profile),
            joinedload(Employee.technician_profile),
        )
        .filter(Employee.id == current_user.id)
        .first()
    )
    return EmployeeSummary.model_validate(user)


@router.post("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    current_user: Employee = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )
    if payload.current_password == payload.new_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must differ from current password.",
        )
    current_user.password_hash = hash_password(payload.new_password)
    complete_password_reset_requests(db, current_user.employee_id)
    db.commit()
    token = create_access_token({
        "sub": current_user.employee_id, "role": current_user.role,
        "pwd": password_fingerprint(current_user.password_hash),
    })
    return {"message": "Password updated successfully.", "access_token": token}
