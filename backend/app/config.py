from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


_BACKEND_DIR = Path(__file__).resolve().parent.parent
_DEVELOPMENT_SECRET = "ecmms-dev-secret-key-change-in-production-9f8e7d6c5b4a"


class Settings(BaseSettings):
    app_name: str = "Employee Complaint & Maintenance Management System"
    environment: str = "development"
    database_url: str = f"sqlite:///{(_BACKEND_DIR / 'ecmms.db').as_posix()}"
    sqlite_wal: bool = True
    secret_key: str = _DEVELOPMENT_SECRET
    algorithm: str = "HS256"
    access_token_expire_minutes: int = 720
    upload_dir: str = "uploads"
    max_upload_mb: int = 10
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000,http://127.0.0.1:8000"

    model_config = SettingsConfigDict(
        env_file=str(_BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    def validate_production_secret(self) -> None:
        if self.environment == "production" and (
            self.secret_key == _DEVELOPMENT_SECRET or len(self.secret_key.strip()) < 32
        ):
            raise RuntimeError("Production requires a unique SECRET_KEY of at least 32 characters.")

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def upload_path(self) -> Path:
        base = Path(__file__).resolve().parent.parent
        p = Path(self.upload_dir)
        return p if p.is_absolute() else base / p


settings = Settings()
