import uuid
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.social import Comment, Like
from app.models.user import User
from app.models.video import Video
from app.schemas.video import CreatorSummary, VideoOut


async def build_video_out_list(
    db: AsyncSession,
    rows: list[tuple[Video, User]],
    viewer_id: uuid.UUID | None = None,
) -> list[VideoOut]:
    """Batch-enrich Video + User rows with comment counts and viewer like state."""
    if not rows:
        return []

    video_ids = [video.id for video, _ in rows]

    comment_stmt = (
        select(Comment.video_id, func.count(Comment.id))
        .where(Comment.video_id.in_(video_ids))
        .group_by(Comment.video_id)
    )
    comment_counts = {
        vid: int(cnt) for vid, cnt in (await db.execute(comment_stmt)).all()
    }

    liked_ids: set[uuid.UUID] = set()
    if viewer_id is not None:
        like_stmt = select(Like.video_id).where(
            Like.user_id == viewer_id,
            Like.video_id.in_(video_ids),
        )
        liked_ids = set((await db.execute(like_stmt)).scalars().all())

    return [
        VideoOut(
            id=video.id,
            title=video.title,
            caption=video.caption,
            tags=list(video.tags or []),
            status=video.status,
            hls_url=video.hls_url,
            thumbnail_url=video.thumbnail_url,
            duration_sec=video.duration_sec,
            views_count=video.views_count,
            likes_count=video.likes_count,
            comments_count=comment_counts.get(video.id, 0),
            liked_by_me=video.id in liked_ids,
            created_at=video.created_at,
            creator=CreatorSummary(
                id=creator.id,
                username=creator.username,
                avatar_url=creator.avatar_url,
            ),
        )
        for video, creator in rows
    ]
