from datetime import datetime
import uuid
from pydantic import BaseModel, Field

from app.schemas.video import CreatorSummary


class MessageOut(BaseModel):
    """Persisted direct message payload."""

    id: uuid.UUID
    sender_id: uuid.UUID
    recipient_id: uuid.UUID
    body: str
    is_read: bool
    created_at: datetime


class ConversationSummaryOut(BaseModel):
    """Recent DM thread item for /chat inbox."""

    peer: CreatorSummary
    last_message: MessageOut
    unread_count: int = 0


class ConversationListResponse(BaseModel):
    """List of DM threads for active user."""

    me_id: uuid.UUID
    items: list[ConversationSummaryOut] = Field(default_factory=list)


class MessageHistoryResponse(BaseModel):
    """Paginated 1-on-1 message history."""

    me_id: uuid.UUID
    peer: CreatorSummary
    items: list[MessageOut] = Field(default_factory=list)
    has_more: bool = False


class PeerListResponse(BaseModel):
    """Discoverable users to start a direct message thread with."""

    items: list[CreatorSummary] = Field(default_factory=list)
