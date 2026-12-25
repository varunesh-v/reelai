"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { BottomNav } from "@/components/BottomNav";
import {
  ArrowLeftIcon,
  PlayIcon,
  SearchIcon,
  XIcon,
} from "@/components/Icons";
import { SearchVideoPlayerModal } from "@/components/SearchVideoPlayerModal";
import { searchVideos, type VideoItem } from "@/lib/api";

export default function SearchPage() {
  const [query, setQuery] = useState("");
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [results, setResults] = useState<VideoItem[]>([]);
  const [availableTags, setAvailableTags] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedVideo, setSelectedVideo] = useState<VideoItem | null>(null);

  const reqSeqRef = useRef(0);
  const hasFilters = Boolean(query.trim() || activeTag);

  const runSearch = useCallback(
    async (qText: string, tagVal: string | null) => {
      const seq = ++reqSeqRef.current;
      const filtering = Boolean(qText.trim() || tagVal);
      if (filtering) setLoading(true);
      try {
        const res = await searchVideos({
          q: qText,
          tag: tagVal,
          limit: filtering ? 30 : 0,
        });
        if (seq !== reqSeqRef.current) return;
        setResults(filtering ? res.items : []);
        setAvailableTags(res.tags);
        setError(null);
      } catch (err) {
        if (seq !== reqSeqRef.current) return;
        setError(
          err instanceof Error ? err.message : "Could not search videos."
        );
      } finally {
        if (seq === reqSeqRef.current) {
          setLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    const delayMs = query.trim() ? 180 : 0;
    const timer = window.setTimeout(() => {
      void runSearch(query, activeTag);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [query, activeTag, runSearch]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasFilters) return;
    void runSearch(query, activeTag);
  };

  const clearFilters = () => {
    setQuery("");
    setActiveTag(null);
    setResults([]);
  };

  const displayTags =
    activeTag && !availableTags.includes(activeTag)
      ? [activeTag, ...availableTags]
      : availableTags;

  return (
    <div className="flex min-h-dvh w-full justify-center bg-[#060608]">
      <main className="relative flex min-h-dvh w-full max-w-[440px] flex-col bg-[#08090d] px-4 pt-5 pb-28 sm:border-x sm:border-white/[0.08]">
        {/* Header */}
        <header className="flex items-center justify-between pb-4">
          <div className="flex items-center gap-2.5">
            <Link
              href="/"
              aria-label="Back to feed"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-zinc-200 transition-colors hover:bg-white/[0.08]"
            >
              <ArrowLeftIcon className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-white">
                Search
              </h1>
              <p className="text-[11px] text-zinc-400">
                Find a clip by video name or tag and play it
              </p>
            </div>
          </div>
        </header>

        {/* Aligned Flex Search Bar (Icon and Input Cannot Overlap) */}
        <form
          onSubmit={handleSubmit}
          style={{
            display: "flex",
            alignItems: "center",
            gap: "10px",
            paddingLeft: "14px",
            paddingRight: "10px",
          }}
          className="rounded-2xl border border-white/10 bg-[#11131a] focus-within:border-[#e0a458]/60"
        >
          <SearchIcon
            style={{ width: "16px", height: "16px", flexShrink: 0 }}
            className="h-4 w-4 shrink-0 text-zinc-400"
          />
          <input
            type="text"
            inputMode="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search video name or #tag..."
            aria-label="Search videos by name or tag"
            className="min-w-0 flex-1 bg-transparent py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none"
          />
          {hasFilters ? (
            <button
              type="button"
              onClick={clearFilters}
              aria-label="Clear search filters"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
            >
              <XIcon className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </form>

        {/* Tag Filter Pills */}
        {displayTags.length > 0 ? (
          <div
            aria-label="Filter by tag"
            className="no-scrollbar mt-3 flex items-center gap-1.5 overflow-x-auto pb-1"
          >
            {displayTags.map((tag) => {
              const selected = activeTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setActiveTag(selected ? null : tag)}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                    selected
                      ? "border border-[#e0a458] bg-[#e0a458]/20 text-[#f3d299]"
                      : "border border-white/10 bg-white/[0.04] text-zinc-300 hover:border-white/20 hover:text-white"
                  }`}
                >
                  #{tag}
                </button>
              );
            })}
          </div>
        ) : null}

        {/* Status & Simple Results List */}
        {error ? (
          <div className="mt-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
            {error}
          </div>
        ) : null}

        {!hasFilters ? (
          <div className="mt-8 flex flex-col items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.02] px-6 py-12 text-center">
            <SearchIcon className="mb-3 h-7 w-7 text-zinc-500" />
            <p className="text-sm font-medium text-white">
              Search clips by name or tag
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              Type a video title above or tap any #tag pill to pull matching clips.
            </p>
          </div>
        ) : loading ? (
          <div className="mt-4 flex flex-col gap-2.5">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-[88px] animate-pulse rounded-2xl border border-white/[0.06] bg-white/[0.04]"
              />
            ))}
          </div>
        ) : results.length === 0 ? (
          <div className="mt-6 flex flex-col items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.02] px-6 py-12 text-center">
            <SearchIcon className="mb-3 h-7 w-7 text-zinc-500" />
            <p className="text-sm font-medium text-white">No matching clips</p>
            <p className="mt-1 text-xs text-zinc-400">
              Try another video name or pick a different tag.
            </p>
            <button
              type="button"
              onClick={clearFilters}
              className="mt-4 rounded-xl border border-white/15 bg-white/[0.06] px-4 py-2 text-xs font-medium text-white hover:bg-white/[0.1]"
            >
              Clear Search
            </button>
          </div>
        ) : (
          <div className="mt-4 flex flex-col gap-2.5">
            <p className="text-xs text-zinc-400">
              {activeTag && query.trim()
                ? `Results for "${query.trim()}" in #${activeTag}`
                : activeTag
                  ? `Clips tagged #${activeTag}`
                  : `Results for "${query.trim()}"`}
            </p>

            {results.map((video) => (
              <div
                key={video.id}
                className="flex items-center gap-3 rounded-2xl border border-white/10 bg-[#0d0f15] p-2.5 transition-colors hover:border-white/20"
              >
                <button
                  type="button"
                  onClick={() => setSelectedVideo(video)}
                  aria-label={`Play ${video.title}`}
                  className="relative h-[72px] w-[54px] shrink-0 overflow-hidden rounded-xl bg-[#090a0f]"
                >
                  {video.thumbnail_url ? (
                    <img
                      src={video.thumbnail_url}
                      alt={video.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-zinc-500">
                      <PlayIcon className="h-5 w-5" />
                    </div>
                  )}
                </button>

                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => setSelectedVideo(video)}
                    className="block w-full text-left"
                  >
                    <p className="truncate text-sm font-semibold text-white hover:text-[#f3d299]">
                      {video.title}
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      @{video.creator.username}
                    </p>
                  </button>

                  {video.tags.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {video.tags.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() =>
                            setActiveTag(activeTag === tag ? null : tag)
                          }
                          className={`rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors ${
                            activeTag === tag
                              ? "bg-[#e0a458]/20 text-[#f3d299]"
                              : "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12] hover:text-white"
                          }`}
                        >
                          #{tag}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedVideo(video)}
                  aria-label={`Watch ${video.title}`}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-white transition-colors hover:border-[#e0a458]/60 hover:bg-[#e0a458]/15 hover:text-[#f3d299]"
                >
                  <PlayIcon className="ml-0.5 h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Bottom Floating Dock */}
        <div
          style={{ bottom: "8px", maxWidth: "430px" }}
          className="pointer-events-none fixed inset-x-0 bottom-2 z-30 mx-auto w-[calc(100%-24px)] max-w-[430px] pb-[env(safe-area-inset-bottom)]"
        >
          <BottomNav />
        </div>
      </main>

      <SearchVideoPlayerModal
        video={selectedVideo}
        onClose={() => setSelectedVideo(null)}
      />
    </div>
  );
}
