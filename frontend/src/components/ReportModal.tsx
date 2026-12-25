"use client";

import { useState } from "react";
import { CheckCircleIcon, FlagIcon, XIcon } from "@/components/Icons";
import { reportVideo } from "@/lib/api";

interface ReportModalProps {
  videoId: string;
  isOpen: boolean;
  onClose: () => void;
}

const PRESET_REASONS = [
  "NSFW or explicit content",
  "Harassment or hate speech",
  "Spam or misleading clip",
  "Copyright or impersonation",
];

export function ReportModal({ videoId, isOpen, onClose }: ReportModalProps) {
  const [selected, setSelected] = useState(PRESET_REASONS[0]);
  const [details, setDetails] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const reason = details.trim()
      ? `${selected}: ${details.trim()}`
      : selected;
    setSubmitting(true);
    setError(null);
    try {
      await reportVideo(videoId, reason);
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit report.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Report video"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[390px] rounded-2xl border border-white/10 bg-[#0d0f15] p-5 shadow-2xl"
      >
        <div className="flex items-center justify-between pb-3">
          <div className="flex items-center gap-2 text-rose-300">
            <FlagIcon className="h-4 w-4" />
            <h3 className="text-sm font-semibold text-white">Report Clip</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report dialog"
            className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        {submitted ? (
          <div className="space-y-4 py-3 text-center">
            <CheckCircleIcon className="mx-auto h-9 w-9 text-emerald-400" />
            <p className="text-sm font-medium text-white">
              Report submitted for review
            </p>
            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-xl bg-white/10 py-2.5 text-xs font-semibold text-white hover:bg-white/15"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="space-y-1.5">
              {PRESET_REASONS.map((reason) => (
                <button
                  key={reason}
                  type="button"
                  onClick={() => setSelected(reason)}
                  className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs transition-colors ${
                    selected === reason
                      ? "border-rose-400/60 bg-rose-400/10 text-white"
                      : "border-white/10 bg-white/[0.03] text-zinc-300 hover:border-white/20"
                  }`}
                >
                  <span>{reason}</span>
                </button>
              ))}
            </div>

            <textarea
              rows={2}
              maxLength={300}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Optional extra details..."
              className="w-full resize-none rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-rose-400/60 focus:outline-none"
            />

            {error ? (
              <p className="text-xs text-rose-300">{error}</p>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-rose-500 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-rose-400 disabled:opacity-50"
            >
              {submitting ? "Submitting..." : "Submit Report"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
