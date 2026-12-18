from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.complaint_categories import ensure_it_complaint_categories
from app.database import Base, SessionLocal, engine
from app.routers import admin, analytics, auth, complaints, notifications
from app.seed import seed_database


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings.validate_production_secret()
    settings.upload_path.mkdir(parents=True, exist_ok=True)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        if settings.environment == "development":
            seed_database(db)
        else:
            ensure_it_complaint_categories(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description=(
        "Employee Complaint & Maintenance Management System (ECMMS): "
        "Mobile-first workplace issue reporting, manager verification, technician dispatch, "
        "SLA escalation, QR asset lookup, and operational analytics."
    ),
    lifespan=lifespan,
)

app.add_middleware(GZipMiddleware, minimum_size=500)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(complaints.router)
app.include_router(complaints.upload_router)
app.include_router(notifications.router)
app.include_router(analytics.router)
app.include_router(admin.meta_router)
app.include_router(admin.admin_router)


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "service": "ECMMS API",
        "environment": settings.environment,
    }


# Optional single-server static frontend serving when built
frontend_dist = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
if frontend_dist.is_dir():
    app.mount("/", StaticFiles(directory=str(frontend_dist), html=True), name="frontend")
