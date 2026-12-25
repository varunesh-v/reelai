import asyncio
import re
import shutil
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.db import get_db
from app.core.demo_user import get_or_create_demo_user
from app.core.s3 import upload_bytes_to_s3
from app.models.social import Follow
from app.models.user import User
from app.models.video import Video
from app.schemas.user import FollowToggleResponse, UserProfileOut, UserUpdateRequest
from app.services.transcode import TranscodeError, convert_avatar_to_webp
from app.services.video_queries import build_video_out_list

router = APIRouter(prefix="/users", tags=["users"])

USERNAME_RE = re.compile(r"^[a-zA-Z0-9_]{3,30}$")
MAX_AVATAR_BYTES = 5 * 1024 * 1024


async def _build_profile(
    db: AsyncSession,
    target: User,
    viewer: User,
) -> UserProfileOut:
    followers_count = int(
        await db.scalar(
            select(func.count()).select_from(Follow).where(Follow.following_id == target.id)
        )
        or 0
    )
    following_count = int(
        await db.scalar(
            select(func.count()).select_from(Follow).where(Follow.follower_id == target.id)
        )
        or 0
    )
    is_following = (
        target.id != viewer.id
        and (
            await db.scalar(
                select(Follow.follower_id).where(
                    Follow.follower_id == viewer.id,
                    Follow.following_id == target.id,
                )
            )
        )
        is not None
    )

    video_stmt = (
        select(Video, User)
        .join(User, Video.user_id == User.id)
        .where(Video.user_id == target.id, Video.status == "live")
        .order_by(desc(Video.created_at))
        .limit(60)
    )
    rows = [(v, u) for v, u in (await db.execute(video_stmt)).all()]
    videos = await build_video_out_list(db, rows, viewer_id=viewer.id)

    return UserProfileOut(
        id=target.id,
        username=target.username,
        bio=target.bio,
        avatar_url=target.avatar_url,
        created_at=target.created_at,
        followers_count=followers_count,
        following_count=following_count,
        videos_count=len(videos),
        is_following=is_following,
        is_me=(target.id == viewer.id),
        videos=videos,
    )


@router.patch("/me", response_model=UserProfileOut)
async def update_me(
    payload: UserUpdateRequest,
    db: AsyncSession = Depends(get_db),
) -> UserProfileOut:
    """Update the active user's profile fields (username, bio, avatar_url)."""
    me = await get_or_create_demo_user(db)

    if payload.username is not None:
        candidate = payload.username.strip().lstrip("@").lower()
        if candidate == "me" or not USERNAME_RE.match(candidate):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Username must be 3-30 characters using letters, numbers, or underscores.",
            )
        if candidate != me.username:
            conflict = await db.scalar(
                select(User.id).where(User.username == candidate, User.id != me.id)
            )
            if conflict is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Username is already taken.",
                )
            me.username = candidate

    if payload.bio is not None:
        cleaned_bio = payload.bio.strip()
        me.bio = cleaned_bio if cleaned_bio else None

    if payload.avatar_url is not None:
        cleaned_avatar = payload.avatar_url.strip()
        me.avatar_url = cleaned_avatar if cleaned_avatar else None

    await db.commit()
    await db.refresh(me)
    return await _build_profile(db, target=me, viewer=me)


@router.post("/me/avatar", response_model=UserProfileOut)
async def upload_my_avatar(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
) -> UserProfileOut:
    """Resize and convert an uploaded avatar image to 256x256 .webp in S3 storage."""
    settings = get_settings()
    content_type = (file.content_type or "").lower()
    if content_type and not content_type.startswith("image/"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Avatar file must be an image.",
        )

    me = await get_or_create_demo_user(db)
    raw_bytes = await file.read(MAX_AVATAR_BYTES + 1)
    await file.close()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Avatar image is empty.")
    if len(raw_bytes) > MAX_AVATAR_BYTES:
        raise HTTPException(status_code=413, detail="Avatar exceeds 5 MB limit.")

    tmp_dir = Path(settings.UPLOAD_TEMP_DIR) / f"avatar_{uuid.uuid4()}"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    raw_path = tmp_dir / "input"
    webp_path = tmp_dir / "avatar.webp"

    try:
        raw_path.write_bytes(raw_bytes)
        try:
            await convert_avatar_to_webp(raw_path, webp_path)
        except TranscodeError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Could not process avatar image: {exc}",
            ) from exc

        version_tag = uuid.uuid4().hex[:8]
        s3_key = f"avatars/{me.id}_{version_tag}.webp"
        public_url = await asyncio.to_thread(
            upload_bytes_to_s3,
            webp_path.read_bytes(),
            s3_key,
            "image/webp",
            "public, max-age=31536000, immutable",
        )
        me.avatar_url = public_url
        await db.commit()
        await db.refresh(me)
        return await _build_profile(db, target=me, viewer=me)
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


@router.get("/{username}", response_model=UserProfileOut)
async def get_user_profile(
    username: str,
    db: AsyncSession = Depends(get_db),
) -> UserProfileOut:
    """Fetch public @username profile, counts, follow status, and live video grid."""
    clean_name = username.strip().lstrip("@").lower()
    viewer = await get_or_create_demo_user(db)
    if clean_name == "me":
        target = viewer
    else:
        target = await db.scalar(
            select(User).where(func.lower(User.username) == clean_name)
        )
        if target is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="User not found.",
            )

    return await _build_profile(db, target=target, viewer=viewer)


@router.post("/{user_id}/follow", response_model=FollowToggleResponse)
async def toggle_follow(
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> FollowToggleResponse:
    """Toggle following another user and return updated follower count."""
    target = await db.scalar(select(User).where(User.id == user_id))
    if target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found.",
        )

    viewer = await get_or_create_demo_user(db)
    if viewer.id == target.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot follow yourself.",
        )

    existing = await db.scalar(
        select(Follow).where(
            Follow.follower_id == viewer.id,
            Follow.following_id == target.id,
        )
    )
    if existing is not None:
        await db.delete(existing)
        following = False
    else:
        db.add(Follow(follower_id=viewer.id, following_id=target.id))
        following = True

    await db.commit()

    followers_count = int(
        await db.scalar(
            select(func.count()).select_from(Follow).where(Follow.following_id == target.id)
        )
        or 0
    )
    return FollowToggleResponse(following=following, followers_count=followers_count)
