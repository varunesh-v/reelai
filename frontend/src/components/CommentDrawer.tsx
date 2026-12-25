"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { SendIcon, XIcon } from "@/components/Icons";
import { fetchComments, postComment, type CommentItem } from "@/lib/api";

interface CommentDrawerProps {
  videoId: string;
  isOpen: boolean;
  onClose: () => void;
  onCountChange?: (total: number) => void;
}

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (diffSec < 60) return "now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  return `${Math.floor(diffSec / 86400)}d`;
}

export function CommentDrawer({
  videoId,
  isOpen,
  onClose,
  onCountChange,
}: CommentDrawerProps) {
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setLoading(true);
    setError(null);

    fetchComments(videoId)
      .then((res) => {
        if (!active) return;
        setComments(res.items);
        setTotal(res.total);
        onCountChange?.(res.total);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Could not load comments.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, videoId, onCountChange]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = body.trim();
    if (!trimmed || submitting) return;

    setSubmitting(true);
    setError(null);
    try {
      const created = await postComment(videoId, trimmed);
      setComments((prev) => [created, ...prev]);
      const nextTotal = total + 1;
      setTotal(nextTotal);
      onCountChange?.(nextTotal);
      setBody("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not post comment.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Comments"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[72dvh] w-full max-w-[440px] flex-col rounded-t-3xl border border-white/10 bg-[#0d0f15] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5">
          <h3 className="text-sm font-semibold text-white">
            Comments <span className="text-zinc-400">({total})</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close comments"
            className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {loading ? (
            <p className="py-8 text-center text-xs text-zinc-400">
              Loading comments...
            </p>
          ) : comments.length === 0 ? (
            <p className="py-8 text-center text-xs text-zinc-400">
              No comments yet. Start the thread below.
            </p>
          ) : (
            comments.map((comment) => (
              <div key={comment.id} className="flex items-start gap-3">
                <Link
                  href={`/u/${comment.author.username}`}
                  className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-cyan-400/20 text-xs font-semibold text-cyan-300 ring-1 ring-cyan-400/30"
                >
                  {comment.author.avatar_url ? (
                    <img
                      src={comment.author.avatar_url}
                      alt={comment.author.username}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    comment.author.username.slice(0, 1).toUpperCase()
                  )}
                </Link>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs">
                    <Link
                      href={`/u/${comment.author.username}`}
                      className="font-semibold text-zinc-200 hover:text-cyan-300"
                    >
                      @{comment.author.username}
                    </Link>
                    <span className="text-[11px] text-zinc-500">
                      {formatRelativeTime(comment.created_at)}
                    </span>
                  </div>
                  <p className="mt-0.5 break-words text-sm leading-snug text-zinc-100">
                    {comment.body}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>

        {error ? (
          <p className="px-5 pb-2 text-xs text-rose-300">{error}</p>
        ) : null}

        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-2 border-t border-white/[0.08] px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
        >
          <input
            type="text"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={1000}
            placeholder="Add a comment..."
            className="flex-1 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-cyan-400/60 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!body.trim() || submitting}
            aria-label="Send comment"
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-400 text-zinc-950 transition-colors hover:bg-cyan-300 disabled:opacity-40"
          >
            <SendIcon className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
