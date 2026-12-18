# Employee Complaint & Maintenance Management System (ECMMS)

A full-stack, mobile-first **Employee Complaint & Maintenance Management System** for reporting, verifying, assigning, resolving, and auditing workplace maintenance and safety issues.

## Architecture

- **Backend API (`backend/`)**: Python **FastAPI**, **SQLAlchemy 2.0**, **Pydantic v2**, **JWT + RBAC authentication**, **Pillow** image sanitization/validation, **openpyxl** Excel reporting, **SQLite** zero-config local database (and **PostgreSQL**-ready via `DATABASE_URL`).
- **Frontend (`frontend/`)**: **React 18**, **TypeScript**, **Vite**, **Tailwind CSS v4**, installable **PWA manifest**, mobile-first bottom-tab **Field App Mode** + **Web Administration Dashboard**, live webcam/mobile camera capture, **jsQR** equipment QR scanner, and **qrcode** printable asset labels.

## Implemented Capabilities

1. **Department Complaint Queue & Audit Trail**:
   - New complaints use Laptop/Desktop, Laser Printer, Network, Barcode Printer, SAP (ERP System), Server, Software, Cisco IP Phone, or Other IT Issue. The issue summary is required and additional details are optional.
   - A manager approves the complaint before IT technicians receive a notification. One technician accepts the job and updates its status through resolution. Only the original reporter can dispute a resolution and send it back to technical support.
2. **Role-Based Access Control (5 Roles)**:
   - **Employee**: Submit IT complaints with photos or a QR scan, track their own complaint timelines, reply to information requests, and dispute a resolution if the issue persists.
   - **IT Manager**: Review and approve IT complaints, adjust priority on active complaints, and view IT progress, analytics, and reports. Manager access requires an active IT department assignment.
   - **Technical Support**: Receive a dashboard alert for new department jobs, accept work, update progress, and resolve or return a complaint with remarks to the reporter.
   - **Department Head**: Cross-department operational KPIs, SLA tracking, repeat-asset hotspots, CSV/Excel report exports.
   - **Super Admin**: Manage employee accounts, departments, configurable categories & auto-routing rules, SLA target deadlines, and global audit trail.
3. **Future-Ready Features**:
   - **QR Code Equipment Reporting**: Admins and technicians can search by QR number or product name, add products, and scan a QR code to fill in the product identifier. Members can submit QR registration requests to the admin registry.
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

> When `frontend/dist` is built (`pnpm --dir frontend run build`), FastAPI serves both `/api/*` and the React app on the backend port.

### Hosted Android build

Use the root `Dockerfile` for the hosted app. It serves the web UI and API together. Give the container a persistent volume at `/data` for the SQLite database and complaint photos, run one replica, and set a unique random `SECRET_KEY` of at least 32 characters through the host's secret settings. Route a public HTTPS address to the container port.

The hosted service creates the IT complaint categories without demo accounts. After startup, run `python -m app.create_admin EMPLOYEE_ID "Full Name" admin@example.com` in the container's interactive shell to create the first administrator. Set up departments, the IT manager, and technicians through the Admin Console before sharing the APK.

Build the Android release with `android/build-local.ps1` using `-PublicUrl`, `-SigningKeystore`, and the `ECMMS_SIGNING_PASSWORD` environment variable in addition to the SDK and JDK parameters. The release installs as **ECMMS Mobile** (package `com.ecmms.maintenance.mobile`) alongside the local debugging app. Keep the release package ID and signing keystore for future APK updates.

## Pilot Demo Accounts (`Pass@123`)

| Role | Employee ID | Name |
| --- | --- | --- |
| Employee | `EMP-1001` | Aarav Patel |
| Employee | `EMP-1002` | Maya Lin |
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

### Browser workflow test

The browser test uses Chrome and the Node Playwright package. It starts a local
server on a random loopback port, creates a temporary SQLite database and upload
folder, then removes them when it finishes. It exercises all five roles, QR
selection, the complaint lifecycle, mobile layouts, history search and session
recovery. Run from the repository root with the backend requirements and the
frontend dependencies installed.

```sh
npm --prefix frontend install --no-save --package-lock=false playwright
npm --prefix frontend run build
python backend/tests/run_browser.py
```
