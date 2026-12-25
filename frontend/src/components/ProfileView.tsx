"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { BottomNav } from "@/components/BottomNav";
import {
  ArrowLeftIcon,
  ChatIcon,
  PlayIcon,
  XIcon,
} from "@/components/Icons";
import {
  toggleUserFollow,
  updateMyProfile,
  uploadMyAvatar,
  type UserProfile,
} from "@/lib/api";

interface ProfileViewProps {
  initialProfile: UserProfile;
}

export function ProfileView({ initialProfile }: ProfileViewProps) {
  const router = useRouter();
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const [profile, setProfile] = useState<UserProfile>(initialProfile);
  const [followBusy, setFollowBusy] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [usernameInput, setUsernameInput] = useState(initialProfile.username);
  const [bioInput, setBioInput] = useState(initialProfile.bio ?? "");
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2200);
  };

  const handleFollowToggle = async () => {
    if (followBusy) return;
    setFollowBusy(true);
    try {
      const res = await toggleUserFollow(profile.id);
      setProfile((prev) => ({
        ...prev,
        is_following: res.following,
        followers_count: res.followers_count,
      }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not update follow");
    } finally {
      setFollowBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const updated = await updateMyProfile({
        username: usernameInput.trim(),
        bio: bioInput.trim(),
      });
      setProfile(updated);
      setEditOpen(false);
      if (updated.username !== initialProfile.username) {
        router.replace(`/u/${updated.username}`);
      } else {
        showToast("Profile updated");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save profile.");
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarSelected = async (file: File | null) => {
    if (!file) return;
    setUploadingAvatar(true);
    setError(null);
    try {
      const updated = await uploadMyAvatar(file);
      setProfile(updated);
      showToast("Avatar updated");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload avatar.");
    } finally {
      setUploadingAvatar(false);
    }
  };

  return (
    <div className="flex min-h-dvh w-full justify-center bg-[#060608]">
      <main className="relative flex min-h-dvh w-full max-w-[440px] flex-col bg-[#08090d] px-4 pt-5 pb-28 sm:border-x sm:border-white/[0.08]">
        {/* Header */}
        <header className="flex items-center justify-between pb-5">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.08]"
          >
            <ArrowLeftIcon className="h-3.5 w-3.5" />
            <span>Feed</span>
          </Link>
          <span className="text-sm font-semibold text-white">
            @{profile.username}
          </span>
          <span className="w-14" />
        </header>

        {toast ? (
          <div className="mb-3 rounded-xl border border-white/15 bg-zinc-900 px-3.5 py-2 text-center text-xs font-medium text-white">
            {toast}
          </div>
        ) : null}

        {/* Profile Card */}
        <section className="flex flex-col items-center text-center">
          <div className="relative">
            <div className="flex h-22 w-22 items-center justify-center overflow-hidden rounded-full border border-cyan-400/40 bg-cyan-400/15 text-2xl font-bold text-cyan-200">
              {profile.avatar_url ? (
                <img
                  src={profile.avatar_url}
                  alt={profile.username}
                  className="h-full w-full object-cover"
                />
              ) : (
                profile.username.slice(0, 1).toUpperCase()
              )}
            </div>
          </div>

          <h1 className="mt-3 text-lg font-semibold text-white">
            @{profile.username}
          </h1>
          {profile.bio ? (
            <p className="mt-1 max-w-xs text-xs leading-relaxed text-zinc-400">
              {profile.bio}
            </p>
          ) : (
            <p className="mt-1 text-xs text-zinc-500">
              Short-form AI video creator
            </p>
          )}

          {/* Counts */}
          <dl className="mt-4 grid w-full max-w-xs grid-cols-3 divide-x divide-white/10 rounded-2xl border border-white/[0.08] bg-white/[0.02] py-2.5">
            <div>
              <dt className="text-[11px] text-zinc-400">Clips</dt>
              <dd className="text-sm font-semibold tabular-nums text-white">
                {profile.videos_count}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-zinc-400">Followers</dt>
              <dd className="text-sm font-semibold tabular-nums text-white">
                {profile.followers_count}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-zinc-400">Following</dt>
              <dd className="text-sm font-semibold tabular-nums text-white">
                {profile.following_count}
              </dd>
            </div>
          </dl>

          {/* Primary Actions */}
          <div className="mt-4 flex w-full max-w-xs gap-2.5">
            {profile.is_me ? (
              <button
                type="button"
                onClick={() => {
                  setUsernameInput(profile.username);
                  setBioInput(profile.bio ?? "");
                  setError(null);
                  setEditOpen(true);
                }}
                className="flex-1 rounded-xl border border-white/15 bg-white/[0.05] py-2.5 text-xs font-semibold text-white transition-colors hover:bg-white/[0.1]"
              >
                Edit Profile
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={followBusy}
                  onClick={handleFollowToggle}
                  className={`flex-1 rounded-xl py-2.5 text-xs font-semibold transition-colors ${
                    profile.is_following
                      ? "border border-white/15 bg-white/[0.06] text-white hover:bg-white/[0.1]"
                      : "bg-cyan-400 text-zinc-950 hover:bg-cyan-300"
                  }`}
                >
                  {profile.is_following ? "Following" : "Follow"}
                </button>
                <Link
                  href={`/chat/${profile.id}`}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/[0.1]"
                >
                  <ChatIcon className="h-4 w-4" />
                  <span>Message</span>
                </Link>
              </>
            )}
          </div>
        </section>

        {/* Uploaded Clips Grid */}
        <section className="mt-6">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Uploaded Clips
          </h2>

          {profile.videos.length === 0 ? (
            <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-8 text-center">
              <p className="text-sm font-medium text-white">No live clips yet</p>
              {profile.is_me ? (
                <Link
                  href="/upload"
                  className="mt-4 inline-block rounded-xl bg-cyan-400 px-4 py-2 text-xs font-semibold text-zinc-950"
                >
                  Upload Clip
                </Link>
              ) : null}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-1.5">
              {profile.videos.map((clip) => (
                <Link
                  key={clip.id}
                  href={`/v/${clip.id}`}
                  className="group relative aspect-[9/16] overflow-hidden rounded-xl border border-white/[0.08] bg-zinc-900"
                >
                  {clip.thumbnail_url ? (
                    <img
                      src={clip.thumbnail_url}
                      alt={clip.title}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : null}
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/90 via-black/40 to-transparent px-2 pt-6 pb-1.5 text-[10px] font-medium text-white">
                    <span className="inline-flex items-center gap-1">
                      <PlayIcon className="h-2.5 w-2.5" />
                      {clip.views_count}
                    </span>
                    {clip.duration_sec ? (
                      <span className="tabular-nums text-zinc-300">
                        {Math.round(clip.duration_sec)}s
                      </span>
                    ) : null}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* Edit Profile Modal */}
        {editOpen ? (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-[2px]"
            onClick={() => setEditOpen(false)}
          >
            <div
              role="dialog"
              aria-label="Edit Profile"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[390px] rounded-2xl border border-white/10 bg-[#0d0f15] p-5 shadow-2xl"
            >
              <div className="flex items-center justify-between pb-4">
                <h3 className="text-sm font-semibold text-white">
                  Edit Profile
                </h3>
                <button
                  type="button"
                  onClick={() => setEditOpen(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white"
                >
                  <XIcon className="h-4 w-4" />
                </button>
              </div>

              <div className="mb-4 flex items-center gap-3">
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) =>
                    handleAvatarSelected(e.target.files?.[0] ?? null)
                  }
                />
                <div className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-full bg-cyan-400/15 text-base font-bold text-cyan-200">
                  {profile.avatar_url ? (
                    <img
                      src={profile.avatar_url}
                      alt={profile.username}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    profile.username.slice(0, 1).toUpperCase()
                  )}
                </div>
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => avatarInputRef.current?.click()}
                  className="rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-white hover:bg-white/[0.08]"
                >
                  {uploadingAvatar ? "Uploading..." : "Change Avatar"}
                </button>
              </div>

              <form onSubmit={handleSaveProfile} className="space-y-3">
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">
                    Username
                  </label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={30}
                    value={usernameInput}
                    onChange={(e) => setUsernameInput(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white focus:border-cyan-400/60 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">Bio</label>
                  <textarea
                    rows={3}
                    maxLength={300}
                    value={bioInput}
                    onChange={(e) => setBioInput(e.target.value)}
                    className="w-full resize-none rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white focus:border-cyan-400/60 focus:outline-none"
                  />
                </div>

                {error ? (
                  <p className="text-xs text-rose-300">{error}</p>
                ) : null}

                <button
                  type="submit"
                  disabled={saving}
                  className="w-full rounded-xl bg-cyan-400 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-cyan-300 disabled:opacity-50"
                >
                  {saving ? "Saving..." : "Save Changes"}
                </button>
              </form>
            </div>
          </div>
        ) : null}

        <div className="pointer-events-none fixed inset-x-0 bottom-3 z-30 mx-auto max-w-[440px] px-3 pb-[env(safe-area-inset-bottom)]">
          <BottomNav />
        </div>
      </main>
    </div>
  );
}
