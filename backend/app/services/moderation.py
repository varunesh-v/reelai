from dataclasses import dataclass
from pathlib import Path

from app.core.config import get_settings


@dataclass(slots=True)
class ModerationResult:
    """Outcome from frame-based safety scan."""

    flagged: bool
    reason: str | None = None


async def moderate_frames(frame_paths: list[Path]) -> ModerationResult:
    """
    Lightweight frame moderation hook controlled by ENABLE_MODERATION.

    Keeps PyTorch/CLIP out of the default ARM64 container image while preserving
    a clean drop-in boundary for an ONNX classifier or moderation microservice.
    """
    settings = get_settings()
    if not settings.ENABLE_MODERATION:
        return ModerationResult(flagged=False)

    # Placeholder pass for v1 when ENABLE_MODERATION=true until an ONNX/NudeNet
    # or external classifier backend is wired in.
    _ = [p for p in frame_paths if p.exists()]
    return ModerationResult(flagged=False)
