from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session, joinedload

from app.config import settings
from app.database import get_db
from app.models import Employee
from app.schemas import ChangePasswordRequest, EmployeeSummary, LoginRequest, TokenResponse
from app.security import create_access_token, get_current_user, hash_password, verify_password

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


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

    token = create_access_token({"sub": user.employee_id, "role": user.role})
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


@router.get("/demo-accounts", response_model=list[EmployeeSummary])
def get_demo_accounts(db: Session = Depends(get_db)):
    if settings.environment != "development":
        return []
    users = (
        db.query(Employee)
        .options(
            joinedload(Employee.department),
            joinedload(Employee.manager_profile),
            joinedload(Employee.technician_profile),
        )
        .filter(Employee.is_active.is_(True))
        .order_by(Employee.id.asc())
        .all()
    )
    return [EmployeeSummary.model_validate(u) for u in users]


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
    db.commit()
    return {"message": "Password updated successfully."}
