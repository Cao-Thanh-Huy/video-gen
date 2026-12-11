#!/usr/bin/env python3
"""
Tạo bộ SFX gọn nhẹ (pop, slide, ping, buzz, whoosh, x-mark, typing) 100% local & miễn phí bằng numpy + soundfile.
"""
from pathlib import Path
import numpy as np
import soundfile as sf

SR = 48000
OUT = Path(__file__).resolve().parents[1] / "public" / "audio" / "sfx"
OUT.mkdir(parents=True, exist_ok=True)


def save(name: str, data: np.ndarray):
    peak = float(np.max(np.abs(data)) + 1e-9)
    if peak > 0.92:
        data = data * (0.9 / peak)
    sf.write(str(OUT / name), data.astype(np.float32), SR, subtype="PCM_16")


def env(n, attack=0.006, decay_pow=2.2):
    t = np.linspace(0, 1, n, endpoint=False)
    a = max(1, int(attack * SR))
    e = (1 - t) ** decay_pow
    e[:a] *= np.linspace(0, 1, a)
    return e


# 1. Crisp bubble pop (drinks/props pop-in)
t = np.linspace(0, 0.14, int(0.14 * SR), endpoint=False)
freq = np.linspace(380, 960, len(t))
phase = 2 * np.pi * np.cumsum(freq) / SR
save("ui-pop.wav", np.sin(phase) * env(len(t), 0.004, 3.0) * 0.65)

# 2. Soft paper/envelope slide whoosh
t = np.linspace(0, 0.38, int(0.38 * SR), endpoint=False)
rng = np.random.default_rng(42)
noise = rng.standard_normal(len(t))
# Simple moving average lowpass for warm swoosh
kernel = np.ones(18) / 18.0
smooth = np.convolve(noise, kernel, mode="same")
bell = np.sin(np.pi * t / 0.38) ** 1.6
tone = np.sin(2 * np.pi * np.cumsum(np.linspace(260, 520, len(t))) / SR) * 0.18
save("ui-slide.wav", (smooth * 0.75 + tone) * bell * 0.6)

# 3. Chat notification ding (two-tone crisp bell)
t = np.linspace(0, 0.45, int(0.45 * SR), endpoint=False)
s1 = np.sin(2 * np.pi * 880 * t) * env(len(t), 0.003, 3.5)
delay = int(0.085 * SR)
s2 = np.zeros_like(t)
t2 = t[:-delay]
s2[delay:] = np.sin(2 * np.pi * 1318.5 * t2) * env(len(t2), 0.003, 2.6)
save("ui-ding.wav", (s1 * 0.55 + s2 * 0.65) * 0.75)

# 4. Radar ONLINE ping (rising chime)
t = np.linspace(0, 0.30, int(0.30 * SR), endpoint=False)
p = (np.sin(2 * np.pi * 740 * t) * 0.5 + np.sin(2 * np.pi * 1480 * t) * 0.35) * env(len(t), 0.004, 2.8)
save("ui-ping.wav", p * 0.7)

# 5. Red X buzz/thud (soft comic reject)
t = np.linspace(0, 0.22, int(0.22 * SR), endpoint=False)
freq_x = np.linspace(240, 145, len(t))
ph_x = 2 * np.pi * np.cumsum(freq_x) / SR
x_sig = (np.sin(ph_x) * 0.7 + np.sin(2 * ph_x) * 0.25) * env(len(t), 0.005, 2.4)
save("ui-xmark.wav", x_sig * 0.7)

# 6. Typing click cluster (for 3-way split screen)
t_full = np.zeros(int(1.6 * SR), dtype=np.float32)
for offset in [0.10, 0.24, 0.38, 0.54, 0.72, 0.88, 1.06, 1.24]:
    i0 = int(offset * SR)
    n = int(0.035 * SR)
    tt = np.linspace(0, 0.035, n, endpoint=False)
    click = np.sin(2 * np.pi * (1200 + (i0 % 400)) * tt) * env(n, 0.002, 4.0) * 0.35
    if i0 + n < len(t_full):
        t_full[i0:i0 + n] += click
save("ui-typing.wav", t_full)

print("Generated 6 UI SFX wav files in", OUT)
