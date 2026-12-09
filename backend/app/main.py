from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.database import Base, SessionLocal, engine
from app.routers import admin, analytics, auth, complaints, notifications
from app.seed import seed_database


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings.upload_path.mkdir(parents=True, exist_ok=True)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_database(db)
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


@app.get("/api/uploads/{file_name}")
def serve_uploaded_image(file_name: str):
    if "/" in file_name or "\\" in file_name or ".." in file_name:
        raise HTTPException(status_code=400, detail="Invalid filename.")
    upload_root = settings.upload_path.resolve()
    target = (upload_root / file_name).resolve()
    if target.parent != upload_root or not target.is_file():
        raise HTTPException(status_code=404, detail="Image not found.")
    return FileResponse(
        target,
        headers={"Cache-Control": "public, max-age=86400, immutable"},
    )


# Optional single-server static frontend serving when built
frontend_dist = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
if frontend_dist.is_dir():
    app.mount("/", StaticFiles(directory=str(frontend_dist), html=True), name="frontend")
