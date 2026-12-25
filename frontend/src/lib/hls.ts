import Hls from "hls.js";

/**
 * Attach an HLS stream to a <video> element via hls.js or native Safari HLS
 * and return a cleanup callback that releases stream resources.
 */
export function attachHlsStream(
  el: HTMLVideoElement,
  hlsUrl: string
): () => void {
  const canNativeHls =
    el.canPlayType("application/vnd.apple.mpegurl") !== "" &&
    !Hls.isSupported();

  if (canNativeHls) {
    el.src = hlsUrl;
    return () => {
      el.removeAttribute("src");
      el.load();
    };
  }

  if (Hls.isSupported()) {
    const hls = new Hls({
      enableWorker: true,
      startLevel: -1,
      maxBufferLength: 12,
      maxMaxBufferLength: 24,
    });
    hls.loadSource(hlsUrl);
    hls.attachMedia(el);
    return () => {
      hls.destroy();
    };
  }

  return () => {};
}
