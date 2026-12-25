# Production Deployment Guide (ARM64 VPS + Coolify + R2/CloudPe)

## 1. Target Server & Stack
- **VPS:** Oracle Cloud Always Free Ampere A1 (`linux/arm64`, 2 OCPUs, 12 GB RAM, 100–150 GB Block Volume) or CloudPe 8 GB VM.
- **Edge Proxy:** Coolify-managed Traefik + Let's Encrypt HTTPS (`https://` and `wss://`).
- **Media Storage:** Cloudflare R2 or CloudPe Object Storage (do **not** run local MinIO in production).

## 2. Production `.env` Settings
Set these in Coolify (or `.env` on the server):
```env
APP_DOMAIN=app.yourdomain.com
ENVIRONMENT=production
POSTGRES_USER=app
POSTGRES_PASSWORD=<strong-password>
POSTGRES_DB=appdb
DATABASE_URL=postgresql+asyncpg://app:<strong-password>@postgres:5432/appdb
REDIS_URL=redis://redis:6379/0
JWT_SECRET=<64-char-random-secret>

# S3-Compatible Production Storage (Cloudflare R2 or CloudPe)
S3_ENDPOINT_URL=https://<account-id>.r2.cloudflarestorage.com
S3_PUBLIC_BASE_URL=https://media.yourdomain.com
S3_ACCESS_KEY=<r2-or-cloudpe-access-key>
S3_SECRET_KEY=<r2-or-cloudpe-secret-key>
S3_BUCKET_NAME=media
S3_REGION=auto

UPLOAD_TEMP_DIR=/tmp/uploads
ENABLE_MODERATION=false
NEXT_PUBLIC_API_URL=https://app.yourdomain.com
NEXT_PUBLIC_WS_URL=wss://app.yourdomain.com
FRONTEND_ORIGIN=https://app.yourdomain.com
```

## 3. Object Storage CORS Policy (R2 / CloudPe)
Set CORS on your `media` bucket so `hls.js` can stream `.m3u8` and `.ts` directly from `media.yourdomain.com`:
```json
[
  {
    "AllowedOrigins": ["https://app.yourdomain.com"],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "MaxAgeSeconds": 86400
  }
]
```

## 4. Traefik Path Routing (Handled by `docker-compose.prod.yml` Labels)
- `/` & `/v/*`, `/u/*`, `/upload`, `/chat*` → `frontend:3000`
- `/api/*` & `/ws/*` → `backend:8000`
- `media.yourdomain.com` → Direct S3-compatible CDN/bucket (bypasses VPS)

## 5. Multi-Arch Build Verification (`amd64` + `arm64`)
```bash
docker buildx build --platform linux/amd64,linux/arm64 --target prod ./backend
docker buildx build --platform linux/amd64,linux/arm64 --target prod ./frontend
```

Deploy via Coolify pointing at `docker-compose.prod.yml` (or `docker compose -f docker-compose.prod.yml up -d --build`).
