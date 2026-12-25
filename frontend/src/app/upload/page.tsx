"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BottomNav } from "@/components/BottomNav";
import { CheckCircleIcon, FilmUploadIcon } from "@/components/Icons";
import {
  fetchVideoById,
  uploadVideoWithProgress,
  type VideoItem,
} from "@/lib/api";

const MAX_BYTES = 100 * 1024 * 1024;
const MAX_DURATION_SEC = 60.5;
const SUGGESTED_TAGS = ["ai", "meme", "sora", "kling", "loop"];

type Stage = "idle" | "uploading" | "processing" | "live" | "error";

interface FileMeta {
  durationSec: number;
  width: number;
  height: number;
  sizeMb: string;
}

export default function UploadPage() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileMeta, setFileMeta] = useState<FileMeta | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [tagsText, setTagsText] = useState("");

  const [stage, setStage] = useState<Stage>("idle");
  const [uploadPct, setUploadPct] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [processedVideo, setProcessedVideo] = useState<VideoItem | null>(null);

  // Clean up object URL when file changes or unmounts.
  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  // Poll GET /api/videos/{id} while ARQ + FFmpeg worker processes HLS chunks.
  useEffect(() => {
    if (stage !== "processing" || !processedVideo?.id) return;

    let active = true;
    const timer = window.setInterval(async () => {
      try {
        const latest = await fetchVideoById(processedVideo.id);
        if (!active) return;
        setProcessedVideo(latest);
        if (latest.status === "live") {
          setStage("live");
        } else if (latest.status === "failed" || latest.status === "flagged") {
          setErrorMsg(
            latest.status === "flagged"
              ? "Video was flagged by automated frame moderation."
              : "Background transcoding failed. Try another MP4/MOV clip."
          );
          setStage("error");
        }
      } catch {
        // Retry silently on next poll tick.
      }
    }, 1500);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [stage, processedVideo?.id]);

  const handleSelectFile = (selected: File | null) => {
    setValidationError(null);
    setErrorMsg(null);
    setFileMeta(null);

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    if (!selected) {
      setFile(null);
      return;
    }

    if (selected.size > MAX_BYTES) {
      setFile(null);
      setValidationError(
        `File is ${(selected.size / (1024 * 1024)).toFixed(1)} MB (100 MB max).`
      );
      return;
    }

    const objUrl = URL.createObjectURL(selected);
    const probeEl = document.createElement("video");
    probeEl.preload = "metadata";
    probeEl.src = objUrl;

    probeEl.onloadedmetadata = () => {
      const duration = probeEl.duration;
      const width = probeEl.videoWidth;
      const height = probeEl.videoHeight;

      if (!Number.isFinite(duration) || duration <= 0) {
        URL.revokeObjectURL(objUrl);
        setValidationError("Could not read video duration.");
        return;
      }
      if (duration > MAX_DURATION_SEC) {
        URL.revokeObjectURL(objUrl);
        setValidationError(
          `Clip is ${duration.toFixed(1)}s long. Maximum allowed length is 60s.`
        );
        return;
      }

      setFile(selected);
      setPreviewUrl(objUrl);
      setFileMeta({
        durationSec: duration,
        width,
        height,
        sizeMb: (selected.size / (1024 * 1024)).toFixed(1),
      });
      if (!title.trim()) {
        const cleanName = selected.name
          .replace(/\.[^.]+$/, "")
          .replace(/[_-]+/g, " ")
          .trim()
          .slice(0, 80);
        if (cleanName) setTitle(cleanName);
      }
    };

    probeEl.onerror = () => {
      URL.revokeObjectURL(objUrl);
      setValidationError("Unsupported video format. Try MP4, MOV, or WebM.");
    };
  };

  const toggleSuggestedTag = (tag: string) => {
    const current = tagsText
      .split(/[\s,]+/)
      .map((t) => t.replace(/^#/, "").trim().toLowerCase())
      .filter(Boolean);
    if (current.includes(tag)) {
      setTagsText(current.filter((t) => t !== tag).join(", "));
    } else {
      setTagsText([...current, tag].join(", "));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !title.trim() || validationError) return;

    setStage("uploading");
    setUploadPct(0);
    setErrorMsg(null);

    const formData = new FormData();
    formData.append("file", file);
    formData.append("title", title.trim());
    if (caption.trim()) formData.append("caption", caption.trim());
    if (tagsText.trim()) formData.append("tags", tagsText.trim());

    try {
      const accepted = await uploadVideoWithProgress(formData, (pct) =>
        setUploadPct(pct)
      );
      setProcessedVideo({
        id: accepted.video_id,
        title: title.trim(),
        caption: caption.trim() || null,
        tags: [],
        status: accepted.status,
        hls_url: null,
        thumbnail_url: null,
        duration_sec: fileMeta?.durationSec ?? null,
        views_count: 0,
        likes_count: 0,
        comments_count: 0,
        liked_by_me: false,
        created_at: new Date().toISOString(),
        creator: { id: "", username: "demo", avatar_url: null },
      });
      setStage("processing");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Upload failed.");
      setStage("error");
    }
  };

  const resetForm = () => {
    setFile(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setFileMeta(null);
    setTitle("");
    setCaption("");
    setTagsText("");
    setStage("idle");
    setUploadPct(0);
    setErrorMsg(null);
    setProcessedVideo(null);
  };

  return (
    <div className="flex min-h-dvh w-full justify-center bg-[#060608]">
      <main className="relative flex min-h-dvh w-full max-w-[440px] flex-col justify-between bg-[#08090d] px-4 pt-5 pb-28 sm:border-x sm:border-white/[0.08]">
        <div>
          <header className="flex items-center justify-between pb-5">
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-white">
                Publish Clip
              </h1>
              <p className="text-xs text-zinc-400">
                Max 60s · 100 MB · Auto-converted to 720p H.264 HLS
              </p>
            </div>
            <Link
              href="/"
              className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              Back
            </Link>
          </header>

          {stage === "idle" || stage === "error" ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Video Dropzone / Preview */}
              <input
                ref={fileInputRef}
                type="file"
                accept="video/mp4,video/quicktime,video/webm,video/*"
                className="hidden"
                onChange={(e) => handleSelectFile(e.target.files?.[0] ?? null)}
              />

              {previewUrl && fileMeta ? (
                <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-black">
                  <video
                    src={previewUrl}
                    controls
                    playsInline
                    muted
                    className="max-h-72 w-full object-contain"
                  />
                  <div className="flex items-center justify-between border-t border-white/10 bg-zinc-950/90 px-3 py-2 text-xs">
                    <span className="tabular-nums text-zinc-300">
                      {fileMeta.durationSec.toFixed(1)}s · {fileMeta.width}×
                      {fileMeta.height} · {fileMeta.sizeMb} MB
                    </span>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="font-medium text-cyan-300 hover:text-cyan-200"
                    >
                      Replace
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleSelectFile(e.dataTransfer.files?.[0] ?? null);
                  }}
                  className="flex w-full flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 bg-white/[0.02] px-6 py-12 text-center transition-colors hover:border-cyan-400/50 hover:bg-cyan-400/[0.03]"
                >
                  <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-cyan-400/15 text-cyan-300">
                    <FilmUploadIcon className="h-6 w-6" />
                  </div>
                  <p className="text-sm font-medium text-white">
                    Tap to choose an AI video
                  </p>
                  <p className="mt-1 text-xs text-zinc-400">
                    MP4, MOV, or WebM · up to 60 seconds
                  </p>
                </button>
              )}

              {validationError || errorMsg ? (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                  {validationError || errorMsg}
                </div>
              ) : null}

              <div>
                <label
                  htmlFor="clip-title"
                  className="mb-1.5 block text-xs font-medium text-zinc-300"
                >
                  Title
                </label>
                <input
                  id="clip-title"
                  type="text"
                  required
                  maxLength={200}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Give this clip a punchy title"
                  className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-cyan-400/60 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="clip-caption"
                  className="mb-1.5 block text-xs font-medium text-zinc-300"
                >
                  Caption
                </label>
                <textarea
                  id="clip-caption"
                  rows={2}
                  maxLength={1000}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Prompt notes or backstory..."
                  className="w-full resize-none rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-cyan-400/60 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="clip-tags"
                  className="mb-1.5 block text-xs font-medium text-zinc-300"
                >
                  Tags
                </label>
                <input
                  id="clip-tags"
                  type="text"
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  placeholder="ai, meme, sora"
                  className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-cyan-400/60 focus:outline-none"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {SUGGESTED_TAGS.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleSuggestedTag(tag)}
                      className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition-colors hover:border-cyan-400/40 hover:text-cyan-200"
                    >
                      #{tag}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={!file || !title.trim() || Boolean(validationError)}
                className="w-full rounded-xl bg-cyan-400 py-3 text-sm font-semibold text-zinc-950 transition-colors hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Upload &amp; Process
              </button>
            </form>
          ) : null}

          {stage === "uploading" ? (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center">
              <p className="text-sm font-semibold text-white">
                Uploading raw clip… {uploadPct}%
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                Streaming directly to temporary staging disk
              </p>
              <div className="mt-5 h-2 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-cyan-400 transition-[width] duration-150"
                  style={{ width: `${uploadPct}%` }}
                />
              </div>
            </div>
          ) : null}

          {stage === "processing" ? (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6">
              <div className="flex items-center gap-3">
                <span className="h-3 w-3 animate-pulse rounded-full bg-cyan-400" />
                <div>
                  <p className="text-sm font-semibold text-white">
                    Transcoding H.264 HLS
                  </p>
                  <p className="text-xs text-zinc-400">
                    FFmpeg worker is generating 3s chunks &amp; WebP cover
                  </p>
                </div>
              </div>
              <div className="mt-5 space-y-2.5 text-xs text-zinc-300">
                <div className="flex items-center justify-between rounded-xl bg-black/40 px-3 py-2.5">
                  <span>1. Local staging verified</span>
                  <span className="text-emerald-400">done</span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-black/40 px-3 py-2.5">
                  <span>2. FFmpeg H.264 + .webp thumbnail</span>
                  <span className="text-cyan-300">running</span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-black/40 px-3 py-2.5 text-zinc-500">
                  <span>3. Upload to S3 storage &amp; go live</span>
                  <span>queued</span>
                </div>
              </div>
            </div>
          ) : null}

          {stage === "live" && processedVideo ? (
            <div className="space-y-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.06] p-5">
              <div className="flex items-center gap-2.5 text-emerald-300">
                <CheckCircleIcon className="h-5 w-5" />
                <span className="text-sm font-semibold">
                  Clip is live in the feed
                </span>
              </div>

              {processedVideo.thumbnail_url ? (
                <img
                  src={processedVideo.thumbnail_url}
                  alt={processedVideo.title}
                  className="max-h-64 w-full rounded-xl border border-white/10 bg-black object-contain"
                />
              ) : null}

              <div className="text-xs text-zinc-300">
                <p className="font-semibold text-white">
                  {processedVideo.title}
                </p>
                {processedVideo.duration_sec ? (
                  <p className="mt-0.5 text-zinc-400">
                    Duration: {processedVideo.duration_sec.toFixed(1)}s · HLS
                    ready
                  </p>
                ) : null}
              </div>

              <div className="flex gap-2.5">
                <Link
                  href="/"
                  className="flex-1 rounded-xl bg-cyan-400 py-2.5 text-center text-sm font-semibold text-zinc-950 transition-colors hover:bg-cyan-300"
                >
                  Watch in Feed
                </Link>
                <button
                  type="button"
                  onClick={resetForm}
                  className="rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-white/[0.08]"
                >
                  Upload Another
                </button>
              </div>
            </div>
          ) : null}
        </div>

        {/* Bottom Floating Dock */}
        <div className="pointer-events-none fixed inset-x-0 bottom-3 z-30 mx-auto max-w-[440px] px-3 pb-[env(safe-area-inset-bottom)]">
          <BottomNav />
        </div>
      </main>
    </div>
  );
}
