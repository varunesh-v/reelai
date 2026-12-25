import time
import uuid

from fastapi import HTTPException, status
from redis.asyncio import Redis


async def check_rate_limit(
    redis: Redis,
    scope: str,
    key: str,
    limit: int,
    window_sec: int,
) -> bool:
    """
    Sliding-window Redis rate limiter keyed by rate:{scope}:{key}.
    Returns True if request is within budget, False if limit exceeded.
    """
    redis_key = f"rate:{scope}:{key}"
    now_ms = int(time.time() * 1000)
    window_ms = window_sec * 1000
    member = f"{now_ms}:{uuid.uuid4().hex[:8]}"

    async with redis.pipeline(transaction=True) as pipe:
        pipe.zremrangebyscore(redis_key, 0, now_ms - window_ms)
        pipe.zadd(redis_key, {member: now_ms})
        pipe.zcard(redis_key)
        pipe.expire(redis_key, window_sec)
        _, _, count, _ = await pipe.execute()

    if int(count) > limit:
        await redis.zrem(redis_key, member)
        return False
    return True


async def enforce_rate_limit(
    redis: Redis,
    scope: str,
    key: str,
    limit: int,
    window_sec: int,
) -> None:
    """Raise HTTP 429 Too Many Requests when sliding-window budget is exceeded."""
    allowed = await check_rate_limit(
        redis=redis,
        scope=scope,
        key=key,
        limit=limit,
        window_sec=window_sec,
    )
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Rate limit exceeded for {scope}. Please retry shortly.",
            headers={"Retry-After": str(window_sec)},
        )
