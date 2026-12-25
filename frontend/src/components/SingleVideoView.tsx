"use client";

import Link from "next/link";
import { useCallback, useRef, useState } from "react";
import { BottomNav } from "@/components/BottomNav";
import { HlsVideoPlayer } from "@/components/HlsVideoPlayer";
import { ReelLayoutStyles } from "@/components/ReelLayoutStyles";
import { ArrowLeftIcon, PlusIcon } from "@/components/Icons";
import type { VideoItem } from "@/lib/api";

interface SingleVideoViewProps {
  video: VideoItem;
}

export function SingleVideoView({ video }: SingleVideoViewProps) {
  const [isMuted, setIsMuted] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  return (
    <div className="relative flex h-dvh w-full flex-col overflow-hidden bg-[#060608]">
      <ReelLayoutStyles />
      <header className="reel-single-header mx-auto flex w-full max-w-[430px] shrink-0 items-center justify-between px-3 pt-2 pb-0.5 lg:max-w-[1100px] lg:px-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#111318] px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:text-white"
        >
          <ArrowLeftIcon className="h-3.5 w-3.5" />
          <span>Feed</span>
        </Link>

        <Link
          href="/upload"
          aria-label="Upload new clip"
          className="flex h-8 w-8 items-center justify-center rounded-full border border-[#e0a458]/35 bg-[#111318] text-[#e0a458] transition-colors hover:border-[#e0a458]/60"
        >
          <PlusIcon className="h-4 w-4" />
        </Link>
      </header>

      {toast ? (
        <div className="pointer-events-none absolute inset-x-0 top-14 z-40 flex justify-center px-4">
          <div className="rounded-full border border-white/15 bg-zinc-900/90 px-4 py-1.5 text-xs font-medium text-white shadow-lg backdrop-blur-md">
            {toast}
          </div>
        </div>
      ) : null}

      {video.status === "live" && video.hls_url ? (
        <div className="min-h-0 flex-1">
          <HlsVideoPlayer
            video={video}
            isActive={true}
            shouldAttach={true}
            isMuted={isMuted}
            onToggleMute={() => setIsMuted((prev) => !prev)}
            onToast={showToast}
          />
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
          <p className="text-base font-semibold text-white">{video.title}</p>
          <p className="mt-2 text-xs text-zinc-400">
            Status: <span className="font-mono text-[#e0a458]">{video.status}</span>
          </p>
          <Link
            href="/"
            className="mt-6 rounded-xl bg-cyan-400 px-5 py-2.5 text-xs font-semibold text-zinc-950"
          >
            Back to Feed
          </Link>
        </div>
      )}

      <div
        style={{ bottom: "8px", maxWidth: "430px" }}
        className="reel-nav-dock pointer-events-none absolute inset-x-0 bottom-2 z-30 mx-auto w-[calc(100%-24px)] max-w-[430px] pb-[env(safe-area-inset-bottom)]"
      >
        <BottomNav />
      </div>
    </div>
  );
}
