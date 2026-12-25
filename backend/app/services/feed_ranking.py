import uuid
from redis.asyncio import Redis
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User
from app.models.video import Video

SEEN_TTL_SECONDS = 7 * 24 * 60 * 60


async def mark_video_seen(redis: Redis, user_id: uuid.UUID, video_id: uuid.UUID) -> None:
    """Record viewed video in Redis seen:{user_id} with sliding TTL."""
    key = f"seen:{user_id}"
    await redis.sadd(key, str(video_id))
    await redis.expire(key, SEEN_TTL_SECONDS)


async def fetch_feed_batch(
    db: AsyncSession,
    redis: Redis,
    user_id: uuid.UUID,
    limit: int = 10,
    exclude_ids: list[uuid.UUID] | None = None,
) -> tuple[list[tuple[Video, User]], bool]:
    """
    Return up to `limit` live videos blending recency & popularity,
    prioritizing unseen videos from Redis seen:{user_id}.
    """
    seen_raw = await redis.smembers(f"seen:{user_id}")
    excluded: set[uuid.UUID] = set(exclude_ids or [])
    for raw_id in seen_raw:
        try:
            excluded.add(uuid.UUID(raw_id))
        except ValueError:
            continue

    base_stmt = (
        select(Video, User)
        .join(User, Video.user_id == User.id)
        .where(Video.status == "live")
        .order_by(
            desc(Video.created_at),
            desc(Video.likes_count),
            desc(Video.views_count),
        )
    )

    unseen_stmt = base_stmt
    if excluded:
        unseen_stmt = unseen_stmt.where(Video.id.not_in(excluded))

    result = await db.execute(unseen_stmt.limit(limit + 1))
    rows = list(result.all())

    # If the user has exhausted unseen videos (common in small catalogs),
    # wrap around to live clips excluding only those already in the active scroll buffer.
    if not rows:
        fallback_stmt = base_stmt
        client_excluded = set(exclude_ids or [])
        if client_excluded:
            fallback_stmt = fallback_stmt.where(Video.id.not_in(client_excluded))
        fallback_res = await db.execute(fallback_stmt.limit(limit + 1))
        rows = list(fallback_res.all())

    has_more = len(rows) > limit
    return [(video, user) for video, user in rows[:limit]], has_more
