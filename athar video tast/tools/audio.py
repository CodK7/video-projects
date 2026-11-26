#!/usr/bin/env python3
"""tools/audio.py: synthesize a score + SFX, normalize to -14 LUFS, write beats.json.

Usage
  py tools/audio.py films/<name>/score.json          spec file; outputs go next to it
  py tools/audio.py --out films/<name> --duration 12 --bpm 120 --style pulse \
                    --sfx "impact@beat:0,whoosh@beat:8,click@t:5.2"
  py tools/audio.py films/<name>/score.json --track song.mp3
                    supplied track: trim, normalize, measure beats, add SFX on its grid

Outputs (in the out dir)
  audio.wav          final mix, 48 kHz stereo 24-bit, -14 LUFS integrated, true peak <= -1 dBTP
  beats.json         beat grid MEASURED from the music with librosa (refined to attacks),
                     downbeats, onsets, sections, SFX cue times, 60 Hz loudness envelope
  stems/music.wav    music at the mix gain (pre-limiter)
  stems/sfx.wav      SFX at the mix gain (pre-limiter)

Spec keys (score.json; CLI flags override). Everything is optional.
  duration 12, bpm 120, beats_per_bar 4, style pulse|minimal|cinematic, key "A",
  scale minor|major|dorian|phrygian|lydian|mixolydian, seed 1, progression [1,6,3,7],
  sections [{"name":"intro","bars":2,"energy":1}, ...]   energy 0..3 adds layers
  ending hit|fade|cut, end_at "beat:N", lufs -14, true_peak -1,
  track "song.mp3", track_start 0, downbeat_offset 0, music_gain_db 0, sfx_gain_db 0
  sfx [{"at":"beat:4","type":"impact","gain":0,"len":"beats:2","pan":0,"snap":"beat"}]
    at:   beat:N (fractional ok, 2.5 = the "and"), bar:N, t:S (snapped to the measured grid)
    snap: beat (default for t:), half, bar, false
    type: impact whoosh riser downlifter click pop glitch chime
          (whoosh peaks ON the cue, riser ENDS on the cue)
"""
import argparse
import json
import math
import os
import subprocess
import sys
import tempfile

import numpy as np
import soundfile as sf
from scipy import ndimage, signal

SR = 48000
NOTE = {'C': 0, 'C#': 1, 'DB': 1, 'D': 2, 'D#': 3, 'EB': 3, 'E': 4, 'F': 5, 'F#': 6, 'GB': 6,
        'G': 7, 'G#': 8, 'AB': 8, 'A': 9, 'A#': 10, 'BB': 10, 'B': 11}
SCALES = {'major': [0, 2, 4, 5, 7, 9, 11], 'minor': [0, 2, 3, 5, 7, 8, 10],
          'dorian': [0, 2, 3, 5, 7, 9, 10], 'phrygian': [0, 1, 3, 5, 7, 8, 10],
          'lydian': [0, 2, 4, 6, 7, 9, 11], 'mixolydian': [0, 2, 4, 5, 7, 9, 10]}
STYLES = ('pulse', 'minimal', 'cinematic')
SFX_TYPES = ('impact', 'whoosh', 'riser', 'downlifter', 'click', 'pop', 'glitch', 'chime')
DEFAULTS = dict(duration=12.0, bpm=120.0, beats_per_bar=4, style='pulse', key='A', scale='minor',
                seed=1, progression=None, sections=None, ending='hit', end_at=None, lufs=-14.0,
                true_peak=-1.0, track=None, track_start=0.0, downbeat_offset=None,
                music_gain_db=0.0, sfx_gain_db=0.0, sfx=[])


# ---------------------------------------------------------------- dsp basics
def midi_hz(m):
    return 440.0 * 2.0 ** ((m - 69) / 12.0)


def tvec(n):
    return np.arange(n) / SR


def sos(kind, fc, order=2):
    return signal.butter(order, fc, kind, fs=SR, output='sos')


def lp(x, fc, order=2):
    return signal.sosfilt(sos('lowpass', min(fc, SR * 0.45), order), x, axis=0)


def hp(x, fc, order=2):
    return signal.sosfilt(sos('highpass', fc, order), x, axis=0)


def bp(x, lo, hi, order=2):
    return signal.sosfilt(sos('bandpass', [lo, min(hi, SR * 0.45)], order), x, axis=0)


def norm(x, peak=1.0):
    m = np.max(np.abs(x))
    return x * (peak / m) if m > 0 else x


def pan(x, p=0.0):
    """Mono -> stereo, equal power; p in [-1, 1]."""
    a = (np.clip(p, -1, 1) + 1) * math.pi / 4
    return np.stack([x * math.cos(a), x * math.sin(a)], axis=1) * math.sqrt(2)


def saw(freq, n, phase=0.0):
    """Band-limited (polyBLEP) sawtooth; freq may be an array for glides."""
    f = np.broadcast_to(np.asarray(freq, dtype=float), (n,))
    dt = f / SR
    ph = (phase + np.cumsum(dt)) % 1.0
    y = 2.0 * ph - 1.0
    m = ph < dt
    x = ph[m] / dt[m]
    y[m] -= x + x - x * x - 1.0
    m = ph > 1.0 - dt
    x = (ph[m] - 1.0) / dt[m]
    y[m] -= x * x + x + x + 1.0
    return y


def sine(freq, n, phase=0.0):
    f = np.broadcast_to(np.asarray(freq, dtype=float), (n,))
    return np.sin(2 * math.pi * (phase + np.cumsum(f) / SR))


def swept_noise(rng, n, fc_fn, width=0.45):
    """White noise through a moving band (STFT mask). fc_fn(progress 0..1) -> Hz."""
    x = rng.standard_normal(n + 1024)
    f, tt, Z = signal.stft(x, fs=SR, nperseg=1024, noverlap=768)
    prog = np.clip(tt / max(n / SR, 1e-6), 0, 1)
    fc = np.asarray(fc_fn(prog), dtype=float)
    lf = np.log2(np.maximum(f, 1.0)[:, None] / fc[None, :])
    Z = Z * np.exp(-0.5 * (lf / width) ** 2)
    _, y = signal.istft(Z, fs=SR, nperseg=1024, noverlap=768)
    y = np.pad(y, (0, max(0, n - len(y))))[:n]
    return norm(y)


def make_ir(rng, seconds=1.8, predelay=0.014, damp=6500):
    n = int(seconds * SR)
    env = np.exp(-tvec(n) * 6.9 / seconds)
    ir = lp(rng.standard_normal((n, 2)) * env[:, None], damp)
    ir = np.concatenate([np.zeros((int(predelay * SR), 2)), ir])
    return ir / np.sqrt(np.sum(ir ** 2, axis=0, keepdims=True))


def convolve(x, ir):
    return np.stack([signal.fftconvolve(x[:, c], ir[:, c])[:len(x)] for c in (0, 1)], axis=1)


def pingpong(x, delay, fb=0.35, repeats=5):
    out = x.copy()
    d = int(delay * SR)
    for k in range(1, repeats + 1):
        if d * k >= len(x):
            break
        s = np.zeros_like(x)
        s[d * k:] = x[:-d * k]
        out += (s[:, ::-1] if k % 2 else s) * fb ** k
    return out


class Bus:
    def __init__(self, n):
        self.buf = np.zeros((n, 2))

    def add(self, x, t, gain=1.0, p=0.0, anchor=0):
        if x.ndim == 1:
            x = pan(x, p)
        i = int(round(t * SR)) - anchor
        j0, i0 = max(0, -i), max(0, i)
        j1 = min(len(x), len(self.buf) - i)
        if j1 > j0:
            self.buf[i0:i0 + (j1 - j0)] += x[j0:j1] * gain


# ---------------------------------------------------------------- instruments
def kick(rng, f0=150, f1=45, decay=0.28, length=0.5, click=0.25):
    n = int(length * SR)
    t = tvec(n)
    f = f1 + (f0 - f1) * np.exp(-t / 0.035)
    body = sine(f, n) * np.exp(-t / decay)
    tick = hp(rng.standard_normal(n) * np.exp(-t / 0.004), 2000) * click
    x = np.tanh(1.6 * (body + tick)) / np.tanh(1.6)
    return x * np.minimum(1, t / 0.0015)


def clap(rng, decay=0.13):
    n = int(0.5 * SR)
    t = tvec(n)
    noise = bp(rng.standard_normal(n), 900, 5200)
    env = np.zeros(n)
    for k, off in enumerate((0.0, 0.011, 0.022)):
        tt = np.clip(t - off, 0, None)
        env += np.where(t >= off, np.exp(-tt / 0.006), 0) * (0.8 if k < 2 else 1.0)
    env += np.where(t >= 0.022, np.exp(-np.clip(t - 0.022, 0, None) / decay), 0) * 0.6
    return norm(noise * env)


def snare(rng, tone=190, decay=0.14):
    n = int(0.45 * SR)
    t = tvec(n)
    noise = bp(rng.standard_normal(n), 1500, 9000) * np.exp(-t / decay)
    body = sine(tone * (1 + 0.4 * np.exp(-t / 0.01)), n) * np.exp(-t / 0.06)
    return norm(noise * 0.8 + body * 0.6)


def hat(rng, open_=False):
    n = int((0.5 if open_ else 0.12) * SR)
    t = tvec(n)
    x = hp(rng.standard_normal(n), 7000, 4) * np.exp(-t / (0.18 if open_ else 0.03))
    return norm(x)


def crash(rng, decay=1.3):
    n = int(decay * 2.2 * SR)
    t = tvec(n)
    x = hp(rng.standard_normal((n, 2)), 4500, 2) * np.exp(-t / decay)[:, None]
    x += bp(rng.standard_normal((n, 2)), 3000, 8000) * (np.exp(-t / 0.08) * 0.5)[:, None]
    return norm(x)


def tom(rng, f0=140, f1=70, decay=0.45):
    n = int(decay * 2.5 * SR)
    t = tvec(n)
    f = f1 + (f0 - f1) * np.exp(-t / 0.06)
    body = sine(f, n) * np.exp(-t / decay)
    skin = lp(rng.standard_normal(n), 1600) * np.exp(-t / 0.05) * 0.5
    return norm(np.tanh(1.4 * (body + skin)))


def bass_note(m, dur, grit=0.45, cutoff=520):
    n = int((dur + 0.06) * SR)
    t = tvec(n)
    f = midi_hz(m)
    x = 0.8 * sine(f, n) + grit * lp(saw(f, n), cutoff)
    env = np.minimum(1, t / 0.004) * np.where(t > dur, np.exp(-np.clip(t - dur, 0, None) / 0.012), 1.0)
    env *= 0.72 + 0.28 * np.exp(-t / max(dur, 0.05))
    return np.tanh(1.4 * x * env) / np.tanh(1.4)


def pad_chord(rng, midis, dur, attack=0.08, release=0.45, cutoff=1800, detune=7):
    n = int((dur + release) * SR)
    t = tvec(n)
    out = np.zeros((n, 2))
    for m in midis:
        f = midi_hz(m)
        for ch, sgn in ((0, -1), (1, 1)):
            for c in (detune, detune / 3):
                out[:, ch] += saw(f * 2 ** (sgn * c / 1200), n, rng.random())
    out = lp(out, cutoff, 2) / (2 * len(midis))
    env = np.minimum(1, t / attack) * np.where(t > dur, np.exp(-np.clip(t - dur, 0, None) / (release / 5)), 1.0)
    return out * env[:, None]


def pluck(m, decay=0.35, bright=1.0):
    """Mallet-like pluck: partials that decay at different rates."""
    n = int(decay * 4 * SR)
    t = tvec(n)
    f = midi_hz(m)
    x = (sine(f, n) * np.exp(-t / decay) + 0.3 * bright * sine(4 * f, n) * np.exp(-t / (decay / 4))
         + 0.08 * bright * sine(10 * f, n) * np.exp(-t / (decay / 10)))
    return x * np.minimum(1, t / 0.002)


def synth_lead(m, dur, cutoff=2600):
    n = int((dur + 0.15) * SR)
    t = tvec(n)
    f = midi_hz(m)
    x = saw(f, n) - 0.6 * saw(f, n, 0.5)
    x = lp(x, cutoff) * np.exp(-t / max(dur, 0.04)) * np.minimum(1, t / 0.003)
    return x


def stab(rng, midis, decay=0.9, cutoff=1500):
    s = pad_chord(rng, midis, 0.02, attack=0.012, release=decay * 2.5, cutoff=cutoff, detune=12)
    t = tvec(len(s))
    return norm(s * np.exp(-t / decay)[:, None])


# ---------------------------------------------------------------- sfx
def sfx_sound(kind, rng, length, root_midi):
    """Returns (stereo array, anchor sample, peak target)."""
    if kind == 'impact':
        n = int(2.2 * SR)
        t = tvec(n)
        boom = sine(36 + 30 * np.exp(-t / 0.08), n) * np.exp(-t / 0.75)
        burst = lp(rng.standard_normal(n), 2800) * np.exp(-t / 0.12)
        tick = hp(rng.standard_normal(n), 3000) * np.exp(-t / 0.006)
        x = np.tanh(1.5 * (boom + 0.55 * burst + 0.4 * tick))
        st = pan(x)
        st[:, 1] += lp(rng.standard_normal(n), 2800) * np.exp(-t / 0.12) * 0.15
        return norm(st), 0, 0.95
    if kind == 'whoosh':
        length = length or 0.7
        n = int(length * SR)
        bell = np.sin(np.pi * np.clip(tvec(n) / length, 0, 1)) ** 2.2
        x = swept_noise(rng, n, lambda p: 300 + 3200 * np.sin(np.pi * np.clip(p * 0.95, 0, 1)) ** 1.5, 0.6) * bell
        st = np.stack([x * np.linspace(1.0, 0.35, n), x * np.linspace(0.35, 1.0, n)], axis=1)
        return norm(st), int(n * 0.5), 0.55
    if kind == 'riser':
        length = length or 2.0
        n = int(length * SR)
        p = np.clip(tvec(n) / length, 0, 1)
        noise = swept_noise(rng, n, lambda q: 250 * (7000 / 250) ** q, 0.5)
        tone = saw(110 * 8 ** p, n) * (0.5 + 0.5 * np.sin(2 * math.pi * np.cumsum(4 + 20 * p) / SR))
        x = (noise + 0.25 * lp(tone, 4000)) * p ** 2.2
        x[-int(0.004 * SR):] *= np.linspace(1, 0, int(0.004 * SR))
        st = np.stack([x, np.roll(x, 240)], axis=1)
        return norm(st), n, 0.5
    if kind == 'downlifter':
        length = length or 1.2
        n = int(length * SR)
        p = np.clip(tvec(n) / length, 0, 1)
        noise = swept_noise(rng, n, lambda q: 6000 * (180 / 6000) ** q, 0.5)
        tone = sine(55 + 400 * (1 - p) ** 3, n) * 0.4
        x = (noise + tone) * (1 - p) ** 1.6 * np.minimum(1, tvec(n) / 0.005)
        return norm(pan(x)), 0, 0.45
    if kind == 'click':
        n = int(0.06 * SR)
        t = tvec(n)
        x = sine(2400, n) * np.exp(-t / 0.004) + 0.5 * hp(rng.standard_normal(n), 4000) * np.exp(-t / 0.0015)
        return norm(pan(x)), 0, 0.4
    if kind == 'pop':
        n = int(0.25 * SR)
        t = tvec(n)
        x = sine(300 + 700 * np.exp(-t / 0.012), n) * np.exp(-t / 0.05) * np.minimum(1, t / 0.001)
        return norm(pan(x)), 0, 0.45
    if kind == 'glitch':
        length = length or 0.3
        n = int(length * SR)
        x = np.zeros(n)
        pos = 0
        while pos < n:
            seg = int(rng.uniform(0.008, 0.035) * SR)
            if rng.random() < 0.6:
                f = rng.choice([220, 440, 880, 1760, 3520])
                sq = np.sign(sine(f, min(seg, n - pos)))
                x[pos:pos + len(sq)] = sq * rng.uniform(0.3, 1)
            else:
                nz = rng.standard_normal(min(seg, n - pos))
                x[pos:pos + len(nz)] = np.round(nz * 3) / 3 * rng.uniform(0.2, 0.8)
            pos += seg
        x = lp(x, 9000)
        st = np.stack([x, np.roll(x, int(0.003 * SR))], axis=1)
        return norm(st), 0, 0.4
    if kind == 'chime':
        n = int(2.5 * SR)
        t = tvec(n)
        f = midi_hz(root_midi + 36)
        x = sum(a * sine(f * r, n) * np.exp(-t / d)
                for r, a, d in ((1, 1, 1.2), (2.76, 0.5, 0.5), (5.4, 0.25, 0.25), (8.93, 0.12, 0.12)))
        x *= np.minimum(1, t / 0.001)
        return norm(pan(x, 0.15)), 0, 0.35
    raise SystemExit(f'unknown sfx type "{kind}" (use one of: {", ".join(SFX_TYPES)})')


# ---------------------------------------------------------------- composition
DEFAULT_PROGRESSIONS = {
    ('pulse', 'minor'): [1, 6, 3, 7], ('pulse', 'major'): [1, 5, 6, 4],
    ('minimal', 'minor'): [1, 4, 6, 5], ('minimal', 'major'): [1, 6, 4, 5],
    ('cinematic', 'minor'): [1, 6, 4, 5], ('cinematic', 'major'): [1, 4, 6, 5],
}


def auto_sections(n_bars):
    if n_bars <= 2:
        return [dict(name='main', bars=n_bars, energy=3)]
    if n_bars <= 8:
        return [dict(name='intro', bars=2, energy=2), dict(name='main', bars=n_bars - 2, energy=3)]
    half = (n_bars - 4) // 2
    return [dict(name='intro', bars=2, energy=2), dict(name='main', bars=half, energy=3),
            dict(name='break', bars=2, energy=1), dict(name='finale', bars=n_bars - 4 - half, energy=3)]


def compose(spec):
    rng = np.random.default_rng(int(spec['seed']))
    bpm, bpb = float(spec['bpm']), int(spec['beats_per_bar'])
    P, dur = 60.0 / bpm, float(spec['duration'])
    BAR = P * bpb
    n = int(round(dur * SR))
    n_bars = max(1, math.ceil(dur / BAR - 1e-9))
    style = spec['style']
    if style not in STYLES:
        raise SystemExit(f'unknown style "{style}" (use one of: {", ".join(STYLES)})')
    scale_name = spec['scale'] if spec['scale'] in SCALES else 'minor'
    scale = SCALES[scale_name]
    root_pc = NOTE[str(spec['key']).upper()]
    prog = spec['progression'] or DEFAULT_PROGRESSIONS.get((style, 'major' if scale_name in ('major', 'lydian', 'mixolydian') else 'minor'))

    def deg(idx, octave_base):  # scale-degree index (0-based) -> midi
        return octave_base + root_pc + 12 * (idx // 7) + scale[idx % 7]

    # sections -> per-bar energy
    secs = spec['sections'] or auto_sections(n_bars)
    energy, sec_rows, b = [], [], 0
    for s in secs:
        bars = int(s.get('bars', 1))
        sec_rows.append(dict(name=s.get('name', f'section{len(sec_rows) + 1}'), bar=b, bars=bars, energy=int(s.get('energy', 2))))
        energy += [int(s.get('energy', 2))] * bars
        b += bars
    while len(energy) < n_bars:
        energy.append(energy[-1] if energy else 2)
    if sec_rows and sec_rows[-1]['bar'] + sec_rows[-1]['bars'] < n_bars:
        sec_rows[-1]['bars'] = n_bars - sec_rows[-1]['bar']

    # ending
    ending = spec['ending']
    end_t = dur
    if spec.get('end_at'):
        end_t = resolve_grid(spec['end_at'], P, bpb)
    elif ending == 'hit':
        limit = dur - min(2.0, max(0.6, dur * 0.15))
        last_beat = math.floor(limit / P + 1e-9) * P
        last_down = math.floor(limit / BAR + 1e-9) * BAR
        end_t = last_down if limit - last_down <= 2 * P else last_beat
        end_t = max(end_t, 0.0)
    eps = 1e-6

    drums, bass, pads, lead, fx, verb = (Bus(n + SR * 3) for _ in range(6))
    kick_times = []

    K = kick(rng) if style != 'minimal' else kick(rng, f0=115, f1=48, decay=0.22, click=0.12)
    CL, SN, CH, OH, CR = clap(rng), snare(rng), hat(rng), hat(rng, True), crash(rng)
    TL, TM, TH = tom(rng, 110, 55, 0.6), tom(rng, 150, 80, 0.4), tom(rng, 200, 110, 0.3)
    TAIKO = tom(rng, 90, 42, 0.9)

    def hit(bus, x, t, g, p=0.0, send=0.0):
        if t < end_t - eps:
            bus.add(x, t, g, p)
            if send:
                verb.add(x, t, g * send, p)

    def kick_hit(x, t, g, send=0.0):
        if t < end_t - eps:
            hit(drums, x, t, g, send=send)
            kick_times.append(t)

    def riser_into(t_target, length, g=0.22):
        nn = int(length * SR)
        pr = np.clip(tvec(nn) / length, 0, 1)
        x = swept_noise(rng, nn, lambda q: 300 * (7000 / 300) ** q, 0.5) * pr ** 2
        fx.add(pan(x), t_target - length, g)
        verb.add(pan(x), t_target - length, g * 0.4)

    for b in range(n_bars):
        t0 = b * BAR
        if t0 >= end_t - eps:
            break
        e = energy[b]
        d = prog[b % len(prog)] - 1
        chord_pad = [deg(d, 48), deg(d + 2, 48), deg(d + 4, 48), deg(d, 60)]
        root_bass = deg(d, 24) if deg(d, 24) >= 28 else deg(d, 36)
        bar_len = min(BAR, end_t - t0)

        # pads / drones
        if style == 'cinematic':
            drone = pan(bass_note(root_bass, bar_len, grit=0.6, cutoff=300)) * 0.6
            bass.add(drone, t0, 0.5)
            if e >= 1:
                s = pad_chord(rng, chord_pad, bar_len, attack=0.35, release=0.8, cutoff=2200, detune=9)
                pads.add(s, t0, 0.9)
                verb.add(s, t0, 0.35)
        else:
            s = pad_chord(rng, chord_pad, bar_len, attack=0.06 if style == 'pulse' else 0.2,
                          cutoff=1800 if style == 'pulse' else 1400)
            pads.add(s, t0, 0.85 if e >= 1 else 1.0)
            verb.add(s, t0, 0.25)

        if (e >= 2 and b == 0) or (b > 0 and e >= 3 and energy[b - 1] < 3):
            hit(drums, CR, t0, 0.22, send=0.3)

        for k in range(bpb):
            tb = t0 + k * P
            if tb >= end_t - eps:
                break
            if style == 'pulse':
                if e >= 2:
                    kick_hit(K, tb, 1.0)
                    if k % 2 == 1:
                        hit(drums, CL, tb, 0.42, 0.05, send=0.3)
                if e >= 1:
                    hit(drums, OH if e >= 3 else CH, tb + P / 2, 0.14 if e >= 3 else 0.12, 0.25)
                    hit(bass, pan(bass_note(root_bass, P / 2 * 0.9)), tb + P / 2, 0.38)
                if e >= 3:
                    for s16 in (1, 3):
                        hit(drums, CH, tb + s16 * P / 4, 0.06 + 0.04 * rng.random(), -0.3)
                    hit(bass, pan(bass_note(root_bass + 12, P / 4 * 0.8)), tb + 3 * P / 4, 0.22)
                    for s16 in range(4):
                        m = chord_pad[(k * 4 + s16) % 3] + 12 * (1 + (s16 % 2))
                        x = pan(synth_lead(m, P / 4 * 0.9), -0.4 if s16 % 2 else 0.4)
                        hit(lead, x, tb + s16 * P / 4, 0.11, send=0.35)
            elif style == 'minimal':
                if e >= 2 and k % 2 == 0:
                    kick_hit(K, tb, 0.85)
                if e >= 3 and k % 2 == 1:
                    hit(drums, CL, tb, 0.3, send=0.35)
                if e >= 1:
                    for s16 in range(4):
                        if s16 == 0 or rng.random() < 0.4:
                            hit(drums, CH, tb + s16 * P / 4, (0.07 if s16 else 0.1) * (0.6 + 0.4 * rng.random()), 0.3)
                    if k % 2 == 0:
                        hit(bass, pan(bass_note(root_bass, min(2 * P, end_t - tb) * 0.95, grit=0.15)), tb, 0.45)
                if e >= 2:
                    for s8 in range(2):
                        if rng.random() < (0.75 if e >= 3 else 0.5):
                            m = chord_pad[int(rng.integers(0, 3))] + 12 * int(rng.integers(1, 3))
                            hit(lead, pluck(m), tb + s8 * P / 2, 0.16, float(rng.uniform(-0.5, 0.5)), send=0.4)
                if e >= 3:
                    hit(drums, OH, tb + P / 2, 0.06, -0.2)
            else:  # cinematic
                if e >= 2:
                    for s8 in range(2):
                        accent = (k * 2 + s8) in (0, 3, 6)
                        hit(drums, TM if accent else TH, tb + s8 * P / 2, 0.5 if accent else 0.25,
                            -0.3 if s8 else 0.3, send=0.25)
                    if k == 0:
                        kick_hit(TAIKO, tb, 0.9, send=0.3)
                if e >= 3:
                    if k == 2:
                        kick_hit(TAIKO, tb, 0.8, send=0.3)
                    for s16 in range(4):
                        hit(drums, CH, tb + s16 * P / 4, 0.04 + 0.03 * (s16 == 2), 0.2)
                    if k == bpb - 1 and b % 2 == 1:
                        for s16 in range(4):
                            hit(drums, SN, tb + s16 * P / 4, 0.12 + 0.08 * s16, send=0.3)
                if e >= 3 and k == 0:
                    hit(lead, stab(rng, chord_pad, 0.6), tb, 0.45, send=0.4)
                if e >= 1 and k == 0:
                    hit(drums, TL, tb, 0.45, send=0.2)

        # riser into a bigger section
        if b + 1 < n_bars and energy[b + 1] > e and (b + 1) * BAR < end_t - eps:
            riser_into((b + 1) * BAR, min(BAR, 4 * P))

    # ending
    if ending == 'hit' and end_t < dur - eps:
        d = prog[int(end_t // BAR) % len(prog)] - 1
        chord_pad = [deg(d, 48), deg(d + 2, 48), deg(d + 4, 48), deg(d, 60)]
        root_bass = deg(0, 24) if deg(0, 24) >= 28 else deg(0, 36)
        if style == 'cinematic':
            drums.add(pan(TAIKO), end_t, 1.0); verb.add(pan(TAIKO), end_t, 0.4)
            lead.add(stab(rng, chord_pad, 1.1), end_t, 0.5); verb.add(stab(rng, chord_pad, 1.1), end_t, 0.4)
        elif style == 'minimal':
            drums.add(pan(K), end_t, 0.85)
            for i, m in enumerate(chord_pad[:3]):
                x = pan(pluck(m + 12, 0.6), (i - 1) * 0.4)
                lead.add(x, end_t, 0.2); verb.add(x, end_t, 0.5)
        else:
            drums.add(pan(K), end_t, 1.0)
            s = stab(rng, chord_pad, 0.9)
            lead.add(s, end_t, 0.5); verb.add(s, end_t, 0.45)
        drums.add(CR, end_t, 0.26); verb.add(CR, end_t, 0.3)
        bass.add(pan(bass_note(root_bass, 0.9, grit=0.3)), end_t, 0.5)
        kick_times.append(end_t)

    # sidechain duck from kicks
    duck_env = np.zeros(len(drums.buf))
    for tk in kick_times:
        i = int(round(tk * SR))
        if i < len(duck_env):
            duck_env[i] = 1.0
    kern = np.exp(-tvec(int(0.35 * SR)) / 0.09) * np.minimum(1, tvec(int(0.35 * SR)) / 0.004)
    duck = 1 - 0.55 * np.clip(signal.fftconvolve(duck_env, kern)[:len(duck_env)], 0, 1)

    wet = convolve(verb.buf, make_ir(rng, 2.4 if style == 'cinematic' else 1.7))
    lead_buf = pingpong(lead.buf, 0.75 * P, 0.3, 4) if style == 'pulse' else lead.buf
    music = drums.buf + (bass.buf + pads.buf) * duck[:, None] + lead_buf + fx.buf + wet * 0.5
    music = music[:n]

    if ending == 'fade':
        f = int(min(BAR, dur / 3) * SR)
        music[-f:] *= np.linspace(1, 0, f)[:, None] ** 1.5
    tail = int(0.03 * SR)
    music[-tail:] *= np.linspace(1, 0, tail)[:, None]

    grid = [i * P for i in range(int(math.floor(end_t / P + 1e-9)) + 1)] if end_t > 0 else [0.0]
    bars = [i * BAR for i in range(int(math.floor(end_t / BAR + 1e-9)) + 1)]
    info = dict(grid=grid, bar_starts=bars, end_t=end_t, sections=sec_rows, bar_len=BAR, root_midi=48 + root_pc)
    return norm(music, 0.9), info


def resolve_grid(at, P, bpb):
    kind, _, val = str(at).partition(':')
    v = float(val)
    return v * P if kind == 'beat' else v * P * bpb if kind == 'bar' else v


# ---------------------------------------------------------------- loudness (ITU-R BS.1770-4)
def k_weight(x):
    fc, G, Q = 1681.974450955533, 3.999843853973347, 0.7071752369554196
    K = math.tan(math.pi * fc / SR)
    Vh, Vb = 10 ** (G / 20), (10 ** (G / 20)) ** 0.4996667741545416
    a0 = 1 + K / Q + K * K
    b1 = [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0]
    a1 = [1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0]
    fc, Q = 38.13547087602444, 0.5003270373238773
    K = math.tan(math.pi * fc / SR)
    a0 = 1 + K / Q + K * K
    a2 = [1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0]
    y = signal.lfilter(b1, a1, x, axis=0)
    return signal.lfilter([1, -2, 1], a2, y, axis=0)


def integrated_lufs(x):
    y = k_weight(x)
    blk, hop = int(0.4 * SR), int(0.1 * SR)
    if len(y) < blk:
        y = np.pad(y, ((0, blk - len(y)), (0, 0)))
    sq = np.cumsum(np.concatenate([np.zeros((1, 2)), y ** 2]), axis=0)
    starts = np.arange(0, len(y) - blk + 1, hop)
    z = (sq[starts + blk] - sq[starts]) / blk          # (blocks, ch)
    zsum = z.sum(axis=1)
    with np.errstate(divide='ignore'):
        lj = -0.691 + 10 * np.log10(np.maximum(zsum, 1e-20))
    g = lj > -70
    if not g.any():
        return -float('inf')
    rel = -0.691 + 10 * np.log10(zsum[g].mean()) - 10
    g2 = g & (lj > rel)
    return float(-0.691 + 10 * np.log10(zsum[g2].mean()))


def true_peak_db(x):
    up = signal.resample_poly(x, 4, 1, axis=0)
    return float(20 * np.log10(max(np.max(np.abs(up)), 1e-12)))


def limiter(x, ceiling_db, lookahead=0.003, release=0.08):
    """Offline look-ahead peak limiter (instant attack via look-ahead, exponential release)."""
    c = 10 ** (ceiling_db / 20)
    peak = np.max(np.abs(x), axis=1)
    r = np.maximum(0.0, 20 * np.log10(np.maximum(peak, 1e-12) / c))     # dB of reduction needed
    if not r.any():
        return x
    A = max(2, int(lookahead * SR) // 2 * 2)
    cmax = ndimage.maximum_filter1d(r, size=A + 1, mode='nearest')
    r_la = np.concatenate([cmax[A // 2:], np.full(A // 2, cmax[-1])])     # max over [n, n+A]
    tau = release * SR
    idx = np.arange(len(r_la)) / tau
    with np.errstate(divide='ignore'):
        L = np.log(r_la) + idx                                           # y[n] = max(r[n], a*y[n-1])
    r_rel = np.exp(np.maximum.accumulate(L) - idx)
    cavg = ndimage.uniform_filter1d(r_rel, size=A + 1, mode='nearest')
    r_s = np.concatenate([np.full(A // 2, cavg[0]), cavg[:-A // 2]])     # mean over [n-A, n]
    return x * (10 ** (-np.maximum(r_s, r) / 20))[:, None]


def normalize(x, target, tp_max):
    """Gain to `target` LUFS with true peak <= tp_max dBTP. Returns (y, gain, lufs, tp)."""
    L = integrated_lufs(x)
    gain = 10 ** ((target - L) / 20)
    ceiling = tp_max - 0.5
    y, Ly, tp = x, L, 0.0
    for _ in range(8):
        y = limiter(x * gain, ceiling)
        Ly, tp = integrated_lufs(y), true_peak_db(y)
        if abs(Ly - target) <= 0.05 and tp <= tp_max:
            break
        if tp > tp_max:
            ceiling -= (tp - tp_max) + 0.05
        gain *= 10 ** ((target - Ly) / 20)
    return y, gain, Ly, tp


# ---------------------------------------------------------------- measurement (librosa)
def attack_times(y, times, win=0.035, min_jump_db=6.0):
    """Moves each time to the attack of the hit near it (librosa's beat frames lag
    transients by ~15-20 ms). A hit is a jump of >= min_jump_db over the preceding
    ~10 ms; the earliest strong one in +-win wins (so a clap's first burst, not its
    flam). Times with no real transient nearby (pads, reverb) are left unchanged."""
    hop = int(0.0005 * SR)
    ms = lambda v: max(1, int(v * 0.001 * SR / hop))
    pad = int(0.05 * SR)  # silence before t=0 so a hit at 0 has a rise to find
    # High-pass first: a short RMS window rides every half-cycle of a bass/drone note.
    yy = hp(np.concatenate([np.zeros(pad), y]), 250)
    e = np.sqrt(ndimage.uniform_filter1d(yy ** 2, size=int(0.004 * SR), mode='nearest'))[::hop] + 1e-7
    d = np.diff(e, prepend=e[0])
    c = np.concatenate([[0.0], np.cumsum(e)])
    idx = np.arange(len(e))
    a, b = np.clip(idx - ms(12), 0, None), np.clip(idx - ms(2), 1, None)
    pre = (c[b] - c[a]) / np.maximum(b - a, 1)
    post = ndimage.maximum_filter1d(e, size=ms(3) * 2 + 1, mode='nearest')
    post = np.concatenate([post[ms(3):], np.full(ms(3), post[-1])])      # max over [n, n+3ms]
    jump = 20 * np.log10(post / np.maximum(pre, 1e-7))
    off = pad / hop
    out = []
    for t in times:
        i0 = int(max(0, (t - win) * SR / hop + off))
        i1 = int(min(len(e), (t + win) * SR / hop + off))
        if i1 <= i0 or jump[i0:i1].max() < min_jump_db:
            out.append(float(t)); continue
        w = jump[i0:i1]
        first = int(np.argmax(w >= max(min_jump_db, w.max() - 3.0)))
        j = i0 + first + int(np.argmax(d[i0 + first:i0 + first + ms(3) + 1]))
        out.append(max(0.0, float((j - off) * hop / SR)))
    return out


def measure(music, bpm_hint, grid=None, bar_starts=None, bpb=4, downbeat_offset=None, end_t=None):
    import librosa
    y = music.mean(axis=1).astype(np.float32)
    hop = 256
    oenv = librosa.onset.onset_strength(y=y, sr=SR, hop_length=hop, aggregate=np.median)
    tempo, frames = librosa.beat.beat_track(onset_envelope=oenv, sr=SR, hop_length=hop,
                                            start_bpm=bpm_hint, units='frames', trim=False)
    beats = attack_times(y, librosa.frames_to_time(frames, sr=SR, hop_length=hop))
    if end_t is not None:  # nothing to measure in the ring-out after the last hit
        beats = [b for b in beats if b <= end_t + 0.05]
    onsets = librosa.onset.onset_detect(onset_envelope=oenv, sr=SR, hop_length=hop, units='time')
    onsets = attack_times(y, onsets, 0.02)
    method = 'librosa.beat_track + attack refinement'

    report = {}
    if grid:
        # Check librosa against the grid we composed; fall back to measuring each grid beat directly.
        def coverage(bs):
            if not bs:
                return 0.0, []
            arr = np.array(bs)
            errs = [float(np.min(np.abs(arr - g))) for g in grid]
            return float(np.mean(np.array(errs) < 0.05)), errs
        cov, errs = coverage(beats)
        extra = sum(1 for b in beats if np.min(np.abs(np.array(grid) - b)) > 0.05)
        if (cov < 0.95 or extra > max(1, 0.05 * len(grid))
                or float(np.median(errs)) > 0.008 or float(np.max(errs)) > 0.03):
            beats = attack_times(y, grid)
            method = f'grid refined to measured attacks (librosa beat_track covered {cov:.0%})'
            cov, errs = coverage(beats)
        report = dict(coverage=round(cov, 3), median_error_ms=round(1000 * float(np.median(errs)), 2),
                      max_error_ms=round(1000 * float(np.max(errs)), 2))
    beats = sorted(set(round(b, 4) for b in beats))

    if bar_starts is not None:
        arr = np.array(beats)
        downbeats = [float(arr[np.argmin(np.abs(arr - bs))]) for bs in bar_starts
                     if len(arr) and np.min(np.abs(arr - bs)) < 0.06]
    else:
        # supplied track: the beat phase with the most low-end energy is the downbeat
        S = np.abs(librosa.stft(y, hop_length=hop))
        low = librosa.onset.onset_strength(S=librosa.amplitude_to_db(S[:int(200 / (SR / 2048)) + 1]), sr=SR, hop_length=hop)
        bf = librosa.time_to_frames(beats, sr=SR, hop_length=hop)
        bf = np.clip(bf, 0, len(low) - 1)
        if downbeat_offset is None:
            scores = [low[bf[p::bpb]].mean() if len(bf[p::bpb]) else 0 for p in range(bpb)]
            downbeat_offset = int(np.argmax(scores))
        downbeats = beats[int(downbeat_offset)::bpb]
    bpm = 60.0 / float(np.median(np.diff(beats))) if len(beats) > 1 else float(np.atleast_1d(tempo)[0])
    return dict(beats=beats, downbeats=[round(d, 4) for d in downbeats], onsets=[round(o, 4) for o in onsets],
                bpm=round(bpm, 3), method=method, **report)


def envelope(mix, rate=60):
    import librosa
    y = mix.mean(axis=1).astype(np.float32)
    hop = SR // rate
    rms = librosa.feature.rms(y=y, frame_length=2 * hop, hop_length=hop)[0]
    low = librosa.feature.rms(y=lp(y, 150).astype(np.float32), frame_length=2 * hop, hop_length=hop)[0]
    scale = lambda v: np.round(np.clip(v / (np.percentile(v, 98) + 1e-9), 0, 1), 3).tolist()
    return dict(rate=rate, rms=scale(rms), low=scale(low))


# ---------------------------------------------------------------- sfx placement
def nearest(arr, t):
    return float(arr[int(np.argmin(np.abs(np.asarray(arr) - t)))]) if len(arr) else t


def at_index(lst, n, step):
    if not lst:
        return n * step
    if n <= 0:
        return lst[0] + n * step
    i = int(math.floor(n))
    if i >= len(lst) - 1:
        return lst[-1] + (n - (len(lst) - 1)) * step
    return lst[i] + (lst[i + 1] - lst[i]) * (n - i)


def resolve_cue(cue, m, P, bpb):
    at = cue.get('at', 0)
    snap = cue.get('snap', 'beat')
    if isinstance(at, (int, float)):
        at = f't:{at}'
    kind, _, val = str(at).partition(':')
    v = float(val or 0)
    beats, downs = m['beats'], m['downbeats']
    if kind == 'beat':
        return at_index(beats, v, P)
    if kind == 'bar':
        return at_index(downs, v, P * bpb)
    if snap is False or snap == 'false':
        return v
    if snap == 'bar':
        return nearest(downs, v)
    if snap == 'half':
        halves = sorted(beats + [(a + b) / 2 for a, b in zip(beats, beats[1:])])
        return nearest(halves, v)
    return nearest(beats, v)


def parse_len(v, P):
    if v is None:
        return None
    if isinstance(v, str) and v.startswith('beats:'):
        return float(v[6:]) * P
    return float(v)


def parse_sfx_flag(s):
    cues = []
    for part in filter(None, (p.strip() for p in s.split(','))):
        bits = part.split('@')
        cue = dict(type=bits[0], at=bits[1] if len(bits) > 1 else 'beat:0')
        if len(bits) > 2:
            cue['gain'] = float(bits[2])
        cues.append(cue)
    return cues


# ---------------------------------------------------------------- io
def load_track(path, start, duration):
    with tempfile.TemporaryDirectory() as tmp:
        wav = os.path.join(tmp, 'track.wav')
        cmd = ['ffmpeg', '-v', 'error', '-y', '-ss', str(start), '-i', path]
        if duration:
            cmd += ['-t', str(duration)]
        cmd += ['-ac', '2', '-ar', str(SR), '-c:a', 'pcm_f32le', wav]
        subprocess.run(cmd, check=True)
        x, _ = sf.read(wav, dtype='float64', always_2d=True)
    if duration and len(x) >= int(duration * SR) - SR // 100:
        f = min(len(x), int(1.0 * SR))
        x[-f:] *= np.linspace(1, 0, f)[:, None]
    return x


def write_wav(path, x):
    os.makedirs(os.path.dirname(path) or '.', exist_ok=True)
    sf.write(path, np.clip(x, -1, 1).astype(np.float32), SR, subtype='PCM_24')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('spec', nargs='?', help='score.json (outputs go next to it unless --out)')
    ap.add_argument('--out', help='output directory')
    for k in ('duration', 'bpm', 'lufs', 'true_peak', 'track_start', 'music_gain_db', 'sfx_gain_db'):
        ap.add_argument('--' + k.replace('_', '-'), type=float)
    for k in ('beats_per_bar', 'seed', 'downbeat_offset'):
        ap.add_argument('--' + k.replace('_', '-'), type=int)
    ap.add_argument('--style', choices=STYLES)
    ap.add_argument('--key')
    ap.add_argument('--scale', choices=list(SCALES))
    ap.add_argument('--ending', choices=('hit', 'fade', 'cut'))
    ap.add_argument('--end-at')
    ap.add_argument('--progression', help='comma-separated scale degrees, e.g. 1,6,3,7')
    ap.add_argument('--track', help='use this audio file instead of synthesizing music')
    ap.add_argument('--sfx', help='"type@at[@gainDb],..." e.g. "impact@beat:0,whoosh@bar:2@-3"')
    a = ap.parse_args()

    spec = dict(DEFAULTS)
    base_dir = os.getcwd()
    explicit_duration = a.duration
    if a.spec:
        with open(a.spec, encoding='utf-8') as fh:
            file_spec = json.load(fh)
        spec.update(file_spec)
        base_dir = os.path.dirname(os.path.abspath(a.spec))
        if explicit_duration is None:
            explicit_duration = file_spec.get('duration')
    for k, v in vars(a).items():
        if k in ('spec', 'out', 'sfx', 'progression') or v is None:
            continue
        spec[k] = v
    if a.progression:
        spec['progression'] = [int(p) for p in a.progression.split(',')]
    if a.sfx:
        spec['sfx'] = parse_sfx_flag(a.sfx)
    out_dir = os.path.abspath(a.out or base_dir)
    if not a.spec and not a.out:
        ap.error('give a score.json or --out <dir>')

    bpm, bpb = float(spec['bpm']), int(spec['beats_per_bar'])
    P = 60.0 / bpm
    rng = np.random.default_rng(int(spec['seed']) + 1000)

    if spec.get('track'):
        tpath = os.path.abspath(a.track) if a.track else os.path.join(base_dir, spec['track'])
        music = load_track(tpath, float(spec['track_start']), explicit_duration)
        dur = len(music) / SR
        info = dict(grid=None, bar_starts=None, end_t=dur, sections=[], root_midi=48 + NOTE[str(spec['key']).upper()])
        print(f'track: {os.path.relpath(tpath)} ({dur:.2f}s)')
    else:
        dur = float(spec['duration'])
        music, info = compose(spec)
        print(f'composed: {spec["style"]} · {bpm:g} bpm · {spec["key"]} {spec["scale"]} · {dur:.2f}s · seed {spec["seed"]}')
    music = music * 10 ** (float(spec['music_gain_db']) / 20)

    m = measure(music, bpm, info['grid'], info['bar_starts'], bpb, spec.get('downbeat_offset'),
                info['end_t'] if info['grid'] else None)
    Pm = 60.0 / m['bpm'] if m['bpm'] else P

    sfx_bus = Bus(len(music))
    sfx_verb = Bus(len(music))
    placed = []
    for cue in spec.get('sfx') or []:
        kind = cue['type']
        t = resolve_cue(cue, m, Pm, bpb)
        x, anchor, peak = sfx_sound(kind, rng, parse_len(cue.get('len'), Pm), info['root_midi'])
        g = peak * 10 ** (float(cue.get('gain', 0)) / 20)
        if cue.get('pan'):
            x = x * np.array([1 - max(0, cue['pan']), 1 + min(0, cue['pan'])])
        sfx_bus.add(x, t, g, anchor=anchor)
        if kind in ('impact', 'chime', 'pop', 'click'):
            sfx_verb.add(x, t, g * 0.25, anchor=anchor)
        placed.append(dict(t=round(t, 4), type=kind, at=str(cue.get('at'))))
    sfx = sfx_bus.buf + (convolve(sfx_verb.buf, make_ir(rng, 1.6)) * 0.5 if placed else 0)
    sfx = sfx * 10 ** (float(spec['sfx_gain_db']) / 20)

    mix = music + sfx
    target, tp_max = float(spec['lufs']), float(spec['true_peak'])
    final, gain, lufs, tp = normalize(mix, target, tp_max)

    write_wav(os.path.join(out_dir, 'audio.wav'), final)
    write_wav(os.path.join(out_dir, 'stems', 'music.wav'), music * gain)
    write_wav(os.path.join(out_dir, 'stems', 'sfx.wav'), sfx * gain)

    sections = []
    for s in info['sections']:
        start = at_index(m['downbeats'], s['bar'], Pm * bpb)
        end = min(dur, at_index(m['downbeats'], s['bar'] + s['bars'], Pm * bpb))
        sections.append(dict(name=s['name'], start=round(start, 4), end=round(end, 4), energy=s['energy'], bars=s['bars']))

    out = dict(
        version=1, generator='tools/audio.py', audio='audio.wav', duration=round(dur, 4), sr=SR,
        bpm=m['bpm'], bpm_target=bpm, beats_per_bar=bpb,
        loudness=dict(integrated_lufs=round(lufs, 2), true_peak_dbtp=round(tp, 2), target_lufs=target),
        measure=dict(method=m['method'], **{k: m[k] for k in ('coverage', 'median_error_ms', 'max_error_ms') if k in m}),
        music_end=round(info['end_t'], 4),
        beats=m['beats'], downbeats=m['downbeats'], onsets=m['onsets'],
        sections=sections, sfx=placed, envelope=envelope(final),
        spec={k: spec[k] for k in ('style', 'key', 'scale', 'seed', 'ending', 'track') if spec.get(k) is not None},
    )
    with open(os.path.join(out_dir, 'beats.json'), 'w', encoding='utf-8') as fh:
        json.dump(out, fh, indent=1)

    rel = os.path.relpath(out_dir)
    print(f'measured: {len(m["beats"])} beats · {len(m["downbeats"])} downbeats · {m["bpm"]:.2f} bpm · {m["method"]}'
          + (f' · median err {m["median_error_ms"]} ms' if 'median_error_ms' in m else ''))
    print(f'sfx: {", ".join(f"{p["type"]}@{p["t"]:.3f}s" for p in placed) or "none"}')
    print(f'loudness: {lufs:.2f} LUFS integrated · true peak {tp:.2f} dBTP (target {target:g} / {tp_max:g})')
    print(f'wrote {rel}{os.sep}audio.wav, beats.json, stems{os.sep}')


if __name__ == '__main__':
    main()
