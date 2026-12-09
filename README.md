# Employee Complaint & Maintenance Management System (ECMMS)

A full-stack, mobile-first **Employee Complaint & Maintenance Management System** for reporting, verifying, assigning, resolving, and auditing workplace maintenance and safety issues.

## Architecture

- **Backend API (`backend/`)**: Python **FastAPI**, **SQLAlchemy 2.0**, **Pydantic v2**, **JWT + RBAC authentication**, **Pillow** image sanitization/validation, **openpyxl** Excel reporting, **SQLite** zero-config local database (and **PostgreSQL**-ready via `DATABASE_URL`).
- **Frontend (`frontend/`)**: **React 18**, **TypeScript**, **Vite**, **Tailwind CSS v4**, installable **PWA manifest**, mobile-first bottom-tab **Field App Mode** + **Web Administration Dashboard**, live webcam/mobile camera capture, **jsQR** equipment QR scanner, and **qrcode** printable asset labels.

## Implemented Capabilities

1. **8-Stage Complaint Workflow & Immutable Audit Trail**:
   - `Submitted` → `Under Verification` → `Approved` / `Rejected` (mandatory reason) / `More Information Required` → `Assigned` → `Accepted` → `In Progress` (`On Hold` / `Waiting for Parts`) → `Resolved` → `Closed` (with 1–5 star rating) or `Reopened`.
2. **Role-Based Access Control (5 Roles)**:
   - **Employee**: Submit complaints with photos/QR asset scan, track own complaint timeline, reply to info requests, confirm closure or reopen, submit service ratings.
   - **Manager**: Verify complaints, adjust priority/department routing, request info, reject with reason, assign/reassign technicians, trigger SLA escalation checks.
   - **Technical Support**: Accept assigned tasks, log parts/materials required, upload progress & after photos, mark resolved with remarks.
   - **Department Head**: Cross-department operational KPIs, SLA tracking, repeat-asset hotspots, CSV/Excel report exports.
   - **Super Admin**: Manage employee accounts, departments, configurable categories & auto-routing rules, SLA target deadlines, and global audit trail.
3. **Future-Ready Features**:
   - **QR Code Equipment Reporting**: Scan or look up asset stickers (`AST-HVAC-01`, `AST-PRN-03`, `AST-ELC-09`, `AST-NET-14`, `AST-SAF-02`) to auto-fill category and building/floor/room.
   - **Smart Triage & Emergency Safety Guardrail**: Suggests category and priority as the user types and surfaces mandatory emergency callout instructions for Safety/Electrical hazards.
   - **Before & After Photo Comparison**: Side-by-side comparison of reported condition vs. completed repair photos.
   - **Operational KPIs & Predictive Hotspots**: Tracks verification time, acceptance time, resolution time by priority/category, overdue %, reopen rate %, CSAT ratings, and repeat equipment/location hotspots.

## Quick Start (Local Development)

### 1. Start the Backend API

```powershell
cd backend
python -m uvicorn app.main:app --reload --port 8000
```

- API docs (OpenAPI/Swagger): `http://127.0.0.1:8000/docs`
- On first startup, SQLite (`backend/ecmms.db`) and sample seed data (departments, users across all 5 roles, assets, and sample complaints with evidence PNGs) are initialized automatically.

### 2. Start the Frontend (Development) OR Serve Built Bundle

```powershell
cd frontend
pnpm install
pnpm run dev
```

Open `http://localhost:5173` (or click **Mobile App View** in the top header to preview the mobile interface on desktop).

> **Single-Port Production Mode**: When `frontend/dist` is built (`pnpm --dir frontend run build`), FastAPI automatically serves both `/api/*` and the built React application at `http://127.0.0.1:8000`.

## Pilot Demo Accounts (`Pass@123`)

| Role | Employee ID | Name |
| --- | --- | --- |
| Employee | `EMP-1001` | Aarav Patel |
| Employee | `EMP-1002` | Maya Lin |
| Manager (Cross-Dept / Facilities) | `MGR-2001` | Priya Nair |
| Manager (IT) | `MGR-2002` | David Chen |
| Technical Support (HVAC/Plumbing) | `TECH-3001` | Rohan Verma |
| Technical Support (IT) | `TECH-3002` | Elena Rostova |
| Technical Support (Electrical/Safety) | `TECH-3003` | Marcus Brooks |
| Department Head | `HEAD-4001` | Sophia Vance |
| Super Admin | `ADM-0001` | Vikram Rao |

## Running Tests

```powershell
python -m pytest backend/tests -v
```
