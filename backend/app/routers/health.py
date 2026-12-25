from fastapi import APIRouter, Depends, status
from fastapi.responses import JSONResponse
from redis.asyncio import Redis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from app.core.config import get_settings
from app.core.db import get_db
from app.core.redis import get_redis
from app.core.s3 import verify_s3_bucket

router = APIRouter(tags=["health"])


@router.get("/health")
async def health_check(
    db: AsyncSession = Depends(get_db),
    redis: Redis = Depends(get_redis),
) -> JSONResponse:
    """Verify PostgreSQL (+pgvector), Redis, and S3-compatible object storage."""
    settings = get_settings()
    checks: dict[str, str] = {}
    healthy = True

    try:
        result = await db.execute(
            text("SELECT extversion FROM pg_extension WHERE extname = 'vector'")
        )
        pgvector_version = result.scalar_one_or_none()
        checks["postgres"] = (
            f"ok (pgvector {pgvector_version})" if pgvector_version else "missing pgvector"
        )
        if not pgvector_version:
            healthy = False
    except Exception as exc:
        checks["postgres"] = f"error: {type(exc).__name__}"
        healthy = False

    try:
        pong = await redis.ping()
        checks["redis"] = "ok" if pong else "error"
        if not pong:
            healthy = False
    except Exception as exc:
        checks["redis"] = f"error: {type(exc).__name__}"
        healthy = False

    try:
        await run_in_threadpool(verify_s3_bucket)
        checks["storage"] = f"ok (bucket={settings.S3_BUCKET_NAME})"
    except Exception as exc:
        checks["storage"] = f"error: {type(exc).__name__}"
        healthy = False

    code = status.HTTP_200_OK if healthy else status.HTTP_503_SERVICE_UNAVAILABLE
    return JSONResponse(
        status_code=code,
        content={
            "status": "ok" if healthy else "degraded",
            "environment": settings.ENVIRONMENT,
            "moderation_enabled": settings.ENABLE_MODERATION,
            "checks": checks,
        },
    )
