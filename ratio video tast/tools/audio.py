#!/usr/bin/env python3
"""tools/audio.py: synthesize score + SFX, normalize to -14 LUFS, write beats.json measured with librosa.

Usage
  py tools/audio.py <score.json> [--out-dir DIR] [--duration S] [--bpm N] [--seed N] [--stems]
  py tools/audio.py <score.json> --track song.mp3     # supplied track instead of synthesized music
  py tools/audio.py --track song.mp3 --out-dir films/x # supplied track only: normalize + measure beats

Writes into the out dir (default: the spec's folder):
  audio.wav    final mix: 48 kHz / 24-bit stereo, integrated -14 LUFS, true peak <= -1.5 dBTP
               (AAC encoding lifts peaks ~0.3 dB, so the MP4 stays under -1 dBTP)
  beats.json   beat grid measured with librosa, resolved SFX times, loudness report
  stems/       music.wav + sfx.wav (only with --stems)

Spec keys (all optional, see films/_template/score.json):
  duration, bpm, seed, beatsPerBar (4), steps (16 per bar), swing (0..0.4), fadeOut (s)
  key ("D"), scale (minor|major|dorian|phrygian|lydian|mixolydian), chords ([1,6,3,7] scale degrees, one per bar, loops)
  sections: [{"bar": 0, "kick": "x...x...x...x...", "hat": "..x.", "pad": true, ...}]  each runs until the next
      layers: kick snare clap hat ohat perc bass arp pad   steps: x hit, X accent, o ghost, . or - rest
      a pattern loops; 16 chars = one bar, 32 = two bars, etc.
  mix: {"kick": 0, "pad": -13, ...} dB per layer;  lufs (-14);  truePeak (-1.5);  duck (-4 dB under UI sfx)
  sfx: [{"type": "impact", "beat": 4}, {"type": "whoosh", "t": 1.2, "length": 0.5}, ...]
      timing: beat (measured beat index, 0-based, fractional ok) | bar (0-based) | t (seconds), plus offset (s)
      anchors: whoosh -> PEAK at the time (put it on the move's max velocity); riser -> ENDS at the time;
               everything else starts at the time.  Common keys: gain (dB), pan (-1..1), length (s)
      types: click tick pop type(count) hit impact whoosh riser downlifter sub chime glitch
  track: path to a supplied audio file (replaces the synthesized music; SFX still mixed on top)
"""
import argparse
import json
import math
import os
import subprocess
import sys
import zlib

import numpy as np
import soundfile as sf
from scipy import signal
from scipy.ndimage import maximum_filter1d, minimum_filter1d, uniform_filter1d

SR = 48000
NOTE = {'C': 0, 'C#': 1, 'DB': 1, 'D': 2, 'D#': 3, 'EB': 3, 'E': 4, 'F': 5, 'F#': 6, 'GB': 6, 'G': 7,
        'G#': 8, 'AB': 8, 'A': 9, 'A#': 10, 'BB': 10, 'B': 11}
SCALES = {'major': [0, 2, 4, 5, 7, 9, 11], 'minor': [0, 2, 3, 5, 7, 8, 10], 'dorian': [0, 2, 3, 5, 7, 9, 10],
          'phrygian': [0, 1, 3, 5, 7, 8, 10], 'lydian': [0, 2, 4, 6, 7, 9, 11], 'mixolydian': [0, 2, 4, 5, 7, 9, 10]}
MIX = {'kick': 0, 'snare': -4, 'clap': -5, 'hat': -13, 'ohat': -15, 'perc': -10, 'bass': -6, 'arp': -12, 'pad': -14}
VERB_SEND = {'snare': 0.12, 'clap': 0.25, 'perc': 0.15, 'arp': 0.3, 'pad': 0.35}
SFX_LEVEL = {'click': -6, 'tick': -10, 'pop': -8, 'type': -10, 'hit': -3, 'impact': -1, 'whoosh': -7,
             'riser': -9, 'downlifter': -9, 'sub': -5, 'chime': -11, 'glitch': -12}
UI_SFX = {'click', 'tick', 'pop', 'type', 'chime', 'glitch'}
VEL = {'x': 0.8, 'X': 1.0, 'o': 0.4}


def db(x):
    return 10.0 ** (np.asarray(x) / 20.0)


def rng_for(seed, *tags):
    return np.random.default_rng([seed] + [zlib.crc32(str(t).encode()) for t in tags])


def tvec(dur):
    return np.arange(int(round(dur * SR))) / SR


def midi_hz(m):
    return 440.0 * 2.0 ** ((m - 69) / 12.0)


def pan_gains(p):
    a = (np.clip(p, -1, 1) + 1) * math.pi / 4
    return math.cos(a) * math.sqrt(2), math.sin(a) * math.sqrt(2)


def bandpass(x, lo, hi, order=2):
    hi = min(hi, SR / 2 * 0.95)
    return signal.sosfilt(signal.butter(order, [lo, hi], 'bandpass', fs=SR, output='sos'), x)


def highpass(x, f, order=2):
    return signal.sosfilt(signal.butter(order, f, 'highpass', fs=SR, output='sos'), x)


def lowpass(x, f, order=2):
    return signal.sosfilt(signal.butter(order, min(f, SR / 2 * 0.95), 'lowpass', fs=SR, output='sos'), x)


def place(buf, x, t, gain=1.0, pan=0.0):
    """Mix mono or stereo x into stereo buf starting at time t (seconds; may be negative)."""
    if x.ndim == 1:
        gl, gr = pan_gains(pan)
        x = np.stack([x * gl, x * gr], axis=1)
    s = int(round(t * SR))
    a, b = max(0, s), min(len(buf), s + len(x))
    if b > a:
        buf[a:b] += x[a - s:b - s] * gain


def sweep_noise(rng, n, centers, width=0.6):
    """Noise filtered by a band whose centre (Hz, one value per STFT frame) moves over time."""
    noise = rng.standard_normal(n + 2048)
    f, _, Z = signal.stft(noise, SR, nperseg=1024)
    c = np.interp(np.linspace(0, 1, Z.shape[1]), np.linspace(0, 1, len(centers)), centers)
    mask = np.exp(-0.5 * (np.log((f[:, None] + 1) / c[None, :]) / width) ** 2)
    _, y = signal.istft(Z * mask, SR, nperseg=1024)
    y = y[:n]
    return y / (np.abs(y).max() + 1e-9)


# ----------------------------------------------------------------------------- instruments

def kick(v, rng):
    t = tvec(0.45)
    f = 45 + 115 * np.exp(-t / 0.032)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.26)
    click = highpass(rng.standard_normal(len(t)), 1500) * np.exp(-t / 0.0025) * 0.35
    return np.tanh(1.7 * (body + click)) * v


def snare(v, rng):
    t = tvec(0.3)
    tone = np.sin(2 * np.pi * 185 * t) * np.exp(-t / 0.07) * 0.5
    nz = bandpass(rng.standard_normal(len(t)), 1200, 9000) * np.exp(-t / 0.11)
    return (tone + nz * 0.8) * v


def clap(v, rng):
    t = tvec(0.35)
    env = sum(np.where(t >= o, np.exp(-(t - o) / 0.0045), 0) for o in (0, 0.011, 0.023))
    env = env + np.where(t >= 0.03, np.exp(-(t - 0.03) / 0.11) * 0.55, 0)
    return bandpass(rng.standard_normal(len(t)), 900, 4200) * env * v * 1.4


def hat(v, rng, open_=False):
    t = tvec(0.45 if open_ else 0.09)
    nz = highpass(rng.standard_normal(len(t)), 7000, 4)
    return nz * np.exp(-t / (0.22 if open_ else 0.03)) * v


def perc(v, rng):
    t = tvec(0.12)
    return (np.sin(2 * np.pi * 820 * t) * 0.7 + np.sin(2 * np.pi * 1750 * t) * 0.3) * np.exp(-t / 0.028) * v


def bass(note, length, v, rng):
    t = tvec(length + 0.04)
    f = midi_hz(note)
    saw = signal.sawtooth(2 * np.pi * f * t + rng.uniform(0, 6.28))
    sub = np.sin(2 * np.pi * f * t)
    x = lowpass(saw, 520 + 900 * v, 2) * 0.6 + sub * 0.55
    env = np.minimum(1, t / 0.004) * (0.72 + 0.28 * np.exp(-t / 0.12))
    env *= np.clip((length + 0.04 - t) / 0.04, 0, 1)
    return np.tanh(1.3 * x * env) * v


def pluck(note, v, rng):
    t = tvec(0.7)
    f = midi_hz(note)
    idx = 3.2 * np.exp(-t / 0.07)
    x = np.sin(2 * np.pi * f * t + idx * np.sin(2 * np.pi * 2 * f * t))
    return x * np.minimum(1, t / 0.003) * np.exp(-t / 0.3) * v


def pad(notes, length, rng):
    t = tvec(length + 0.5)
    out = np.zeros((len(t), 2))
    env = np.minimum(1, t / 0.35) * np.clip((length + 0.5 - t) / 0.5, 0, 1)
    for n in notes:
        f = midi_hz(n)
        for ch in (0, 1):
            for det in (-8, 0, 8):
                d = det + (3 if ch else -3)
                out[:, ch] += signal.sawtooth(2 * np.pi * f * 2 ** (d / 1200) * t + rng.uniform(0, 6.28))
    for ch in (0, 1):
        out[:, ch] = lowpass(out[:, ch], 1500, 2)
    return out * env[:, None] * (0.14 / max(1, len(notes)) * 3)


# ----------------------------------------------------------------------------- sfx
# Each returns (signal, pre): pre = seconds between the start of the sound and its anchor.

def sfx_click(o, rng):
    t = tvec(0.03)
    x = bandpass(rng.standard_normal(len(t)), 2500, 8000) * np.exp(-t / 0.0013)
    x += np.sin(2 * np.pi * 3300 * t) * np.exp(-t / 0.0022) * 0.6
    return x / np.abs(x).max(), 0.0


def sfx_tick(o, rng):
    t = tvec(0.02)
    x = bandpass(rng.standard_normal(len(t)), 4500, 11000) * np.exp(-t / 0.0009)
    x += np.sin(2 * np.pi * 5200 * t) * np.exp(-t / 0.0012) * 0.4
    return x / np.abs(x).max(), 0.0


def sfx_pop(o, rng):
    t = tvec(0.09)
    f = 420 + 700 * np.exp(-t / 0.012)
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.minimum(1, t / 0.001) * np.exp(-t / 0.028)
    return x, 0.0


def sfx_type(o, rng):
    count = int(o.get('count', 6))
    gap = float(o.get('interval', 0.075))
    out = np.zeros(int((count * gap + 0.1) * SR))
    for i in range(count):
        r = rng_for(int(rng.integers(1 << 30)), 'key', i)
        t = tvec(0.04)
        x = bandpass(r.standard_normal(len(t)), 1400, 6000) * np.exp(-t / 0.003)
        x += np.sin(2 * np.pi * r.uniform(1800, 2600) * t) * np.exp(-t / 0.004) * 0.3
        s = int((i * gap + (r.uniform(-0.015, 0.015) if i else 0)) * SR)
        out[s:s + len(x)] += x / np.abs(x).max() * r.uniform(0.65, 1.0)
    return out, 0.0


def sfx_hit(o, rng):
    t = tvec(0.5)
    f = 52 + 90 * np.exp(-t / 0.03)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.18)
    snap = bandpass(rng.standard_normal(len(t)), 1800, 7000) * np.exp(-t / 0.035) * 0.6
    return np.tanh(1.5 * (body + snap)), 0.0


def sfx_impact(o, rng):
    L = float(o.get('length', 1.6))
    t = tvec(L)
    f = 28 + 38 * np.exp(-t / 0.18)
    boom = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / (L * 0.4))
    burst = lowpass(rng.standard_normal(len(t)), 3200) * np.exp(-t / 0.22) * 0.7
    crack = bandpass(rng.standard_normal(len(t)), 2000, 9000) * np.exp(-t / 0.02) * 0.5
    return np.tanh(1.4 * (boom + burst + crack)), 0.0


def sfx_whoosh(o, rng):
    L = float(o.get('length', 0.6))
    n = int(L * SR)
    peak = float(o.get('peakAt', 0.62))  # fraction of the length where it peaks
    u = np.linspace(0, 1, 64)
    bell = np.exp(-((u - peak) / 0.28) ** 2)
    x = sweep_noise(rng, n, 220 * (7000 / 220) ** bell, 0.55)
    tt = np.linspace(0, 1, n)
    env = np.exp(-((tt - peak) / np.where(tt < peak, 0.3, 0.16)) ** 2)
    x = x * env
    p0, p1 = float(o.get('panFrom', -0.6)), float(o.get('panTo', 0.6))
    pan = p0 + (p1 - p0) * tt
    a = (pan + 1) * math.pi / 4
    return np.stack([x * np.cos(a), x * np.sin(a)], axis=1) * math.sqrt(2), peak * L


def sfx_riser(o, rng, down=False):
    L = float(o.get('length', 1.5))
    n = int(L * SR)
    u = np.linspace(0, 1, 64)
    x = sweep_noise(rng, n, 200 * (9000 / 200) ** u, 0.5)
    tt = np.linspace(0, 1, n)
    tone = np.sin(2 * np.pi * np.cumsum(220 * 4 ** tt) / SR) * 0.25
    y = (x + tone) * tt ** 2.2 * np.minimum(1, (1 - tt) * L / 0.01 + 0.0001)
    if down:
        return y[::-1], 0.0
    return y, L


def sfx_sub(o, rng):
    L = float(o.get('length', 1.0))
    t = tvec(L)
    f = 30 + 40 * np.exp(-t / 0.25)
    return np.tanh(1.2 * np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / (L * 0.45))), 0.0


def sfx_chime(o, rng):
    t = tvec(float(o.get('length', 1.4)))
    base = float(o.get('freq', 1318.5))
    x = sum(a * np.sin(2 * np.pi * base * r * t) * np.exp(-t / d)
            for r, a, d in ((1, 1, 0.9), (2.0, 0.35, 0.5), (2.76, 0.3, 0.35), (5.4, 0.12, 0.15)))
    return x * np.minimum(1, t / 0.002), 0.0


def sfx_glitch(o, rng):
    L = float(o.get('length', 0.18))
    n = int(L * SR)
    out = np.zeros(n)
    seg = n // 8
    for i in range(8):
        kind = rng.integers(3)
        t = np.arange(seg) / SR
        if kind == 0:
            out[i * seg:(i + 1) * seg] = np.sign(np.sin(2 * np.pi * rng.uniform(200, 3000) * t)) * 0.5
        elif kind == 1:
            out[i * seg:(i + 1) * seg] = np.round(rng.standard_normal(seg) * 3) / 6
    return out, 0.0


SFX = {'click': sfx_click, 'tick': sfx_tick, 'pop': sfx_pop, 'type': sfx_type, 'hit': sfx_hit, 'impact': sfx_impact,
       'whoosh': sfx_whoosh, 'riser': sfx_riser, 'downlifter': lambda o, r: sfx_riser(o, r, down=True),
       'sub': sfx_sub, 'chime': sfx_chime, 'glitch': sfx_glitch}
SFX_VERB = {'impact': 0.35, 'chime': 0.4, 'hit': 0.15, 'pop': 0.1, 'riser': 0.2}


def reverb_ir(seed, length=1.6, rt=1.1):
    t = tvec(length)
    r = rng_for(seed, 'ir')
    ir = r.standard_normal((len(t), 2)) * np.exp(-6.9 * t / rt)[:, None]
    ir[: int(0.015 * SR)] = 0
    for ch in (0, 1):
        ir[:, ch] = lowpass(ir[:, ch], 6000)
    return ir / np.sqrt((ir ** 2).sum(axis=0)) * 0.9


def apply_reverb(x, ir):
    return np.stack([signal.fftconvolve(x[:, c], ir[:, c])[: len(x)] for c in (0, 1)], axis=1)


# ----------------------------------------------------------------------------- music

def parse_steps(p):
    return [c for c in str(p) if c not in ' |']


def chord_tones(spec, degree):
    root = NOTE[str(spec.get('key', 'D')).upper()]
    scale = SCALES[spec.get('scale', 'minor')]
    d = int(degree) - 1
    return [root + scale[(d + k) % 7] + 12 * ((d + k) // 7) for k in (0, 2, 4)]


def synth_music(spec, duration, seed):
    bpm = float(spec['bpm'])
    bpb = int(spec.get('beatsPerBar', 4))
    steps = int(spec.get('steps', 16))
    bar_len = 60.0 / bpm * bpb
    step_len = bar_len / steps
    swing = float(spec.get('swing', 0))
    n_bars = int(math.ceil(duration / bar_len)) + 1
    chords = spec.get('chords', [1, 6, 3, 7])
    mix = {**MIX, **spec.get('mix', {})}
    sections = spec.get('sections')
    if sections is None:
        sections = [{'bar': 0, 'kick': 'x...x...x...x...', 'hat': '..x...x...x...x.', 'clap': '....x.......x...',
                     'bass': 'x..x..x...x..x..', 'pad': True}]
    sections = sorted(sections, key=lambda s: s.get('bar', 0))

    n = int((duration + 2.5) * SR)
    dry = {k: np.zeros((n, 2)) for k in MIX}

    def section_at(bar):
        cur = None
        for s in sections:
            if s.get('bar', 0) <= bar:
                cur = s
        return cur or {}

    pad_spans = []
    for bar in range(n_bars):
        sec = section_at(bar)
        bar_t = bar * bar_len
        degree = chords[bar % len(chords)]
        tones = chord_tones(spec, degree)
        for layer in ('kick', 'snare', 'clap', 'hat', 'ohat', 'perc', 'bass', 'arp'):
            pat = parse_steps(sec.get(layer, ''))
            if not pat:
                continue
            hits = []
            for i in range(steps):
                gi = (bar * steps + i) % len(pat)
                if pat[gi] in VEL:
                    hits.append((i, VEL[pat[gi]]))
            for h, (i, v) in enumerate(hits):
                t = bar_t + i * step_len + (swing * step_len if i % 2 else 0)
                r = rng_for(seed, layer, bar, i)
                if layer == 'kick':
                    place(dry[layer], kick(v, r), t)
                elif layer == 'snare':
                    place(dry[layer], snare(v, r), t)
                elif layer == 'clap':
                    place(dry[layer], clap(v, r), t)
                elif layer == 'hat':
                    place(dry[layer], hat(v, r), t, pan=0.25)
                elif layer == 'ohat':
                    place(dry[layer], hat(v, r, True), t, pan=0.3)
                elif layer == 'perc':
                    place(dry[layer], perc(v, r), t, pan=-0.3)
                elif layer == 'bass':
                    nxt = hits[h + 1][0] if h + 1 < len(hits) else steps
                    length = min(nxt - i, 4) * step_len * 0.92
                    place(dry[layer], bass(36 + tones[0] % 12, length, v, r), t)
                elif layer == 'arp':
                    seq = [tones[0], tones[1], tones[2], tones[0] + 12]
                    place(dry[layer], pluck(72 + seq[h % 4], v, r), t, pan=0.35 if h % 2 else -0.35)
        if sec.get('pad'):
            if pad_spans and pad_spans[-1][2] == degree and pad_spans[-1][1] == bar:
                pad_spans[-1][1] = bar + 1
            else:
                pad_spans.append([bar, bar + 1, degree])
    for b0, b1, degree in pad_spans:
        tones = chord_tones(spec, degree)
        notes = [48 + x for x in tones] + [60 + tones[0]]
        place(dry['pad'], pad(notes, (b1 - b0) * bar_len, rng_for(seed, 'pad', b0)), b0 * bar_len)

    ir = reverb_ir(seed)
    music = np.zeros((n, 2))
    send = np.zeros((n, 2))
    for k, x in dry.items():
        g = db(mix.get(k, 0))
        music += x * g
        send += x * g * VERB_SEND.get(k, 0)
    music += apply_reverb(send, ir)
    return music, ir


# ----------------------------------------------------------------------------- loudness (ITU-R BS.1770-4)

def k_weight(x, sr=SR):
    G, Q, fc = 3.999843853973347, 0.7071752369554196, 1681.974450955533
    K = math.tan(math.pi * fc / sr)
    Vh = 10 ** (G / 20)
    Vb = Vh ** 0.4996667741545416
    a0 = 1 + K / Q + K * K
    b1 = [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0]
    a1 = [1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0]
    fc, Q = 38.13547087602444, 0.5003270373238773
    K = math.tan(math.pi * fc / sr)
    d = 1 + K / Q + K * K
    a2 = [1, 2 * (K * K - 1) / d, (1 - K / Q + K * K) / d]
    y = signal.lfilter(b1, a1, x, axis=0)
    return signal.lfilter([1, -2, 1], a2, y, axis=0)


def integrated_lufs(x, sr=SR):
    y = k_weight(x, sr)
    block, hop = int(0.4 * sr), int(0.1 * sr)
    if len(y) < block:
        y = np.pad(y, ((0, block - len(y)), (0, 0)))
    cs = np.concatenate([np.zeros((1, y.shape[1])), np.cumsum(y ** 2, axis=0)])
    starts = np.arange(1 + (len(y) - block) // hop) * hop
    z = ((cs[starts + block] - cs[starts]) / block).sum(axis=1)
    lk = -0.691 + 10 * np.log10(z + 1e-20)
    g = z[lk > -70]
    if not len(g):
        return -math.inf
    rel = -0.691 + 10 * np.log10(g.mean()) - 10
    g = z[(lk > -70) & (lk > rel)]
    return float(-0.691 + 10 * np.log10(g.mean()))


def true_peak_db(x):
    up = signal.resample_poly(x, 4, 1, axis=0)
    return float(20 * np.log10(np.abs(up).max() + 1e-12))


def limiter(x, ceiling_db=-1.0, attack=0.002, release=0.08):
    ceil = 10 ** (ceiling_db / 20)
    up = np.abs(signal.resample_poly(x, 4, 1, axis=0)).max(axis=1)
    pk = np.pad(up, (0, max(0, len(x) * 4 - len(up))))[: len(x) * 4].reshape(len(x), 4).max(axis=1)
    pk = np.maximum(pk, np.abs(x).max(axis=1))
    need = np.minimum(1.0, ceil / np.maximum(pk, 1e-12))
    if need.min() >= 1.0:
        return x
    a = max(1, int(attack * SR))
    g = minimum_filter1d(need, size=2 * a + 1, mode='nearest')
    g = uniform_filter1d(g, size=a, mode='nearest')
    rc = math.exp(-1 / (release * SR))
    sm, _ = signal.lfilter([1 - rc], [1, -rc], g, zi=[g[0] * rc])
    return x * np.minimum(g, sm)[:, None]


def normalize(x, target=-14.0, ceiling=-1.0):
    gain = target - integrated_lufs(x)
    y = x
    for _ in range(8):
        y = limiter(x * db(gain), ceiling)
        err = target - integrated_lufs(y)
        if abs(err) < 0.03:
            break
        gain += err
    return y, gain


# ----------------------------------------------------------------------------- beats

def refine_onset(hf, t, before=0.04, after=0.02):
    """Sample-accurate attack time near t, measured on the >1.5 kHz band (drum transients; free of the
    slow beating of bass/pad tones): the biggest jump of the Hilbert envelope above the loudest level of
    the preceding 5 ms that lands within 12 dB of the window's peak. None if there is no clear attack."""
    w, d, pad = int(0.001 * SR), int(0.002 * SR), int(0.02 * SR)
    a, b = max(0, int((t - before) * SR)), min(len(hf), int((t + after) * SR))
    if b - a < 4 * d:
        return None
    lo, hi = max(0, a - pad), min(len(hf), b + pad)
    env = uniform_filter1d(np.abs(signal.hilbert(hf[lo:hi])), size=w)[a - lo:b - lo]
    le = 20 * np.log10(env + 1e-9)
    if a == 0 and le[:d].max() >= le.max() - 12 and env[0] > 1e-4:
        return 0.0                                              # already loud at sample 0: attack at 0
    p = int(0.005 * SR)
    recent = maximum_filter1d(le, size=p, origin=(p - 1) // 2, mode='nearest')   # max over the last 5 ms
    rise = le[d:] - recent[:-d]
    rise[le[d:] < le.max() - 12] = 0
    i = int(np.argmax(rise))
    if rise[i] < 6:
        return None
    return (a + i + int(np.argmax(np.diff(le[i:i + d + 1])))) / SR


def measure_beats(y, bpm_hint, beats_per_bar, duration, nominal=None):
    import librosa
    hop = 256
    env = librosa.onset.onset_strength(y=y, sr=SR, hop_length=hop)
    tempo, tracked = librosa.beat.beat_track(onset_envelope=env, sr=SR, hop_length=hop, start_bpm=bpm_hint or 120,
                                             units='time', trim=False)
    tempo = float(np.atleast_1d(tempo)[0])
    onsets = librosa.onset.onset_detect(onset_envelope=env, sr=SR, hop_length=hop, units='time')
    tracked = [float(t) for t in tracked if t < duration - 0.05]   # drop edge beats in the final fade
    hf = signal.sosfiltfilt(signal.butter(4, 1500, 'highpass', fs=SR, output='sos'), y.astype(np.float64))
    info = {'librosa': librosa.__version__, 'trackerBpm': round(tempo, 2), 'trackerBeats': [round(t, 4) for t in tracked]}

    def measure(t, win):
        """librosa onset nearest to t (within win), refined to its attack sample; else an attack found near t."""
        if len(onsets):
            i = int(np.argmin(np.abs(onsets - t)))
            if abs(onsets[i] - t) <= win:
                r = refine_onset(hf, float(onsets[i]), before=0.035, after=0.02)
                return r if r is not None else float(onsets[i])
        return refine_onset(hf, t, before=max(0.02, min(t, 0.06)), after=0.02)  # reach t=0 for a first beat

    if nominal is not None:
        # The synth placed every beat itself, so a real attack sits within a few ms of the grid (drift <= 0.5 ms
        # in practice). An onset further away is another sound (e.g. a tail during the fade-out, which once
        # passed as a beat 52 ms early): keep the grid time and mark the beat as estimated.
        tol = 0.015
        beats, estimated = [], []
        for i, t in enumerate(nominal):
            m = measure(t, tol)
            if m is None or abs(m - t) > tol:
                m = t
                estimated.append(i)
            beats.append(m)
        drift = [abs(b - t) for b, t in zip(beats, nominal)]
        agree = np.mean([any(abs(t - b) < 0.07 for b in tracked) for t in nominal]) if tracked else 0.0
        info.update(method='synth grid: each beat = librosa onset (+/-60 ms) refined to its attack sample (>1.5 kHz envelope); '
                           'trackerBeats = librosa.beat.beat_track for reference',
                    maxDriftMs=round(max(drift) * 1000, 2) if drift else 0, trackerAgreement=round(float(agree), 3))
        downbeats = [beats[i] for i in range(0, len(beats), beats_per_bar)]
        bpm = 60.0 / np.median(np.diff(beats)) if len(beats) > 1 else bpm_hint
        return beats, downbeats, estimated, float(bpm), info

    beats = []
    for t in tracked:
        m = measure(t, 0.05)
        beats.append(m if m is not None and abs(m - t) < 0.05 else t)
    # Downbeat phase (estimate): bars usually start where the harmony changes and where the low end hits.
    # Score each phase by beat-synchronous chroma change + low-band onset strength; ties go to phase 0.
    phase = 0
    if len(beats) >= 2 * beats_per_bar:
        frames = np.clip(librosa.time_to_frames(beats, sr=SR, hop_length=hop), 0, len(env) - 1)
        C = librosa.feature.chroma_stft(y=y, sr=SR, hop_length=hop)
        segs = np.stack([C[:, f0:max(f0 + 1, f1)].mean(axis=1) for f0, f1 in zip(frames[:-1], frames[1:])], axis=1)
        unit = segs / (np.linalg.norm(segs, axis=0, keepdims=True) + 1e-9)   # unit[:, k]: harmony of beat k..k+1
        change = np.full(len(beats), np.nan)
        change[1:len(beats) - 1] = 1 - (unit[:, :-1] * unit[:, 1:]).sum(axis=0)  # change[k]: harmony change AT beat k
        low = librosa.onset.onset_strength(y=y, sr=SR, hop_length=hop, fmax=150, n_mels=32)
        lowb = np.array([low[f:f + 4].max() if f < len(low) else 0 for f in frames])   # onset peaks lag 1-3 frames
        norm = lambda v: v / (np.nanmax(v) + 1e-9)
        hc = norm(np.array([np.nanmean(change[p::beats_per_bar]) for p in range(beats_per_bar)]))
        lo = norm(np.array([lowb[p::beats_per_bar].mean() for p in range(beats_per_bar)]))
        score = hc + 0.5 * lo
        phase = int(np.argmax(score))
        if score[0] >= 0.95 * score[phase]:
            phase = 0
        info['downbeatScores'] = [round(float(x), 3) for x in score]
    info.update(method='librosa.beat.beat_track, each beat refined to the nearest onset attack (+/-50 ms); '
                       'downbeat phase = most harmonic change + low-band onsets (estimate: check it)',
                downbeatPhase=phase)
    bpm = 60.0 / np.median(np.diff(beats)) if len(beats) > 1 else tempo
    return beats, beats[phase::beats_per_bar], [], float(bpm), info


def beat_time(beats, bpm, idx):
    """Measured time of (fractional) beat index, extrapolating past either end of the grid."""
    period = 60.0 / bpm
    if not beats:
        return idx * period
    i = math.floor(idx)
    frac = idx - i
    def at(k):
        if k < 0:
            return beats[0] + k * period
        if k >= len(beats):
            return beats[-1] + (k - len(beats) + 1) * period
        return beats[k]
    return at(i) + frac * (at(i + 1) - at(i))


# ----------------------------------------------------------------------------- io

def load_track(path):
    p = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'],
                       capture_output=True, check=True)
    return np.frombuffer(p.stdout, dtype='<f4').reshape(-1, 2).astype(np.float64)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('spec', nargs='?')
    ap.add_argument('--out-dir')
    ap.add_argument('--duration', type=float)
    ap.add_argument('--bpm', type=float)
    ap.add_argument('--seed', type=int)
    ap.add_argument('--track')
    ap.add_argument('--stems', action='store_true')
    a = ap.parse_args()
    if not a.spec and not a.track:
        ap.error('give a score.json spec and/or --track')

    spec = {}
    if a.spec:
        with open(a.spec, encoding='utf-8-sig') as f:
            spec = json.load(f)
    out_dir = a.out_dir or (os.path.dirname(os.path.abspath(a.spec)) if a.spec else None)
    if not out_dir:
        ap.error('--out-dir is required with --track and no spec')
    os.makedirs(out_dir, exist_ok=True)
    for k in ('duration', 'bpm', 'seed', 'track'):
        if getattr(a, k) is not None:
            spec[k] = getattr(a, k)
    seed = int(spec.get('seed', 1))
    bpb = int(spec.get('beatsPerBar', 4))
    track = spec.get('track')

    if track:
        if a.spec and not os.path.isabs(track) and not os.path.exists(track):
            track = os.path.join(os.path.dirname(os.path.abspath(a.spec)), track)
        music = load_track(track)
        duration = float(spec.get('duration') or len(music) / SR)
        music = np.pad(music, ((0, max(0, int((duration + 2.5) * SR) - len(music))), (0, 0)))
        ir = reverb_ir(seed)
        bpm_hint = spec.get('bpm')
    else:
        duration = float(spec.get('duration', 8))
        spec.setdefault('bpm', 120)
        music, ir = synth_music(spec, duration, seed)
        bpm_hint = float(spec['bpm'])

    n = int(round(duration * SR))
    mono = music[:n].mean(axis=1).astype(np.float32)
    nominal = None
    if not track:
        period = 60.0 / bpm_hint
        nominal = [i * period for i in range(int(math.ceil(duration / period - 1e-9)))]
    beats, downbeats, estimated, bpm, info = measure_beats(mono, bpm_hint, bpb, duration, nominal)

    # SFX on the measured grid
    sfx_bus = np.zeros_like(music)
    sfx_send = np.zeros_like(music)
    duck_regions = []
    resolved = []
    for i, o in enumerate(spec.get('sfx', [])):
        kind = o['type']
        if kind not in SFX:
            sys.exit(f'unknown sfx type "{kind}" (have: {", ".join(SFX)})')
        if 'beat' in o:
            t = beat_time(beats, bpm, float(o['beat']))
        elif 'bar' in o:
            t = beat_time(beats, bpm, float(o['bar']) * bpb)
        else:
            t = float(o.get('t', 0))
        t += float(o.get('offset', 0))
        x, pre = SFX[kind](o, rng_for(seed, 'sfx', i, kind))
        x = x / (np.abs(x).max() + 1e-9)
        g = db(SFX_LEVEL[kind] + float(o.get('gain', 0)))
        place(sfx_bus, x, t - pre, g, float(o.get('pan', 0)))
        place(sfx_send, x, t - pre, g * SFX_VERB.get(kind, 0), float(o.get('pan', 0)))
        if kind in UI_SFX:
            duck_regions.append((t - pre, t - pre + len(x) / SR))
        resolved.append({**{k: v for k, v in o.items()}, 't': round(t, 4)})
    sfx_bus += apply_reverb(sfx_send, ir)

    duck = float(spec.get('duck', -4))
    if duck_regions and duck:
        on = np.zeros(len(music))
        for s, e in duck_regions:
            on[max(0, int((s - 0.005) * SR)):max(0, int(e * SR))] = 1
        rc = math.exp(-1 / (0.15 * SR))
        env = np.maximum(on, signal.lfilter([1 - rc], [1, -rc], on))
        env = uniform_filter1d(env, size=int(0.005 * SR) + 1)
        music = music * db(duck * env)[:, None]

    mix = music + sfx_bus
    fade = float(spec.get('fadeOut', 0.05))
    mix = mix[:n].copy()
    if fade > 0:
        k = min(n, int(fade * SR))
        mix[n - k:] *= np.linspace(1, 0, k)[:, None]
    target, ceiling = float(spec.get('lufs', -14)), float(spec.get('truePeak', -1.5))
    out, gain = normalize(mix, target, ceiling)
    lufs, tp = integrated_lufs(out), true_peak_db(out)

    wav = os.path.join(out_dir, 'audio.wav')
    sf.write(wav, out.astype(np.float32), SR, subtype='PCM_24')
    if a.stems:
        os.makedirs(os.path.join(out_dir, 'stems'), exist_ok=True)
        sf.write(os.path.join(out_dir, 'stems', 'music.wav'), (music[:n] * db(gain)).astype(np.float32), SR, subtype='FLOAT')
        sf.write(os.path.join(out_dir, 'stems', 'sfx.wav'), (sfx_bus[:n] * db(gain)).astype(np.float32), SR, subtype='FLOAT')

    beats_json = {
        'version': 1,
        'audio': 'audio.wav',
        'source': f'track:{os.path.basename(track)}' if track else 'synth',
        'duration': round(duration, 4),
        'sampleRate': SR,
        'bpm': round(bpm, 3),
        'bpmNominal': spec.get('bpm'),
        'beatsPerBar': bpb,
        'beats': [round(b, 4) for b in beats],
        'downbeats': [round(b, 4) for b in downbeats],
        'estimated': estimated,
        'sfx': resolved,
        'loudness': {'integratedLUFS': round(lufs, 2), 'truePeakDBTP': round(tp, 2), 'target': target,
                     'gainDB': round(float(gain), 2)},
        'measured': info,
    }
    with open(os.path.join(out_dir, 'beats.json'), 'w', encoding='utf-8') as f:
        json.dump(beats_json, f, indent=1)
    print(f'audio  {wav}  {duration:.2f}s  {lufs:.2f} LUFS  TP {tp:.2f} dBTP')
    print(f'beats  {len(beats)} beats @ {bpm:.2f} bpm  (max drift {info.get("maxDriftMs", "-")} ms, '
          f'{len(estimated)} estimated)  sfx {len(resolved)}')


if __name__ == '__main__':
    main()
