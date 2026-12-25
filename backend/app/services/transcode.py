import asyncio
import json
from dataclasses import dataclass
from pathlib import Path

ORIENTATION_SCALE_FILTER = (
    "scale='if(gt(ih,iw),min(720,iw),min(1280,iw))'"
    ":'if(gt(ih,iw),min(1280,ih),min(720,ih))'"
    ":force_original_aspect_ratio=decrease:force_divisible_by=2"
)


class TranscodeError(RuntimeError):
    """Raised when ffprobe or ffmpeg fails."""


@dataclass(slots=True)
class VideoProbeResult:
    """Metadata extracted from ffprobe."""

    duration_sec: float
    width: int
    height: int
    has_audio: bool
    codec_name: str | None = None


async def _run_process(cmd: list[str], cwd: Path | None = None) -> bytes:
    proc = await asyncio.create_subprocess_exec(
        *cmd,
        cwd=str(cwd) if cwd else None,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    stdout, stderr = await proc.communicate()
    if proc.returncode != 0:
        err_msg = stderr.decode("utf-8", errors="replace").strip()
        raise TranscodeError(f"Command failed ({cmd[0]}): {err_msg[-600:]}")
    return stdout


async def probe_video(input_path: Path) -> VideoProbeResult:
    """Inspect uploaded video file using ffprobe."""
    stdout = await _run_process(
        [
            "ffprobe",
            "-v",
            "error",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
            str(input_path),
        ]
    )
    payload = json.loads(stdout.decode("utf-8"))
    streams = payload.get("streams", [])
    fmt = payload.get("format", {})

    video_stream = next(
        (s for s in streams if s.get("codec_type") == "video"),
        None,
    )
    if video_stream is None:
        raise TranscodeError("Uploaded file contains no video stream.")

    has_audio = any(s.get("codec_type") == "audio" for s in streams)

    raw_duration = fmt.get("duration") or video_stream.get("duration")
    try:
        duration_sec = float(raw_duration)
    except (TypeError, ValueError) as exc:
        raise TranscodeError("Could not determine video duration.") from exc

    width = int(video_stream.get("width") or 0)
    height = int(video_stream.get("height") or 0)
    if width <= 0 or height <= 0:
        raise TranscodeError("Invalid video dimensions.")

    return VideoProbeResult(
        duration_sec=duration_sec,
        width=width,
        height=height,
        has_audio=has_audio,
        codec_name=video_stream.get("codec_name"),
    )


async def transcode_to_hls(
    input_path: Path,
    out_dir: Path,
    has_audio: bool,
) -> None:
    """Transcode input video into max-720p 30fps H.264 HLS playlist and 3s segments."""
    out_dir.mkdir(parents=True, exist_ok=True)
    cmd = [
        "ffmpeg",
        "-y",
        "-i",
        str(input_path.resolve()),
        "-vf",
        f"{ORIENTATION_SCALE_FILTER},fps=30",
        "-c:v",
        "libx264",
        "-profile:v",
        "main",
        "-level",
        "4.1",
        "-pix_fmt",
        "yuv420p",
        "-preset",
        "veryfast",
        "-crf",
        "25",
        "-maxrate",
        "2000k",
        "-bufsize",
        "4000k",
        "-g",
        "90",
        "-keyint_min",
        "90",
        "-sc_threshold",
        "0",
    ]
    if has_audio:
        cmd.extend(["-c:a", "aac", "-b:a", "96k", "-ar", "44100"])
    else:
        cmd.append("-an")

    cmd.extend(
        [
            "-hls_time",
            "3",
            "-hls_playlist_type",
            "vod",
            "-hls_segment_filename",
            "seg_%03d.ts",
            "index.m3u8",
        ]
    )
    await _run_process(cmd, cwd=out_dir)


async def extract_thumbnail(
    input_path: Path,
    thumb_path: Path,
    duration_sec: float,
) -> None:
    """Extract a single .webp cover thumbnail from the video."""
    seek_sec = min(1.0, max(0.0, duration_sec * 0.25))
    await _run_process(
        [
            "ffmpeg",
            "-y",
            "-ss",
            f"{seek_sec:.2f}",
            "-i",
            str(input_path),
            "-vf",
            ORIENTATION_SCALE_FILTER,
            "-vframes",
            "1",
            "-c:v",
            "libwebp",
            "-quality",
            "82",
            str(thumb_path),
        ]
    )


async def extract_sample_frames(
    input_path: Path,
    frames_dir: Path,
    duration_sec: float,
    count: int = 4,
) -> list[Path]:
    """Extract evenly spaced sample frames for lightweight content moderation."""
    frames_dir.mkdir(parents=True, exist_ok=True)
    paths: list[Path] = []
    if duration_sec <= 0:
        return paths

    step = duration_sec / (count + 1)
    for idx in range(1, count + 1):
        ts = step * idx
        frame_path = frames_dir / f"frame_{idx:02d}.jpg"
        await _run_process(
            [
                "ffmpeg",
                "-y",
                "-ss",
                f"{ts:.2f}",
                "-i",
                str(input_path),
                "-vframes",
                "1",
                "-q:v",
                "4",
                str(frame_path),
            ]
        )
        if frame_path.exists():
            paths.append(frame_path)
    return paths


async def convert_avatar_to_webp(input_path: Path, output_path: Path) -> None:
    """Crop and resize an uploaded avatar image to 256x256 .webp using FFmpeg."""
    await _run_process(
        [
            "ffmpeg",
            "-y",
            "-i",
            str(input_path),
            "-vf",
            "scale=256:256:force_original_aspect_ratio=increase,crop=256:256",
            "-vframes",
            "1",
            "-c:v",
            "libwebp",
            "-quality",
            "85",
            str(output_path),
        ]
    )
