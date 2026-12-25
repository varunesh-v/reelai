export interface CreatorSummary {
  id: string;
  username: string;
  avatar_url: string | null;
}

export interface VideoItem {
  id: string;
  title: string;
  caption: string | null;
  tags: string[];
  status: "processing" | "live" | "flagged" | "failed" | string;
  hls_url: string | null;
  thumbnail_url: string | null;
  duration_sec: number | null;
  views_count: number;
  likes_count: number;
  comments_count: number;
  liked_by_me: boolean;
  created_at: string;
  creator: CreatorSummary;
}

export interface FeedResponse {
  items: VideoItem[];
  has_more: boolean;
}

export interface VideoSearchResponse {
  items: VideoItem[];
  tags: string[];
}

export interface UploadAcceptedResponse {
  video_id: string;
  status: string;
}

export interface TelemetryPayload {
  watch_ms: number;
  duration_ms: number;
  completed: boolean;
  swiped_early: boolean;
}

export interface LikeToggleResponse {
  liked: boolean;
  likes_count: number;
}

export interface CommentItem {
  id: string;
  video_id: string;
  body: string;
  created_at: string;
  author: CreatorSummary;
}

export interface CommentListResponse {
  items: CommentItem[];
  total: number;
}

export interface ReportResponse {
  id: string;
  status: string;
}

export interface UserProfile {
  id: string;
  username: string;
  bio: string | null;
  avatar_url: string | null;
  created_at: string;
  followers_count: number;
  following_count: number;
  videos_count: number;
  is_following: boolean;
  is_me: boolean;
  videos: VideoItem[];
}

export interface FollowToggleResponse {
  following: boolean;
  followers_count: number;
}

export interface ChatMessage {
  id: string;
  sender_id: string;
  recipient_id: string;
  body: string;
  is_read: boolean;
  created_at: string;
}

export interface ConversationSummary {
  peer: CreatorSummary;
  last_message: ChatMessage;
  unread_count: number;
}

export interface ConversationListResponse {
  me_id: string;
  items: ConversationSummary[];
}

export interface MessageHistoryResponse {
  me_id: string;
  peer: CreatorSummary;
  items: ChatMessage[];
  has_more: boolean;
}

export interface PeerListResponse {
  items: CreatorSummary[];
}

export function getClientApiBase(): string {
  return process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
}

export function getClientWsBase(): string {
  return process.env.NEXT_PUBLIC_WS_URL || "ws://localhost:8000";
}

export function getServerApiBase(): string {
  return (
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://localhost:8000"
  );
}

async function parseErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { detail?: string };
    return data.detail || fallback;
  } catch {
    return fallback;
  }
}

export async function fetchFeedServer(limit = 10): Promise<FeedResponse> {
  const base = getServerApiBase();
  try {
    const res = await fetch(`${base}/api/feed?limit=${limit}`, {
      cache: "no-store",
    });
    if (!res.ok) {
      return { items: [], has_more: false };
    }
    return (await res.json()) as FeedResponse;
  } catch {
    return { items: [], has_more: false };
  }
}

export async function fetchFeedClient(
  limit = 10,
  excludeIds: string[] = []
): Promise<FeedResponse> {
  const base = getClientApiBase();
  const params = new URLSearchParams({ limit: String(limit) });
  for (const id of excludeIds) {
    params.append("exclude", id);
  }
  const res = await fetch(`${base}/api/feed?${params.toString()}`, {
    cache: "no-store",
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error(`Feed request failed (${res.status})`);
  }
  return (await res.json()) as FeedResponse;
}

export async function searchVideos(options?: {
  q?: string;
  tag?: string | null;
  limit?: number;
}): Promise<VideoSearchResponse> {
  const base = getClientApiBase();
  const params = new URLSearchParams();
  if (options?.q?.trim()) params.set("q", options.q.trim());
  if (options?.tag?.trim()) params.set("tag", options.tag.trim());
  if (options?.limit !== undefined) params.set("limit", String(options.limit));
  const query = params.toString() ? `?${params.toString()}` : "";
  const res = await fetch(`${base}/api/videos/search${query}`, {
    cache: "no-store",
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, "Search request failed."));
  }
  return (await res.json()) as VideoSearchResponse;
}

export async function fetchVideoServer(videoId: string): Promise<VideoItem | null> {
  const base = getServerApiBase();
  try {
    const res = await fetch(`${base}/api/videos/${videoId}`, {
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as VideoItem;
  } catch {
    return null;
  }
}

export async function fetchVideoById(videoId: string): Promise<VideoItem> {
  const base = getClientApiBase();
  const res = await fetch(`${base}/api/videos/${videoId}`, {
    cache: "no-store",
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch video (${res.status})`);
  }
  return (await res.json()) as VideoItem;
}

export function uploadVideoWithProgress(
  formData: FormData,
  onProgress: (percent: number) => void
): Promise<UploadAcceptedResponse> {
  const base = getClientApiBase();
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${base}/api/videos/upload`);
    xhr.withCredentials = true;

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        const pct = Math.min(100, Math.round((event.loaded / event.total) * 100));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as UploadAcceptedResponse);
        } catch {
          reject(new Error("Invalid JSON response from server."));
        }
        return;
      }
      try {
        const err = JSON.parse(xhr.responseText) as { detail?: string };
        reject(new Error(err.detail || `Upload failed (${xhr.status})`));
      } catch {
        reject(new Error(`Upload failed (${xhr.status})`));
      }
    };

    xhr.onerror = () => {
      reject(new Error("Network error while uploading video."));
    };

    xhr.send(formData);
  });
}

export function sendWatchTelemetry(
  videoId: string,
  payload: TelemetryPayload
): void {
  const base = getClientApiBase();
  void fetch(`${base}/api/videos/${videoId}/telemetry`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    credentials: "include",
    keepalive: true,
  }).catch(() => {
    // Telemetry is best-effort and never blocks swipe navigation.
  });
}

export async function toggleVideoLike(videoId: string): Promise<LikeToggleResponse> {
  const res = await fetch(`${getClientApiBase()}/api/videos/${videoId}/like`, {
    method: "POST",
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, "Failed to update like."));
  }
  return (await res.json()) as LikeToggleResponse;
}

export async function fetchComments(
  videoId: string
): Promise<CommentListResponse> {
  const res = await fetch(`${getClientApiBase()}/api/videos/${videoId}/comments`, {
    cache: "no-store",
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, "Failed to load comments."));
  }
  return (await res.json()) as CommentListResponse;
}

export async function postComment(
  videoId: string,
  body: string
): Promise<CommentItem> {
  const res = await fetch(`${getClientApiBase()}/api/videos/${videoId}/comments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ body }),
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, "Failed to post comment."));
  }
  return (await res.json()) as CommentItem;
}

export async function reportVideo(
  videoId: string,
  reason: string
): Promise<ReportResponse> {
  const res = await fetch(`${getClientApiBase()}/api/videos/${videoId}/report`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason }),
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, "Failed to submit report."));
  }
  return (await res.json()) as ReportResponse;
}

export async function fetchUserProfileServer(
  username: string
): Promise<UserProfile | null> {
  const base = getServerApiBase();
  try {
    const res = await fetch(
      `${base}/api/users/${encodeURIComponent(username)}`,
      { cache: "no-store" }
    );
    if (!res.ok) return null;
    return (await res.json()) as UserProfile;
  } catch {
    return null;
  }
}

export async function toggleUserFollow(
  userId: string
): Promise<FollowToggleResponse> {
  const res = await fetch(`${getClientApiBase()}/api/users/${userId}/follow`, {
    method: "POST",
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, "Failed to update follow."));
  }
  return (await res.json()) as FollowToggleResponse;
}

export async function updateMyProfile(payload: {
  username?: string;
  bio?: string;
}): Promise<UserProfile> {
  const res = await fetch(`${getClientApiBase()}/api/users/me`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, "Failed to update profile."));
  }
  return (await res.json()) as UserProfile;
}

export async function uploadMyAvatar(file: File): Promise<UserProfile> {
  const formData = new FormData();
  formData.append("file", file);
  const res = await fetch(`${getClientApiBase()}/api/users/me/avatar`, {
    method: "POST",
    body: formData,
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, "Failed to upload avatar."));
  }
  return (await res.json()) as UserProfile;
}

export async function fetchConversations(): Promise<ConversationListResponse> {
  const res = await fetch(`${getClientApiBase()}/api/chat/conversations`, {
    cache: "no-store",
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, "Failed to load inbox."));
  }
  return (await res.json()) as ConversationListResponse;
}

export async function fetchChatPeers(query = ""): Promise<PeerListResponse> {
  const params = new URLSearchParams();
  if (query.trim()) params.set("q", query.trim());
  const qs = params.toString() ? `?${params.toString()}` : "";
  const res = await fetch(`${getClientApiBase()}/api/chat/peers${qs}`, {
    cache: "no-store",
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, "Failed to load users."));
  }
  return (await res.json()) as PeerListResponse;
}

export async function fetchMessageHistory(
  otherUserId: string,
  before?: string
): Promise<MessageHistoryResponse> {
  const params = new URLSearchParams({ limit: "50" });
  if (before) params.set("before", before);
  const res = await fetch(
    `${getClientApiBase()}/api/chat/${otherUserId}/messages?${params.toString()}`,
    {
      cache: "no-store",
      credentials: "include",
    }
  );
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, "Failed to load chat history."));
  }
  return (await res.json()) as MessageHistoryResponse;
}
