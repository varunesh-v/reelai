from datetime import datetime
import uuid
from pydantic import BaseModel, Field


class CreatorSummary(BaseModel):
    """Public creator fields attached to video cards and comments."""

    id: uuid.UUID
    username: str
    avatar_url: str | None = None


class VideoOut(BaseModel):
    """Serialized video item for feed cards, profile grids, and status polling."""

    id: uuid.UUID
    title: str
    caption: str | None = None
    tags: list[str] = Field(default_factory=list)
    status: str
    hls_url: str | None = None
    thumbnail_url: str | None = None
    duration_sec: float | None = None
    views_count: int = 0
    likes_count: int = 0
    comments_count: int = 0
    liked_by_me: bool = False
    created_at: datetime
    creator: CreatorSummary


class UploadAcceptedResponse(BaseModel):
    """Immediate 202 Accepted payload returned after upload staging."""

    video_id: uuid.UUID
    status: str = "processing"


class FeedResponse(BaseModel):
    """Paginated batch of unseen live videos."""

    items: list[VideoOut]
    has_more: bool = False


class TelemetryRequest(BaseModel):
    """Watch-time telemetry fired on swipe-away or completion."""

    watch_ms: int = Field(ge=0)
    duration_ms: int = Field(ge=0)
    completed: bool = False
    swiped_early: bool = False


class TelemetryResponse(BaseModel):
    """Telemetry acknowledgement."""

    ok: bool = True
    views_count: int


class LikeToggleResponse(BaseModel):
    """Response returned when toggling like on a video."""

    liked: bool
    likes_count: int


class CommentCreateRequest(BaseModel):
    """Request body for adding a comment to a video."""

    body: str = Field(min_length=1, max_length=1000)


class CommentOut(BaseModel):
    """Serialized comment with author metadata."""

    id: uuid.UUID
    video_id: uuid.UUID
    body: str
    created_at: datetime
    author: CreatorSummary


class CommentListResponse(BaseModel):
    """Paginated comment list for a video."""

    items: list[CommentOut]
    total: int


class ReportCreateRequest(BaseModel):
    """Request body for reporting a video."""

    reason: str = Field(min_length=3, max_length=500)


class ReportResponse(BaseModel):
    """Report submission confirmation."""

    id: uuid.UUID
    status: str


class VideoSearchResponse(BaseModel):
    """Search results matching video title or tags, plus popular live tags."""

    items: list[VideoOut]
    tags: list[str] = Field(default_factory=list)
