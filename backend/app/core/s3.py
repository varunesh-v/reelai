from functools import lru_cache
from pathlib import Path
import boto3
from botocore.client import BaseClient
from botocore.config import Config

from app.core.config import get_settings


@lru_cache
def get_s3_client() -> BaseClient:
    """Create S3-compatible boto3 client (MinIO / Cloudflare R2 / CloudPe)."""
    settings = get_settings()
    return boto3.client(
        "s3",
        endpoint_url=settings.S3_ENDPOINT_URL,
        aws_access_key_id=settings.S3_ACCESS_KEY,
        aws_secret_access_key=settings.S3_SECRET_KEY,
        region_name=settings.S3_REGION,
        config=Config(signature_version="s3v4"),
    )


def verify_s3_bucket() -> bool:
    """Check synchronously whether the configured S3 bucket is reachable."""
    settings = get_settings()
    client = get_s3_client()
    client.head_bucket(Bucket=settings.S3_BUCKET_NAME)
    return True


def _content_type_for_name(filename: str) -> str:
    if filename.endswith(".m3u8"):
        return "application/vnd.apple.mpegurl"
    if filename.endswith(".ts"):
        return "video/MP2T"
    if filename.endswith(".webp"):
        return "image/webp"
    if filename.endswith(".jpg") or filename.endswith(".jpeg"):
        return "image/jpeg"
    return "application/octet-stream"


def upload_directory_to_s3(local_dir: Path, s3_prefix: str) -> dict[str, str]:
    """Upload HLS playlist, .ts segments, and thumbnail to S3-compatible storage."""
    settings = get_settings()
    client = get_s3_client()
    uploaded: dict[str, str] = {}

    for path in sorted(local_dir.iterdir()):
        if not path.is_file():
            continue
        if not (
            path.name == "index.m3u8"
            or path.name == "thumb.webp"
            or (path.name.startswith("seg_") and path.name.endswith(".ts"))
        ):
            continue

        key = f"{s3_prefix.strip('/')}/{path.name}"
        content_type = _content_type_for_name(path.name)
        client.upload_file(
            Filename=str(path),
            Bucket=settings.S3_BUCKET_NAME,
            Key=key,
            ExtraArgs={
                "ContentType": content_type,
                "CacheControl": "public, max-age=31536000, immutable",
            },
        )
        uploaded[path.name] = settings.public_media_url(key)

    return uploaded


def upload_bytes_to_s3(
    data: bytes,
    key: str,
    content_type: str,
    cache_control: str = "public, max-age=86400",
) -> str:
    """Upload raw bytes to S3-compatible storage and return the public media URL."""
    settings = get_settings()
    client = get_s3_client()
    clean_key = key.lstrip("/")
    client.put_object(
        Bucket=settings.S3_BUCKET_NAME,
        Key=clean_key,
        Body=data,
        ContentType=content_type,
        CacheControl=cache_control,
    )
    return settings.public_media_url(clean_key)
