#!/usr/bin/env python3
# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy", "scipy"]
# ///
"""Synthesise, master and export the showroom sound set.

    uv run scripts/audio/build_sfx.py            # or: python3 scripts/audio/build_sfx.py
    uv run scripts/audio/build_sfx.py tr400_idle_loop ui_select

Everything is generated from fixed seeds, so a rebuild gives the same audio. Needs
NumPy, SciPy and an ffmpeg with libvorbis and libopus. Output: 48 kHz .ogg files in
src/app/audio/assets/ (Vorbis for the loops and long one-shots, Opus for the very
short ones; see sfx_common.py).

Engine model (Triumph TR-series single, 398.15 cc, 89 x 64 mm, 12:1): a four-stroke
single fires once every two crank revolutions, so f_fire = RPM / 120. Each firing is
an asymmetric exhaust pressure pulse; the pulse train drives a bank of resonators
standing in for the silencer, followed by soft saturation. Valvetrain ticks and
intake noise are separate layers locked to the same crank phase.
"""
from __future__ import annotations

import subprocess
import sys

import numpy as np
from scipy import ndimage, signal

from sfx_common import ASSET_DIR, ASSETS, DRIVE_LOOP_WHEEL_TURNS, REAR_SPROCKET_TEETH, LUFS_TARGET, SR, TRUE_PEAK_CEILING_DB, Asset, as_2d, db, decode, lufs, oversampled_abs, true_peak_db

FIRE_PHASE = 0.35  # where in each 720-degree cycle the exhaust pulse lands; keeps t = 0 in a quiet part


# ----------------------------------------------------------------------------- helpers
def seeded(name: str) -> np.random.Generator:
    return np.random.default_rng(int.from_bytes(name.encode(), "little") % (2**32))


def t_axis(n: int) -> np.ndarray:
    return np.arange(n) / SR


def rms(x: np.ndarray) -> float:
    return float(np.sqrt(np.mean(x**2))) or 1.0


def band_shape(f: np.ndarray, lo: float, hi: float, order: float = 2.0) -> np.ndarray:
    """Smooth band-pass magnitude: Butterworth-like skirts of the given order on both sides."""
    f = np.maximum(f, 1e-6)
    return 1.0 / np.sqrt(1.0 + (lo / f) ** (2 * order)) / np.sqrt(1.0 + (f / hi) ** (2 * order))


def spectral_noise(n: int, rng: np.random.Generator, shape) -> np.ndarray:
    """Noise with magnitude spectrum `shape(freqs)` and random phase. Periodic in n by
    construction, so it loops with no seam and no crossfade."""
    f = np.fft.rfftfreq(n, 1 / SR)
    spectrum = shape(f) * np.exp(2j * np.pi * rng.random(len(f)))
    spectrum[0] = 0.0
    out = np.fft.irfft(spectrum, n)
    return out / rms(out)


def sos_filter(sos: np.ndarray, x: np.ndarray, loop: bool) -> np.ndarray:
    """IIR filter. For a loop the filter runs over three repeats and the middle one is kept,
    so the result is the steady state: the ringing at the end carries into the start."""
    if not loop:
        return signal.sosfilt(sos, x)
    n = len(x)
    return signal.sosfilt(sos, np.tile(x, 3))[n : 2 * n]


def bandpass(x: np.ndarray, lo: float, hi: float, loop: bool, order: int = 2) -> np.ndarray:
    return sos_filter(signal.butter(order, [lo, hi], "bandpass", fs=SR, output="sos"), x, loop)


def lowpass(x: np.ndarray, hz: float, loop: bool, order: int = 2) -> np.ndarray:
    return sos_filter(signal.butter(order, hz, "lowpass", fs=SR, output="sos"), x, loop)


def resonator(x: np.ndarray, hz: float, q: float, loop: bool) -> np.ndarray:
    """Two-pole resonance with unity gain at its centre frequency."""
    b, a = signal.iirpeak(hz, q, fs=SR)
    return sos_filter(signal.tf2sos(b, a), x, loop)


def add_at(buffer: np.ndarray, start: float, grain: np.ndarray, loop: bool) -> None:
    """Mix `grain` into `buffer` starting at time `start` (seconds). Wraps round for loops."""
    i = int(round(start * SR))
    idx = np.arange(i, i + len(grain))
    if loop:
        np.add.at(buffer, idx % len(buffer), grain)
    else:
        ok = (idx >= 0) & (idx < len(buffer))
        buffer[idx[ok]] += grain[ok]


def fade(x: np.ndarray, fade_in: float, fade_out: float) -> np.ndarray:
    x = x.copy()
    a, b = int(fade_in * SR), int(fade_out * SR)
    if a:
        x[:a] *= np.sin(np.linspace(0, np.pi / 2, a)) ** 2
    if b:
        x[-b:] *= np.cos(np.linspace(0, np.pi / 2, b)) ** 2
    return x


def modal_strike(seconds: float, partials: list[tuple[float, float, float]], rng: np.random.Generator, contact: float = 0.25) -> np.ndarray:
    """A struck metal part: damped sinusoids (frequency Hz, decay s, level) set ringing by a
    contact transient a fraction of a millisecond long. High Q, inharmonic, no steady tone."""
    n = round(seconds * SR)
    t = t_axis(n)
    out = np.zeros(n)
    for hz, tau, level in partials:
        out += level * np.exp(-t / tau) * np.sin(2 * np.pi * hz * t)
    burst = rng.standard_normal(n) * np.exp(-t / 0.00012)
    out += contact * signal.sosfilt(signal.butter(1, 1500, "highpass", fs=SR, output="sos"), burst) / 3
    attack = int(0.00025 * SR)
    out[:attack] *= np.linspace(0, 1, attack)
    return out


# ------------------------------------------------------------------------------ engine
def engine(rpm: np.ndarray, throttle: np.ndarray, rng: np.random.Generator, loop: bool) -> np.ndarray:
    n = len(rpm)
    t = t_axis(n)
    phase = np.cumsum(rpm / 120.0) / SR  # in firing cycles (720 degrees of crank each)
    cycles = int(round(phase[-1])) if loop else int(np.floor(phase[-1] - FIRE_PHASE))
    if loop:
        phase *= cycles / phase[-1]  # a whole number of cycles, exactly

    def time_of(cycle_phase: float) -> float:
        return float(np.interp(cycle_phase, phase, t))

    pulses = np.zeros(n)
    gas = np.zeros(n)
    ticks = np.zeros(n)
    for k in range(cycles):
        t_fire = time_of(k + FIRE_PHASE)
        i = min(int(t_fire * SR), n - 1)
        period = 120.0 / rpm[i]
        t_fire += rng.uniform(-0.015, 0.015) * period  # +/-1.5 % cycle-to-cycle timing
        level = (0.55 + 0.95 * throttle[i]) * (1 + rng.uniform(-0.04, 0.04))  # +/-4 % amplitude

        # Closed throttle above idle: weak, irregular combustion, with the odd afterfire.
        overrun = throttle[i] < 0.04 and rpm[i] > 2100
        afterfire = False
        if overrun:
            roll = rng.random()
            level = 0.3 * (0.15 if roll < 0.25 else rng.uniform(1.5, 2.4) if roll > 0.68 else 1.0)
            afterfire = roll > 0.68

        # Blow-down: fast rise as the exhaust valve cracks open, slower decay, then a
        # rarefaction that returns the pulse to zero net pressure.
        d = float(np.clip(0.06 * period, 0.0012, 0.0055))
        tau = t_axis(int(0.5 * period * SR))
        rise = (1 - np.exp(-tau / (0.12 * d))) * np.exp(-tau / d)
        suck = (tau / (3 * d)) * np.exp(-tau / (3 * d))
        pulse = rise - suck * rise.sum() / suck.sum()
        hiss = rng.standard_normal(len(tau)) * (1 - np.exp(-tau / (0.3 * d))) * np.exp(-tau / (1.8 * d))
        add_at(pulses, t_fire, level * pulse, loop)
        add_at(gas, t_fire, level * (2.2 if overrun else 1.0) * hiss, loop)
        if afterfire:
            late = t_fire + rng.uniform(0.22, 0.38) * period
            add_at(pulses, late, 0.6 * level * pulse, loop)
            add_at(gas, late, 1.6 * level * hiss, loop)

        # Valve seating and cam-chain events at fixed crank phases within the cycle.
        for offset, weight in ((0.05, 1.0), (0.47, 0.7), (0.72, 0.85)):
            tick_tau = t_axis(int(0.006 * SR))
            tick = rng.standard_normal(len(tick_tau)) * np.exp(-tick_tau / 0.0011)
            add_at(ticks, time_of(k + offset) + rng.uniform(-0.004, 0.004) * period, weight * rng.uniform(0.8, 1.2) * tick, loop)

    # Twin-skin silencer: canister fundamental and three formants, plus the unresonated path.
    source = pulses + 0.22 * bandpass(gas, 250, 3500, loop)
    exhaust = 0.3 * lowpass(source, 900, loop)
    for hz, q, gain in ((115, 5.0, 1.0), (230, 6.0, 0.7), (380, 7.0, 0.5), (640, 8.0, 0.35)):
        exhaust += gain * resonator(source, hz, q, loop)
    # Soft, slightly asymmetric saturation: the bark when a pulse loads the outlet.
    drive, bias = 1.7, 0.08
    exhaust = np.tanh(drive * (exhaust / np.percentile(np.abs(exhaust), 99.7) + bias)) - np.tanh(drive * bias)
    exhaust = lowpass(exhaust, 5200, loop, order=1)

    # DOHC valvetrain: seating ticks plus a faint cam-chain whir that follows engine speed.
    cycle_frac = (phase - FIRE_PHASE) % 1.0
    whir = spectral_noise(n, rng, lambda f: band_shape(f, 2200, 4800, 3)) * (0.5 + 0.2 * np.sin(2 * np.pi * 2 * phase))
    valvetrain = bandpass(ticks, 2200, 4800, loop) / rms(bandpass(ticks, 2200, 4800, loop)) + 0.35 * whir * (rpm / 1500) ** 0.5

    # Airbox induction: a rush on each intake stroke, stronger with throttle.
    window = np.clip((cycle_frac - 0.5) / 0.28, 0, 1)
    intake = spectral_noise(n, rng, lambda f: band_shape(f, 500, 1400, 2)) * np.sin(np.pi * window) ** 2 * (0.25 + throttle)

    reference = rms(exhaust)
    return exhaust + 0.07 * reference * valvetrain / rms(valvetrain) + 0.11 * reference * intake / rms(intake[throttle < 0.2] if np.any(throttle < 0.2) else intake) * 0.6


def tr400_idle_loop(spec: Asset) -> np.ndarray:
    n = spec.samples  # 4 s at 12.5 Hz = exactly 50 firing cycles
    return engine(np.full(n, 1500.0), np.full(n, 0.12), seeded(spec.name), loop=True)


def tr400_rev_blip(spec: Asset) -> np.ndarray:
    n = spec.samples
    t = t_axis(n)
    smooth = lambda x: np.clip(x, 0, 1) ** 2 * (3 - 2 * np.clip(x, 0, 1))  # noqa: E731
    rise = smooth((t - 0.30) / 0.42)  # ride-by-wire snap open: 1,500 -> 6,800 rpm
    fall = np.exp(-np.maximum(t - 0.80, 0) / 0.40)  # engine braking back down
    rpm = 1500 + 5300 * np.where(t < 0.80, rise, fall)
    rpm -= 110 * np.exp(-((t - 2.45) / 0.13) ** 2)  # idle control catching the falling revs
    throttle = np.where(t < 0.26, 0.12, np.where(t < 0.78, 0.12 + 0.88 * smooth((t - 0.26) / 0.18), 0.0))
    throttle = np.where((t >= 0.78) & (rpm < 1950), 0.12, throttle)
    out = engine(rpm, throttle, seeded(spec.name), loop=False)
    return fade(out, 0.04, 0.4)


# ---------------------------------------------------------------------------- ignition
def ignition_key_on(spec: Asset) -> np.ndarray:
    rng = seeded(spec.name)
    n = spec.samples
    t = t_axis(n)
    out = np.zeros(n)

    # Key barrel: wafers dragging as the key turns, then the detent seating.
    scrape = spectral_noise(n, rng, lambda f: band_shape(f, 1500, 5200, 2))
    out += 0.05 * scrape * np.exp(-(((t - 0.17) / 0.07) ** 2))
    for at, level in ((0.06, 0.35), (0.14, 0.25), (0.21, 0.3)):
        add_at(out, at, level * modal_strike(0.02, [(3100, 0.0016, 1.0), (5400, 0.0011, 0.6), (7900, 0.0008, 0.3)], rng), False)
    add_at(out, 0.29, 0.9 * modal_strike(0.05, [(520, 0.008, 0.9), (1450, 0.004, 0.8), (2900, 0.0025, 0.6), (4700, 0.0015, 0.35)], rng), False)

    # 12 V relay: armature hitting the contact, 1.8 kHz with a short body resonance.
    relay = modal_strike(0.05, [(1800, 0.006, 1.0), (420, 0.007, 0.45), (3650, 0.002, 0.4), (6100, 0.001, 0.2)], rng, contact=0.5)
    add_at(out, 0.42, 0.85 * relay, False)

    # In-tank EFI pump priming: armature whine at ~1,350 Hz and its second harmonic.
    on, off = 0.45, 2.1
    spin = 1 - np.exp(-np.maximum(t - on, 0) / 0.045)  # run-up
    load = np.clip((t - on) / 1.2, 0, 1)  # rail pressure building slows it slightly
    hz = 1350 * (0.82 + 0.18 * spin) * (1 - 0.022 * load)
    hz *= np.where(t > off, np.exp(-(t - off) / 0.11), 1.0)  # coast-down after the relay opens
    hz *= 1 + 0.0025 * np.sin(2 * np.pi * 37 * t)  # armature wobble
    angle = 2 * np.pi * np.cumsum(hz) / SR
    hum = np.sin(angle) + 0.5 * np.sin(2 * angle + 0.6) + 0.14 * np.sin(3 * angle + 1.1) + 0.2 * np.sin(angle / 6)
    flow = spectral_noise(n, rng, lambda f: band_shape(f, 800, 3200, 1.5))
    envelope = np.clip((t - on) / 0.08, 0, 1) ** 2 * (3 - 2 * np.clip((t - on) / 0.08, 0, 1))  # smooth 80 ms ramp-in
    envelope *= np.where(t > off, np.exp(-(t - off) / 0.03), 1.0)
    envelope *= 1 + 0.05 * np.sin(2 * np.pi * 11 * t)
    out += 0.22 * envelope * (hum + 0.5 * flow)

    add_at(out, off, 0.55 * relay, False)  # relay dropping out
    return fade(out, 0.002, 0.05)


# ------------------------------------------------------------------------ mechanical loops
def susp_fork_damping(spec: Asset) -> np.ndarray:
    """Oil forced through the damper's orifices and shim stack. Steady by design: the
    runtime shapes level and brightness from the suspension's velocity."""
    rng = seeded(spec.name)
    n = spec.samples

    def tilt(f: np.ndarray) -> np.ndarray:
        f = np.maximum(f, 1.0)
        return (0.6 * f**-0.5 + 0.4 * 30 * f**-1.0) * band_shape(f, 400, 2800, 2)  # pink + brown

    hiss = spectral_noise(n, rng, tilt)
    turbulence = spectral_noise(n, rng, lambda f: band_shape(f, 2.0, 9.0, 1))  # slow, periodic in the loop
    return hiss * (1 + 0.12 * turbulence)


def drivetrain_xring_spin(spec: Asset) -> np.ndarray:
    """Chain rollers seating on the sprockets, and the wheel turning, at the viewer's speed.

    The viewer rolls the rear tyre at 0.85 m/s: 0.442 wheel turns a second, so the 43-tooth
    sprocket takes up about 19 links a second. The loop is three wheel turns, 129 links.
    The runtime plays it at the gear's fraction of full speed, which keeps one click per
    tooth while the wheel runs up and coasts down.
    """
    rng = seeded(spec.name)
    n = spec.samples
    out = np.zeros(n)
    links = DRIVE_LOOP_WHEEL_TURNS * REAR_SPROCKET_TEETH
    pitch = spec.seconds / links
    for k in range(links):
        run_out = 1 + 0.2 * np.sin(2 * np.pi * k / REAR_SPROCKET_TEETH)  # once per wheel turn
        shift = 1 + rng.uniform(-0.03, 0.03)
        # Roller seating in the rear sprocket: steel on steel, damped by the X-ring grease.
        rear = modal_strike(0.014, [(3300 * shift, 0.0015, 1.0), (5600 * shift, 0.001, 0.55), (8200 * shift, 0.0007, 0.25), (1250, 0.0024, 0.6)], rng)
        add_at(out, (k + rng.uniform(-0.03, 0.03)) * pitch, run_out * rng.uniform(0.8, 1.2) * rear, True)
        # The same link meeting the countershaft sprocket, half a pitch later: smaller, duller.
        front = modal_strike(0.012, [(2500 * shift, 0.0016, 1.0), (4300 * shift, 0.001, 0.4), (980, 0.0026, 0.7)], rng)
        add_at(out, (k + 0.5 + rng.uniform(-0.04, 0.04)) * pitch, 0.45 * rng.uniform(0.8, 1.2) * front, True)
    out /= rms(out)

    wheel = 2 * np.pi * DRIVE_LOOP_WHEEL_TURNS * t_axis(n) / spec.seconds
    whir = spectral_noise(n, rng, lambda f: band_shape(f, 600, 2600, 1.5)) * (1 + 0.15 * np.sin(wheel))
    drag = spectral_noise(n, rng, lambda f: band_shape(f, 2200, 5200, 1.5)) * np.clip(np.sin(wheel + 2.1), 0, 1) ** 2  # pads brushing the disc
    hum = spectral_noise(n, rng, lambda f: band_shape(f, 70, 190, 2)) * (1 + 0.25 * np.sin(wheel + 0.7))  # tyre and bearings
    return 0.6 * out + 0.16 * whir + 0.07 * drag + 0.3 * hum


# ---------------------------------------------------------------------------- UI foley
def ui_hover(spec: Asset) -> np.ndarray:
    out = modal_strike(spec.seconds, [(4200, 0.0014, 1.0), (6850, 0.001, 0.55), (9700, 0.0007, 0.25)], seeded(spec.name), contact=0.15)
    return fade(out, 0, 0.003)


def ui_select(spec: Asset) -> np.ndarray:
    rng = seeded(spec.name)
    out = np.zeros(spec.samples)
    add_at(out, 0.0, modal_strike(0.012, [(2600, 0.0022, 1.0), (4150, 0.0016, 0.7), (6300, 0.0011, 0.4), (8900, 0.0007, 0.2)], rng), False)
    # The part seating a few milliseconds after the press: lower, with more body.
    add_at(out, 0.008, 0.8 * modal_strike(0.017, [(900, 0.0035, 0.8), (2350, 0.0026, 1.0), (3900, 0.0018, 0.5), (7100, 0.0009, 0.2)], rng), False)
    return fade(out, 0, 0.004)


def ui_explode_detent(spec: Asset) -> np.ndarray:
    out = modal_strike(spec.seconds, [(1400, 0.0026, 0.7), (3400, 0.0019, 1.0), (5650, 0.0013, 0.55), (7700, 0.0009, 0.3)], seeded(spec.name))
    return fade(out, 0, 0.004)


def ui_focus_sweep(spec: Asset) -> np.ndarray:
    """Air moving past as the camera travels: low-passed noise whose cutoff opens and closes."""
    rng = seeded(spec.name)
    n = spec.samples
    t = t_axis(n)
    noise = spectral_noise(n, rng, lambda f: np.maximum(f, 20.0) ** -0.5)
    cutoff = 280 + 1500 * np.sin(np.pi * np.clip(t / spec.seconds, 0, 1)) ** 1.5
    # One-pole low-pass with a moving cutoff, run twice for a 12 dB/octave slope.
    alpha = 1 - np.exp(-2 * np.pi * cutoff / SR)
    for _ in range(2):
        state = 0.0
        swept = np.empty(n)
        for i in range(n):
            state += alpha[i] * (noise[i] - state)
            swept[i] = state
        noise = swept
    return noise * np.sin(np.pi * t / spec.seconds) ** 2


# ------------------------------------------------------------------------ room response
def studio_room_ir(spec: Asset) -> np.ndarray:
    """Impulse response of a hard-surfaced showroom: first-order and second-order image
    sources of a 14 x 9 x 4.5 m room, then a short diffuse tail. RT60 ~ 0.35 s.
    The direct sound is left out; the runtime mixes the dry signal itself."""
    rng = seeded(spec.name)
    n = spec.samples
    t = t_axis(n)
    room = np.array([14.0, 9.0, 4.5])
    source = np.array([6.2, 4.3, 0.7])
    ears = (np.array([8.9, 5.6, 1.6]), np.array([9.05, 5.45, 1.6]))
    decay = 6.908 / 0.35  # ln(1000) / RT60

    out = np.zeros((n, 2))
    for channel, ear in enumerate(ears):
        direct = np.linalg.norm(ear - source)
        for ix in range(-2, 3):
            for iy in range(-2, 3):
                for iz in range(-1, 2):
                    order = abs(ix) + abs(iy) + abs(iz)
                    if order == 0 or order > 3:
                        continue
                    idx = np.array([ix, iy, iz])
                    image = np.where(idx % 2 == 0, source + idx * room, (idx + 1) * room - source)
                    distance = np.linalg.norm(ear - image)
                    delay = (distance - direct) / 343.0
                    tap = int(delay * SR)
                    if tap + 64 >= n:
                        continue
                    # Each bounce off concrete or slate loses a little level and some top end.
                    grain = signal.windows.hann(9 + 6 * order)
                    grain = grain / grain.sum() * (0.82**order) * direct / distance * rng.choice([-1.0, 1.0])
                    out[tap : tap + len(grain), channel] += grain

        tail = spectral_noise(n, rng, lambda f: band_shape(f, 120, 6500, 1))
        bright = spectral_noise(n, rng, lambda f: band_shape(f, 3000, 12000, 1))
        onset = np.clip((t - 0.018) / 0.03, 0, 1)
        out[:, channel] += 0.05 * onset * (tail * np.exp(-decay * t) + 0.5 * bright * np.exp(-1.7 * decay * t))

    out[-int(0.03 * SR) :] *= np.linspace(1, 0, int(0.03 * SR))[:, None] ** 2
    return out


# --------------------------------------------------------------------------- mastering
def remove_dc(x: np.ndarray, loop: bool) -> np.ndarray:
    """Remove DC and sub-audio drift. Loops are filtered in the frequency domain, which
    keeps them periodic. The corner is 8 Hz, below the 12.5 Hz idle firing rate."""
    x = as_2d(x)
    if loop:
        f = np.fft.rfftfreq(len(x), 1 / SR)
        spectrum = np.fft.rfft(x, axis=0) * (1.0 / np.sqrt(1.0 + (8.0 / np.maximum(f, 1e-9)) ** 4))[:, None]
        spectrum[0] = 0.0
        return np.fft.irfft(spectrum, len(x), axis=0)
    if len(x) > SR // 2:
        x = signal.sosfilt(signal.butter(2, 8.0, "highpass", fs=SR, output="sos"), x, axis=0)
    return x - x.mean(axis=0)


def limit(x: np.ndarray, ceiling_db: float, loop: bool) -> np.ndarray:
    """Look-ahead true-peak limiter. The gain needed at each sample is spread over a
    4 ms window before and after the peak, so the gain change itself is inaudible."""
    ceiling = 10 ** (ceiling_db / 20)
    need = np.minimum(1.0, ceiling / np.maximum(oversampled_abs(x, loop), 1e-9))
    span = int(0.004 * SR) | 1
    mode = "wrap" if loop else "nearest"
    held = ndimage.minimum_filter1d(need, span, mode=mode)
    window = signal.windows.hann(span)
    gain = ndimage.convolve1d(held, window / window.sum(), mode=mode)
    return x * gain[:, None]


def master(x: np.ndarray, spec: Asset) -> tuple[np.ndarray, str]:
    x = remove_dc(x, spec.loop)
    if spec.master == "peak":
        x = x * 10 ** ((spec.peak_db - true_peak_db(x, spec.loop)) / 20)
        return x, f"peak-normalised to {spec.peak_db:.1f} dBTP"

    before = None
    for _ in range(6):  # limiting lowers loudness a little, so converge on both targets
        x = x * 10 ** ((LUFS_TARGET - lufs(x, spec.loop)) / 20)
        before = true_peak_db(x, spec.loop) if before is None else before
        x = limit(x, TRUE_PEAK_CEILING_DB, spec.loop)
        x = x - x.mean(axis=0)  # gain riding on an asymmetric waveform leaves a little DC behind
    over = true_peak_db(x, spec.loop) - TRUE_PEAK_CEILING_DB
    if over > 0:
        x = x * 10 ** (-over / 20)
    return x, f"{lufs(x, spec.loop):.1f} LUFS, limiter took {max(before - TRUE_PEAK_CEILING_DB, 0):.1f} dB off the peaks"


def encode(x: np.ndarray, spec: Asset) -> None:
    assert len(x) == spec.samples and x.shape[1] == spec.channels, (spec.name, x.shape)
    ASSET_DIR.mkdir(parents=True, exist_ok=True)
    codec = ["-c:a", "libvorbis", "-q:a", "7"] if spec.codec == "vorbis" else ["-c:a", "libopus", "-b:a", "128k", "-vbr", "on"]
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", str(spec.channels), "-i", "-",
         *codec, "-map_metadata", "-1", "-fflags", "+bitexact", "-flags:a", "+bitexact", str(ASSET_DIR / f"{spec.name}.ogg")],
        input=x.astype("<f4").tobytes(),
        check=True,
    )


def export(x: np.ndarray, spec: Asset) -> str:
    """Encode. A loop is first rotated so that it wraps where the waveform is quiet and
    nearly flat, then checked after decoding: a lossy codec does not know the file loops,
    so the wrap point is chosen where its error matters least."""
    if not spec.loop:
        encode(x, spec)
        return ""
    mono = x.mean(axis=1)
    step = np.abs(mono - np.roll(mono, 1))
    span = int(0.003 * SR) | 1
    local = np.sqrt(ndimage.uniform_filter1d(mono**2, span, mode="wrap"))
    order = np.argsort(step / step.mean() + local / local.mean())
    best = None
    for start in order[:: max(1, len(order) // 4000)][:8]:  # eight well-separated candidates
        encode(np.roll(x, -start, axis=0), spec)
        y = decode(ASSET_DIR / f"{spec.name}.ogg", spec.channels)
        jump = db(np.abs(y[0] - y[-1]).max())
        if best is None or jump < best[0]:
            best = (jump, start)
        if jump < -50:
            break
    encode(np.roll(x, -best[1], axis=0), spec)
    return f", wraps with a {best[0]:.1f} dBFS step"


def main(argv: list[str]) -> int:
    names = argv or list(ASSETS)
    for name in names:
        spec = ASSETS[name]
        mastered, note = master(globals()[name](spec), spec)
        seam = export(mastered, spec)
        print(f"{name}.ogg  {spec.seconds:g} s{' loop' if spec.loop else ''}  {note}{seam}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
