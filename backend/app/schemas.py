from datetime import datetime
from typing import Annotated, Optional

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, field_validator

from app.models import ComplaintStatus, PhotoType, Priority, UserRole


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# --- Auth & User Schemas ---

class LoginRequest(BaseModel):
    employee_id: str = Field(..., min_length=2, max_length=40)
    password: str = Field(..., min_length=4, max_length=128)


def check_password_bytes(password: str) -> str:
    if len(password.encode("utf-8")) > 72:
        raise ValueError("Password must be at most 72 bytes.")
    return password


NewPassword = Annotated[str, AfterValidator(check_password_bytes)]


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=4, max_length=128)
    new_password: NewPassword = Field(min_length=6, max_length=72)


class AccountIdentity(BaseModel):
    employee_id: str = Field(min_length=2, max_length=40)
    email: str = Field(max_length=180, pattern=r"^[^\s@]+@[^\s@]+$")

    @field_validator("employee_id", "email", mode="before")
    @classmethod
    def strip_identity(cls, value):
        return value.strip() if isinstance(value, str) else value


class NewPasswordRequest(BaseModel):
    password: NewPassword = Field(min_length=8, max_length=72)


class RegistrationRequest(AccountIdentity, NewPasswordRequest):
    full_name: str = Field(min_length=2, max_length=140)
    department_id: int

    @field_validator("full_name", mode="before")
    @classmethod
    def strip_name(cls, value):
        return value.strip() if isinstance(value, str) else value


class DepartmentOut(ORMModel):
    id: int
    code: str
    name: str
    description: Optional[str] = None
    escalation_email: Optional[str] = None
    is_active: bool


class DepartmentCreate(BaseModel):
    code: str = Field(..., min_length=2, max_length=20)
    name: str = Field(..., min_length=2, max_length=120)
    description: Optional[str] = None
    escalation_email: Optional[str] = None


class ManagerProfileOut(ORMModel):
    id: int
    managed_department_id: Optional[int] = None
    escalation_level: int
    can_approve_critical: bool


class TechnicianProfileOut(ORMModel):
    id: int
    team_name: str
    specialty: str
    is_available: bool
    max_active_tasks: int


class EmployeeSummary(ORMModel):
    id: int
    employee_id: str
    full_name: str
    email: str
    phone: Optional[str] = None
    department_id: int
    department: Optional[DepartmentOut] = None
    designation: str
    role: str
    is_active: bool
    manager_profile: Optional[ManagerProfileOut] = None
    technician_profile: Optional[TechnicianProfileOut] = None


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: EmployeeSummary


class PasswordResetRequestOut(BaseModel):
    employee: EmployeeSummary
    requested_at: datetime


class EmployeeCreate(BaseModel):
    employee_id: str = Field(..., min_length=2, max_length=40)
    full_name: str = Field(..., min_length=2, max_length=140)
    email: str = Field(..., min_length=5, max_length=180)
    phone: Optional[str] = None
    department_id: int
    designation: str = Field(default="Staff", max_length=120)
    role: UserRole = UserRole.EMPLOYEE
    password: NewPassword = Field(min_length=6, max_length=72)
    team_name: Optional[str] = None
    specialty: Optional[str] = None
    managed_department_id: Optional[int] = Field(default=None, gt=0)
    escalation_level: int = 1


class EmployeeUpdate(BaseModel):
    full_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    department_id: Optional[int] = None
    managed_department_id: Optional[int] = Field(default=None, gt=0)
    designation: Optional[str] = None
    role: Optional[UserRole] = None
    is_active: Optional[bool] = None
    team_name: Optional[str] = None
    specialty: Optional[str] = None
    is_available: Optional[bool] = None


# --- Categories, SLA, Assets ---

class CategoryOut(ORMModel):
    id: int
    slug: str
    name: str
    description: Optional[str] = None
    icon: str
    default_department_id: Optional[int] = None
    default_department: Optional[DepartmentOut] = None
    default_team_name: Optional[str] = None
    requires_safety_notice: bool
    is_active: bool
    sort_order: int


class CategoryCreate(BaseModel):
    slug: str = Field(..., min_length=2, max_length=60)
    name: str = Field(..., min_length=2, max_length=120)
    description: Optional[str] = None
    icon: str = "wrench"
    default_department_id: Optional[int] = None
    default_team_name: Optional[str] = None
    requires_safety_notice: bool = False
    sort_order: int = 0


class CategoryUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    icon: Optional[str] = None
    default_department_id: Optional[int] = None
    default_team_name: Optional[str] = None
    requires_safety_notice: Optional[bool] = None
    is_active: Optional[bool] = None
    sort_order: Optional[int] = None


class SlaRuleOut(ORMModel):
    id: int
    category_id: Optional[int] = None
    category: Optional[CategoryOut] = None
    priority: str
    verify_within_hours: float
    resolve_within_hours: float
    escalate_to_role: str
    is_active: bool


class SlaRuleUpdate(BaseModel):
    verify_within_hours: float = Field(..., gt=0, le=720)
    resolve_within_hours: float = Field(..., gt=0, le=2160)
    escalate_to_role: str = "dept_head"
    is_active: bool = True


class AssetOut(ORMModel):
    id: int
    asset_code: str
    qr_payload: str
    name: str
    category_id: int
    category: Optional[CategoryOut] = None
    building: str
    floor: str
    room: str
    workstation: Optional[str] = None
    serial_number: Optional[str] = None
    status: str


class AssetCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    asset_code: str = Field(..., min_length=2, max_length=50)
    name: str = Field(..., min_length=2, max_length=160)
    category_id: int
    building: str = Field(..., min_length=1, max_length=100)
    floor: str = Field(..., min_length=1, max_length=50)
    room: str = Field(..., min_length=1, max_length=80)
    workstation: Optional[str] = Field(default=None, max_length=80)
    serial_number: Optional[str] = Field(default=None, max_length=100)


class AssetRegistrationRequestOut(ORMModel):
    id: int
    details: AssetCreate
    requester: EmployeeSummary
    created_at: datetime


# --- Complaints & Workflow Schemas ---

class ComplaintCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    contact_email: str = Field(max_length=180, pattern=r"^[^\s@]+@[^\s@]+$")
    contact_phone: str = Field(max_length=40, pattern=r"^[0-9+().#\- xX]*[0-9][0-9+().#\- xX]*$")
    category_id: int
    title: str = Field(..., min_length=4, max_length=200)
    description: str = Field(default="", max_length=4000)
    priority: Priority = Priority.MEDIUM
    location_building: str = Field(..., min_length=1, max_length=100)
    location_floor: str = Field(..., min_length=1, max_length=60)
    location_room: str = Field(..., min_length=1, max_length=100)
    location_workstation: Optional[str] = Field(default=None, max_length=100)
    location_notes: Optional[str] = Field(default=None, max_length=255)
    gps_lat: Optional[float] = None
    gps_lng: Optional[float] = None
    asset_id: Optional[int] = None


class ComplaintPhotoOut(ORMModel):
    id: int
    complaint_id: int
    uploaded_by_pk: int
    photo_type: str
    file_name: str
    original_name: str
    mime_type: str
    file_size_bytes: int
    caption: Optional[str] = None
    created_at: datetime
    url: Optional[str] = None


class StatusHistoryOut(ORMModel):
    id: int
    complaint_id: int
    previous_status: Optional[str] = None
    new_status: str
    changed_by_pk: int
    changed_by: Optional[EmployeeSummary] = None
    comments: Optional[str] = None
    created_at: datetime


class AssignmentOut(ORMModel):
    id: int
    complaint_id: int
    technician_pk: int
    technician: Optional[EmployeeSummary] = None
    assigned_by_pk: int
    assigned_by: Optional[EmployeeSummary] = None
    team_name: str
    notes: Optional[str] = None
    is_active: bool
    assigned_at: datetime
    accepted_at: Optional[datetime] = None
    unassigned_at: Optional[datetime] = None


class ComplaintCommentCreate(BaseModel):
    body: str = Field(..., min_length=2, max_length=2000)
    comment_type: str = "note"
    is_internal: bool = False


class ComplaintCommentOut(ORMModel):
    id: int
    complaint_id: int
    author_pk: int
    author: Optional[EmployeeSummary] = None
    comment_type: str
    is_internal: bool
    body: str
    created_at: datetime


class FeedbackOut(ORMModel):
    id: int
    complaint_id: int
    employee_pk: int
    rating: int
    timeliness_rating: Optional[int] = None
    quality_rating: Optional[int] = None
    comments: Optional[str] = None
    created_at: datetime


class ComplaintSummary(ORMModel):
    id: int
    complaint_code: str
    title: str
    description: str
    priority: str
    status: str
    location_building: str
    location_floor: str
    location_room: str
    location_workstation: Optional[str] = None
    location_notes: Optional[str] = None
    reopened_count: int
    is_escalated: bool
    escalated_at: Optional[datetime] = None
    sla_verify_due_at: Optional[datetime] = None
    sla_resolve_due_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
    verified_at: Optional[datetime] = None
    assigned_at: Optional[datetime] = None
    accepted_at: Optional[datetime] = None
    started_at: Optional[datetime] = None
    resolved_at: Optional[datetime] = None
    closed_at: Optional[datetime] = None
    reporter: Optional[EmployeeSummary] = None
    reporter_department: Optional[DepartmentOut] = None
    target_department: Optional[DepartmentOut] = None
    category: Optional[CategoryOut] = None
    asset: Optional[AssetOut] = None
    assigned_technician: Optional[EmployeeSummary] = None
    assigned_team: Optional[str] = None
    photo_count: int = 0
    is_overdue: bool = False


class ComplaintDetail(ComplaintSummary):
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None
    approved_at: Optional[datetime] = None
    gps_lat: Optional[float] = None
    gps_lng: Optional[float] = None
    rejection_reason: Optional[str] = None
    resolution_notes: Optional[str] = None
    parts_required: Optional[str] = None
    verified_by: Optional[EmployeeSummary] = None
    photos: list[ComplaintPhotoOut] = []
    assignments: list[AssignmentOut] = []
    status_history: list[StatusHistoryOut] = []
    comments: list[ComplaintCommentOut] = []
    feedback: Optional[FeedbackOut] = None


# --- Workflow Action Payloads ---

class VerifyActionRequest(BaseModel):
    action: str = Field(..., pattern="^(start_review|approve|reject|request_info)$")
    priority: Optional[Priority] = None
    target_department_id: Optional[int] = None
    comments: Optional[str] = Field(default=None, max_length=2000)
    rejection_reason: Optional[str] = Field(default=None, max_length=2000)


class InfoResponseRequest(BaseModel):
    message: str = Field(..., min_length=2, max_length=2000)


class PriorityUpdateRequest(BaseModel):
    priority: Priority


class AssignRequest(BaseModel):
    technician_pk: int
    team_name: Optional[str] = Field(default=None, max_length=120)
    notes: Optional[str] = Field(default=None, max_length=2000)
    priority: Optional[Priority] = None


class TechnicianStatusRequest(BaseModel):
    status: ComplaintStatus
    comments: Optional[str] = Field(default=None, max_length=2000)
    parts_required: Optional[str] = Field(default=None, max_length=2000)
    resolution_notes: Optional[str] = Field(default=None, max_length=4000)


class EmployeeConfirmRequest(BaseModel):
    confirmed: bool
    comments: Optional[str] = Field(default=None, max_length=2000)
    rating: Optional[int] = Field(default=None, ge=1, le=5)
    timeliness_rating: Optional[int] = Field(default=None, ge=1, le=5)
    quality_rating: Optional[int] = Field(default=None, ge=1, le=5)
    feedback_comments: Optional[str] = Field(default=None, max_length=2000)


class FeedbackCreate(BaseModel):
    rating: int = Field(..., ge=1, le=5)
    timeliness_rating: Optional[int] = Field(default=None, ge=1, le=5)
    quality_rating: Optional[int] = Field(default=None, ge=1, le=5)
    comments: Optional[str] = Field(default=None, max_length=2000)


# --- Notifications, Triage, Analytics ---

class NotificationOut(ORMModel):
    id: int
    recipient_pk: int
    complaint_id: Optional[int] = None
    event_type: str
    title: str
    message: str
    channel: str
    delivery_status: str
    is_read: bool
    created_at: datetime
    read_at: Optional[datetime] = None


class TriageSuggestionRequest(BaseModel):
    title: str = ""
    description: str = ""


class TriageSuggestionResponse(BaseModel):
    suggested_category_id: Optional[int] = None
    suggested_category_name: Optional[str] = None
    suggested_priority: str
    safety_alert: bool
    safety_message: Optional[str] = None
    confidence_note: str


class EscalationRunResponse(BaseModel):
    checked_at: datetime
    newly_escalated_count: int
    escalated_complaint_codes: list[str]
