from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "AI Slop MVP"
    ENVIRONMENT: str = "development"

    DATABASE_URL: str = "postgresql+asyncpg://app:app@postgres:5432/appdb"
    REDIS_URL: str = "redis://redis:6379/0"

    JWT_SECRET: str = "change-me"
    GOOGLE_CLIENT_ID: str = ""
    GOOGLE_CLIENT_SECRET: str = ""

    # S3-Compatible Object Storage (MinIO -> Cloudflare R2 / CloudPe)
    S3_ENDPOINT_URL: str = "http://minio:9000"
    S3_PUBLIC_BASE_URL: str = "http://localhost:9000/media"
    S3_ACCESS_KEY: str = "minioadmin"
    S3_SECRET_KEY: str = "minioadmin"
    S3_BUCKET_NAME: str = "media"
    S3_REGION: str = "auto"

    UPLOAD_TEMP_DIR: str = "/tmp/uploads"
    ENABLE_MODERATION: bool = False

    NEXT_PUBLIC_API_URL: str = "http://localhost:8000"
    NEXT_PUBLIC_WS_URL: str = "ws://localhost:8000"
    FRONTEND_ORIGIN: str = ""

    def public_media_url(self, key: str) -> str:
        """Build a public browser-accessible URL for an uploaded S3 object key."""
        base = self.S3_PUBLIC_BASE_URL.rstrip("/")
        clean_key = key.lstrip("/")
        return f"{base}/{clean_key}"


@lru_cache
def get_settings() -> Settings:
    """Return cached Settings instance."""
    return Settings()
