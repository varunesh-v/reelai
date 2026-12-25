"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { BottomNav } from "@/components/BottomNav";
import { ArrowLeftIcon, ChatIcon, PlusIcon } from "@/components/Icons";
import {
  fetchChatPeers,
  fetchConversations,
  getClientWsBase,
  type ConversationSummary,
  type CreatorSummary,
} from "@/lib/api";

function formatShortTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (diffSec < 60) return "now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  return `${Math.floor(diffSec / 86400)}d`;
}

export default function ChatInboxPage() {
  const [meId, setMeId] = useState<string>("");
  const [threads, setThreads] = useState<ConversationSummary[]>([]);
  const [peers, setPeers] = useState<CreatorSummary[]>([]);
  const [search, setSearch] = useState("");
  const [showPeers, setShowPeers] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadInbox = useCallback(async () => {
    try {
      const [convRes, peerRes] = await Promise.all([
        fetchConversations(),
        fetchChatPeers(),
      ]);
      setMeId(convRes.me_id);
      setThreads(convRes.items);
      setPeers(peerRes.items);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load messages.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInbox();
  }, [loadInbox]);

  // Listen for live incoming DMs to update inbox order and unread badges.
  useEffect(() => {
    const ws = new WebSocket(`${getClientWsBase()}/ws/chat`);
    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as { type?: string };
        if (data.type === "message" || data.type === "read") {
          void loadInbox();
        }
      } catch {
        // Ignore malformed frame.
      }
    };
    return () => {
      ws.close();
    };
  }, [loadInbox]);

  useEffect(() => {
    if (!showPeers) return;
    const handle = window.setTimeout(() => {
      void fetchChatPeers(search)
        .then((res) => setPeers(res.items))
        .catch(() => {});
    }, 200);
    return () => window.clearTimeout(handle);
  }, [search, showPeers]);

  return (
    <div className="flex min-h-dvh w-full justify-center bg-[#060608]">
      <main className="relative flex min-h-dvh w-full max-w-[440px] flex-col bg-[#08090d] px-4 pt-5 pb-28 sm:border-x sm:border-white/[0.08]">
        <header className="flex items-center justify-between pb-4">
          <div className="flex items-center gap-2.5">
            <Link
              href="/"
              aria-label="Back to feed"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-zinc-200 hover:bg-white/[0.08]"
            >
              <ArrowLeftIcon className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-white">
                Direct Messages
              </h1>
              <p className="text-[11px] text-zinc-400">
                Real-time 1-on-1 creator chat
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowPeers((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-full border border-cyan-400/35 bg-cyan-400/15 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-400/25"
          >
            <PlusIcon className="h-3.5 w-3.5" />
            <span>{showPeers ? "Close" : "New DM"}</span>
          </button>
        </header>

        {showPeers ? (
          <section className="mb-4 rounded-2xl border border-cyan-400/20 bg-cyan-400/[0.03] p-3.5">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search @username..."
              className="w-full rounded-xl border border-white/10 bg-black/50 px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-cyan-400/60 focus:outline-none"
            />
            <div className="mt-3 max-h-48 space-y-1.5 overflow-y-auto">
              {peers.length === 0 ? (
                <p className="py-3 text-center text-xs text-zinc-400">
                  No other creators found yet.
                </p>
              ) : (
                peers.map((peer) => (
                  <Link
                    key={peer.id}
                    href={`/chat/${peer.id}`}
                    className="flex items-center justify-between rounded-xl px-2.5 py-2 transition-colors hover:bg-white/[0.06]"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-cyan-400/15 text-xs font-semibold text-cyan-200">
                        {peer.avatar_url ? (
                          <img
                            src={peer.avatar_url}
                            alt={peer.username}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          peer.username.slice(0, 1).toUpperCase()
                        )}
                      </span>
                      <span className="text-xs font-medium text-white">
                        @{peer.username}
                      </span>
                    </div>
                    <span className="text-[11px] font-medium text-cyan-300">
                      Chat
                    </span>
                  </Link>
                ))
              )}
            </div>
          </section>
        ) : null}

        {error ? (
          <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        ) : null}

        {loading ? (
          <p className="py-12 text-center text-xs text-zinc-400">
            Loading conversations...
          </p>
        ) : threads.length === 0 ? (
          <div className="my-8 flex flex-col items-center rounded-2xl border border-white/[0.08] bg-white/[0.02] px-6 py-10 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-400/15 text-cyan-300">
              <ChatIcon className="h-6 w-6" />
            </div>
            <h2 className="text-sm font-semibold text-white">No messages yet</h2>
            <p className="mt-1 max-w-xs text-xs leading-relaxed text-zinc-400">
              Tap New DM or open any creator&apos;s profile to start a live
              1-on-1 chat.
            </p>
          </div>
        ) : (
          <ul className="space-y-2">
            {threads.map(({ peer, last_message, unread_count }) => {
              const fromMe = last_message.sender_id === meId;
              return (
                <li key={peer.id}>
                  <Link
                    href={`/chat/${peer.id}`}
                    className="flex items-center gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] px-3.5 py-3 transition-colors hover:border-white/15 hover:bg-white/[0.06]"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-cyan-400/15 text-sm font-semibold text-cyan-200 ring-1 ring-cyan-400/30">
                      {peer.avatar_url ? (
                        <img
                          src={peer.avatar_url}
                          alt={peer.username}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        peer.username.slice(0, 1).toUpperCase()
                      )}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-semibold text-white">
                          @{peer.username}
                        </span>
                        <span className="shrink-0 text-[11px] text-zinc-500">
                          {formatShortTime(last_message.created_at)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <p
                          className={`truncate text-xs ${
                            unread_count > 0
                              ? "font-medium text-white"
                              : "text-zinc-400"
                          }`}
                        >
                          {fromMe ? "You: " : ""}
                          {last_message.body}
                        </p>
                        {unread_count > 0 ? (
                          <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-cyan-400 px-1.5 text-[11px] font-bold tabular-nums text-zinc-950">
                            {unread_count}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}

        <div className="pointer-events-none fixed inset-x-0 bottom-3 z-30 mx-auto max-w-[440px] px-3 pb-[env(safe-area-inset-bottom)]">
          <BottomNav />
        </div>
      </main>
    </div>
  );
}
