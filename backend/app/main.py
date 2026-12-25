from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.arq_pool import close_arq_pool, init_arq_pool
from app.core.config import get_settings
from app.core.db import engine
from app.core.redis import close_redis, init_redis
from app.routers.chat import api_router as chat_api_router
from app.routers.chat import ws_router as chat_ws_router
from app.routers.feed import router as feed_router
from app.routers.health import router as health_router
from app.routers.users import router as users_router
from app.routers.videos import router as videos_router

settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Initialize shared resources on startup and release on shutdown."""
    Path(settings.UPLOAD_TEMP_DIR).mkdir(parents=True, exist_ok=True)
    await init_redis()
    await init_arq_pool()
    try:
        yield
    finally:
        await close_arq_pool()
        await close_redis()
        await engine.dispose()


app = FastAPI(
    title=settings.APP_NAME,
    version="0.2.0",
    lifespan=lifespan,
)

_cors_origins = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
]
for _origin in (settings.FRONTEND_ORIGIN, settings.NEXT_PUBLIC_API_URL):
    if _origin and _origin.startswith(("http://", "https://")) and _origin not in _cors_origins:
        _cors_origins.append(_origin)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_origin_regex=(
        r"^https?://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$"
        if settings.ENVIRONMENT == "development"
        else None
    ),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Auth endpoints are intentionally deferred until later phase.
app.include_router(health_router, prefix="/api")
app.include_router(feed_router, prefix="/api")
app.include_router(videos_router, prefix="/api")
app.include_router(users_router, prefix="/api")
app.include_router(chat_api_router, prefix="/api")
app.include_router(chat_ws_router)
