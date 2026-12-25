import uuid
from fastapi import Header
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.user import User

DEMO_USERNAME = "demo"
DEMO_EMAIL = "demo@local.dev"


async def get_or_create_demo_user(db: AsyncSession) -> User:
    """Return the default demo creator account while authentication is deferred."""
    stmt = select(User).where(User.email == DEMO_EMAIL)
    result = await db.execute(stmt)
    user = result.scalar_one_or_none()
    if user is not None:
        return user

    user = User(
        id=uuid.uuid4(),
        username=DEMO_USERNAME,
        email=DEMO_EMAIL,
        bio="Default creator account while auth is deferred.",
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


async def resolve_active_user(
    db: AsyncSession,
    as_user_id: str | None = None,
) -> User:
    """
    Resolve active user while auth is deferred.
    Honors explicit user UUID overrides only in development mode; defaults to @demo.
    """
    settings = get_settings()
    if as_user_id and settings.ENVIRONMENT == "development":
        try:
            uid = uuid.UUID(as_user_id)
            target = await db.scalar(select(User).where(User.id == uid))
            if target is not None:
                return target
        except ValueError:
            pass
    return await get_or_create_demo_user(db)


def optional_demo_header(x_demo_user: str | None = Header(default=None)) -> str | None:
    """FastAPI dependency extracting optional X-Demo-User header while auth is deferred."""
    return x_demo_user
