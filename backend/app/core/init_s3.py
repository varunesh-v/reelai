import json
import sys
import time
from botocore.exceptions import ClientError, EndpointConnectionError

from app.core.config import get_settings
from app.core.s3 import get_s3_client


def ensure_bucket_exists_and_public() -> None:
    """Wait for S3-compatible storage, create media bucket if missing, and set read policy."""
    settings = get_settings()
    client = get_s3_client()
    bucket = settings.S3_BUCKET_NAME

    for attempt in range(1, 31):
        try:
            client.list_buckets()
            break
        except (EndpointConnectionError, ClientError) as exc:
            print(f"[init_s3] Waiting for S3 endpoint ({attempt}/30): {exc}")
            time.sleep(2)
    else:
        print("[init_s3] Timed out waiting for S3 endpoint.", file=sys.stderr)
        sys.exit(1)

    try:
        client.head_bucket(Bucket=bucket)
        print(f"[init_s3] Bucket '{bucket}' already exists.")
    except ClientError as exc:
        error_code = str(exc.response.get("Error", {}).get("Code", ""))
        if error_code in ("404", "NoSuchBucket", "NotFound"):
            client.create_bucket(Bucket=bucket)
            print(f"[init_s3] Created bucket '{bucket}'.")
        else:
            raise

    public_read_policy = {
        "Version": "2012-10-17",
        "Statement": [
            {
                "Sid": "PublicReadMedia",
                "Effect": "Allow",
                "Principal": {"AWS": ["*"]},
                "Action": ["s3:GetObject"],
                "Resource": [f"arn:aws:s3:::{bucket}/*"],
            }
        ],
    }
    client.put_bucket_policy(
        Bucket=bucket,
        Policy=json.dumps(public_read_policy),
    )
    print(f"[init_s3] Applied public-read policy to bucket '{bucket}'.")


if __name__ == "__main__":
    ensure_bucket_exists_and_public()
