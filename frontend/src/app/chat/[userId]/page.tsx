"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeftIcon, SendIcon } from "@/components/Icons";
import {
  fetchMessageHistory,
  getClientWsBase,
  type ChatMessage,
  type CreatorSummary,
} from "@/lib/api";

function formatClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export default function ChatThreadPage() {
  const params = useParams<{ userId: string }>();
  const otherUserId = params.userId;

  const [meId, setMeId] = useState<string>("");
  const [peer, setPeer] = useState<CreatorSummary | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const [input, setInput] = useState("");
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const scrollToBottom = useCallback(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  // Load initial message history from PostgreSQL.
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    fetchMessageHistory(otherUserId)
      .then((res) => {
        if (!active) return;
        setMeId(res.me_id);
        setPeer(res.peer);
        setMessages(res.items);
        setHasMore(res.has_more);
        window.setTimeout(() => scrollToBottom(), 50);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "Could not load chat history."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [otherUserId, scrollToBottom]);

  // Connect live WebSocket with auto-reconnect and multi-tab deduplication.
  useEffect(() => {
    let disposed = false;
    let pingTimer: number | null = null;

    const connect = () => {
      if (disposed) return;
      const ws = new WebSocket(`${getClientWsBase()}/ws/chat`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) return;
        setConnected(true);
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping" }));
          }
        }, 25000);
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data) as {
            type?: string;
            message?: ChatMessage;
            detail?: string;
            reader_id?: string;
          };

          if (payload.type === "error" && payload.detail) {
            setError(payload.detail);
            return;
          }

          if (payload.type === "read" && payload.reader_id === otherUserId) {
            setMessages((prev) =>
              prev.map((m) =>
                m.recipient_id === otherUserId ? { ...m, is_read: true } : m
              )
            );
            return;
          }

          if (payload.type === "message" && payload.message) {
            const incoming = payload.message;
            const belongsToThread =
              incoming.sender_id === otherUserId ||
              incoming.recipient_id === otherUserId;
            if (!belongsToThread) return;

            setMessages((prev) => {
              if (prev.some((m) => m.id === incoming.id)) return prev;
              return [...prev, incoming];
            });

            if (
              incoming.sender_id === otherUserId &&
              ws.readyState === WebSocket.OPEN
            ) {
              ws.send(
                JSON.stringify({ type: "read", other_user_id: otherUserId })
              );
            }
            window.setTimeout(() => scrollToBottom(), 40);
          }
        } catch {
          // Ignore malformed WS frame.
        }
      };

      ws.onclose = () => {
        if (pingTimer) window.clearInterval(pingTimer);
        setConnected(false);
        if (!disposed) {
          reconnectTimerRef.current = window.setTimeout(connect, 2000);
        }
      };
    };

    connect();

    return () => {
      disposed = true;
      if (pingTimer) window.clearInterval(pingTimer);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, [otherUserId, scrollToBottom]);

  const handleLoadOlder = async () => {
    if (!hasMore || loadingOlder || messages.length === 0) return;
    setLoadingOlder(true);
    try {
      const oldest = messages[0].created_at;
      const res = await fetchMessageHistory(otherUserId, oldest);
      setMessages((prev) => {
        const existing = new Set(prev.map((m) => m.id));
        const older = res.items.filter((m) => !existing.has(m.id));
        return [...older, ...prev];
      });
      setHasMore(res.has_more);
    } catch {
      // Preserve current messages on transient error.
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    const body = input.trim();
    const ws = wsRef.current;
    if (!body || !ws || ws.readyState !== WebSocket.OPEN) return;

    setError(null);
    ws.send(
      JSON.stringify({
        type: "message",
        recipient_id: otherUserId,
        body,
      })
    );
    setInput("");
  };

  return (
    <div className="flex min-h-dvh w-full justify-center bg-[#060608]">
      <div className="flex h-dvh w-full max-w-[440px] flex-col bg-[#08090d] sm:border-x sm:border-white/[0.08]">
        {/* Header */}
        <header className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3.5">
          <div className="flex items-center gap-3">
            <Link
              href="/chat"
              aria-label="Back to inbox"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-zinc-200 hover:bg-white/[0.08]"
            >
              <ArrowLeftIcon className="h-4 w-4" />
            </Link>

            {peer ? (
              <Link
                href={`/u/${peer.username}`}
                className="flex items-center gap-2.5 hover:opacity-90"
              >
                <span className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-cyan-400/15 text-xs font-semibold text-cyan-200 ring-1 ring-cyan-400/30">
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
                <div>
                  <p className="text-sm font-semibold text-white">
                    @{peer.username}
                  </p>
                  <p className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        connected ? "bg-emerald-400" : "bg-amber-400"
                      }`}
                    />
                    {connected ? "Live" : "Reconnecting..."}
                  </p>
                </div>
              </Link>
            ) : (
              <span className="text-sm font-semibold text-zinc-300">Chat</span>
            )}
          </div>
        </header>

        {/* Message List */}
        <div className="flex-1 space-y-2.5 overflow-y-auto px-4 py-4">
          {hasMore ? (
            <div className="pb-2 text-center">
              <button
                type="button"
                disabled={loadingOlder}
                onClick={handleLoadOlder}
                className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[11px] text-zinc-300 hover:bg-white/[0.08]"
              >
                {loadingOlder ? "Loading..." : "Load earlier messages"}
              </button>
            </div>
          ) : null}

          {loading ? (
            <p className="py-10 text-center text-xs text-zinc-400">
              Loading thread...
            </p>
          ) : messages.length === 0 ? (
            <p className="py-10 text-center text-xs text-zinc-400">
              Say hello to start this conversation.
            </p>
          ) : (
            messages.map((msg) => {
              const isMine = msg.sender_id === meId;
              return (
                <div
                  key={msg.id}
                  className={`flex ${isMine ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 text-sm leading-snug ${
                      isMine
                        ? "rounded-br-sm bg-cyan-400 text-zinc-950"
                        : "rounded-bl-sm border border-white/10 bg-white/[0.06] text-white"
                    }`}
                  >
                    <p className="break-words whitespace-pre-wrap">{msg.body}</p>
                    <div
                      className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${
                        isMine ? "text-zinc-800" : "text-zinc-400"
                      }`}
                    >
                      <span>{formatClock(msg.created_at)}</span>
                      {isMine && msg.is_read ? <span>· Read</span> : null}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        {error ? (
          <div className="mx-4 mb-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        ) : null}

        {/* Composer */}
        <form
          onSubmit={handleSend}
          className="flex items-center gap-2 border-t border-white/[0.08] bg-[#08090d] px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={2000}
            placeholder={
              connected ? "Message..." : "Connecting to live chat..."
            }
            className="flex-1 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-cyan-400/60 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!input.trim() || !connected}
            aria-label="Send message"
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-400 text-zinc-950 transition-colors hover:bg-cyan-300 disabled:opacity-40"
          >
            <SendIcon className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
