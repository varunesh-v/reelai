"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeftIcon, XIcon } from "@/components/Icons";
import type { VideoItem } from "@/lib/api";
import { attachHlsStream } from "@/lib/hls";

interface SearchVideoPlayerModalProps {
  video: VideoItem | null;
  onClose: () => void;
}

export function SearchVideoPlayerModal({
  video,
  onClose,
}: SearchVideoPlayerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [isPortrait, setIsPortrait] = useState(true);

  useEffect(() => {
    if (!video) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [video, onClose]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !video?.hls_url) return;

    const cleanup = attachHlsStream(el, video.hls_url);
    const playPromise = el.play();
    if (playPromise !== undefined) {
      playPromise.catch(() => {
        el.muted = true;
        void el.play().catch(() => {});
      });
    }
    return () => {
      el.pause();
      cleanup();
    };
  }, [video]);

  if (!video) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Playing ${video.title}`}
      onClick={onClose}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/90 px-4 py-5 backdrop-blur-md"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex w-full max-w-[420px] flex-col gap-3"
      >
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#11131a] px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/10 hover:text-white"
          >
            <ArrowLeftIcon className="h-3.5 w-3.5" />
            <span>Back to Search</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close video player"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-[#11131a] text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        <div
          style={{
            borderRadius: "22px",
            backgroundColor: "#090a0f",
            border: "1px solid rgba(255, 255, 255, 0.12)",
            boxShadow: "0 24px 64px -15px rgba(0, 0, 0, 0.9)",
          }}
          className="relative overflow-hidden rounded-[22px]"
        >
          {video.hls_url ? (
            <video
              ref={videoRef}
              controls
              autoPlay
              playsInline
              loop
              poster={video.thumbnail_url ?? undefined}
              onLoadedMetadata={(e) => {
                const el = e.currentTarget;
                if (el.videoWidth > 0 && el.videoHeight > 0) {
                  setIsPortrait(el.videoHeight >= el.videoWidth);
                }
              }}
              className={`max-h-[70dvh] w-full bg-black ${
                isPortrait ? "aspect-[9/16] object-cover" : "aspect-video object-contain"
              }`}
            />
          ) : (
            <div className="flex aspect-video w-full items-center justify-center text-xs text-zinc-400">
              Video stream unavailable
            </div>
          )}
        </div>

        <div className="px-1">
          <h2 className="text-sm font-semibold text-white">{video.title}</h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            @{video.creator.username}
          </p>
          {video.tags.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {video.tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-medium text-zinc-300"
                >
                  #{tag}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
