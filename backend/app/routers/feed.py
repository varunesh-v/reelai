import uuid
from fastapi import APIRouter, Depends, Query
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.demo_user import get_or_create_demo_user
from app.core.redis import get_redis
from app.schemas.video import FeedResponse
from app.services.feed_ranking import fetch_feed_batch
from app.services.video_queries import build_video_out_list

router = APIRouter(tags=["feed"])


@router.get("/feed", response_model=FeedResponse)
async def get_feed(
    limit: int = Query(default=10, ge=1, le=20),
    exclude: list[uuid.UUID] = Query(default=[]),
    db: AsyncSession = Depends(get_db),
    redis: Redis = Depends(get_redis),
) -> FeedResponse:
    """Return a batch of up to 10 live videos for the vertical swipe feed."""
    demo_user = await get_or_create_demo_user(db)
    rows, has_more = await fetch_feed_batch(
        db=db,
        redis=redis,
        user_id=demo_user.id,
        limit=limit,
        exclude_ids=exclude,
    )
    items = await build_video_out_list(db, rows, viewer_id=demo_user.id)
    return FeedResponse(items=items, has_more=has_more)
