from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Employee, Notification, UserRole, utcnow
from app.schemas import EscalationRunResponse, NotificationOut
from app.security import get_current_user, require_roles
from app.services import run_escalation_sweep

router = APIRouter(prefix="/api/notifications", tags=["Notifications & Escalations"])


@router.get("")
def list_notifications(
    unread_only: bool = False,
    limit: int = 50,
    current_user: Employee = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(Notification).filter(Notification.recipient_pk == current_user.id)
    unread_count = (
        db.query(Notification)
        .filter(Notification.recipient_pk == current_user.id, Notification.is_read.is_(False))
        .count()
    )
    if unread_only:
        q = q.filter(Notification.is_read.is_(False))
    rows = q.order_by(Notification.created_at.desc()).limit(min(limit, 100)).all()
    return {
        "unread_count": unread_count,
        "items": [NotificationOut.model_validate(n) for n in rows],
    }


@router.post("/{notification_id}/read", response_model=NotificationOut)
def mark_notification_read(
    notification_id: int,
    current_user: Employee = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    notif = (
        db.query(Notification)
        .filter(
            Notification.id == notification_id,
            Notification.recipient_pk == current_user.id,
        )
        .first()
    )
    if notif is None:
        raise HTTPException(status_code=404, detail="Notification not found.")
    if not notif.is_read:
        db.query(Notification).filter_by(
            id=notification_id, recipient_pk=current_user.id, is_read=False,
        ).update({"is_read": True, "read_at": utcnow(), "delivery_status": "read"})
        db.commit()
        db.refresh(notif)
    return NotificationOut.model_validate(notif)


@router.post("/read-all")
def mark_all_notifications_read(
    current_user: Employee = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    now = utcnow()
    updated = (
        db.query(Notification)
        .filter(
            Notification.recipient_pk == current_user.id,
            Notification.is_read.is_(False),
        )
        .update({"is_read": True, "read_at": now, "delivery_status": "read"})
    )
    db.commit()
    return {"marked_read": updated}


@router.post("/escalate", response_model=EscalationRunResponse)
def trigger_escalation_check(
    _user: Employee = Depends(
        require_roles(UserRole.DEPT_HEAD.value, UserRole.ADMIN.value)
    ),
    db: Session = Depends(get_db),
):
    codes = run_escalation_sweep(db)
    return EscalationRunResponse(
        checked_at=utcnow(),
        newly_escalated_count=len(codes),
        escalated_complaint_codes=codes,
    )
