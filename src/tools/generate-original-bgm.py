#!/usr/bin/env python3
"""
Tạo bộ nhạc nền BGM (B1–B8) và SFX sl2 hoàn toàn nguyên bản (100% Original Royalty-Free / CC0)
cho MT5 Whiteboard Studio — không dính bản quyền Content ID trên YouTube, Facebook, TikTok.

Sử dụng tổng hợp âm thanh vật lý & ấm kiểu studio:
  - Felt Piano / Warm Rhodes / Karplus-Strong Plucked Guitar / Warm Bass / Soft Brushed Drums
  - Stereo Room Reverb (convolution), Vocal-Pocket EQ (-2.5 dB vùng giọng đọc), Tape Warmth
  - Seamless Loop (cuộn đuôi reverb đầu-cuối không bị khựng khi lặp)
"""
from __future__ import annotations

import os
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from scipy.signal import butter, fftconvolve, lfilter, sosfilt

SR = 48000
ROOT_DIR = Path(__file__).resolve().parents[2]
BGM_DIR = ROOT_DIR / "assets" / "bgm" / "trading"
SFX_DIR = ROOT_DIR / "assets" / "sfx" / "trading"


def midi_to_hz(note: float) -> float:
    return 440.0 * (2.0 ** ((note - 69.0) / 12.0))


def make_lowpass(cutoff_hz: float, order: int = 2):
    nyq = SR * 0.5
    wn = min(0.95, max(0.001, cutoff_hz / nyq))
    return butter(order, wn, btype="low", output="sos")


def make_highpass(cutoff_hz: float, order: int = 2):
    nyq = SR * 0.5
    wn = min(0.95, max(0.001, cutoff_hz / nyq))
    return butter(order, wn, btype="high", output="sos")


def make_bandpass(lo_hz: float, hi_hz: float, order: int = 2):
    nyq = SR * 0.5
    lo = min(0.94, max(0.001, lo_hz / nyq))
    hi = min(0.96, max(lo + 0.002, hi_hz / nyq))
    return butter(order, [lo, hi], btype="band", output="sos")


def peaking_eq_biquad(freq: float, q: float, gain_db: float):
    a = 10.0 ** (gain_db / 40.0)
    w0 = 2.0 * np.pi * freq / SR
    alpha = np.sin(w0) / (2.0 * q)
    cos_w0 = np.cos(w0)
    b0 = 1.0 + alpha * a
    b1 = -2.0 * cos_w0
    b2 = 1.0 - alpha * a
    a0 = 1.0 + alpha / a
    a1 = -2.0 * cos_w0
    a2 = 1.0 - alpha / a
    return np.array([b0 / a0, b1 / a0, b2 / a0]), np.array([1.0, a1 / a0, a2 / a0])


def add_stereo(buf: np.ndarray, mono: np.ndarray, start_idx: int, gain: float = 1.0, pan: float = 0.0):
    """Mix mono signal into stereo buffer with wrap-around for seamless looping."""
    n_total = buf.shape[0]
    n_sig = mono.shape[0]
    if n_sig <= 0:
        return
    ang = (np.clip(pan, -1.0, 1.0) + 1.0) * (np.pi * 0.25)
    gl = float(np.cos(ang) * gain)
    gr = float(np.sin(ang) * gain)

    start_idx = start_idx % n_total
    end_idx = start_idx + n_sig
    if end_idx <= n_total:
        buf[start_idx:end_idx, 0] += mono * gl
        buf[start_idx:end_idx, 1] += mono * gr
    else:
        first = n_total - start_idx
        buf[start_idx:, 0] += mono[:first] * gl
        buf[start_idx:, 1] += mono[:first] * gr
        rem = n_sig - first
        # In case signal is longer than total buffer, cap safely
        rem = min(rem, n_total)
        buf[:rem, 0] += mono[first : first + rem] * gl
        buf[:rem, 1] += mono[first : first + rem] * gr


def synth_felt_piano(freq: float, dur: float, velocity: float = 0.75, rng: np.random.Generator | None = None) -> np.ndarray:
    n = int(SR * (dur + 0.6))
    t = np.arange(n, dtype=np.float64) / SR
    # Slightly detuned unison string pair + realistic harmonic decay
    det = 0.0011
    sig = np.zeros(n, dtype=np.float64)
    partials = [
        (1.0, 1.00, 1.25),
        (2.0, 0.36 * velocity, 0.72),
        (3.0, 0.14 * velocity, 0.42),
        (4.0, 0.05 * velocity, 0.24),
    ]
    for mult, amp, decay_scale in partials:
        tau = max(0.14, dur * decay_scale)
        env = (1.0 - np.exp(-t / 0.008)) * np.exp(-t / tau)
        f1 = freq * mult * (1.0 - det * 0.5)
        f2 = freq * mult * (1.0 + det * 0.5)
        sig += amp * env * 0.5 * (np.sin(2.0 * np.pi * f1 * t) + np.sin(2.0 * np.pi * f2 * t))

    # Soft felt hammer transient
    if rng is not None:
        thump_n = min(n, int(0.025 * SR))
        thump = rng.standard_normal(thump_n) * np.exp(-np.arange(thump_n) / (0.005 * SR))
        thump = sosfilt(make_lowpass(550.0, 2), thump)
        sig[:thump_n] += thump * 0.10 * velocity

    # Release damping
    rel_start = int(dur * SR)
    if rel_start < n:
        rel_len = n - rel_start
        sig[rel_start:] *= np.exp(-np.arange(rel_len) / (0.14 * SR))

    sig = sosfilt(make_lowpass(2400.0 + 900.0 * velocity, 2), sig)
    return (sig * 0.34 * velocity).astype(np.float64)


def synth_rhodes(freq: float, dur: float, velocity: float = 0.75) -> np.ndarray:
    n = int(SR * (dur + 0.45))
    t = np.arange(n, dtype=np.float64) / SR
    # Classic Rhodes: warm fundamental + bell tine FM transient + soft 2nd harmonic
    atk = 1.0 - np.exp(-t / 0.006)
    body_env = atk * np.exp(-t / max(0.35, dur * 1.15))
    tine_env = atk * np.exp(-t / 0.085)

    # Gentle FM bell attack
    mod = (0.35 * velocity) * tine_env * np.sin(2.0 * np.pi * freq * 7.0 * t)
    sig = body_env * (
        np.sin(2.0 * np.pi * freq * t + mod)
        + 0.22 * np.exp(-t / 0.5) * np.sin(2.0 * np.pi * freq * 2.0 * t)
        + 0.06 * np.exp(-t / 0.25) * np.sin(2.0 * np.pi * freq * 3.0 * t)
    )
    sig += 0.09 * velocity * tine_env * np.sin(2.0 * np.pi * freq * 4.0 * t)

    # Subtle warm tremolo
    sig *= 1.0 - 0.08 * np.sin(2.0 * np.pi * 4.2 * t)

    rel_start = int(dur * SR)
    if rel_start < n:
        sig[rel_start:] *= np.exp(-np.arange(n - rel_start) / (0.11 * SR))

    sig = sosfilt(make_lowpass(3000.0, 2), sig)
    return (sig * 0.30 * velocity).astype(np.float64)


def synth_pluck_ks(freq: float, dur: float, velocity: float = 0.75, brightness: float = 0.42, rng: np.random.Generator | None = None) -> np.ndarray:
    """Karplus-Strong physical plucked string (warm acoustic guitar / muted fintech pluck)."""
    rng = rng or np.random.default_rng(42)
    n = int(SR * (dur + 0.25))
    delay = max(2, int(round(SR / max(40.0, freq))))
    # Warm filtered burst excitation
    burst = rng.standard_normal(delay)
    burst = sosfilt(make_lowpass(1800.0 + 2800.0 * brightness, 2), burst)
    burst -= np.mean(burst)
    peak = np.max(np.abs(burst)) + 1e-9
    burst /= peak

    out = np.zeros(n, dtype=np.float64)
    out[:delay] = burst
    decay = 0.9945 - (1.0 - brightness) * 0.0065
    blend = 0.46 + brightness * 0.14
    for i in range(delay, n):
        out[i] = decay * (blend * out[i - delay] + (1.0 - blend) * out[i - delay - 1])

    # Smooth attack & tail
    atk_n = min(n, int(0.004 * SR))
    out[:atk_n] *= np.linspace(0.0, 1.0, atk_n)
    rel_start = int(dur * SR)
    if rel_start < n:
        out[rel_start:] *= np.exp(-np.arange(n - rel_start) / (0.06 * SR))

    out = sosfilt(make_highpass(110.0, 2), out)
    out = sosfilt(make_lowpass(3600.0, 2), out)
    return out * (0.28 * velocity)


def synth_bass(freq: float, dur: float, velocity: float = 0.8) -> np.ndarray:
    n = int(SR * (dur + 0.12))
    t = np.arange(n, dtype=np.float64) / SR
    atk = 1.0 - np.exp(-t / 0.012)
    env = atk * np.exp(-t / max(0.30, dur * 1.1))
    sig = (
        0.82 * np.sin(2.0 * np.pi * freq * t)
        + 0.24 * np.sin(2.0 * np.pi * freq * 2.0 * t)
        + 0.06 * np.sin(2.0 * np.pi * freq * 3.0 * t)
    )
    sig = np.tanh(sig * 1.25) * env
    rel_start = int(dur * SR)
    if rel_start < n:
        sig[rel_start:] *= np.exp(-np.arange(n - rel_start) / (0.035 * SR))
    sig = sosfilt(make_highpass(36.0, 2), sig)
    sig = sosfilt(make_lowpass(340.0, 2), sig)
    return sig * (0.36 * velocity)


def synth_warm_pad(freqs: list[float], dur: float, velocity: float = 0.45) -> np.ndarray:
    n = int(SR * (dur + 0.6))
    t = np.arange(n, dtype=np.float64) / SR
    atk_s = min(0.75, dur * 0.30)
    rel_s = 0.55
    env = np.clip(t / max(0.05, atk_s), 0.0, 1.0)
    env = np.sin(env * np.pi * 0.5)
    rel_start = int(dur * SR)
    if rel_start < n:
        u = np.linspace(0.0, 1.0, n - rel_start)
        env[rel_start:] *= np.cos(u * np.pi * 0.5) ** 2

    sig = np.zeros(n, dtype=np.float64)
    for idx, f in enumerate(freqs):
        # Soft detuned warm triangle-sine blend
        for det in (-0.0025, 0.0, 0.0025):
            ph = 2.0 * np.pi * f * (1.0 + det) * t + idx * 0.7
            sig += (np.sin(ph) + 0.16 * np.sin(2.0 * ph) + 0.05 * np.sin(3.0 * ph)) / 3.0
    sig /= max(1, len(freqs))
    sig *= env * (0.92 + 0.08 * np.sin(2.0 * np.pi * 0.35 * t))
    sig = sosfilt(make_lowpass(1050.0, 2), sig)
    sig = sosfilt(make_highpass(130.0, 2), sig)
    return sig * (0.28 * velocity)


def synth_kick(velocity: float = 0.85) -> np.ndarray:
    n = int(SR * 0.24)
    t = np.arange(n, dtype=np.float64) / SR
    f_t = 44.0 + 78.0 * np.exp(-t / 0.026)
    phase = 2.0 * np.pi * np.cumsum(f_t) / SR
    env = (1.0 - np.exp(-t / 0.002)) * np.exp(-t / 0.095)
    sig = np.sin(phase) * env
    # Subtle warm beater click
    click = np.exp(-t / 0.004) * np.sin(2.0 * np.pi * 165.0 * t) * 0.22
    sig = np.tanh((sig + click) * 1.15)
    sig = sosfilt(make_highpass(32.0, 2), sig)
    return sig * (0.42 * velocity)


def synth_soft_snare(velocity: float = 0.65, rng: np.random.Generator | None = None) -> np.ndarray:
    rng = rng or np.random.default_rng(7)
    n = int(SR * 0.19)
    t = np.arange(n, dtype=np.float64) / SR
    body = np.sin(2.0 * np.pi * 185.0 * t) * np.exp(-t / 0.036) * 0.38
    noise = rng.standard_normal(n)
    noise = sosfilt(make_bandpass(950.0, 4800.0, 2), noise) * np.exp(-t / 0.058) * 0.72
    sig = (body + noise) * (1.0 - np.exp(-t / 0.0015))
    return sig * (0.26 * velocity)


def synth_hat(velocity: float = 0.45, open_hat: bool = False, rng: np.random.Generator | None = None) -> np.ndarray:
    rng = rng or np.random.default_rng(13)
    dur = 0.14 if open_hat else 0.048
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float64) / SR
    noise = rng.standard_normal(n)
    noise = sosfilt(make_bandpass(6200.0, 12800.0, 2), noise)
    tau = 0.055 if open_hat else 0.015
    env = (1.0 - np.exp(-t / 0.001)) * np.exp(-t / tau)
    return noise * env * (0.14 * velocity)


def synth_snap(velocity: float = 0.55, rng: np.random.Generator | None = None) -> np.ndarray:
    rng = rng or np.random.default_rng(19)
    n = int(SR * 0.07)
    t = np.arange(n, dtype=np.float64) / SR
    noise = rng.standard_normal(n)
    snap = sosfilt(make_bandpass(1600.0, 3200.0, 2), noise)
    env = (np.exp(-t / 0.009) + 0.5 * np.exp(-np.maximum(0.0, t - 0.007) / 0.012)) * (t >= 0)
    return snap * env * (0.24 * velocity)


def apply_stereo_reverb(stereo: np.ndarray, mix: float = 0.22, decay_sec: float = 1.15, seed: int = 101) -> np.ndarray:
    rng = np.random.default_rng(seed)
    ir_len = int(SR * min(1.8, decay_sec * 1.4))
    t = np.arange(ir_len, dtype=np.float64) / SR
    env = np.exp(-t / (decay_sec * 0.34))
    # Pre-delay 18ms for clarity
    pre = int(0.018 * SR)
    env[:pre] *= 0.15
    ir_l = sosfilt(make_lowpass(3800.0, 2), rng.standard_normal(ir_len)) * env
    ir_r = sosfilt(make_lowpass(3600.0, 2), rng.standard_normal(ir_len)) * env
    ir_l /= np.sqrt(np.sum(ir_l ** 2)) + 1e-9
    ir_r /= np.sqrt(np.sum(ir_r ** 2)) + 1e-9

    # Circular convolution via wrap-around so reverb tail loops seamlessly!
    n = stereo.shape[0]
    wet_l = fftconvolve(stereo[:, 0], ir_l, mode="full")
    wet_r = fftconvolve(stereo[:, 1], ir_r, mode="full")
    out_l = wet_l[:n].copy()
    out_r = wet_r[:n].copy()
    tail_n = min(n, wet_l.shape[0] - n)
    if tail_n > 0:
        out_l[:tail_n] += wet_l[n : n + tail_n]
        out_r[:tail_n] += wet_r[n : n + tail_n]

    out = np.empty_like(stereo)
    out[:, 0] = (1.0 - mix) * stereo[:, 0] + mix * out_l
    out[:, 1] = (1.0 - mix) * stereo[:, 1] + mix * out_r
    return out


def master_track(stereo: np.ndarray, reverb_mix: float = 0.22, reverb_decay: float = 1.15, seed: int = 101) -> np.ndarray:
    y = apply_stereo_reverb(stereo, mix=reverb_mix, decay_sec=reverb_decay, seed=seed)
    # Remove sub-rumble & harsh ultra-highs
    hp = make_highpass(34.0, 2)
    lp = make_lowpass(14500.0, 2)
    # Gentle vocal-pocket dip (-2.5 dB @ 1250 Hz, Q=0.85) so male narration shines cleanly
    b_eq, a_eq = peaking_eq_biquad(1250.0, 0.85, -2.5)
    for ch in range(2):
        y[:, ch] = sosfilt(hp, y[:, ch])
        y[:, ch] = sosfilt(lp, y[:, ch])
        y[:, ch] = lfilter(b_eq, a_eq, y[:, ch])
    # Warm gentle tape saturation & normalize to safe peak
    y = np.tanh(y * 1.12)
    peak = float(np.max(np.abs(y))) + 1e-9
    y = y * (0.78 / peak)
    return y


def export_mp3(stereo: np.ndarray, out_mp3: Path, title: str, target_lufs: float = -16.0):
    out_mp3.parent.mkdir(parents=True, exist_ok=True)
    pcm = np.clip(stereo, -1.0, 1.0)
    pcm_i16 = (pcm * 32767.0).astype("<i2")

    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        wav_path = Path(tf.name)
    try:
        import wave
        with wave.open(str(wav_path), "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(SR)
            wf.writeframes(pcm_i16.tobytes())

        cmd = [
            "ffmpeg", "-v", "error", "-y",
            "-i", str(wav_path),
            "-af", f"loudnorm=I={target_lufs}:TP=-2.0:LRA=9,aresample=48000",
            "-ar", "48000", "-ac", "2",
            "-c:a", "libmp3lame", "-b:a", "192k",
            "-map_metadata", "-1",
            "-metadata", f"title={title}",
            "-metadata", "artist=MT5 Whiteboard Studio Original",
            "-metadata", "album=MT5 Studio Royalty-Free CC0",
            "-metadata", "comment=100% Original Procedural Audio (CC0) - Safe for YouTube & Facebook",
            str(out_mp3),
        ]
        subprocess.run(cmd, check=True)
    finally:
        if wav_path.exists():
            wav_path.unlink()


def render_preset(
    *,
    filename: str,
    title: str,
    bpm: float,
    bars: int,
    chords: list[tuple[int, list[int]]],
    style: str,
    seed: int,
):
    rng = np.random.default_rng(seed)
    beat_s = 60.0 / bpm
    bar_s = beat_s * 4.0
    total_s = bar_s * bars
    n_samples = int(round(total_s * SR))
    buf = np.zeros((n_samples, 2), dtype=np.float64)

    for bar in range(bars):
        root, notes = chords[bar % len(chords)]
        bar_t = bar * bar_s
        is_b_section = (bar // 8) % 2 == 1

        # 1. Lush warm pad underneath every bar
        pad_vel = 0.42 if style in ("stoic", "chill", "soul") else 0.30
        pad_freqs = [midi_to_hz(m) for m in notes[:4]]
        add_stereo(buf, synth_warm_pad(pad_freqs, bar_s * 0.96, pad_vel), int(bar_t * SR), gain=0.85, pan=0.0)

        # 2. Style-specific harmonic & melodic arrangement
        if style == "stoic":
            # Calm felt piano arpeggio (Gymnopedie-inspired stoic calm, original melody)
            add_stereo(buf, synth_felt_piano(midi_to_hz(root - 12), bar_s * 0.92, 0.72, rng), int(bar_t * SR), gain=0.95, pan=-0.15)
            for b_idx in (1, 2, 3):
                t_hit = bar_t + b_idx * beat_s + rng.uniform(-0.008, 0.008)
                for n_i, m in enumerate(notes):
                    if b_idx == 2 and n_i % 2 == 1:
                        continue
                    pan = -0.25 + 0.16 * n_i
                    add_stereo(
                        buf,
                        synth_felt_piano(midi_to_hz(m), beat_s * 1.6, 0.56 if b_idx != 1 else 0.68, rng),
                        int((t_hit + n_i * 0.018) * SR),
                        gain=0.65,
                        pan=pan,
                    )
            if is_b_section:
                mel_note = notes[-1] + (12 if bar % 2 == 0 else 7)
                add_stereo(
                    buf,
                    synth_felt_piano(midi_to_hz(mel_note), beat_s * 2.2, 0.58, rng),
                    int((bar_t + 1.5 * beat_s) * SR),
                    gain=0.72,
                    pan=0.22,
                )

        elif style in ("lofi", "jazz", "soul"):
            # Warm Rhodes chord comping + Bass + Soft groove
            comp_beats = [0.0, 2.5] if style != "jazz" else [0.0, 1.5, 3.0]
            for cb in comp_beats:
                t_c = bar_t + cb * beat_s + rng.uniform(-0.007, 0.007)
                for n_i, m in enumerate(notes):
                    add_stereo(
                        buf,
                        synth_rhodes(midi_to_hz(m), beat_s * 1.85, 0.62 if cb == 0 else 0.48),
                        int((t_c + n_i * 0.015) * SR),
                        gain=0.52,
                        pan=-0.28 + 0.18 * n_i,
                    )
            # Round finger bass
            bass_steps = [(0.0, root - 12, 1.8), (2.0, root - 12, 0.9), (3.0, root - 5, 0.85)]
            for b_off, b_midi, b_dur in bass_steps:
                add_stereo(
                    buf,
                    synth_bass(midi_to_hz(b_midi), beat_s * b_dur, 0.78),
                    int((bar_t + b_off * beat_s) * SR),
                    gain=0.92,
                    pan=0.0,
                )
            # Gentle nylon/muted guitar plucks in B section or soul style
            if style == "soul" or is_b_section:
                arp_idx = [0, 2, 1, 3, 2, 3, 1, 2]
                for step in range(8):
                    if step in (0, 3, 5, 7):
                        m = notes[arp_idx[step] % len(notes)] + (12 if step == 7 else 0)
                        t_p = bar_t + (step * 0.5) * beat_s + (0.018 if step % 2 == 1 else 0.0)
                        add_stereo(
                            buf,
                            synth_pluck_ks(midi_to_hz(m), beat_s * 0.85, 0.54, brightness=0.35, rng=rng),
                            int(t_p * SR),
                            gain=0.68,
                            pan=0.30 if step % 2 == 0 else -0.26,
                        )
            # Soft brushed drums
            for k_b in (0.0, 2.5 if style == "lofi" else 2.0):
                add_stereo(buf, synth_kick(0.75 if k_b == 0 else 0.56), int((bar_t + k_b * beat_s) * SR), gain=0.88, pan=0.0)
            for s_b in (1.0, 3.0):
                drum_snd = synth_snap(0.55, rng) if style == "soul" else synth_soft_snare(0.58, rng)
                add_stereo(buf, drum_snd, int((bar_t + s_b * beat_s) * SR), gain=0.78, pan=0.05)
            for h_step in range(8):
                swing = 0.022 if h_step % 2 == 1 else 0.0
                vel = 0.42 if h_step % 2 == 0 else 0.26
                add_stereo(buf, synth_hat(vel, open_hat=(h_step == 7 and bar % 2 == 1), rng=rng), int((bar_t + h_step * 0.5 * beat_s + swing) * SR), gain=0.75, pan=0.22)

        elif style in ("algo", "chill", "inspired"):
            # Modern Fintech / YouTube Explainer upbeat groove (clean plucks + Rhodes + crisp pulse)
            # Bass line
            b_pat = [(0.0, root - 12, 1.4), (1.5, root - 12, 0.8), (2.5, root - 5, 0.8), (3.5, root - 7, 0.45)]
            for b_off, b_midi, b_dur in b_pat:
                add_stereo(buf, synth_bass(midi_to_hz(b_midi), beat_s * b_dur, 0.80), int((bar_t + b_off * beat_s) * SR), gain=0.90, pan=0.0)

            # Warm piano/Rhodes chords on beat 1 & beat 3
            for cb in (0.0, 2.0):
                t_c = bar_t + cb * beat_s
                for n_i, m in enumerate(notes):
                    snd = synth_felt_piano(midi_to_hz(m), beat_s * 1.75, 0.58, rng) if style == "inspired" else synth_rhodes(midi_to_hz(m), beat_s * 1.8, 0.54)
                    add_stereo(buf, snd, int((t_c + n_i * 0.012) * SR), gain=0.48, pan=-0.24 + 0.16 * n_i)

            # Signature rhythmic Karplus-Strong fintech pluck arpeggio
            pattern = [0, 2, 1, 3, 2, 1, 3, 2] if not is_b_section else [0, 3, 2, 1, 3, 2, 3, 1]
            bright = 0.52 if style == "inspired" else (0.45 if style == "algo" else 0.34)
            for step in range(8):
                if style == "chill" and step in (2, 6):
                    continue
                m = notes[pattern[step] % len(notes)] + (12 if (is_b_section and step in (3, 7)) else 0)
                t_p = bar_t + step * 0.5 * beat_s + rng.uniform(-0.004, 0.004)
                vel = 0.64 if step in (0, 3, 6) else 0.44
                add_stereo(
                    buf,
                    synth_pluck_ks(midi_to_hz(m), beat_s * 0.65, vel, brightness=bright, rng=rng),
                    int(t_p * SR),
                    gain=0.78,
                    pan=-0.34 if step % 2 == 0 else 0.34,
                )

            # Clean modern pulse percussion
            kicks = (0.0, 2.0, 2.75) if style == "inspired" else (0.0, 2.0)
            for k_b in kicks:
                add_stereo(buf, synth_kick(0.76 if k_b in (0.0, 2.0) else 0.52), int((bar_t + k_b * beat_s) * SR), gain=0.86, pan=0.0)
            for s_b in (1.0, 3.0):
                add_stereo(buf, synth_snap(0.54, rng) if style != "algo" else synth_soft_snare(0.50, rng), int((bar_t + s_b * beat_s) * SR), gain=0.76, pan=-0.06)
            for h_step in range(8):
                vel = 0.38 if h_step % 2 == 0 else 0.22
                add_stereo(buf, synth_hat(vel, rng=rng), int((bar_t + h_step * 0.5 * beat_s) * SR), gain=0.72, pan=0.26)

        elif style == "drama":
            # Market volatility tension: minor pizzicato pulse + deep sub + taut percussion
            for step in range(8):
                m = notes[step % len(notes)] + (12 if (is_b_section and step % 4 == 3) else 0)
                vel = 0.68 if step % 2 == 0 else 0.44
                add_stereo(
                    buf,
                    synth_pluck_ks(midi_to_hz(m), beat_s * 0.38, vel, brightness=0.58, rng=rng),
                    int((bar_t + step * 0.5 * beat_s) * SR),
                    gain=0.82,
                    pan=-0.30 if step % 2 == 0 else 0.30,
                )
            for b_b in (0.0, 1.5, 2.5):
                add_stereo(buf, synth_bass(midi_to_hz(root - 12), beat_s * 0.9, 0.84), int((bar_t + b_b * beat_s) * SR), gain=0.95, pan=0.0)
            for k_b in (0.0, 1.5, 2.0, 3.5):
                add_stereo(buf, synth_kick(0.78 if k_b in (0.0, 2.0) else 0.52), int((bar_t + k_b * beat_s) * SR), gain=0.90, pan=0.0)
            for h_step in range(16):
                vel = 0.34 if h_step % 4 == 0 else 0.18
                add_stereo(buf, synth_hat(vel, rng=rng), int((bar_t + h_step * 0.25 * beat_s) * SR), gain=0.68, pan=0.18)

    rev_mix = 0.28 if style in ("stoic", "chill") else 0.20
    mastered = master_track(buf, reverb_mix=rev_mix, reverb_decay=1.25 if style == "stoic" else 0.95, seed=seed + 500)
    out_path = BGM_DIR / filename
    export_mp3(mastered, out_path, title=title, target_lufs=-16.0)
    print(f"OK BGM: {out_path.name} ({total_s:.1f}s @ {bpm:.0f} BPM)")


def render_clean_sl2_sfx():
    """Thay thế sl2-sad-strings-trio.mp3 (trước đây là Kevin MacLeod) bằng câu nhạc trầm 100% nguyên bản."""
    rng = np.random.default_rng(888)
    dur = 2.1
    buf = np.zeros((int(SR * dur), 2), dtype=np.float64)
    # 3-note descending stoic minor cadence (A3 -> G3 -> E3) with warm felt piano + dark pad
    add_stereo(buf, synth_warm_pad([midi_to_hz(52), midi_to_hz(55), midi_to_hz(59)], 1.65, 0.55), 0, gain=0.95, pan=0.0)
    for idx, (t_off, midi_n) in enumerate([(0.02, 57), (0.36, 55), (0.72, 52)]):
        add_stereo(buf, synth_felt_piano(midi_to_hz(midi_n), 0.95, 0.72 - idx * 0.06, rng), int(t_off * SR), gain=0.95, pan=-0.12 + idx * 0.12)
    mastered = master_track(buf, reverb_mix=0.30, reverb_decay=1.1, seed=999)
    # Fade out cleanly at end
    fade_n = int(0.35 * SR)
    mastered[-fade_n:, 0] *= np.linspace(1.0, 0.0, fade_n)
    mastered[-fade_n:, 1] *= np.linspace(1.0, 0.0, fade_n)
    out_path = SFX_DIR / "sl2-sad-strings-trio.mp3"
    export_mp3(mastered, out_path, title="SL Stoic Minor Cadence (Original)", target_lufs=-15.0)
    print(f"OK SFX: {out_path.name}")


def main():
    presets = [
        dict(
            filename="b1-gymnopedie-stoic.mp3",
            title="Stoic Piano Calm (Original CC0)",
            bpm=78,
            bars=16,
            # Dmaj7 - Gmaj7 - Bm9 - A6
            chords=[
                (50, [62, 66, 69, 73]),
                (55, [59, 62, 66, 71]),
                (59, [62, 66, 69, 73]),
                (57, [61, 64, 66, 69]),
            ],
            style="stoic",
            seed=101,
        ),
        dict(
            filename="b2-late-night-lofi.mp3",
            title="Late Night Lo-Fi Desk (Original CC0)",
            bpm=80,
            bars=16,
            # Dm9 - G13 - Cmaj9 - Am9
            chords=[
                (50, [60, 64, 65, 69]),
                (55, [59, 64, 65, 69]),
                (48, [59, 62, 64, 67]),
                (57, [60, 64, 67, 71]),
            ],
            style="lofi",
            seed=202,
        ),
        dict(
            filename="b3-cipher-algo-bot.mp3",
            title="Algo Pulse Quant (Original CC0)",
            bpm=108,
            bars=24,
            # Am9 - Fmaj7 - Cmaj7 - G6
            chords=[
                (57, [60, 64, 67, 71]),
                (53, [57, 60, 64, 69]),
                (48, [55, 60, 64, 67]),
                (55, [59, 62, 64, 67]),
            ],
            style="algo",
            seed=303,
        ),
        dict(
            filename="b4-chill-wave-synth.mp3",
            title="Chill Wave Horizon (Original CC0)",
            bpm=96,
            bars=24,
            # Em9 - Cmaj9 - Gmaj7 - Dadd9
            chords=[
                (52, [59, 62, 66, 67]),
                (48, [59, 62, 64, 67]),
                (55, [59, 62, 66, 71]),
                (50, [57, 62, 64, 66]),
            ],
            style="chill",
            seed=404,
        ),
        dict(
            filename="b5-clean-soul-mindset.mp3",
            title="Clean Soul Discipline (Original CC0)",
            bpm=86,
            bars=16,
            # Fmaj7 - Em7 - Dm9 - Cmaj9
            chords=[
                (53, [57, 60, 64, 69]),
                (52, [55, 59, 62, 67]),
                (50, [57, 60, 64, 65]),
                (48, [55, 59, 62, 64]),
            ],
            style="soul",
            seed=505,
        ),
        dict(
            filename="b6-cool-vibes-jazz.mp3",
            title="Cool Vibes Study (Original CC0)",
            bpm=88,
            bars=16,
            # Gm9 - C9 - Fmaj9 - Dm9
            chords=[
                (55, [58, 62, 65, 69]),
                (48, [58, 62, 64, 67]),
                (53, [57, 60, 64, 67]),
                (50, [57, 60, 64, 65]),
            ],
            style="jazz",
            seed=606,
        ),
        dict(
            filename="b7-inspired-weekly-recap.mp3",
            title="Inspired Fintech Recap (Original CC0)",
            bpm=112,
            bars=24,
            # Cmaj9 - G6 - Am9 - Fmaj7 (bright, uplifting, clean)
            chords=[
                (48, [60, 64, 67, 71]),
                (55, [59, 62, 64, 67]),
                (57, [60, 64, 67, 71]),
                (53, [57, 60, 64, 69]),
            ],
            style="inspired",
            seed=707,
        ),
        dict(
            filename="b8-vivaldi-winter-drama.mp3",
            title="Market Volatility Pulse (Original CC0)",
            bpm=118,
            bars=24,
            # Dm - Bbmaj7 - Gm7 - A7sus4
            chords=[
                (50, [57, 62, 65, 69]),
                (46, [57, 62, 65, 70]),
                (55, [58, 62, 65, 67]),
                (57, [62, 64, 67, 69]),
            ],
            style="drama",
            seed=808,
        ),
    ]

    for spec in presets:
        render_preset(**spec)
    render_clean_sl2_sfx()
    print("Hoàn tất tạo bộ nhạc nền 100% nguyên bản CC0!")


if __name__ == "__main__":
    main()
