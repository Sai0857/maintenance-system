import csv
from collections import defaultdict
from datetime import timedelta
from io import BytesIO, StringIO
from typing import Optional

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from openpyxl import Workbook
from openpyxl.cell import WriteOnlyCell
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter
from sqlalchemy.orm import Session, joinedload, selectinload

from app.database import get_db
from app.models import (
    Category,
    Complaint,
    ComplaintStatus,
    Department,
    Employee,
    Feedback,
    UserRole,
    utcnow,
)
from app.security import require_roles
from app.services import is_complaint_overdue

router = APIRouter(prefix="/api/analytics", tags=["Analytics & Reports"])


def _hours_between(start, end) -> Optional[float]:
    if start is None or end is None:
        return None
    diff = (end - start).total_seconds() / 3600.0
    return round(max(diff, 0.0), 2)


def _avg(values: list[float]) -> Optional[float]:
    if not values:
        return None
    return round(sum(values) / len(values), 2)


def _load_scoped_complaints(
    db: Session,
    current_user: Employee,
    department_id: Optional[int] = None,
    category_id: Optional[int] = None,
    days: Optional[int] = None,
    include_status_history: bool = False,
) -> list[Complaint]:
    q = db.query(Complaint).options(
        joinedload(Complaint.reporter),
        joinedload(Complaint.reporter_department),
        joinedload(Complaint.target_department),
        joinedload(Complaint.category),
        joinedload(Complaint.asset),
        joinedload(Complaint.assigned_technician).joinedload(Employee.technician_profile),
        joinedload(Complaint.feedback),
    )
    if include_status_history:
        q = q.options(selectinload(Complaint.status_history), joinedload(Complaint.contact_override))

    if current_user.role == UserRole.MANAGER.value:
        managed_dept_id = (
            current_user.manager_profile.managed_department_id
            if current_user.manager_profile
            else None
        )
        if managed_dept_id is not None:
            q = q.filter(
                (Complaint.target_department_id == managed_dept_id)
                | (Complaint.reporter_department_id == managed_dept_id)
            )

    if department_id:
        q = q.filter(
            (Complaint.target_department_id == department_id)
            | (Complaint.reporter_department_id == department_id)
        )
    if category_id:
        q = q.filter(Complaint.category_id == category_id)
    if days:
        cutoff = utcnow() - timedelta(days=days)
        q = q.filter(Complaint.created_at >= cutoff)

    return q.order_by(Complaint.created_at.desc()).all()


@router.get("/overview")
def get_analytics_overview(
    department_id: Optional[int] = None,
    category_id: Optional[int] = None,
    days: Optional[int] = Query(default=None, ge=1, le=365),
    current_user: Employee = Depends(
        require_roles(UserRole.MANAGER.value, UserRole.DEPT_HEAD.value, UserRole.ADMIN.value)
    ),
    db: Session = Depends(get_db),
):
    complaints = _load_scoped_complaints(db, current_user, department_id, category_id, days)
    now = utcnow()

    total = len(complaints)
    pending_verification_statuses = {
        ComplaintStatus.SUBMITTED.value,
        ComplaintStatus.UNDER_VERIFICATION.value,
        ComplaintStatus.MORE_INFO_REQUIRED.value,
        ComplaintStatus.REOPENED.value,
    }
    in_progress_statuses = {
        ComplaintStatus.APPROVED.value,
        ComplaintStatus.ASSIGNED.value,
        ComplaintStatus.ACCEPTED.value,
        ComplaintStatus.IN_PROGRESS.value,
        ComplaintStatus.ON_HOLD.value,
        ComplaintStatus.WAITING_FOR_PARTS.value,
    }

    pending_verification = sum(1 for c in complaints if c.status in pending_verification_statuses)
    in_progress = sum(1 for c in complaints if c.status in in_progress_statuses)
    awaiting_confirmation = sum(
        1 for c in complaints
        if c.status in {ComplaintStatus.RESOLVED.value, ComplaintStatus.EMPLOYEE_CONFIRMATION.value}
    )
    closed = sum(1 for c in complaints if c.status == ComplaintStatus.CLOSED.value)
    rejected = sum(1 for c in complaints if c.status == ComplaintStatus.REJECTED.value)
    overdue_count = sum(1 for c in complaints if is_complaint_overdue(c, now))
    escalated_count = sum(1 for c in complaints if c.is_escalated)
    reopened_count = sum(1 for c in complaints if c.reopened_count > 0)

    verify_hours = [h for c in complaints if (h := _hours_between(c.created_at, c.verified_at)) is not None]
    accept_hours = [h for c in complaints if (h := _hours_between(c.assigned_at, c.accepted_at)) is not None]
    resolve_hours = [h for c in complaints if (h := _hours_between(c.created_at, c.resolved_at)) is not None]
    ratings = [float(c.feedback.rating) for c in complaints if c.feedback is not None]

    by_status = defaultdict(int)
    by_priority = defaultdict(int)
    by_category_map: dict[str, dict] = {}
    by_dept_map: dict[str, dict] = {}
    by_priority_resolve: dict[str, list[float]] = defaultdict(list)
    tech_stats_map: dict[int, dict] = {}
    hotspot_map: dict[str, dict] = {}

    for c in complaints:
        by_status[c.status] += 1
        by_priority[c.priority] += 1
        res_h = _hours_between(c.created_at, c.resolved_at)
        if res_h is not None:
            by_priority_resolve[c.priority].append(res_h)

        # Category breakdown
        cat_name = c.category.name if c.category else "Uncategorized"
        if cat_name not in by_category_map:
            by_category_map[cat_name] = {
                "category": cat_name,
                "count": 0,
                "open": 0,
                "overdue": 0,
                "_resolve_hours": [],
            }
        entry = by_category_map[cat_name]
        entry["count"] += 1
        if c.status not in {ComplaintStatus.CLOSED.value, ComplaintStatus.REJECTED.value}:
            entry["open"] += 1
        if is_complaint_overdue(c, now):
            entry["overdue"] += 1
        if res_h is not None:
            entry["_resolve_hours"].append(res_h)

        # Target department breakdown
        dept_name = c.target_department.name if c.target_department else "Unassigned"
        if dept_name not in by_dept_map:
            by_dept_map[dept_name] = {
                "department": dept_name,
                "total": 0,
                "open": 0,
                "overdue": 0,
                "closed": 0,
            }
        d_entry = by_dept_map[dept_name]
        d_entry["total"] += 1
        if c.status == ComplaintStatus.CLOSED.value:
            d_entry["closed"] += 1
        elif c.status != ComplaintStatus.REJECTED.value:
            d_entry["open"] += 1
        if is_complaint_overdue(c, now):
            d_entry["overdue"] += 1

        # Technician performance
        if c.assigned_technician is not None:
            tid = c.assigned_technician.id
            if tid not in tech_stats_map:
                tech_stats_map[tid] = {
                    "employee_id": c.assigned_technician.employee_id,
                    "full_name": c.assigned_technician.full_name,
                    "team_name": c.assigned_team or "Support",
                    "assigned_total": 0,
                    "active_tasks": 0,
                    "resolved_tasks": 0,
                    "_resolve_hours": [],
                    "_ratings": [],
                }
            ts = tech_stats_map[tid]
            ts["assigned_total"] += 1
            if c.status in in_progress_statuses:
                ts["active_tasks"] += 1
            if c.status in {ComplaintStatus.RESOLVED.value, ComplaintStatus.CLOSED.value}:
                ts["resolved_tasks"] += 1
            if res_h is not None:
                ts["_resolve_hours"].append(res_h)
            if c.feedback is not None:
                ts["_ratings"].append(float(c.feedback.rating))

        # Repeat location/asset hotspot
        if c.asset is not None:
            hk = f"ASSET:{c.asset.asset_code}"
            h_label = f"{c.asset.name} ({c.asset.asset_code})"
            h_loc = f"{c.location_building} · {c.location_room}"
        else:
            hk = f"LOC:{c.location_building}|{c.location_floor}|{c.location_room}"
            h_label = f"{c.location_building} — {c.location_room}"
            h_loc = c.location_floor
        if hk not in hotspot_map:
            hotspot_map[hk] = {
                "key": hk,
                "label": h_label,
                "sub_location": h_loc,
                "category": cat_name,
                "count": 0,
                "open_count": 0,
                "latest_at": c.created_at,
            }
        hs = hotspot_map[hk]
        hs["count"] += 1
        if c.status not in {ComplaintStatus.CLOSED.value, ComplaintStatus.REJECTED.value}:
            hs["open_count"] += 1
        if c.created_at > hs["latest_at"]:
            hs["latest_at"] = c.created_at

    by_category = []
    for item in by_category_map.values():
        hrs = item.pop("_resolve_hours")
        item["avg_resolve_hours"] = _avg(hrs)
        by_category.append(item)
    by_category.sort(key=lambda x: x["count"], reverse=True)

    technician_leaderboard = []
    for item in tech_stats_map.values():
        hrs = item.pop("_resolve_hours")
        rts = item.pop("_ratings")
        item["avg_resolve_hours"] = _avg(hrs)
        item["avg_rating"] = _avg(rts)
        technician_leaderboard.append(item)
    technician_leaderboard.sort(key=lambda x: x["resolved_tasks"], reverse=True)

    hotspots = sorted(hotspot_map.values(), key=lambda x: (x["count"], x["open_count"]), reverse=True)[:8]

    # 14-day trend
    trend_days = 14
    start_day = (now - timedelta(days=trend_days - 1)).date()
    trend_map = {}
    for i in range(trend_days):
        d = start_day + timedelta(days=i)
        trend_map[d.isoformat()] = {"date": d.isoformat(), "submitted": 0, "resolved": 0}
    for c in complaints:
        sd = c.created_at.date().isoformat()
        if sd in trend_map:
            trend_map[sd]["submitted"] += 1
        if c.resolved_at:
            rd = c.resolved_at.date().isoformat()
            if rd in trend_map:
                trend_map[rd]["resolved"] += 1

    resolve_by_priority = [
        {"priority": p, "count": by_priority.get(p, 0), "avg_resolve_hours": _avg(by_priority_resolve[p])}
        for p in ["critical", "high", "medium", "low"]
    ]

    return {
        "kpis": {
            "total_complaints": total,
            "open_complaints": total - closed - rejected,
            "pending_verification": pending_verification,
            "in_progress": in_progress,
            "awaiting_confirmation": awaiting_confirmation,
            "closed_complaints": closed,
            "rejected_complaints": rejected,
            "overdue_count": overdue_count,
            "overdue_pct": round((overdue_count / total) * 100, 1) if total else 0.0,
            "escalated_count": escalated_count,
            "reopened_count": reopened_count,
            "reopened_rate_pct": round((reopened_count / total) * 100, 1) if total else 0.0,
            "avg_verify_hours": _avg(verify_hours),
            "avg_accept_hours": _avg(accept_hours),
            "avg_resolve_hours": _avg(resolve_hours),
            "avg_satisfaction_rating": _avg(ratings),
            "feedback_count": len(ratings),
        },
        "by_status": [{"status": k, "count": v} for k, v in by_status.items()],
        "by_priority": resolve_by_priority,
        "by_category": by_category,
        "by_department": sorted(by_dept_map.values(), key=lambda x: x["total"], reverse=True),
        "daily_trend": list(trend_map.values()),
        "technician_leaderboard": technician_leaderboard,
        "repeat_hotspots": hotspots,
    }


@router.get("/export")
def export_complaints_report(
    format: str = Query(default="csv", pattern="^(csv|xlsx)$"),
    department_id: Optional[int] = None,
    category_id: Optional[int] = None,
    days: Optional[int] = None,
    current_user: Employee = Depends(
        require_roles(UserRole.MANAGER.value, UserRole.DEPT_HEAD.value, UserRole.ADMIN.value)
    ),
    db: Session = Depends(get_db),
):
    complaints = _load_scoped_complaints(
        db, current_user, department_id, category_id, days,
        include_status_history=format == "xlsx",
    )
    now = utcnow()
    headers = [
        "Complaint ID",
        "Title",
        "Category",
        "Priority",
        "Status",
        "Reporter ID",
        "Reporter Name",
        "Reporter Dept",
        "Target Dept",
        "Location",
        "Asset Code",
        "Assigned Technician",
        "Overdue",
        "Escalated",
        "Reopened Count",
        "Created At (UTC)",
        "Verified At (UTC)",
        "Resolved At (UTC)",
        "Closed At (UTC)",
        "Rating",
    ]
    if format == "xlsx":
        headers.extend([
            "Reporter Email", "Reporter Phone", "Technician Email", "Technician Phone",
            "Approved At (UTC)", "Resolution Remarks", "Accepted At (UTC)",
        ])
    rows_data = []
    for c in complaints:
        loc = f"{c.location_building} / {c.location_floor} / {c.location_room}"
        if c.location_workstation:
            loc += f" ({c.location_workstation})"
        rows_data.append([
            c.complaint_code,
            c.title,
            c.category.name if c.category else "",
            c.priority.upper(),
            c.status,
            c.reporter.employee_id if c.reporter else "",
            c.reporter.full_name if c.reporter else "",
            c.reporter_department.name if c.reporter_department else "",
            c.target_department.name if c.target_department else "",
            loc,
            c.asset.asset_code if c.asset else "",
            c.assigned_technician.full_name if c.assigned_technician else "",
            "Yes" if is_complaint_overdue(c, now) else "No",
            "Yes" if c.is_escalated else "No",
            c.reopened_count,
            c.created_at.strftime("%Y-%m-%d %H:%M"),
            c.verified_at.strftime("%Y-%m-%d %H:%M") if c.verified_at else "",
            c.resolved_at.strftime("%Y-%m-%d %H:%M") if c.resolved_at else "",
            c.closed_at.strftime("%Y-%m-%d %H:%M") if c.closed_at else "",
            c.feedback.rating if c.feedback else "",
        ])
        if format == "xlsx":
            approved_at = c.approved_at
            rows_data[-1].extend([
                c.contact_email or "",
                c.contact_phone or "",
                c.assigned_technician.email if c.assigned_technician else "",
                c.assigned_technician.phone if c.assigned_technician else "",
                approved_at.strftime("%Y-%m-%d %H:%M") if approved_at else "",
                c.resolution_notes or "",
                c.accepted_at.strftime("%Y-%m-%d %H:%M") if c.accepted_at else "",
            ])

    stamp = now.strftime("%Y%m%d_%H%M")
    if format == "xlsx":
        wb = Workbook(write_only=True)
        ws = wb.create_sheet("ECMMS Complaints Report")
        widths = [len(header) for header in headers]
        for row in rows_data:
            for index, value in enumerate(row):
                widths[index] = max(widths[index], len(str(value or "")))
        for index, width in enumerate(widths, start=1):
            ws.column_dimensions[get_column_letter(index)].width = min(width + 4, 42)

        header_fill = PatternFill(start_color="1E3A8A", end_color="1E3A8A", fill_type="solid")
        header_font = Font(color="FFFFFF", bold=True)
        header_cells = []
        for header in headers:
            cell = WriteOnlyCell(ws, value=header)
            cell.fill = header_fill
            cell.font = header_font
            header_cells.append(cell)
        ws.append(header_cells)
        for row in rows_data:
            cells = []
            for value in row:
                cell = WriteOnlyCell(ws, value=value)
                if isinstance(value, str):
                    cell.data_type = "s"
                cells.append(cell)
            ws.append(cells)
        buf = BytesIO()
        wb.save(buf)
        return Response(
            content=buf.getvalue(),
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="ecmms-report-{stamp}.xlsx"'},
        )

    sbuf = StringIO()
    writer = csv.writer(sbuf)
    writer.writerow(headers)
    writer.writerows(rows_data)
    return Response(
        content=sbuf.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="ecmms-report-{stamp}.csv"'},
    )
