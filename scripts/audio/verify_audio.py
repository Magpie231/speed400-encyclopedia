#!/usr/bin/env python3
# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy", "scipy"]
# ///
"""Check every exported sound against its targets, from the decoded file.

    uv run scripts/audio/verify_audio.py         # or: python3 scripts/audio/verify_audio.py

Decodes each .ogg in src/app/audio/assets/ with ffmpeg and checks:
  - sample peak <= -1.0 dBFS and no clipped samples;
  - DC offset below 0.002;
  - exact length in samples;
  - loops: the step from the last sample back to the first is below -40 dBFS, and no
    larger than the steps between neighbouring samples inside the file;
  - tr400_idle_loop: firing pulse rate of 12.5 Hz (1,500 rpm / 120);
  - studio_room_ir: RT60 near 0.35 s.
Prints a Markdown table and exits 1 if anything fails.
"""
from __future__ import annotations

import sys

import numpy as np
from scipy import signal

from sfx_common import ASSET_DIR, ASSETS, DC_LIMIT, LOOP_JUMP_LIMIT_DB, PEAK_LIMIT_DB, SR, db, decode, lufs, true_peak_db


def dominant_peaks(x: np.ndarray, count: int = 3) -> list[float]:
    """The strongest spectral peaks, at least a third of an octave apart."""
    mono = x.mean(axis=1)
    n = max(len(mono), 1 << 16)
    spectrum = np.abs(np.fft.rfft(mono * signal.windows.hann(len(mono)), n))
    freqs = np.fft.rfftfreq(n, 1 / SR)
    width = max(3, int(6 / (SR / n)) | 1)  # smooth over ~6 Hz so one harmonic is one peak
    smooth = np.convolve(spectrum, np.ones(width) / width, mode="same")
    smooth[freqs < 20] = 0
    found: list[float] = []
    for i in np.argsort(smooth)[::-1]:
        if all(abs(np.log2(freqs[i] / f)) > 1 / 3 for f in found):
            found.append(float(freqs[i]))
            if len(found) == count:
                break
    return found


def pulse_rate(x: np.ndarray) -> float:
    """Repetition rate of the loudness envelope, 5-80 Hz. For a loop the FFT bins are exact."""
    envelope = np.abs(signal.hilbert(x.mean(axis=1)))
    spectrum = np.abs(np.fft.rfft(envelope - envelope.mean()))
    freqs = np.fft.rfftfreq(len(envelope), 1 / SR)
    keep = (freqs >= 5) & (freqs <= 80)
    return float(freqs[keep][np.argmax(spectrum[keep])])


def rt60(x: np.ndarray) -> float:
    """Schroeder backward integration; decay time extrapolated from the -5 to -25 dB slope."""
    energy = np.cumsum((x**2).sum(axis=1)[::-1])[::-1]
    curve = 10 * np.log10(energy / energy[0] + 1e-12)
    a, b = np.argmax(curve <= -5), np.argmax(curve <= -25)
    return float(3.0 * (b - a) / SR)


def main() -> int:
    failures: list[str] = []
    rows = []
    for name, spec in ASSETS.items():
        path = ASSET_DIR / f"{name}.ogg"
        if not path.exists():
            failures.append(f"{name}: file missing")
            continue
        x = decode(path, spec.channels)
        problems = []

        peak = db(np.abs(x).max())
        clipped = int(np.sum(np.abs(x) >= 0.999))
        dc = float(np.abs(x.mean(axis=0)).max())
        if peak > PEAK_LIMIT_DB:
            problems.append(f"peak {peak:.2f} dBFS above {PEAK_LIMIT_DB}")
        if clipped:
            problems.append(f"{clipped} clipped samples")
        if dc >= DC_LIMIT:
            problems.append(f"DC offset {dc:.4f}")
        if len(x) != spec.samples:
            problems.append(f"{len(x)} samples, expected {spec.samples}")

        jump = "n/a"
        if spec.loop:
            step = db(np.abs(x[0] - x[-1]).max())
            jump = f"{step:.1f}"
            inside = db(np.percentile(np.abs(np.diff(x, axis=0)).max(axis=1), 99.9))
            jump = f"{step:.1f} (in-file steps reach {inside:.1f})"
            if step >= LOOP_JUMP_LIMIT_DB or step > inside:
                problems.append(f"loop wrap step {step:.1f} dBFS")

        loudness = lufs(x, spec.loop)
        note = ""
        if name == "tr400_idle_loop":
            rate = pulse_rate(x)
            note = f"pulse rate {rate:.2f} Hz"
            if abs(rate - 12.5) > 0.2:
                problems.append(f"pulse rate {rate:.2f} Hz, expected 12.5")
        if name == "studio_room_ir":
            decay = rt60(x)
            note = f"RT60 {decay:.2f} s"
            if abs(decay - 0.35) > 0.07:
                problems.append(f"RT60 {decay:.2f} s, expected about 0.35")

        rows.append(
            f"| `{name}.ogg` | {len(x) / SR:.3f} | {'n/a' if loudness is None else f'{loudness:.1f}'} | {peak:.2f} | {true_peak_db(x, spec.loop):.2f} "
            f"| {clipped} | {dc:.5f} | {jump} | {', '.join(f'{f:,.0f}' for f in dominant_peaks(x))} | {note} | {'FAIL' if problems else 'pass'} |"
        )
        failures += [f"{name}: {p}" for p in problems]

    print("| File | Length (s) | LUFS | Peak (dBFS) | True peak (dBTP) | Clipped | DC offset | Loop wrap step (dBFS) | Dominant peaks (Hz) | Notes | Result |")
    print("|---|---|---|---|---|---|---|---|---|---|---|")
    print("\n".join(rows))
    print()
    if failures:
        print("FAILED:\n  " + "\n  ".join(failures))
        return 1
    print(f"verify_audio OK: {len(rows)} files, 0 clipped samples, 0 loop defects")
    return 0


if __name__ == "__main__":
    sys.exit(main())
