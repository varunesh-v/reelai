import asyncio
from contextlib import suppress
from datetime import datetime
import json
import logging
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from redis.asyncio import Redis
from sqlalchemy import and_, desc, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import AsyncSessionLocal, get_db
from app.core.demo_user import optional_demo_header, resolve_active_user
from app.core.rate_limit import check_rate_limit
from app.core.redis import get_redis
from app.models.message import Message
from app.models.user import User
from app.schemas.chat import (
    ConversationListResponse,
    ConversationSummaryOut,
    MessageHistoryResponse,
    MessageOut,
    PeerListResponse,
)
from app.schemas.video import CreatorSummary

logger = logging.getLogger(__name__)

api_router = APIRouter(prefix="/chat", tags=["chat"])
ws_router = APIRouter(tags=["chat-ws"])


def _serialize_message(msg: Message) -> MessageOut:
    return MessageOut(
        id=msg.id,
        sender_id=msg.sender_id,
        recipient_id=msg.recipient_id,
        body=msg.body,
        is_read=msg.is_read,
        created_at=msg.created_at,
    )


def _serialize_creator(user: User) -> CreatorSummary:
    return CreatorSummary(
        id=user.id,
        username=user.username,
        avatar_url=user.avatar_url,
    )


@api_router.get("/peers", response_model=PeerListResponse)
async def list_chat_peers(
    q: str = Query(default="", max_length=50),
    limit: int = Query(default=20, ge=1, le=50),
    db: AsyncSession = Depends(get_db),
    x_demo_user: str | None = Depends(optional_demo_header),
) -> PeerListResponse:
    """List other users to start a 1-on-1 DM thread."""
    me = await resolve_active_user(db, x_demo_user)
    stmt = select(User).where(User.id != me.id).order_by(User.username.asc()).limit(limit)
    search = q.strip().lstrip("@")
    if search:
        stmt = stmt.where(User.username.ilike(f"%{search}%"))
    users = list((await db.execute(stmt)).scalars().all())
    return PeerListResponse(items=[_serialize_creator(u) for u in users])


@api_router.get("/conversations", response_model=ConversationListResponse)
async def list_conversations(
    db: AsyncSession = Depends(get_db),
    x_demo_user: str | None = Depends(optional_demo_header),
) -> ConversationListResponse:
    """Return recent 1-on-1 DM threads with latest message and unread counts."""
    me = await resolve_active_user(db, x_demo_user)

    stmt = (
        select(Message)
        .where(or_(Message.sender_id == me.id, Message.recipient_id == me.id))
        .order_by(desc(Message.created_at))
        .limit(500)
    )
    all_msgs = list((await db.execute(stmt)).scalars().all())

    latest_by_peer: dict[uuid.UUID, Message] = {}
    for msg in all_msgs:
        peer_id = msg.recipient_id if msg.sender_id == me.id else msg.sender_id
        if peer_id not in latest_by_peer:
            latest_by_peer[peer_id] = msg

    if not latest_by_peer:
        return ConversationListResponse(me_id=me.id, items=[])

    peer_ids = list(latest_by_peer.keys())
    peers_stmt = select(User).where(User.id.in_(peer_ids))
    peers_map = {u.id: u for u in (await db.execute(peers_stmt)).scalars().all()}

    unread_stmt = (
        select(Message.sender_id, func.count(Message.id))
        .where(
            Message.recipient_id == me.id,
            Message.sender_id.in_(peer_ids),
            Message.is_read.is_(False),
        )
        .group_by(Message.sender_id)
    )
    unread_map = {
        sid: int(cnt) for sid, cnt in (await db.execute(unread_stmt)).all()
    }

    items: list[ConversationSummaryOut] = []
    for peer_id, last_msg in latest_by_peer.items():
        peer = peers_map.get(peer_id)
        if peer is None:
            continue
        items.append(
            ConversationSummaryOut(
                peer=_serialize_creator(peer),
                last_message=_serialize_message(last_msg),
                unread_count=unread_map.get(peer_id, 0),
            )
        )

    return ConversationListResponse(me_id=me.id, items=items)


@api_router.get("/{other_user_id}/messages", response_model=MessageHistoryResponse)
async def get_message_history(
    other_user_id: uuid.UUID,
    limit: int = Query(default=50, ge=1, le=100),
    before: datetime | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    x_demo_user: str | None = Depends(optional_demo_header),
) -> MessageHistoryResponse:
    """Fetch paginated DM history with another user and mark incoming messages read."""
    me = await resolve_active_user(db, x_demo_user)
    peer = await db.scalar(select(User).where(User.id == other_user_id))
    if peer is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation user not found.",
        )

    thread_filter = or_(
        and_(Message.sender_id == me.id, Message.recipient_id == other_user_id),
        and_(Message.sender_id == other_user_id, Message.recipient_id == me.id),
    )
    stmt = select(Message).where(thread_filter)
    if before is not None:
        stmt = stmt.where(Message.created_at < before)

    stmt = stmt.order_by(desc(Message.created_at)).limit(limit + 1)
    rows = list((await db.execute(stmt)).scalars().all())
    has_more = len(rows) > limit
    page_rows = list(reversed(rows[:limit]))

    # Mark unread messages from peer to me as read.
    await db.execute(
        update(Message)
        .where(
            Message.sender_id == other_user_id,
            Message.recipient_id == me.id,
            Message.is_read.is_(False),
        )
        .values(is_read=True)
    )
    await db.commit()

    return MessageHistoryResponse(
        me_id=me.id,
        peer=_serialize_creator(peer),
        items=[_serialize_message(m) for m in page_rows],
        has_more=has_more,
    )


@ws_router.websocket("/ws/chat")
async def websocket_chat(
    websocket: WebSocket,
    as_user: str | None = Query(default=None),
) -> None:
    """
    Live 1-on-1 DM WebSocket endpoint backed by Redis Pub/Sub (chat:user:{id})
    and PostgreSQL message persistence.
    """
    await websocket.accept()

    async with AsyncSessionLocal() as db:
        me = await resolve_active_user(db, as_user)
        me_id = me.id

    redis: Redis = await get_redis()
    pubsub = redis.pubsub()
    channel = f"chat:user:{me_id}"
    await pubsub.subscribe(channel)

    async def forward_pubsub() -> None:
        async for raw_msg in pubsub.listen():
            if raw_msg.get("type") != "message":
                continue
            data = raw_msg.get("data")
            if isinstance(data, str):
                await websocket.send_text(data)

    reader_task = asyncio.create_task(forward_pubsub())

    try:
        await websocket.send_text(
            json.dumps({"type": "connected", "user_id": str(me_id)})
        )

        while True:
            raw_text = await websocket.receive_text()
            try:
                payload = json.loads(raw_text)
            except json.JSONDecodeError:
                await websocket.send_text(
                    json.dumps({"type": "error", "detail": "Invalid JSON payload."})
                )
                continue

            if not isinstance(payload, dict):
                continue

            msg_type = payload.get("type", "message")
            if msg_type == "ping":
                await websocket.send_text(json.dumps({"type": "pong"}))
                continue

            if msg_type == "read":
                other_raw = str(payload.get("other_user_id", "")).strip()
                try:
                    other_id = uuid.UUID(other_raw)
                except ValueError:
                    continue
                async with AsyncSessionLocal() as db:
                    await db.execute(
                        update(Message)
                        .where(
                            Message.sender_id == other_id,
                            Message.recipient_id == me_id,
                            Message.is_read.is_(False),
                        )
                        .values(is_read=True)
                    )
                    await db.commit()
                read_event = json.dumps(
                    {
                        "type": "read",
                        "reader_id": str(me_id),
                        "other_user_id": str(other_id),
                    }
                )
                await redis.publish(f"chat:user:{other_id}", read_event)
                continue

            # Standard DM send
            recipient_raw = str(payload.get("recipient_id", "")).strip()
            body = str(payload.get("body", "")).strip()
            if not recipient_raw or not body or len(body) > 2000:
                await websocket.send_text(
                    json.dumps(
                        {
                            "type": "error",
                            "detail": "Message requires valid recipient_id and body (1-2000 chars).",
                        }
                    )
                )
                continue

            try:
                recipient_id = uuid.UUID(recipient_raw)
            except ValueError:
                await websocket.send_text(
                    json.dumps({"type": "error", "detail": "Invalid recipient_id."})
                )
                continue

            if recipient_id == me_id:
                await websocket.send_text(
                    json.dumps(
                        {"type": "error", "detail": "Cannot send DM to yourself."}
                    )
                )
                continue

            allowed = await check_rate_limit(
                redis=redis,
                scope="chat",
                key=str(me_id),
                limit=30,
                window_sec=60,
            )
            if not allowed:
                await websocket.send_text(
                    json.dumps(
                        {
                            "type": "error",
                            "detail": "Rate limit exceeded. Slow down briefly.",
                        }
                    )
                )
                continue

            async with AsyncSessionLocal() as db:
                recipient_exists = await db.scalar(
                    select(User.id).where(User.id == recipient_id)
                )
                if recipient_exists is None:
                    await websocket.send_text(
                        json.dumps({"type": "error", "detail": "Recipient not found."})
                    )
                    continue

                msg = Message(
                    id=uuid.uuid4(),
                    sender_id=me_id,
                    recipient_id=recipient_id,
                    body=body,
                    is_read=False,
                )
                db.add(msg)
                await db.commit()
                await db.refresh(msg)
                msg_out = _serialize_message(msg).model_dump(mode="json")

            event = json.dumps({"type": "message", "message": msg_out})
            await redis.publish(f"chat:user:{recipient_id}", event)
            await redis.publish(f"chat:user:{me_id}", event)

    except WebSocketDisconnect:
        pass
    except Exception:
        logger.exception("WebSocket error for user %s", me_id)
    finally:
        reader_task.cancel()
        with suppress(asyncio.CancelledError):
            await reader_task
        with suppress(Exception):
            await pubsub.unsubscribe(channel)
            await pubsub.aclose()
