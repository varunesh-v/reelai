from arq import create_pool
from arq.connections import ArqRedis, RedisSettings

from app.core.config import get_settings

_arq_pool: ArqRedis | None = None


async def init_arq_pool() -> ArqRedis:
    """Create shared ARQ Redis pool for enqueueing background jobs."""
    global _arq_pool
    if _arq_pool is None:
        settings = get_settings()
        _arq_pool = await create_pool(
            RedisSettings.from_dsn(settings.REDIS_URL),
            default_queue_name="arq:queue",
        )
    return _arq_pool


async def close_arq_pool() -> None:
    """Close shared ARQ Redis pool on shutdown."""
    global _arq_pool
    if _arq_pool is not None:
        await _arq_pool.aclose()
        _arq_pool = None


async def get_arq_pool() -> ArqRedis:
    """FastAPI dependency returning active ARQ Redis pool."""
    if _arq_pool is None:
        return await init_arq_pool()
    return _arq_pool
