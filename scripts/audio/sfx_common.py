"""Shared asset specification and measurement code for build_sfx.py and verify_audio.py.

The two scripts must agree on what "correct" means, so the targets live here once.
"""
from __future__ import annotations

import math
import subprocess
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from scipy import signal

SR = 48_000
ROOT = Path(__file__).resolve().parents[2]
ASSET_DIR = ROOT / "src" / "app" / "audio" / "assets"

# Drivetrain Spin in the viewer: 0.85 m/s at the rear tyre (rolling radius 0.3059 m) on a
# 43-tooth sprocket. Mirrors DRIVE_SPEED_MPS in src/app/drivetrain.ts.
DRIVE_SPEED_MPS = 0.85
REAR_ROLLING_RADIUS_M = 0.3059
REAR_SPROCKET_TEETH = 43
WHEEL_REV_PER_S = DRIVE_SPEED_MPS / (2 * math.pi * REAR_ROLLING_RADIUS_M)
DRIVE_LOOP_WHEEL_TURNS = 3

LUFS_TARGET = -16.0
TRUE_PEAK_CEILING_DB = -1.5  # mastering ceiling, measured 4x oversampled before encoding
PEAK_LIMIT_DB = -1.0  # verification limit on the decoded file
DC_LIMIT = 0.002
LOOP_JUMP_LIMIT_DB = -40.0


@dataclass(frozen=True)
class Asset:
    name: str
    seconds: float
    loop: bool = False
    channels: int = 1
    # "lufs": loudness-normalised to LUFS_TARGET, then true-peak limited.
    # "peak": peak-normalised to peak_db. Used where integrated loudness is undefined
    # (shorter than one 400 ms measurement block) or meaningless (an impulse response).
    master: str = "lufs"
    peak_db: float = TRUE_PEAK_CEILING_DB
    # Vorbis decodes to the exact sample count for these lengths, which loops need. For files
    # of a few hundred milliseconds ffmpeg's Vorbis path drops 128 samples, so those use Opus.
    codec: str = "vorbis"

    @property
    def samples(self) -> int:
        return round(self.seconds * SR)


ASSETS: dict[str, Asset] = {
    a.name: a
    for a in [
        Asset("tr400_idle_loop", 4.0, loop=True),
        Asset("tr400_rev_blip", 3.2),
        Asset("ignition_key_on", 2.4),
        Asset("susp_fork_damping", 3.0, loop=True),
        # Three wheel turns, rounded to a whole number of samples.
        Asset("drivetrain_xring_spin", round(DRIVE_LOOP_WHEEL_TURNS / WHEEL_REV_PER_S * SR) / SR, loop=True),
        Asset("ui_hover", 0.012, master="peak", peak_db=-9.0, codec="opus"),
        Asset("ui_select", 0.025, master="peak", peak_db=-4.0, codec="opus"),
        Asset("ui_explode_detent", 0.018, master="peak", peak_db=-6.0, codec="opus"),
        Asset("ui_focus_sweep", 0.5, master="peak", peak_db=-8.0, codec="opus"),
        Asset("studio_room_ir", 0.65, channels=2, master="peak", peak_db=-3.0, codec="opus"),
    ]
}


def db(value: float) -> float:
    return 20.0 * np.log10(max(float(value), 1e-12))


def as_2d(x: np.ndarray) -> np.ndarray:
    return x[:, None] if x.ndim == 1 else x


# ITU-R BS.1770-4 K-weighting at 48 kHz: high-shelf pre-filter, then the RLB high-pass.
_K_SOS = np.array(
    [
        [1.53512485958697, -2.69169618940638, 1.19839281085285, 1.0, -1.69065929318241, 0.73248077421585],
        [1.0, -2.0, 1.0, 1.0, -1.99004745483398, 0.99007225036621],
    ]
)


def lufs(x: np.ndarray, loop: bool = False) -> float | None:
    """Integrated loudness (BS.1770-4, gated). None if shorter than one 400 ms block.

    A loop is measured as it plays: tiled, so no block sees a start or end that never occurs.
    """
    x = as_2d(x)
    if loop:
        x = np.tile(x, (3, 1))
    block, hop = int(0.4 * SR), int(0.1 * SR)
    if len(x) < block:
        return None
    k = signal.sosfilt(_K_SOS, x, axis=0)
    if loop:
        k = k[len(k) // 3 :]  # drop the filter's start-up
    starts = range(0, len(k) - block + 1, hop)
    power = np.array([np.sum(np.mean(k[s : s + block] ** 2, axis=0)) for s in starts])
    loud = -0.691 + 10 * np.log10(np.maximum(power, 1e-12))
    keep = power[loud > -70.0]
    if not len(keep):
        return None
    relative = -0.691 + 10 * np.log10(np.mean(keep)) - 10.0
    keep = power[(loud > -70.0) & (loud > relative)]
    return float(-0.691 + 10 * np.log10(np.mean(keep))) if len(keep) else None


def oversampled_abs(x: np.ndarray, loop: bool = False) -> np.ndarray:
    """|x| at 4x the sample rate, per input sample (max over the 4 sub-samples and channels)."""
    x = as_2d(x)
    n = len(x)
    pad = min(n, 256)
    if loop:
        ext = np.concatenate([x[-pad:], x, x[:pad]])
    else:
        ext = np.concatenate([np.zeros((pad, x.shape[1])), x, np.zeros((pad, x.shape[1]))])
    up = signal.resample_poly(ext, 4, 1, axis=0)[pad * 4 : (pad + n) * 4]
    return np.abs(up).reshape(n, 4, -1).max(axis=(1, 2))


def true_peak_db(x: np.ndarray, loop: bool = False) -> float:
    return db(oversampled_abs(x, loop).max())


def decode(path: Path, channels: int) -> np.ndarray:
    """Decode any audio file to float32 at 48 kHz with ffmpeg. Returns shape (samples, channels)."""
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-acodec", "pcm_f32le", "-ar", str(SR), "-ac", str(channels), "-"],
        check=True,
        capture_output=True,
    ).stdout
    return np.frombuffer(raw, dtype="<f4").reshape(-1, channels).astype(np.float64)
