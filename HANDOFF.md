# Project Handoff — Short-Form AI Video & Live Chat Platform (MVP)

**Workspace:** `/Users/varunesh/AI Slop`  
**Status:** Phases 1 & 2 complete and verified end-to-end. Containers stopped cleanly via `docker compose down` (volumes preserved).  
**Next Up:** Confirm whether to enable Authentication or continue directly into **Phase 3 (Profiles, Social Loops, Lore Polls & SSR `/v/[id]` Sharing)**.

---

## 1. Architecture & Non-Negotiable Constraints

Target: mobile-first Progressive Web App (PWA) for short-form AI videos and community meme universes, engineered for ~5,000 users on a single ARM64 VPS (Oracle Cloud Always Free Ampere A1: 2 OCPUs, 12 GB RAM, 100–150 GB Block Volume via Coolify + Traefik; fallback: CloudPe 8 GB VM).

1. **No Payments Layer (v1):** No Stripe, Razorpay, subscriptions, or checkout flows.
2. **Zero AWS Lock-In:** Standard S3-compatible APIs via `boto3` using `S3_ENDPOINT_URL` and `S3_PUBLIC_BASE_URL` so local MinIO swaps cleanly to Cloudflare R2 or CloudPe via `.env`.
3. **Strict Metadata vs. Media Separation:** PostgreSQL stores metadata, social graphs, chat history, embeddings, and media URLs only—never binary video or image blobs.
4. **Single-Node Local Staging for Uploads:** FastAPI streams raw uploads to `/tmp/uploads/{video_id}/`; the ARQ worker transcodes from local disk, uploads HLS + thumbnail to S3, and deletes `/tmp/uploads/{video_id}/` in a `finally` block. Never upload raw videos to S3 first.
5. **ARM64 + AMD64 Compatibility:** Every Docker image and dependency must support `linux/amd64` and `linux/arm64` (`aarch64`). Local dev host is Apple Silicon `arm64`.
6. **Direct Edge Media Streaming:** Browsers stream `.m3u8`, `.ts`, `.webp`, and avatars directly from object storage (`S3_PUBLIC_BASE_URL`), bypassing FastAPI/Next.js.

---

## 2. Key Decisions & Deviations Already Applied

1. **Authentication & Login Intentionally Deferred:**
   - The user requested `"for now avoid authetication & login"`.
   - `/api/auth/*` endpoints, HTTP-only JWT cookies, Google OAuth, and login/register UI are not built yet.
   - Uploads, feed `seen:{user_id}`, and telemetry currently resolve to a default `@demo` (`demo@local.dev`) creator via `get_or_create_demo_user()` in `backend/app/core/demo_user.py`.
2. **MinIO Image Replacement (`minio/minio` & `minio/mc` discontinued on Docker Hub):**
   - Replaced `minio/minio` with `cgr.dev/chainguard/minio:latest` in `docker-compose.yml`.
   - Replaced `minio/mc` bucket initialization with a `minio-init` service running `python -m app.core.init_s3` (`boto3`) on the `backend` image—auto-creates the `media` bucket and applies a public `s3:GetObject` bucket policy.
3. **Orientation-Aware FFmpeg Scaling & Silent Video Support:**
   - `backend/app/services/transcode.py` uses orientation-aware 720p scaling (`720×1280` max for portrait, `1280×720` max for landscape) with `force_divisible_by=2` (preventing odd-dimension `libx264` + `yuv420p` failures on 9:16 video) and switches `-c:a aac` vs `-an` based on `ffprobe` audio stream detection (preventing failures on silent AI clips).
4. **Moderation & Embeddings Hooks:**
   - `ENABLE_MODERATION=false` by default in `.env`. `backend/app/services/moderation.py` provides the frame-scan hook returning `flagged=False` until an ONNX/external classifier is wired in (avoiding PyTorch/CLIP bloat on 12 GB ARM64).
   - `videos.embedding` (`VECTOR(384)`) and `pgvector` (`1.0.0`) are active in PostgreSQL; `backend/app/services/feed_ranking.py` currently ranks by recency + popularity + Redis `seen:{user_id}` filtering.

---

## 3. What Has Been Built (Verified State)

### Infrastructure & Config
- `docker-compose.yml` — Services: `postgres` (`pgvector/pgvector:pg17` mounted at `/var/lib/postgresql/data`), `redis` (`redis:7-alpine`), `minio` (`cgr.dev/chainguard/minio:latest`), `minio-init` (`app.core.init_s3`), `backend` (`:8000`), `worker` (`arq app.worker.WorkerSettings`), `frontend` (`:3000`). Shared `uploads_tmp:/tmp/uploads` volume between `backend` and `worker`.
- `.env` / `.env.example` / `.gitignore` — All 15 spec environment variables plus `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `BACKEND_INTERNAL_URL=http://backend:8000`.

### Backend (`/backend`)
- `Dockerfile` (`python:3.12-slim` + `ffmpeg` / `ffprobe` + `curl`; `dev` and `prod` targets) & `requirements.txt`.
- **Core (`app/core/`):**
  - `config.py` (`Settings`, `public_media_url`)
  - `db.py` (async SQLAlchemy 2.0 + `asyncpg`)
  - `redis.py` (`redis.asyncio`)
  - `s3.py` (`boto3` `s3v4`, `verify_s3_bucket`, `upload_directory_to_s3`)
  - `init_s3.py` (idempotent bucket creation + public-read policy)
  - `arq_pool.py` (shared ARQ pool on `arq:queue`)
  - `demo_user.py` (`get_or_create_demo_user`)
- **Database Models (`app/models/`) & Alembic Migration:**
  - `alembic/env.py` (async migrations) & `alembic/versions/20261212_0001_initial_schema.py` (`CREATE EXTENSION IF NOT EXISTS vector;` + all 9 tables):
    - `users` (`user.py`)
    - `videos` (`video.py`, includes `status` check constraint, GIN `tags` index, `Vector(384)`)
    - `likes` (`social.py`, composite PK `(user_id, video_id)`)
    - `follows` (`social.py`, composite PK `(follower_id, following_id)`, self-follow check)
    - `comments` (`social.py`)
    - `reports` (`social.py`, unique `(reporter_id, video_id)`)
    - `lore_polls` & `lore_votes` (`lore.py`, `JSONB` options, composite PK `(poll_id, user_id)`)
    - `messages` (`message.py`, composite indexes on `(sender_id, recipient_id, created_at)` and `(recipient_id, is_read, created_at)`)
- **Services (`app/services/`):**
  - `transcode.py`: `probe_video`, `transcode_to_hls` (`libx264`, `-profile:v main -level 4.1 -pix_fmt yuv420p -preset veryfast -crf 25 -maxrate 2000k -bufsize 4000k -g 90 -keyint_min 90 -sc_threshold 0`, `-hls_time 3 -hls_playlist_type vod`), `extract_thumbnail` (`thumb.webp`), `extract_sample_frames`
  - `moderation.py`: `moderate_frames`
  - `feed_ranking.py`: `mark_video_seen`, `fetch_feed_batch` (excludes `seen:{user_id}` with graceful wrap-around when unseen clips are exhausted)
- **Worker & API (`app/worker.py`, `app/main.py`, `app/routers/`):**
  - `worker.py`: `WorkerSettings` (`queue_name="arq:queue"`, `max_jobs=2`), `process_video` task (transcodes, extracts `thumb.webp`, optional moderation, uploads `index.m3u8` + `seg_*.ts` + `thumb.webp` to `videos/{video_id}/`, sets `status='live'` or `'flagged'`/`'failed'`, deletes `/tmp/uploads/{video_id}` in `finally`).
  - `GET /api/health` (`routers/health.py`) — Checks Postgres (`pgvector 1.0.0`), Redis, and MinIO bucket.
  - `POST /api/videos/upload` (`routers/videos.py`) — Streams chunks up to 100 MB (`413`), probes duration <= 60s (`422`), stages to `/tmp/uploads/{video_id}/`, creates DB row (`status='processing'`), enqueues ARQ job, returns `202 Accepted`.
  - `GET /api/videos/{video_id}` (`routers/videos.py`)
  - `POST /api/videos/{video_id}/telemetry` (`routers/videos.py`) — Marks `seen:{user_id}` in Redis and increments `views_count` when `completed` or `watch_ms >= 1500`.
  - `GET /api/feed` (`routers/feed.py`) — Returns batch of up to 10 live clips.

### Frontend (`/frontend`)
- `Dockerfile` (`node:22-alpine`, `dev` + `prod` standalone targets), `next.config.ts` (`output: "standalone"`), `package.json` (`next ^16.0.0`, `react ^19.0.0`, `hls.js ^1.5.18`, `tailwindcss ^4.0.0`), `public/manifest.json`, `public/icon.svg`.
- `src/lib/api.ts` — Server & client API fetchers, `XMLHttpRequest` upload progress helper, `keepalive` watch telemetry.
- `src/lib/prefetch.ts` — `prefetchNextClip()` fetches Video `N+1`'s `index.m3u8` and first `.ts` segment.
- `src/components/`:
  - `VideoFeed.tsx` — Vertical `scroll-snap-type: y mandatory` feed, `IntersectionObserver` active clip tracking, 1-clip prefetching, infinite pagination, keyboard arrows (`ArrowUp`/`ArrowDown`/`M`), desktop side chevrons, empty state.
  - `HlsVideoPlayer.tsx` — `hls.js` + Safari native HLS playback, tap-to-pause/play, mute toggle, progress bar, metadata scrim, right action rail (Phase 3 placeholders for Like/Comment, live Share URL copy).
  - `BottomNav.tsx` & `Icons.tsx`.
- `src/app/page.tsx` (`/`) & `src/app/upload/page.tsx` (`/upload` with client-side `<video>` preview + 60s/100MB preflight check, upload progress bar, live `GET /api/videos/{id}` status poller, `.webp` preview).

### Verified Checks Passed
- `GET http://localhost:8000/api/health` → `200 OK` (`postgres: ok (pgvector 1.0.0)`, `redis: ok`, `storage: ok (bucket=media)`).
- `docker compose exec -T frontend npx tsc --noEmit` → exit `0`.
- End-to-end automated pipeline verification:
  - 62s clip rejected (`422`).
  - Silent `1080×1920` portrait clip → `202` → transcoded to `720×1280` H.264 HLS + `thumb.webp`, served `200` from MinIO with `Access-Control-Allow-Origin: http://localhost:3000`, `/tmp/uploads/{id}` deleted.
  - `1920×1080` 48 kHz audio clip → `202` → transcoded to `1280×720` H.264 HLS + AAC 44.1 kHz, `/tmp/uploads/{id}` deleted.
  - `GET /api/feed`, `POST /api/videos/{id}/telemetry`, `GET /`, `GET /upload` all verified `200`. Synthetic test records were cleaned up afterwards.

---

## 4. What To Do Next (Step-by-Step Continuation Guide)

### Step 0: Resume Local Stack
```bash
docker compose up -d
curl -sS http://localhost:8000/api/health
```
Wait for `backend` healthy, then open `http://localhost:3000` and `http://localhost:3000/upload`.

### Step 1: Decide Auth Timing vs. Continuing with `@demo`
Before wiring user-owned actions (`likes`, `follows`, `comments`, `lore_votes`, `messages`), confirm with the user whether to:
- **Option A:** Continue Phase 3 using `get_or_create_demo_user` and implement Auth right before Phase 4 (or at the end), OR
- **Option B:** Implement Auth now (`POST /api/auth/register`, `login`, `google`, `logout`, `GET /api/auth/me` with HTTP-only JWT cookies) so social graphs and DMs test multi-user interactions natively.

### Step 2: Phase 3 — Profiles, Social Engagement Loops & SSR Open Graph Sharing
1. **Backend Schemas & Routers (`backend/app/routers/` + `schemas/`):**
   - `videos.py` / `social.py`:
     - `POST /api/videos/{id}/like` — Toggle row in `likes`, atomically update `videos.likes_count`, return `{ liked, likes_count }`. (Also add `is_liked_by_me` to `VideoOut` / feed items.)
     - `GET /api/videos/{id}/comments` & `POST /api/videos/{id}/comments` — Paginated comments with creator `username` & `avatar_url`.
     - `POST /api/videos/{id}/report` — Insert into `reports` (handle unique constraint `(reporter_id, video_id)` gracefully with `200` or `409`).
   - `users.py`:
     - `GET /api/users/{username}` — Public profile (`bio`, `avatar_url`, follower/following counts, `is_following`, live uploaded videos grid).
     - `PATCH /api/users/me` — Update `username`/`bio`/`avatar_url` (and optional multipart avatar resize/upload to `.webp` in S3 under `avatars/{user_id}.webp`).
     - `POST /api/users/{id}/follow` — Toggle row in `follows` (block self-follow).
   - `lore.py`:
     - `GET /api/lore/polls` & `POST /api/lore/polls` — Create/list meme-universe branching polls (`video_id` optional, `universe_name`, `question`, `options` JSONB, `expires_at`, live vote counts).
     - `POST /api/lore/polls/{id}/vote` — Upsert/insert `lore_votes` enforcing 1 vote per user per poll.
   - Register all new routers in `backend/app/main.py`.
2. **Frontend Routes & Social UI (`frontend/src/`):**
   - Update `HlsVideoPlayer.tsx` right rail & overlay: interactive Like toggle + counter, slide-up Comment drawer, Share link copy, interactive Meme-Lore Poll pill/sheet, Report modal, and clickable `@username` link to `/u/[username]`.
   - Create `src/app/v/[id]/page.tsx` — Next.js SSR share page using `generateMetadata()` to fetch `GET ${BACKEND_INTERNAL_URL}/api/videos/{id}` and output Open Graph tags (`og:title`, `og:image`, `og:description`, `twitter:card`) for WhatsApp/Discord/Instagram DM cards + instant `HlsVideoPlayer`.
   - Create `src/app/u/[username]/page.tsx` — Public profile header, bio, Follow button, Message button (`/chat/[userId]`), and 3-column clip grid linking to `/v/[id]`.
3. **Phase 3 Verification Gate:**
   - Test likes, comments, follows, lore votes, and reports via API & UI.
   - Verify SSR OG meta tags on `/v/[id]` via `curl -sS http://localhost:3000/v/<video_id>` (tags must be present in initial server HTML, not client-rendered).

### Step 3: Phase 4 — Live 1-on-1 Chat, PWA & Production Hardening
1. **Backend WebSocket Chat & Rate Limiting:**
   - `routers/chat.py`:
     - `WS /ws/chat` — Authenticate via HTTP-only JWT cookie on handshake; ConnectionManager subscribes per user to Redis Pub/Sub `chat:user:{user_id}`; on incoming message, persist to PostgreSQL `messages` and publish JSON event to `chat:user:{recipient_id}` and `chat:user:{sender_id}` (multi-tab sync).
     - `GET /api/chat/conversations` — Recent threads with last message and unread counts.
     - `GET /api/chat/{other_user_id}/messages` — Paginated message history + mark incoming messages `is_read = true`.
   - `core/rate_limit.py` — Sliding/fixed-window Redis rate limits (`rate:{scope}:{key}`) on auth, uploads, comments, reports, and WebSocket messages.
2. **Frontend Chat & PWA:**
   - `src/app/chat/page.tsx` (inbox) & `src/app/chat/[userId]/page.tsx` (live WebSocket thread + reconnect logic); enable `Chat` link in `BottomNav.tsx`.
   - `frontend/public/sw.js` + registration — Cache static shell assets only; explicitly bypass `/api/*`, `/ws/*`, and `/media/*` streams. Add `192×192` and `512×512` PNG icons alongside `icon.svg` in `manifest.json`.
3. **Production Hardening (Coolify + ARM64):**
   - Test `prod` targets of `backend/Dockerfile` and `frontend/Dockerfile` (`docker buildx build --platform linux/amd64,linux/arm64` or native `prod` build test).
   - Document Coolify / Traefik routing rules (`/`, `/v/*` -> `:3000`; `/api/*`, `/ws/*` -> `:8000`; `/media/*` or `media.<domain>` -> Cloudflare R2 / CloudPe) and production `.env` values.

### Step 4: Deferred Authentication (When Ready)
1. Add `pyjwt` + password hashing (`argon2-cffi` or `bcrypt`) + Google token verification (`google-auth` or `httpx` tokeninfo/JWKS) to `backend/requirements.txt`.
2. Implement `backend/app/core/security.py` + `backend/app/routers/auth.py` (`register`, `login`, `google`, `logout`, `me`) setting `HttpOnly`, `SameSite=Lax`, `Secure` (in prod) JWT cookies.
3. Replace `get_or_create_demo_user` dependencies with real authenticated user dependencies across routers and `/ws/chat`.
4. Add `/login` and `/register` (or auth modal) UI in Next.js.

---

## 5. Open Decisions to Confirm with the User
1. **Authentication timing:** Enable auth before Phase 3 social/chat features, or keep `@demo` temporarily?
2. **Embeddings & Moderation:** Keep `ENABLE_MODERATION=false` and `embedding` nullable for now, or wire lightweight local ONNX models (`fastembed` for 384-dim embeddings + `nudenet` ONNX)?
3. **Product Rules:** Can any user create `lore_polls` or only video owners/admins? Can any user DM anyone or only mutual followers?
