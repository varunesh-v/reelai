import re
import shutil
import uuid
from pathlib import Path

from arq.connections import ArqRedis
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from redis.asyncio import Redis
from sqlalchemy import and_, case, desc, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.arq_pool import get_arq_pool
from app.core.config import get_settings
from app.core.db import get_db
from app.core.demo_user import get_or_create_demo_user
from app.core.rate_limit import enforce_rate_limit
from app.core.redis import get_redis
from app.models.social import Comment, Like, Report
from app.models.user import User
from app.models.video import Video
from app.schemas.video import (
    CommentCreateRequest,
    CommentListResponse,
    CommentOut,
    CreatorSummary,
    LikeToggleResponse,
    ReportCreateRequest,
    ReportResponse,
    TelemetryRequest,
    TelemetryResponse,
    UploadAcceptedResponse,
    VideoOut,
    VideoSearchResponse,
)
from app.services.feed_ranking import mark_video_seen
from app.services.transcode import TranscodeError, probe_video
from app.services.video_queries import build_video_out_list

router = APIRouter(prefix="/videos", tags=["videos"])

MAX_UPLOAD_BYTES = 100 * 1024 * 1024  # 100 MB
MAX_DURATION_SEC = 60.5  # Allow minor container rounding at 60s
CHUNK_SIZE = 1024 * 1024  # 1 MB
ALLOWED_EXTENSIONS = {".mp4", ".mov", ".webm", ".m4v", ".mkv"}


def _parse_tags(raw_tags: str) -> list[str]:
    cleaned: list[str] = []
    seen: set[str] = set()
    for part in raw_tags.replace("#", " ").replace(",", " ").split():
        tag = part.strip().lower()[:32]
        if tag and tag not in seen:
            seen.add(tag)
            cleaned.append(tag)
        if len(cleaned) >= 10:
            break
    return cleaned


@router.post(
    "/upload",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=UploadAcceptedResponse,
)
async def upload_video(
    file: UploadFile = File(...),
    title: str = Form(..., min_length=1, max_length=200),
    caption: str | None = Form(default=None, max_length=1000),
    tags: str = Form(default=""),
    db: AsyncSession = Depends(get_db),
    redis: Redis = Depends(get_redis),
    arq_pool: ArqRedis = Depends(get_arq_pool),
) -> UploadAcceptedResponse:
    """
    Validate raw video (<=100MB, <=60s), stage to /tmp/uploads/{video_id},
    create DB row with status='processing', enqueue ARQ transcode job, return 202.
    """
    settings = get_settings()
    creator = await get_or_create_demo_user(db)
    await enforce_rate_limit(redis, "upload", str(creator.id), limit=10, window_sec=60)
    orig_suffix = Path(file.filename or "").suffix.lower()
    ext = orig_suffix if orig_suffix in ALLOWED_EXTENSIONS else ".mp4"
    content_type = (file.content_type or "").lower()
    if content_type and not content_type.startswith("video/") and orig_suffix not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid video MIME type.",
        )

    video_id = uuid.uuid4()
    work_dir = Path(settings.UPLOAD_TEMP_DIR) / str(video_id)
    work_dir.mkdir(parents=True, exist_ok=True)
    raw_filename = f"raw{ext}"
    raw_path = work_dir / raw_filename

    try:
        total_bytes = 0
        with raw_path.open("wb") as out_f:
            while True:
                chunk = await file.read(CHUNK_SIZE)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > MAX_UPLOAD_BYTES:
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail="Video file exceeds 100 MB raw upload limit.",
                    )
                out_f.write(chunk)

        if total_bytes == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Uploaded video file is empty.",
            )

        try:
            probe = await probe_video(raw_path)
        except TranscodeError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid or corrupt video file: {exc}",
            ) from exc

        if probe.duration_sec <= 0 or probe.duration_sec > MAX_DURATION_SEC:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Video duration ({probe.duration_sec:.1f}s) must be 60 seconds or less.",
            )

        video = Video(
            id=video_id,
            user_id=creator.id,
            title=title.strip(),
            caption=caption.strip() if caption and caption.strip() else None,
            tags=_parse_tags(tags),
            status="processing",
            duration_sec=round(probe.duration_sec, 2),
        )
        db.add(video)
        await db.commit()

        try:
            await arq_pool.enqueue_job("process_video", str(video_id), raw_filename)
        except Exception:
            video.status = "failed"
            await db.commit()
            raise
        return UploadAcceptedResponse(video_id=video_id, status="processing")

    except Exception:
        shutil.rmtree(work_dir, ignore_errors=True)
        raise
    finally:
        await file.close()


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


@router.get("/search", response_model=VideoSearchResponse)
async def search_videos(
    q: str = Query(default="", max_length=120),
    tag: str | None = Query(default=None, max_length=32),
    limit: int = Query(default=24, ge=0, le=50),
    db: AsyncSession = Depends(get_db),
) -> VideoSearchResponse:
    """Search live videos by name and tags, plus return popular live tags."""
    tag_subq = (
        select(func.unnest(Video.tags).label("tag"))
        .where(Video.status == "live")
        .subquery()
    )
    popular_tags_stmt = (
        select(tag_subq.c.tag, func.count().label("cnt"))
        .group_by(tag_subq.c.tag)
        .order_by(desc("cnt"), tag_subq.c.tag)
        .limit(20)
    )
    popular_tags = [row[0] for row in (await db.execute(popular_tags_stmt)).all()]

    if limit == 0:
        return VideoSearchResponse(items=[], tags=popular_tags)

    clean_tag = tag.strip().lstrip("#").lower()[:32] if tag else ""
    raw_q = q.strip()
    tokens = [
        tok
        for part in re.split(r"[\s,]+", raw_q)
        if (tok := part.strip().lstrip("#").lower()[:64])
    ]

    stmt = (
        select(Video, User)
        .join(User, Video.user_id == User.id)
        .where(Video.status == "live")
    )

    if clean_tag:
        stmt = stmt.where(Video.tags.contains([clean_tag]))

    if raw_q:
        if not tokens:
            return VideoSearchResponse(items=[], tags=popular_tags)

        tags_text = func.coalesce(func.array_to_string(Video.tags, " "), "")
        token_clauses = []
        for tok in tokens:
            pat = f"%{_escape_like(tok)}%"
            token_clauses.append(
                or_(
                    Video.title.ilike(pat, escape="\\"),
                    tags_text.ilike(pat, escape="\\"),
                )
            )
        stmt = stmt.where(and_(*token_clauses))

        phrase = raw_q.lstrip("#").strip() or tokens[0]
        phrase_pat = f"%{_escape_like(phrase)}%"
        match_rank = case(
            (Video.title.ilike(phrase_pat, escape="\\"), 0),
            (Video.tags.overlap(tokens), 1),
            else_=2,
        )
        stmt = stmt.order_by(
            match_rank,
            desc(Video.likes_count),
            desc(Video.views_count),
            desc(Video.created_at),
        )
    else:
        stmt = stmt.order_by(
            desc(Video.created_at),
            desc(Video.likes_count),
            desc(Video.views_count),
        )

    rows = [(v, u) for v, u in (await db.execute(stmt.limit(limit))).all()]
    viewer = await get_or_create_demo_user(db)
    items = await build_video_out_list(db, rows, viewer_id=viewer.id)
    return VideoSearchResponse(items=items, tags=popular_tags)


@router.get("/{video_id}", response_model=VideoOut)
async def get_video(
    video_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> VideoOut:
    """Fetch a single video and its processing status / playback URLs."""
    stmt = (
        select(Video, User)
        .join(User, Video.user_id == User.id)
        .where(Video.id == video_id)
    )
    row = (await db.execute(stmt)).first()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Video not found.",
        )
    viewer = await get_or_create_demo_user(db)
    items = await build_video_out_list(db, [(row[0], row[1])], viewer_id=viewer.id)
    return items[0]


@router.post("/{video_id}/telemetry", response_model=TelemetryResponse)
async def record_telemetry(
    video_id: uuid.UUID,
    payload: TelemetryRequest,
    db: AsyncSession = Depends(get_db),
    redis: Redis = Depends(get_redis),
) -> TelemetryResponse:
    """Record watch telemetry on swipe-away or completion and update seen:{user_id}."""
    video = await db.scalar(select(Video).where(Video.id == video_id))
    if video is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Video not found.",
        )

    demo_user = await get_or_create_demo_user(db)
    await mark_video_seen(redis, demo_user.id, video_id)

    views_count = video.views_count
    if payload.completed or payload.watch_ms >= 1500:
        stmt = (
            update(Video)
            .where(Video.id == video_id)
            .values(views_count=Video.views_count + 1)
            .returning(Video.views_count)
        )
        views_count = int((await db.execute(stmt)).scalar_one())
        await db.commit()

    return TelemetryResponse(ok=True, views_count=views_count)


@router.post("/{video_id}/like", response_model=LikeToggleResponse)
async def toggle_like(
    video_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> LikeToggleResponse:
    """Toggle like on a video and update its cached likes_count."""
    video = await db.scalar(select(Video).where(Video.id == video_id))
    if video is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Video not found.",
        )

    viewer = await get_or_create_demo_user(db)
    existing = await db.scalar(
        select(Like).where(Like.user_id == viewer.id, Like.video_id == video_id)
    )

    if existing is not None:
        await db.delete(existing)
        stmt = (
            update(Video)
            .where(Video.id == video_id)
            .values(likes_count=func.greatest(Video.likes_count - 1, 0))
            .returning(Video.likes_count)
        )
        new_count = int((await db.execute(stmt)).scalar_one())
        liked = False
    else:
        db.add(Like(user_id=viewer.id, video_id=video_id))
        stmt = (
            update(Video)
            .where(Video.id == video_id)
            .values(likes_count=Video.likes_count + 1)
            .returning(Video.likes_count)
        )
        new_count = int((await db.execute(stmt)).scalar_one())
        liked = True

    await db.commit()
    return LikeToggleResponse(liked=liked, likes_count=new_count)


@router.get("/{video_id}/comments", response_model=CommentListResponse)
async def list_comments(
    video_id: uuid.UUID,
    limit: int = Query(default=30, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> CommentListResponse:
    """List paginated comments on a video newest-first."""
    exists = await db.scalar(select(Video.id).where(Video.id == video_id))
    if exists is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Video not found.",
        )

    total = int(
        await db.scalar(
            select(func.count(Comment.id)).where(Comment.video_id == video_id)
        )
        or 0
    )

    stmt = (
        select(Comment, User)
        .join(User, Comment.user_id == User.id)
        .where(Comment.video_id == video_id)
        .order_by(desc(Comment.created_at))
        .offset(offset)
        .limit(limit)
    )
    rows = (await db.execute(stmt)).all()
    items = [
        CommentOut(
            id=comment.id,
            video_id=comment.video_id,
            body=comment.body,
            created_at=comment.created_at,
            author=CreatorSummary(
                id=author.id,
                username=author.username,
                avatar_url=author.avatar_url,
            ),
        )
        for comment, author in rows
    ]
    return CommentListResponse(items=items, total=total)


@router.post(
    "/{video_id}/comments",
    status_code=status.HTTP_201_CREATED,
    response_model=CommentOut,
)
async def create_comment(
    video_id: uuid.UUID,
    payload: CommentCreateRequest,
    db: AsyncSession = Depends(get_db),
    redis: Redis = Depends(get_redis),
) -> CommentOut:
    """Post a new comment on a video."""
    exists = await db.scalar(select(Video.id).where(Video.id == video_id))
    if exists is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Video not found.",
        )

    body = payload.body.strip()
    if not body:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Comment cannot be empty.",
        )

    author = await get_or_create_demo_user(db)
    await enforce_rate_limit(redis, "comment", str(author.id), limit=30, window_sec=60)
    comment = Comment(
        id=uuid.uuid4(),
        video_id=video_id,
        user_id=author.id,
        body=body,
    )
    db.add(comment)
    await db.commit()
    await db.refresh(comment)

    return CommentOut(
        id=comment.id,
        video_id=comment.video_id,
        body=comment.body,
        created_at=comment.created_at,
        author=CreatorSummary(
            id=author.id,
            username=author.username,
            avatar_url=author.avatar_url,
        ),
    )


@router.post(
    "/{video_id}/report",
    status_code=status.HTTP_201_CREATED,
    response_model=ReportResponse,
)
async def report_video(
    video_id: uuid.UUID,
    payload: ReportCreateRequest,
    db: AsyncSession = Depends(get_db),
    redis: Redis = Depends(get_redis),
) -> ReportResponse:
    """Submit or update a moderation report against a video."""
    exists = await db.scalar(select(Video.id).where(Video.id == video_id))
    if exists is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Video not found.",
        )

    reason = payload.reason.strip()
    if len(reason) < 3:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Please provide a brief reason.",
        )

    reporter = await get_or_create_demo_user(db)
    await enforce_rate_limit(redis, "report", str(reporter.id), limit=15, window_sec=60)
    existing = await db.scalar(
        select(Report).where(
            Report.reporter_id == reporter.id,
            Report.video_id == video_id,
        )
    )
    if existing is not None:
        existing.reason = reason
        await db.commit()
        await db.refresh(existing)
        return ReportResponse(id=existing.id, status=existing.status)

    report = Report(
        id=uuid.uuid4(),
        reporter_id=reporter.id,
        video_id=video_id,
        reason=reason,
        status="open",
    )
    db.add(report)
    await db.commit()
    await db.refresh(report)
    return ReportResponse(id=report.id, status=report.status)
