from datetime import datetime, timezone
from enum import Enum
from typing import Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class UserRole(str, Enum):
    EMPLOYEE = "employee"
    MANAGER = "manager"
    TECHNICIAN = "technician"
    DEPT_HEAD = "dept_head"
    ADMIN = "admin"


class Priority(str, Enum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


class ComplaintStatus(str, Enum):
    SUBMITTED = "submitted"
    UNDER_VERIFICATION = "under_verification"
    APPROVED = "approved"
    REJECTED = "rejected"
    MORE_INFO_REQUIRED = "more_info_required"
    ASSIGNED = "assigned"
    ACCEPTED = "accepted"
    IN_PROGRESS = "in_progress"
    ON_HOLD = "on_hold"
    WAITING_FOR_PARTS = "waiting_for_parts"
    RESOLVED = "resolved"
    NOT_RESOLVED = "not_resolved"
    EMPLOYEE_CONFIRMATION = "employee_confirmation"
    CLOSED = "closed"
    REOPENED = "reopened"


class PhotoType(str, Enum):
    BEFORE = "before"
    AFTER = "after"
    PROGRESS = "progress"
    INFO = "info"


class Department(Base):
    __tablename__ = "departments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    code: Mapped[str] = mapped_column(String(20), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    escalation_email: Mapped[Optional[str]] = mapped_column(String(180), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    employees: Mapped[list["Employee"]] = relationship("Employee", back_populates="department")
    managers: Mapped[list["Manager"]] = relationship("Manager", back_populates="managed_department")


class Employee(Base):
    __tablename__ = "employees"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    employee_id: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(140), nullable=False)
    email: Mapped[str] = mapped_column(String(180), unique=True, nullable=False, index=True)
    phone: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    department_id: Mapped[int] = mapped_column(ForeignKey("departments.id"), nullable=False, index=True)
    designation: Mapped[str] = mapped_column(String(120), nullable=False, default="Staff")
    role: Mapped[str] = mapped_column(String(30), nullable=False, default=UserRole.EMPLOYEE.value, index=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    department: Mapped["Department"] = relationship("Department", back_populates="employees")
    manager_profile: Mapped[Optional["Manager"]] = relationship(
        "Manager", back_populates="employee", uselist=False, cascade="all, delete-orphan"
    )
    technician_profile: Mapped[Optional["Technician"]] = relationship(
        "Technician", back_populates="employee", uselist=False, cascade="all, delete-orphan"
    )
    submitted_complaints: Mapped[list["Complaint"]] = relationship(
        "Complaint",
        back_populates="reporter",
        foreign_keys="Complaint.employee_pk",
    )
    notifications: Mapped[list["Notification"]] = relationship(
        "Notification", back_populates="recipient", cascade="all, delete-orphan"
    )

    @property
    def is_it_manager(self) -> bool:
        return self.role == UserRole.MANAGER.value and self.department.code == "IT" and self.department.is_active


class AccountRegistration(Base):
    __tablename__ = "account_registrations"

    employee_pk: Mapped[int] = mapped_column(ForeignKey("employees.id"), primary_key=True)
    reviewed_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)


class Manager(Base):
    __tablename__ = "managers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    employee_pk: Mapped[int] = mapped_column(ForeignKey("employees.id"), unique=True, nullable=False)
    managed_department_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("departments.id"), nullable=True
    )
    escalation_level: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    can_approve_critical: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    employee: Mapped["Employee"] = relationship("Employee", back_populates="manager_profile")
    managed_department: Mapped[Optional["Department"]] = relationship(
        "Department", back_populates="managers"
    )


class Technician(Base):
    __tablename__ = "technicians"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    employee_pk: Mapped[int] = mapped_column(ForeignKey("employees.id"), unique=True, nullable=False)
    team_name: Mapped[str] = mapped_column(String(120), nullable=False)
    specialty: Mapped[str] = mapped_column(String(160), nullable=False)
    is_available: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    max_active_tasks: Mapped[int] = mapped_column(Integer, default=8, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    employee: Mapped["Employee"] = relationship("Employee", back_populates="technician_profile")


class Category(Base):
    __tablename__ = "categories"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    slug: Mapped[str] = mapped_column(String(60), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    icon: Mapped[str] = mapped_column(String(50), default="wrench", nullable=False)
    default_department_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("departments.id"), nullable=True
    )
    default_team_name: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    requires_safety_notice: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    default_department: Mapped[Optional["Department"]] = relationship("Department")


class SlaRule(Base):
    __tablename__ = "sla_rules"
    __table_args__ = (UniqueConstraint("category_id", "priority", name="uq_sla_category_priority"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    category_id: Mapped[Optional[int]] = mapped_column(ForeignKey("categories.id"), nullable=True)
    priority: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    verify_within_hours: Mapped[float] = mapped_column(Float, nullable=False, default=4.0)
    resolve_within_hours: Mapped[float] = mapped_column(Float, nullable=False, default=24.0)
    escalate_to_role: Mapped[str] = mapped_column(String(30), nullable=False, default="dept_head")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    category: Mapped[Optional["Category"]] = relationship("Category")


class Asset(Base):
    __tablename__ = "assets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    asset_code: Mapped[str] = mapped_column(String(50), unique=True, nullable=False, index=True)
    qr_payload: Mapped[str] = mapped_column(String(120), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    category_id: Mapped[int] = mapped_column(ForeignKey("categories.id"), nullable=False)
    building: Mapped[str] = mapped_column(String(100), nullable=False)
    floor: Mapped[str] = mapped_column(String(50), nullable=False)
    room: Mapped[str] = mapped_column(String(80), nullable=False)
    workstation: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    serial_number: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    status: Mapped[str] = mapped_column(String(40), default="operational", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    category: Mapped["Category"] = relationship("Category")


class AssetRegistrationRequest(Base):
    __tablename__ = "asset_registration_requests"

    id: Mapped[int] = mapped_column(primary_key=True)
    asset_code: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)
    details: Mapped[dict] = mapped_column(JSON, nullable=False)
    requester_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    requester: Mapped["Employee"] = relationship("Employee")


class Complaint(Base):
    __tablename__ = "complaints"
    __table_args__ = (
        Index("ix_complaints_target_dept_status", "target_department_id", "status"),
        Index("ix_complaints_emp_created", "employee_pk", "created_at"),
        Index("ix_complaints_tech_status", "assigned_technician_pk", "status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    complaint_code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    employee_pk: Mapped[int] = mapped_column(ForeignKey("employees.id"), nullable=False, index=True)
    reporter_department_id: Mapped[int] = mapped_column(
        ForeignKey("departments.id"), nullable=False, index=True
    )
    target_department_id: Mapped[int] = mapped_column(
        ForeignKey("departments.id"), nullable=False, index=True
    )
    category_id: Mapped[int] = mapped_column(ForeignKey("categories.id"), nullable=False, index=True)
    asset_id: Mapped[Optional[int]] = mapped_column(ForeignKey("assets.id"), nullable=True)

    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    priority: Mapped[str] = mapped_column(String(20), nullable=False, default=Priority.MEDIUM.value, index=True)

    location_building: Mapped[str] = mapped_column(String(100), nullable=False)
    location_floor: Mapped[str] = mapped_column(String(60), nullable=False)
    location_room: Mapped[str] = mapped_column(String(100), nullable=False)
    location_workstation: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    location_notes: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    gps_lat: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    gps_lng: Mapped[Optional[float]] = mapped_column(Float, nullable=True)

    status: Mapped[str] = mapped_column(
        String(40), nullable=False, default=ComplaintStatus.SUBMITTED.value, index=True
    )
    verified_by_pk: Mapped[Optional[int]] = mapped_column(ForeignKey("employees.id"), nullable=True)
    verified_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    rejection_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    assigned_technician_pk: Mapped[Optional[int]] = mapped_column(
        ForeignKey("employees.id"), nullable=True, index=True
    )
    assigned_team: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    assigned_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    accepted_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    started_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    resolved_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    closed_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    reopened_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    resolution_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    parts_required: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    sla_verify_due_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    sla_resolve_due_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True, index=True)
    is_escalated: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)
    escalated_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)

    reporter: Mapped["Employee"] = relationship(
        "Employee", back_populates="submitted_complaints", foreign_keys=[employee_pk]
    )
    reporter_department: Mapped["Department"] = relationship(
        "Department", foreign_keys=[reporter_department_id]
    )
    target_department: Mapped["Department"] = relationship(
        "Department", foreign_keys=[target_department_id]
    )
    category: Mapped["Category"] = relationship("Category")
    asset: Mapped[Optional["Asset"]] = relationship("Asset")
    verified_by: Mapped[Optional["Employee"]] = relationship("Employee", foreign_keys=[verified_by_pk])
    assigned_technician: Mapped[Optional["Employee"]] = relationship(
        "Employee", foreign_keys=[assigned_technician_pk]
    )
    photos: Mapped[list["ComplaintPhoto"]] = relationship(
        "ComplaintPhoto", back_populates="complaint", cascade="all, delete-orphan", order_by="ComplaintPhoto.created_at"
    )
    assignments: Mapped[list["Assignment"]] = relationship(
        "Assignment", back_populates="complaint", cascade="all, delete-orphan", order_by="Assignment.assigned_at"
    )
    status_history: Mapped[list["StatusHistory"]] = relationship(
        "StatusHistory", back_populates="complaint", cascade="all, delete-orphan", order_by="StatusHistory.created_at"
    )
    comments: Mapped[list["ComplaintComment"]] = relationship(
        "ComplaintComment", back_populates="complaint", cascade="all, delete-orphan", order_by="ComplaintComment.created_at"
    )
    feedback: Mapped[Optional["Feedback"]] = relationship(
        "Feedback", back_populates="complaint", uselist=False, cascade="all, delete-orphan"
    )
    contact_override: Mapped[Optional["ComplaintContact"]] = relationship(
        cascade="all, delete-orphan", single_parent=True
    )

    @property
    def contact_email(self) -> Optional[str]:
        if self.contact_override and self.contact_override.email:
            return self.contact_override.email
        return self.reporter.email if self.reporter else None

    @property
    def contact_phone(self) -> Optional[str]:
        if self.contact_override and self.contact_override.phone:
            return self.contact_override.phone
        return self.reporter.phone if self.reporter else None

    @property
    def approved_at(self) -> Optional[datetime]:
        return next(
            (entry.created_at for entry in reversed(self.status_history)
             if entry.new_status == ComplaintStatus.APPROVED.value),
            None,
        )


class ComplaintContact(Base):
    __tablename__ = "complaint_contacts"

    complaint_id: Mapped[int] = mapped_column(ForeignKey("complaints.id"), primary_key=True)
    email: Mapped[Optional[str]] = mapped_column(String(180))
    phone: Mapped[Optional[str]] = mapped_column(String(40))


class ComplaintPhoto(Base):
    __tablename__ = "complaint_photos"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    complaint_id: Mapped[int] = mapped_column(ForeignKey("complaints.id"), nullable=False, index=True)
    uploaded_by_pk: Mapped[int] = mapped_column(ForeignKey("employees.id"), nullable=False)
    photo_type: Mapped[str] = mapped_column(String(20), nullable=False, default=PhotoType.BEFORE.value)
    file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    original_name: Mapped[str] = mapped_column(String(255), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(80), nullable=False)
    file_size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    caption: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    complaint: Mapped["Complaint"] = relationship("Complaint", back_populates="photos")
    uploaded_by: Mapped["Employee"] = relationship("Employee")


class Assignment(Base):
    __tablename__ = "assignments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    complaint_id: Mapped[int] = mapped_column(ForeignKey("complaints.id"), nullable=False, index=True)
    technician_pk: Mapped[int] = mapped_column(ForeignKey("employees.id"), nullable=False, index=True)
    assigned_by_pk: Mapped[int] = mapped_column(ForeignKey("employees.id"), nullable=False)
    team_name: Mapped[str] = mapped_column(String(120), nullable=False)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    assigned_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    accepted_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    unassigned_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)

    complaint: Mapped["Complaint"] = relationship("Complaint", back_populates="assignments")
    technician: Mapped["Employee"] = relationship("Employee", foreign_keys=[technician_pk])
    assigned_by: Mapped["Employee"] = relationship("Employee", foreign_keys=[assigned_by_pk])


class StatusHistory(Base):
    __tablename__ = "status_history"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    complaint_id: Mapped[int] = mapped_column(ForeignKey("complaints.id"), nullable=False, index=True)
    previous_status: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    new_status: Mapped[str] = mapped_column(String(40), nullable=False)
    changed_by_pk: Mapped[int] = mapped_column(ForeignKey("employees.id"), nullable=False)
    comments: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    complaint: Mapped["Complaint"] = relationship("Complaint", back_populates="status_history")
    changed_by: Mapped["Employee"] = relationship("Employee")


class ComplaintComment(Base):
    __tablename__ = "complaint_comments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    complaint_id: Mapped[int] = mapped_column(ForeignKey("complaints.id"), nullable=False, index=True)
    author_pk: Mapped[int] = mapped_column(ForeignKey("employees.id"), nullable=False)
    comment_type: Mapped[str] = mapped_column(String(30), nullable=False, default="note")
    is_internal: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    complaint: Mapped["Complaint"] = relationship("Complaint", back_populates="comments")
    author: Mapped["Employee"] = relationship("Employee")


class Notification(Base):
    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    recipient_pk: Mapped[int] = mapped_column(ForeignKey("employees.id"), nullable=False, index=True)
    complaint_id: Mapped[Optional[int]] = mapped_column(ForeignKey("complaints.id"), nullable=True, index=True)
    event_type: Mapped[str] = mapped_column(String(60), nullable=False)
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    channel: Mapped[str] = mapped_column(String(20), nullable=False, default="in_app")
    delivery_status: Mapped[str] = mapped_column(String(20), nullable=False, default="delivered")
    is_read: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False, index=True)
    read_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)

    recipient: Mapped["Employee"] = relationship("Employee", back_populates="notifications")


class Feedback(Base):
    __tablename__ = "feedback"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    complaint_id: Mapped[int] = mapped_column(ForeignKey("complaints.id"), unique=True, nullable=False)
    employee_pk: Mapped[int] = mapped_column(ForeignKey("employees.id"), nullable=False)
    rating: Mapped[int] = mapped_column(Integer, nullable=False)
    timeliness_rating: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    quality_rating: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    comments: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    complaint: Mapped["Complaint"] = relationship("Complaint", back_populates="feedback")
    employee: Mapped["Employee"] = relationship("Employee")
