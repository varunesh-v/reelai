"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CommentDrawer } from "@/components/CommentDrawer";
import {
  CommentIcon,
  FlagIcon,
  HeartIcon,
  PauseIcon,
  PlayIcon,
  SendIcon,
  VolumeOffIcon,
  VolumeOnIcon,
} from "@/components/Icons";
import { ReportModal } from "@/components/ReportModal";
import {
  sendWatchTelemetry,
  toggleVideoLike,
  type VideoItem,
} from "@/lib/api";
import { attachHlsStream } from "@/lib/hls";

interface HlsVideoPlayerProps {
  video: VideoItem;
  isActive: boolean;
  shouldAttach: boolean;
  isMuted: boolean;
  onToggleMute: () => void;
  onToast?: (msg: string) => void;
}

function isRecentClip(createdAtIso: string): boolean {
  const createdMs = Date.parse(createdAtIso);
  if (Number.isNaN(createdMs)) return true;
  return Date.now() - createdMs < 7 * 24 * 60 * 60 * 1000;
}

export function HlsVideoPlayer({
  video,
  isActive,
  shouldAttach,
  isMuted,
  onToggleMute,
  onToast,
}: HlsVideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [isPortrait, setIsPortrait] = useState(true);
  const [progress, setProgress] = useState(0);
  const [pulseState, setPulseState] = useState<"play" | "pause" | null>(null);
  const [captionExpanded, setCaptionExpanded] = useState(false);

  const [liked, setLiked] = useState(video.liked_by_me);
  const [likesCount, setLikesCount] = useState(video.likes_count);
  const [commentsCount, setCommentsCount] = useState(video.comments_count);
  const [likeBusy, setLikeBusy] = useState(false);

  const [commentsOpen, setCommentsOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);

  const activeStartRef = useRef<number | null>(null);
  const accumulatedMsRef = useRef(0);
  const completedRef = useRef(false);
  const telemetrySentRef = useRef(false);

  useEffect(() => {
    setLiked(video.liked_by_me);
    setLikesCount(video.likes_count);
    setCommentsCount(video.comments_count);
  }, [video.id, video.liked_by_me, video.likes_count, video.comments_count]);

  // Attach HLS stream only for active & adjacent slides.
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !shouldAttach || !video.hls_url) {
      return;
    }

    setIsReady(false);
    return attachHlsStream(el, video.hls_url);
  }, [shouldAttach, video.hls_url]);

  // Keep mute state synced.
  useEffect(() => {
    const el = videoRef.current;
    if (el) {
      el.muted = isMuted;
    }
  }, [isMuted]);

  // Handle active playback and watch-time telemetry on leave.
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;

    const flushTelemetry = () => {
      if (telemetrySentRef.current) return;
      if (activeStartRef.current !== null) {
        accumulatedMsRef.current += performance.now() - activeStartRef.current;
        activeStartRef.current = null;
      }
      const watchMs = Math.round(accumulatedMsRef.current);
      if (watchMs < 200 && !completedRef.current) return;

      const durationMs = Math.round(
        (video.duration_sec || el.duration || 0) * 1000
      );
      telemetrySentRef.current = true;
      sendWatchTelemetry(video.id, {
        watch_ms: watchMs,
        duration_ms: durationMs,
        completed: completedRef.current,
        swiped_early:
          !completedRef.current && durationMs > 0 && watchMs < durationMs * 0.5,
      });
    };

    if (isActive) {
      accumulatedMsRef.current = 0;
      completedRef.current = false;
      telemetrySentRef.current = false;
      activeStartRef.current = performance.now();

      el.muted = isMuted;
      const playPromise = el.play();
      if (playPromise !== undefined) {
        playPromise.catch(() => {
          el.muted = true;
          void el.play().catch(() => {});
        });
      }

      const onPageHide = () => flushTelemetry();
      window.addEventListener("pagehide", onPageHide);
      return () => {
        window.removeEventListener("pagehide", onPageHide);
        el.pause();
        flushTelemetry();
      };
    } else {
      el.pause();
      el.currentTime = 0;
      setIsPlaying(false);
      setProgress(0);
    }
  }, [isActive, isMuted, video.duration_sec, video.id]);

  const togglePlayPause = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      if (activeStartRef.current === null) {
        activeStartRef.current = performance.now();
      }
      void el.play().catch(() => {});
      setPulseState("play");
    } else {
      if (activeStartRef.current !== null) {
        accumulatedMsRef.current += performance.now() - activeStartRef.current;
        activeStartRef.current = null;
      }
      el.pause();
      setPulseState("pause");
    }
    window.setTimeout(() => setPulseState(null), 500);
  };

  const handleToggleLike = async () => {
    if (likeBusy) return;
    const prevLiked = liked;
    const prevCount = likesCount;
    setLiked(!prevLiked);
    setLikesCount(prevLiked ? Math.max(0, prevCount - 1) : prevCount + 1);
    setLikeBusy(true);

    try {
      const res = await toggleVideoLike(video.id);
      setLiked(res.liked);
      setLikesCount(res.likes_count);
    } catch {
      setLiked(prevLiked);
      setLikesCount(prevCount);
      onToast?.("Could not update like");
    } finally {
      setLikeBusy(false);
    }
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/v/${video.id}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: video.title,
          text: video.caption || `Watch @${video.creator.username} on ReelAI`,
          url: shareUrl,
        });
        return;
      } catch {
        // User canceled native share or clipboard fallback needed.
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      onToast?.("Share link copied");
    } catch {
      onToast?.(shareUrl);
    }
  };

  const mediaFitClass = isPortrait ? "object-cover" : "object-contain";
  const isNew = isRecentClip(video.created_at);
  const tagLine = video.tags.slice(0, 3).map((t) => `#${t}`).join(" ");

  const renderCreatorBlock = (compact: boolean) => (
    <div className={compact ? "space-y-1.5" : "space-y-2.5 text-left"}>
      <div className="flex items-center gap-2">
        <Link
          href={`/u/${video.creator.username}`}
          className="inline-flex min-w-0 items-center gap-2 hover:opacity-90"
        >
          <span
            style={{
              backgroundColor: "rgba(224, 164, 88, 0.18)",
              color: "#e0a458",
              border: "1px solid rgba(224, 164, 88, 0.38)",
            }}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full text-xs font-semibold"
          >
            {video.creator.avatar_url ? (
              <img
                src={video.creator.avatar_url}
                alt={video.creator.username}
                className="h-full w-full object-cover"
              />
            ) : (
              video.creator.username.slice(0, 1).toUpperCase()
            )}
          </span>
          <span className="truncate text-sm font-semibold text-white">
            @{video.creator.username}
          </span>
        </Link>
        <span
          style={{ color: "#e0a458" }}
          className="shrink-0 text-xs font-semibold"
        >
          {isNew ? "New" : "AI"}
        </span>
      </div>

      <h2 className="text-[15px] font-semibold leading-snug text-white">
        {video.title}
      </h2>

      {video.caption ? (
        <button
          type="button"
          onClick={() => setCaptionExpanded((prev) => !prev)}
          className="block w-full text-left text-xs leading-relaxed text-zinc-300 hover:text-white"
        >
          <span className={captionExpanded ? "" : "line-clamp-2"}>
            {video.caption}
          </span>
        </button>
      ) : null}

      <p className="text-xs text-zinc-400">
        {video.views_count} views{tagLine ? ` · ${tagLine}` : ""}
      </p>
    </div>
  );

  const renderActionColumn = (includeMute: boolean) => {
    const actions = [
      {
        key: "like",
        onClick: handleToggleLike,
        ariaLabel: liked ? "Unlike video" : "Like video",
        btnClass:
          "text-white transition-transform hover:scale-105 active:scale-95",
        hoverBg: "group-hover:bg-white/[0.08]",
        labelClass:
          "text-[11px] font-medium leading-none tabular-nums text-zinc-200",
        label: likesCount,
        icon: (
          <HeartIcon
            style={{ width: "24px", height: "24px" }}
            className={`h-6 w-6 ${
              liked ? "fill-rose-500 text-rose-500" : "text-white/95"
            }`}
          />
        ),
      },
      {
        key: "comment",
        onClick: () => setCommentsOpen(true),
        ariaLabel: "Open comments",
        btnClass:
          "text-white transition-transform hover:scale-105 active:scale-95",
        hoverBg: "group-hover:bg-white/[0.08]",
        labelClass:
          "text-[11px] font-medium leading-none tabular-nums text-zinc-200",
        label: commentsCount,
        icon: (
          <CommentIcon
            style={{ width: "24px", height: "24px" }}
            className="h-6 w-6 text-white/95"
          />
        ),
      },
      {
        key: "share",
        onClick: handleShare,
        ariaLabel: "Share clip",
        btnClass:
          "text-white transition-transform hover:scale-105 active:scale-95",
        hoverBg: "group-hover:bg-white/[0.08]",
        labelClass: "text-[11px] font-medium leading-none text-zinc-300",
        label: "Share",
        icon: (
          <SendIcon
            style={{ width: "22px", height: "22px" }}
            className="h-[22px] w-[22px] -translate-x-[0.5px] translate-y-[0.5px] text-white/95"
          />
        ),
      },
      ...(includeMute
        ? [
            {
              key: "mute",
              onClick: onToggleMute,
              ariaLabel: isMuted ? "Unmute audio" : "Mute audio",
              btnClass:
                "text-white/95 transition-transform active:scale-95",
              hoverBg: "group-hover:bg-white/[0.08]",
              labelClass:
                "text-[10px] font-medium leading-none text-zinc-300",
              label: isMuted ? "Muted" : "Sound",
              icon: isMuted ? (
                <VolumeOffIcon
                  style={{ width: "20px", height: "20px" }}
                  className="h-5 w-5 text-zinc-200"
                />
              ) : (
                <VolumeOnIcon
                  style={{ color: "#e0a458", width: "20px", height: "20px" }}
                  className="h-5 w-5"
                />
              ),
            },
          ]
        : []),
      {
        key: "report",
        onClick: () => setReportOpen(true),
        ariaLabel: "Report video",
        btnClass: "text-zinc-400 transition-colors hover:text-rose-300",
        hoverBg: "group-hover:bg-rose-500/10",
        labelClass:
          "text-[10px] font-medium leading-none text-zinc-500 group-hover:text-rose-300",
        label: "Report",
        icon: (
          <FlagIcon
            style={{ width: "18px", height: "18px" }}
            className="h-[18px] w-[18px]"
          />
        ),
      },
    ];

    return (
      <div className="reel-action-col flex flex-col items-center">
        {actions.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={item.onClick}
            aria-label={item.ariaLabel}
            className={`reel-action-btn group ${item.btnClass}`}
          >
            <span
              className={`reel-action-icon flex h-9 w-9 items-center justify-center rounded-full transition-colors ${item.hoverBg}`}
            >
              {item.icon}
            </span>
            <span className={item.labelClass}>{item.label}</span>
          </button>
        ))}
      </div>
    );
  };

  return (
    <article className="reel-stage relative flex h-full w-full flex-col items-center justify-center bg-[#060608] px-3 pt-1.5 pb-[75px] lg:px-6 lg:pt-2 lg:pb-[66px] select-none">
      {/* Instagram Web 3-Column Row on Desktop; Centered Full Card on Mobile */}
      <div className="reel-grid flex h-full w-full max-w-[1100px] items-center justify-center lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,430px)_minmax(0,1fr)] lg:items-end lg:gap-7">
        {/* Desktop Left: Clean Unboxed Creator & Clip Info */}
        <aside className="reel-desktop-only hidden lg:flex min-w-0 justify-end pb-2">
          <div style={{ maxWidth: "244px" }} className="w-full max-w-[244px]">
            {renderCreatorBlock(false)}
          </div>
        </aside>

        {/* Center: Full-Height Rounded Luxury Video Card */}
        <div
          style={{
            maxWidth: "430px",
            borderRadius: "22px",
            backgroundColor: "#090a0f",
            border: "1px solid rgba(255, 255, 255, 0.1)",
            boxShadow: "0 24px 64px -15px rgba(0, 0, 0, 0.9)",
            transform: "translateZ(0)",
            WebkitMaskImage: "-webkit-radial-gradient(white, black)",
          }}
          className="reel-card relative mx-auto h-full w-full max-w-[430px] overflow-hidden rounded-[22px]"
        >
          {video.thumbnail_url ? (
            <img
              src={video.thumbnail_url}
              alt={video.title}
              onLoad={(e) => {
                const img = e.currentTarget;
                if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                  setIsPortrait(img.naturalHeight >= img.naturalWidth);
                }
              }}
              className={`pointer-events-none absolute inset-0 h-full w-full ${mediaFitClass} transition-opacity duration-300 ${
                isReady ? "opacity-0" : "opacity-100"
              }`}
            />
          ) : null}

          <video
            ref={videoRef}
            playsInline
            loop
            muted={isMuted}
            preload="auto"
            poster={video.thumbnail_url ?? undefined}
            onClick={togglePlayPause}
            onLoadedMetadata={(e) => {
              const el = e.currentTarget;
              if (el.videoWidth > 0 && el.videoHeight > 0) {
                setIsPortrait(el.videoHeight >= el.videoWidth);
              }
            }}
            onPlaying={() => {
              setIsReady(true);
              setIsPlaying(true);
            }}
            onPause={() => setIsPlaying(false)}
            onTimeUpdate={(e) => {
              const target = e.currentTarget;
              if (target.duration > 0) {
                const pct = (target.currentTime / target.duration) * 100;
                setProgress(pct);
                if (pct >= 92) {
                  completedRef.current = true;
                }
              }
            }}
            className={`h-full w-full cursor-pointer ${mediaFitClass}`}
          />

          {/* Ephemeral Tap Play/Pause Indicator Only */}
          {pulseState || !isPlaying ? (
            <button
              type="button"
              onClick={togglePlayPause}
              aria-label={isPlaying ? "Pause video" : "Play video"}
              className={`pointer-events-auto absolute inset-0 m-auto flex h-14 w-14 items-center justify-center rounded-full border border-white/20 bg-[#111318]/75 text-white backdrop-blur-md transition-opacity duration-200 ${
                isPlaying && !pulseState
                  ? "pointer-events-none opacity-0"
                  : "opacity-100"
              }`}
            >
              {pulseState === "pause" || !isPlaying ? (
                <PlayIcon className="ml-0.5 h-6 w-6" />
              ) : (
                <PauseIcon className="h-6 w-6" />
              )}
            </button>
          ) : null}

          {/* Desktop-Only Tiny Corner Mute Button (matches Insta Web) */}
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={isMuted ? "Unmute audio" : "Mute audio"}
            style={{
              position: "absolute",
              right: "12px",
              bottom: "14px",
              width: "28px",
              height: "28px",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 20,
              backgroundColor: "rgba(15, 17, 22, 0.72)",
              border: "1px solid rgba(255, 255, 255, 0.14)",
            }}
            className="reel-desktop-only hidden lg:flex absolute right-3 bottom-3.5 z-20 h-7 w-7 items-center justify-center rounded-full text-white backdrop-blur-md transition-transform active:scale-95"
          >
            {isMuted ? (
              <VolumeOffIcon
                style={{ width: "14px", height: "14px" }}
                className="h-3.5 w-3.5 text-zinc-200"
              />
            ) : (
              <VolumeOnIcon
                style={{ color: "#e0a458", width: "14px", height: "14px" }}
                className="h-3.5 w-3.5"
              />
            )}
          </button>

          {/* Mobile-Only Inside Bottom Corners (Profile Left + Likes/Comments Right) */}
          <div className="reel-mobile-only lg:hidden">
            <div
              style={{
                background:
                  "linear-gradient(to top, rgba(6,6,8,0.9) 0%, rgba(6,6,8,0.45) 55%, transparent 100%)",
              }}
              className="pointer-events-none absolute inset-x-0 bottom-0 h-56"
            />
            <div
              style={{
                position: "absolute",
                left: "16px",
                right: "68px",
                bottom: "16px",
                zIndex: 20,
                filter: "drop-shadow(0 1px 4px rgba(0, 0, 0, 0.92))",
              }}
              className="pointer-events-auto absolute right-[68px] bottom-4 left-4 z-20"
            >
              {renderCreatorBlock(true)}
            </div>
            <div
              style={{
                position: "absolute",
                right: "10px",
                bottom: "14px",
                zIndex: 20,
                filter: "drop-shadow(0 1px 4px rgba(0, 0, 0, 0.92))",
              }}
              className="pointer-events-auto absolute right-2.5 bottom-3.5 z-20"
            >
              {renderActionColumn(true)}
            </div>
          </div>

          {/* Hairline Champagne Progress Bar Along Bottom Edge */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[2.5px] bg-white/10">
            <div
              className="h-full bg-gradient-to-r from-[#d9a05b] to-[#f3d299] transition-[width] duration-150 ease-linear"
              style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
            />
          </div>
        </div>

        {/* Desktop Right: Minimal Vertical Icon Stack + Counts */}
        <aside className="reel-desktop-only hidden lg:flex min-w-0 justify-start pb-2">
          {renderActionColumn(false)}
        </aside>
      </div>

      {/* Phase 3 Interactive Social Sheets */}
      <CommentDrawer
        videoId={video.id}
        isOpen={commentsOpen}
        onClose={() => setCommentsOpen(false)}
        onCountChange={setCommentsCount}
      />

      <ReportModal
        videoId={video.id}
        isOpen={reportOpen}
        onClose={() => setReportOpen(false)}
      />
    </article>
  );
}
