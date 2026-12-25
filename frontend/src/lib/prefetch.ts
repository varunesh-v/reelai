const prefetchedPlaylists = new Set<string>();
const inflightPrefetches = new Set<string>();

/**
 * Prefetch Video N+1's HLS playlist (index.m3u8) and its first 3-second .ts
 * segment so swiping to the next clip starts with near-zero buffering delay.
 */
export async function prefetchNextClip(hlsUrl: string | null): Promise<void> {
  if (!hlsUrl || typeof window === "undefined") {
    return;
  }
  if (prefetchedPlaylists.has(hlsUrl) || inflightPrefetches.has(hlsUrl)) {
    return;
  }

  inflightPrefetches.add(hlsUrl);
  try {
    const playlistRes = await fetch(hlsUrl, { mode: "cors" });
    if (!playlistRes.ok) {
      return;
    }
    const manifestText = await playlistRes.text();
    const firstSegment = manifestText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0 && !line.startsWith("#"));

    if (firstSegment) {
      const segUrl = new URL(firstSegment, hlsUrl).toString();
      await fetch(segUrl, { mode: "cors" });
    }
    prefetchedPlaylists.add(hlsUrl);
  } catch {
    // Non-fatal: playback still falls back to normal HLS fetch.
  } finally {
    inflightPrefetches.delete(hlsUrl);
  }
}
