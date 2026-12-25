"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { BottomNav } from "@/components/BottomNav";
import { HlsVideoPlayer } from "@/components/HlsVideoPlayer";
import { ReelLayoutStyles } from "@/components/ReelLayoutStyles";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  FilmUploadIcon,
  PlusIcon,
} from "@/components/Icons";
import { fetchFeedClient, type VideoItem } from "@/lib/api";
import { prefetchNextClip } from "@/lib/prefetch";

interface VideoFeedProps {
  initialItems: VideoItem[];
  initialHasMore: boolean;
}

export function VideoFeed({ initialItems, initialHasMore }: VideoFeedProps) {
  const [items, setItems] = useState<VideoItem[]>(initialItems);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isMuted, setIsMuted] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2000);
  }, []);

  // Track which clip is currently snapped into view.
  useEffect(() => {
    const root = containerRef.current;
    if (!root || items.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            const idxAttr = entry.target.getAttribute("data-index");
            if (idxAttr !== null) {
              setActiveIndex(Number(idxAttr));
            }
          }
        }
      },
      { root, threshold: 0.6 }
    );

    slideRefs.current.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [items.length]);

  // 1-Clip Prefetcher: prefetch N+1's index.m3u8 and first 3s .ts chunk.
  useEffect(() => {
    const nextItem = items[activeIndex + 1];
    if (nextItem?.hls_url) {
      void prefetchNextClip(nextItem.hls_url);
    }
  }, [activeIndex, items]);

  // Fetch next batch or seamlessly cycle feed so user never hits an end wall.
  useEffect(() => {
    if (loadingMore || items.length === 0) return;
    if (activeIndex < items.length - 3) return;

    if (!hasMore) {
      if (items.length >= 2 && activeIndex >= items.length - 2) {
        const seen = new Set<string>();
        const cycle: VideoItem[] = [];
        for (const item of items) {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            cycle.push(item);
          }
        }
        if (cycle.length >= 2) {
          setItems((prev) => [...prev, ...cycle]);
        }
      }
      return;
    }

    let cancelled = false;
    setLoadingMore(true);

    const excludeIds = Array.from(new Set(items.map((item) => item.id)));
    fetchFeedClient(10, excludeIds)
      .then((res) => {
        if (cancelled) return;
        setItems((prev) => {
          const existing = new Set(prev.map((p) => p.id));
          const fresh = res.items.filter((it) => !existing.has(it.id));
          return [...prev, ...fresh];
        });
        setHasMore(res.has_more);
      })
      .catch(() => {
        // Keep current queue intact on transient network error.
      })
      .finally(() => {
        if (!cancelled) setLoadingMore(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeIndex, hasMore, items, loadingMore]);

  const scrollToIndex = useCallback(
    (nextIndex: number) => {
      const clamped = Math.max(0, Math.min(items.length - 1, nextIndex));
      const target = slideRefs.current.get(clamped);
      if (target) {
        target.scrollIntoView({ behavior: "smooth" });
      }
    },
    [items.length]
  );

  // Desktop keyboard navigation (ArrowUp/ArrowDown/M).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.key === "ArrowDown" || e.key === "j") {
        e.preventDefault();
        scrollToIndex(activeIndex + 1);
      } else if (e.key === "ArrowUp" || e.key === "k") {
        e.preventDefault();
        scrollToIndex(activeIndex - 1);
      } else if (e.key.toLowerCase() === "m") {
        setIsMuted((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIndex, scrollToIndex]);

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#060608]">
      <ReelLayoutStyles />
      {/* Subtle Feedback Toast */}
      {toast ? (
        <div className="pointer-events-none absolute inset-x-0 top-5 z-40 flex justify-center px-4">
          <div className="rounded-full border border-white/15 bg-zinc-900/90 px-4 py-1.5 text-xs font-medium text-white shadow-lg backdrop-blur-md">
            {toast}
          </div>
        </div>
      ) : null}

      {/* Vertical Scroll-Snap Container */}
      {items.length === 0 ? (
        <div className="mx-auto flex h-dvh max-w-[410px] flex-col items-center justify-center px-8 text-center">
          <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-cyan-300">
            <FilmUploadIcon className="h-8 w-8" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-white">
            The feed is waiting
          </h1>
          <p className="mt-2 max-w-xs text-sm leading-relaxed text-zinc-400">
            Drop your first AI clip (up to 60 seconds) to kick off the HLS
            vertical stream.
          </p>
          <Link
            href="/upload"
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-5 py-3 text-sm font-semibold text-zinc-950 transition-colors hover:bg-cyan-300"
          >
            <PlusIcon className="h-4 w-4" />
            Upload First Clip
          </Link>
        </div>
      ) : (
        <div
          ref={containerRef}
          className="no-scrollbar h-dvh w-full overflow-y-scroll snap-y snap-mandatory"
        >
          {items.map((video, idx) => (
            <div
              key={`${video.id}-${idx}`}
              data-index={idx}
              className="h-dvh w-full snap-start snap-always"
              ref={(el) => {
                if (el) {
                  slideRefs.current.set(idx, el);
                } else {
                  slideRefs.current.delete(idx);
                }
              }}
            >
              <HlsVideoPlayer
                video={video}
                isActive={idx === activeIndex}
                shouldAttach={Math.abs(idx - activeIndex) <= 1}
                isMuted={isMuted}
                onToggleMute={() => setIsMuted((prev) => !prev)}
                onToast={showToast}
              />
            </div>
          ))}
        </div>
      )}

      {/* Bottom Floating Dock */}
      <div
        style={{ bottom: "8px", maxWidth: "430px" }}
        className="reel-nav-dock pointer-events-none absolute inset-x-0 bottom-2 z-30 mx-auto w-[calc(100%-24px)] max-w-[430px] pb-[env(safe-area-inset-bottom)]"
      >
        <BottomNav />
      </div>

      {/* Desktop Swipe Controls */}
      {items.length > 1 ? (
        <div
          style={{ flexDirection: "column" }}
          className="reel-desktop-only hidden lg:flex fixed right-6 top-1/2 -translate-y-1/2 z-30 flex-col gap-2"
        >
          <button
            type="button"
            onClick={() => scrollToIndex(activeIndex - 1)}
            disabled={activeIndex === 0}
            aria-label="Previous video"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-[#11131a] text-zinc-200 transition-colors hover:bg-[#1a1d27] disabled:opacity-30"
          >
            <ChevronUpIcon className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => scrollToIndex(activeIndex + 1)}
            disabled={activeIndex >= items.length - 1}
            aria-label="Next video"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-[#11131a] text-zinc-200 transition-colors hover:bg-[#1a1d27] disabled:opacity-30"
          >
            <ChevronDownIcon className="h-5 w-5" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
