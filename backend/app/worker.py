import asyncio
import logging
import shutil
import uuid
from pathlib import Path
from typing import Any

from arq.connections import RedisSettings
from sqlalchemy import select

from app.core.config import get_settings
from app.core.db import AsyncSessionLocal
from app.core.s3 import upload_directory_to_s3
from app.models.video import Video
from app.services.moderation import moderate_frames
from app.services.transcode import (
    extract_sample_frames,
    extract_thumbnail,
    probe_video,
    transcode_to_hls,
)

logger = logging.getLogger(__name__)
settings = get_settings()


async def startup(ctx: dict[str, Any]) -> None:
    """Ensure shared local upload staging directory exists when worker boots."""
    Path(settings.UPLOAD_TEMP_DIR).mkdir(parents=True, exist_ok=True)


async def ping_worker(ctx: dict[str, Any]) -> str:
    """Diagnostic ARQ job verifying queue connectivity."""
    return "pong"


async def process_video(
    ctx: dict[str, Any],
    video_id_str: str,
    raw_filename: str,
) -> dict[str, str]:
    """
    Transcode locally staged raw video into H.264 HLS + .webp thumbnail,
    run optional frame moderation, upload to S3-compatible storage, and clean up disk.
    """
    video_id = uuid.UUID(video_id_str)
    work_dir = Path(settings.UPLOAD_TEMP_DIR) / video_id_str
    input_path = work_dir / raw_filename
    out_dir = work_dir / "hls"
    frames_dir = work_dir / "frames"

    try:
        if not input_path.exists():
            raise FileNotFoundError(f"Missing staged input file: {input_path}")

        probe = await probe_video(input_path)

        await transcode_to_hls(
            input_path=input_path,
            out_dir=out_dir,
            has_audio=probe.has_audio,
        )
        thumb_path = out_dir / "thumb.webp"
        await extract_thumbnail(
            input_path=input_path,
            thumb_path=thumb_path,
            duration_sec=probe.duration_sec,
        )

        if settings.ENABLE_MODERATION:
            sample_frames = await extract_sample_frames(
                input_path=input_path,
                frames_dir=frames_dir,
                duration_sec=probe.duration_sec,
                count=4,
            )
            mod_result = await moderate_frames(sample_frames)
            if mod_result.flagged:
                async with AsyncSessionLocal() as db:
                    video = await db.scalar(select(Video).where(Video.id == video_id))
                    if video is not None:
                        video.status = "flagged"
                        video.duration_sec = round(probe.duration_sec, 2)
                        await db.commit()
                return {"video_id": video_id_str, "status": "flagged"}

        uploaded = await asyncio.to_thread(
            upload_directory_to_s3,
            out_dir,
            f"videos/{video_id_str}",
        )

        async with AsyncSessionLocal() as db:
            video = await db.scalar(select(Video).where(Video.id == video_id))
            if video is not None:
                video.hls_url = uploaded.get("index.m3u8")
                video.thumbnail_url = uploaded.get("thumb.webp")
                video.duration_sec = round(probe.duration_sec, 2)
                video.status = "live"
                await db.commit()

        return {"video_id": video_id_str, "status": "live"}

    except Exception:
        logger.exception("Failed processing video %s", video_id_str)
        async with AsyncSessionLocal() as db:
            video = await db.scalar(select(Video).where(Video.id == video_id))
            if video is not None:
                video.status = "failed"
                await db.commit()
        raise

    finally:
        shutil.rmtree(work_dir, ignore_errors=True)


class WorkerSettings:
    """ARQ background worker configuration (capped at 2 concurrent jobs for ARM64)."""

    functions = [ping_worker, process_video]
    on_startup = startup
    redis_settings = RedisSettings.from_dsn(settings.REDIS_URL)
    queue_name = "arq:queue"
    max_jobs = 2
