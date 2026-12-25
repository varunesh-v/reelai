from datetime import datetime
import uuid
from pydantic import BaseModel, Field

from app.schemas.video import VideoOut


class UserProfileOut(BaseModel):
    """Public profile summary, social counts, and uploaded clips."""

    id: uuid.UUID
    username: str
    bio: str | None = None
    avatar_url: str | None = None
    created_at: datetime
    followers_count: int = 0
    following_count: int = 0
    videos_count: int = 0
    is_following: bool = False
    is_me: bool = False
    videos: list[VideoOut] = Field(default_factory=list)


class UserUpdateRequest(BaseModel):
    """Fields allowed when updating current user's profile."""

    username: str | None = Field(default=None, min_length=3, max_length=30)
    bio: str | None = Field(default=None, max_length=300)
    avatar_url: str | None = Field(default=None, max_length=512)


class FollowToggleResponse(BaseModel):
    """Result after toggling follow status for a user."""

    following: bool
    followers_count: int
