#!/usr/bin/env python3
"""
tools/audio.py — synthesized score + SFX, loudness normalization, measured beat grid.

Commands
  synth    Synthesize a music bed (+ optional SFX), normalize to -14 LUFS, write WAV + beats.json.
  track    Use a supplied track: optional trim, + optional SFX, normalize, write WAV + beats.json.
  analyze  Measure an existing audio file and write beats.json only (audio untouched).

Examples
  python tools/audio.py synth --duration 30 --bpm 120 --key A --mode minor --style pulse --seed 7 \
      --out films/my-film/audio.wav --sfx films/my-film/sfx.json
  python tools/audio.py track supplied.mp3 --start 12.5 --duration 30 --out films/my-film/audio.wav
  python tools/audio.py analyze films/my-film/audio.wav

beats.json is written next to the WAV unless --beats is given. The beat grid is MEASURED with
librosa on the music bed (before SFX are mixed in, so SFX never shift the grid).

SFX spec (--sfx file.json, or an inline JSON string): a list of events, or {"events": [...]}.
  {"type": "impact", "beat": 8}            on measured beat 8 (0-based; negative counts from the end)
  {"type": "whoosh", "t": 4.0, "dur": 0.8} centred on 4.0 s
  {"type": "riser", "downbeat": 4, "dur": 2} ENDS on downbeat 4 (riser and swell end at their time)
  optional on every event: "gain" (dB, default 0), "pan" (-1..1), "offset" (seconds added)
  types: impact, hit, whoosh, riser, swell, sub, click, tick, pop, glitch
Styles: pulse (four-on-the-floor), minimal (sparse kick + pluck arp), ambient (pads, no drums).
Everything is seeded (--seed): the same arguments always produce the same bytes.
"""
import argparse
import json
import math
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
import pyloudnorm as pyln
import librosa
from scipy import signal
from scipy.ndimage import minimum_filter1d, uniform_filter1d

SR = 48000
NOTE = {'C': 0, 'C#': 1, 'DB': 1, 'D': 2, 'D#': 3, 'EB': 3, 'E': 4, 'F': 5, 'F#': 6, 'GB': 6,
        'G': 7, 'G#': 8, 'AB': 8, 'A': 9, 'A#': 10, 'BB': 10, 'B': 11}
PROG = {  # one chord per bar, semitones above the key root
    'minor': [[0, 3, 7], [8, 12, 15], [3, 7, 10], [10, 14, 17]],   # i  VI  III VII
    'major': [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]],    # I  V   vi  IV
}


# ------------------------------------------------------------------ basics
def mtof(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def t_axis(dur):
    return np.arange(max(1, int(round(dur * SR)))) / SR


def pan_gains(pan):
    a = (pan + 1) * math.pi / 4
    return math.cos(a) * math.sqrt(2), math.sin(a) * math.sqrt(2)


def to_stereo(sig, pan=0.0):
    if sig.ndim == 2:
        return sig
    l, r = pan_gains(pan)
    return np.stack([sig * l, sig * r], axis=1)


def place(buf, sig, start_s, gain=1.0, pan=0.0):
    """Mix a mono/stereo signal into a stereo buffer at start_s seconds."""
    sig = to_stereo(sig, pan) * gain
    i = int(round(start_s * SR))
    if i < 0:
        sig, i = sig[-i:], 0
    j = min(len(buf), i + len(sig))
    if j > i:
        buf[i:j] += sig[: j - i]


def norm(x):
    p = np.max(np.abs(x))
    return x / p if p > 0 else x


def sos(kind, f, order=2):
    if isinstance(f, (list, tuple)):
        wn = [min(v / (SR / 2), 0.99) for v in f]
    else:
        wn = min(f / (SR / 2), 0.99)
    return signal.butter(order, wn, btype=kind, output='sos')


def filt(x, kind, f, order=2):
    return signal.sosfilt(sos(kind, f, order), x, axis=0)


def fade(x, fin=0.004, fout=0.01):
    n = len(x)
    a, b = min(n, int(fin * SR)), min(n, int(fout * SR))
    e = np.ones(n)
    if a:
        e[:a] = np.linspace(0, 1, a)
    if b:
        e[n - b:] *= np.linspace(1, 0, b)
    return x * (e[:, None] if x.ndim == 2 else e)


# ------------------------------------------------------------------ instruments
def kick(rng, punch=1.0):
    t = t_axis(0.5)
    f = 42 + 120 * np.exp(-t / 0.035)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.2)
    click = rng.standard_normal(len(t)) * np.exp(-t / 0.0025) * 0.25
    return np.tanh((body + click) * 1.6 * punch) * 0.9


def clap(rng):
    t = t_axis(0.35)
    n = norm(filt(rng.standard_normal(len(t)), 'bandpass', [900, 5000]))
    e = np.zeros_like(t)
    for o in (0.0, 0.011, 0.022):
        e += (t >= o) * np.exp(-np.clip(t - o, 0, None) / 0.006)
    e += (t >= 0.03) * np.exp(-np.clip(t - 0.03, 0, None) / 0.11) * 0.8
    tone = np.sin(2 * np.pi * 190 * t) * np.exp(-t / 0.05) * 0.3
    return (n * e + tone) * 0.6


def hat(rng, open_=False):
    t = t_axis(0.3 if open_ else 0.07)
    n = norm(filt(rng.standard_normal(len(t)), 'highpass', 7000))
    return n * np.exp(-t / (0.09 if open_ else 0.018)) * 0.35


def saw(freq, dur, nharm=10, cents=0.0, phase=0.0):
    t = t_axis(dur)
    f = freq * 2 ** (cents / 1200)
    s = np.zeros_like(t)
    for k in range(1, nharm + 1):
        if f * k > SR * 0.45:
            break
        s += np.sin(2 * np.pi * f * k * t + phase * k) / k
    return s * 0.55


def bass(freq, dur):
    t = t_axis(dur)
    s = saw(freq, dur, 8) * 0.6 + np.sin(2 * np.pi * freq * t) * 0.7
    s = filt(s, 'lowpass', 900)
    return fade(np.tanh(s * 1.3) * np.exp(-t / max(dur, 0.05)), 0.003, 0.02)


def pad(freqs, dur, rng):
    st = np.zeros((len(t_axis(dur)), 2))
    for f in freqs:
        for cents, p in ((-9, -0.7), (0, 0.0), (8, 0.7)):
            st += to_stereo(saw(f, dur, 7, cents, rng.uniform(0, 6.283)), p)
    st = filt(st, 'lowpass', 2400)
    n = len(st)
    a, r = int(min(0.6, dur * 0.3) * SR), int(min(0.8, dur * 0.35) * SR)
    e = np.ones(n)
    e[:a] = np.linspace(0, 1, a) ** 2
    e[n - r:] *= np.linspace(1, 0, r)
    return norm(st) * e[:, None]


def pluck(freq, dur):
    t = t_axis(dur)
    s = np.zeros_like(t)
    for k in range(1, 9):
        if freq * k > SR * 0.45:
            break
        s += np.sin(2 * np.pi * freq * k * t) / k * np.exp(-t * (3 + k * 4))
    return fade(s * 0.6, 0.002, 0.02)


def reverb(x, rng, secs=1.2, wet=0.3):
    x = to_stereo(x)
    t = t_axis(secs)
    out = np.empty((len(x) + len(t) - 1, 2))
    for c in range(2):
        ir = filt(rng.standard_normal(len(t)) * np.exp(-t / (secs / 5)), 'lowpass', 6000)
        ir /= np.sqrt(np.sum(ir ** 2)) + 1e-9
        out[:, c] = signal.fftconvolve(x[:, c], ir)
    dry = np.zeros_like(out)
    dry[: len(x)] = x
    return dry * (1 - wet) + out * wet


def swept_noise(rng, dur, f0, f1, width_oct=0.6):
    n = len(t_axis(dur))
    x = rng.standard_normal(n)
    f, tt, Z = signal.stft(x, fs=SR, nperseg=1024)
    centers = f0 * (f1 / f0) ** np.clip(tt / dur, 0, 1)
    mask = np.exp(-0.5 * ((np.log2(np.maximum(f, 1))[:, None] - np.log2(centers)[None, :]) / width_oct) ** 2)
    _, y = signal.istft(Z * mask, fs=SR, nperseg=1024)
    y = y[:n]
    if len(y) < n:
        y = np.pad(y, (0, n - len(y)))
    return norm(y)


# ------------------------------------------------------------------ sfx
def sfx_impact(rng, dur=1.6):
    t = t_axis(dur)
    boom = np.sin(2 * np.pi * np.cumsum(32 + 40 * np.exp(-t / 0.08)) / SR) * np.exp(-t / 0.5)
    burst = norm(filt(rng.standard_normal(len(t)), 'lowpass', 2500)) * np.exp(-t / 0.09) * 0.6
    click = rng.standard_normal(len(t)) * np.exp(-t / 0.002) * 0.4
    return norm(reverb(np.tanh((boom + burst + click) * 1.4), rng, 1.6, 0.35)), 0.0


def sfx_hit(rng, dur=0.6):
    t = t_axis(dur)
    k = np.pad(kick(rng, 1.3), (0, max(0, len(t) - len(t_axis(0.5)))))[: len(t)]
    sn = norm(filt(rng.standard_normal(len(t)), 'bandpass', [1500, 9000])) * np.exp(-t / 0.06) * 0.5
    return norm(reverb(k + sn, rng, 0.7, 0.2)), 0.0


def sfx_whoosh(rng, dur=0.8):
    t = t_axis(dur)
    s = swept_noise(rng, dur, 350, 5000, 0.7)
    u = t / dur
    env = np.sin(np.pi * np.clip(u, 0, 1)) ** 2
    theta = (np.clip(u, 0, 1) * 1.4 - 0.7 + 1) * math.pi / 4
    st = np.stack([s * env * np.cos(theta), s * env * np.sin(theta)], axis=1) * math.sqrt(2)
    return st * 0.8, dur / 2          # centred on its time


def sfx_riser(rng, dur=2.0):
    t = t_axis(dur)
    u = t / dur
    n = swept_noise(rng, dur, 300, 7000, 0.5) * u ** 2
    f = 180 * (4 ** u)
    tone = np.sin(2 * np.pi * np.cumsum(f) / SR) * u ** 3 * 0.35
    return fade(to_stereo(n * 0.7 + tone), 0.01, 0.005), dur  # ends on its time


def sfx_swell(rng, dur=1.5):
    t = t_axis(dur)
    n = norm(filt(rng.standard_normal(len(t)), 'highpass', 3500))
    env = np.exp((t - dur) / (dur / 4))
    return fade(reverb(n * env, rng, 0.8, 0.3)[: len(t)], 0.01, 0.003), dur


def sfx_sub(rng, dur=1.2):
    t = t_axis(dur)
    s = np.sin(2 * np.pi * np.cumsum(30 + 55 * np.exp(-t / 0.3)) / SR) * np.exp(-t / 0.6)
    return fade(np.tanh(s * 1.5), 0.002, 0.05), 0.0


def sfx_click(rng, dur=0.03):
    t = t_axis(dur)
    s = np.sin(2 * np.pi * 2600 * t) * np.exp(-t / 0.004) + rng.standard_normal(len(t)) * np.exp(-t / 0.001) * 0.4
    return s * 0.8, 0.0


def sfx_tick(rng, dur=0.03):
    t = t_axis(dur)
    return np.sin(2 * np.pi * 1800 * t) * np.exp(-t / 0.006) * 0.6, 0.0


def sfx_pop(rng, dur=0.09):
    t = t_axis(dur)
    s = np.sin(2 * np.pi * np.cumsum(420 + 700 * (t / dur)) / SR) * np.exp(-t / 0.025)
    return fade(s * 0.7, 0.001, 0.01), 0.0


def sfx_glitch(rng, dur=0.3):
    n = len(t_axis(dur))
    out = np.zeros(n)
    i = 0
    while i < n:
        seg = int(rng.uniform(0.008, 0.03) * SR)
        kind = rng.integers(0, 3)
        tt = np.arange(min(seg, n - i)) / SR
        if kind == 0:
            out[i:i + len(tt)] = np.sign(np.sin(2 * np.pi * rng.uniform(200, 2000) * tt)) * 0.4
        elif kind == 1:
            out[i:i + len(tt)] = rng.standard_normal(len(tt)) * 0.5
        i += seg
    return fade(filt(out, 'highpass', 150), 0.001, 0.01), 0.0


SFX = {'impact': sfx_impact, 'hit': sfx_hit, 'whoosh': sfx_whoosh, 'riser': sfx_riser, 'swell': sfx_swell,
       'sub': sfx_sub, 'click': sfx_click, 'tick': sfx_tick, 'pop': sfx_pop, 'glitch': sfx_glitch}


# ------------------------------------------------------------------ music
def synth_music(duration, bpm, key, mode, style, seed):
    rng = np.random.default_rng(seed)
    n = int(round(duration * SR))
    drums = np.zeros((n, 2))
    music = np.zeros((n, 2))
    b = 60.0 / bpm
    nbeats = int(math.ceil(duration / b)) + 1
    bars_total = nbeats // 4
    intro_bars = 2 if bars_total >= 8 else 0
    k = NOTE[key.upper()]
    pad_root = 48 + k                       # C3..B3
    bass_root = 33 + ((k - 9) % 12)         # A1..G#2
    prog = PROG[mode]
    kick_times = []
    # one fixed hit per instrument (seeded) keeps the groove consistent
    K, C, H, HO = kick(rng), clap(rng), hat(rng), hat(rng, True)

    for i in range(nbeats):
        tb, bar, pos = i * b, i // 4, i % 4
        if tb >= duration:
            break
        chord = prog[bar % len(prog)]
        intro = bar < intro_bars
        if pos == 0:
            place(music, pad([mtof(pad_root + c) for c in chord], 4 * b + 0.3, rng), tb,
                  0.26 if style != 'ambient' else 0.4)
        if style == 'pulse':
            if not intro:
                place(drums, K, tb, 1.0); kick_times.append(tb)
                if pos in (1, 3):
                    place(drums, C, tb, 0.55)
                for half in (0, 1):
                    place(music, bass(mtof(bass_root + chord[0] + (12 if half and rng.random() < 0.35 else 0)), b / 2), tb + half * b / 2, 0.5)
                pattern = rng.permutation([0, 1, 2, 0])
                for q in range(4):
                    note = pad_root + 12 + chord[pattern[q] % 3]
                    place(music, pluck(mtof(note), b / 2), tb + q * b / 4, 0.16, pan=0.35 * (1 if q % 2 else -1))
            place(drums, H, tb + b / 2, 1.0, pan=0.25)
            for q in (1, 3):
                place(drums, H, tb + q * b / 4, 0.25 + 0.2 * rng.random(), pan=-0.25)
            if pos == 3 and not intro:
                place(drums, HO, tb + b / 2, 0.6, pan=0.3)
        elif style == 'minimal':
            if not intro and pos in (0, 2):
                place(drums, K, tb, 0.85); kick_times.append(tb)
            if pos in (1, 3):
                place(drums, H, tb, 0.8, pan=0.2)
            if pos == 0:
                place(music, bass(mtof(bass_root + chord[0]), 4 * b * 0.9), tb, 0.45)
            for half in (0, 1):
                note = pad_root + 12 + chord[int(rng.integers(0, 3))] + (12 if rng.random() < 0.2 else 0)
                place(music, pluck(mtof(note), b), tb + half * b / 2, 0.22, pan=-0.3 if half else 0.3)
        else:  # ambient
            if pos == 0:
                place(music, bass(mtof(bass_root + chord[0]), 4 * b), tb, 0.3)
            if pos % 2 == 0:
                note = pad_root + 24 + chord[int(rng.integers(0, 3))]
                place(music, reverb(pluck(mtof(note), b * 1.5), rng, 1.5, 0.5), tb, 0.18, pan=rng.uniform(-0.5, 0.5))

    # sidechain pump on the music bus
    if kick_times:
        t = np.arange(n) / SR
        duck = np.ones(n)
        for kt in kick_times:
            i0 = int(kt * SR)
            seg = t[i0:i0 + int(0.4 * SR)] - kt
            duck[i0:i0 + len(seg)] = np.minimum(duck[i0:i0 + len(seg)], 1 - 0.55 * np.exp(-seg / 0.12))
        music *= duck[:, None]
    return fade(drums + music, 0.003, 0.04)


# ------------------------------------------------------------------ mastering
def limit(x, ceiling_db=-1.0, look_ms=5.0):
    ceiling = 10 ** (ceiling_db / 20)
    peak = np.max(np.abs(x), axis=1)
    g = np.minimum(1.0, ceiling / np.maximum(peak, 1e-9))
    w = max(1, int(look_ms / 1000 * SR))
    g = minimum_filter1d(g, size=2 * w + 1)
    g = uniform_filter1d(g, size=w | 1)
    return np.clip(x * g[:, None], -ceiling, ceiling)


def normalize(x, target=-14.0, ceiling_db=-1.0):
    meter = pyln.Meter(SR)
    loud = meter.integrated_loudness(x)
    for _ in range(8):
        if not np.isfinite(loud):
            break
        x = limit(x * 10 ** ((target - loud) / 20), ceiling_db)
        loud = meter.integrated_loudness(x)
        if abs(loud - target) < 0.05:
            break
    peak = 20 * math.log10(max(np.max(np.abs(x)), 1e-9))
    return x, float(loud), float(peak)


# ------------------------------------------------------------------ analysis
def analyze(x, bpm_hint=None):
    mono = np.ascontiguousarray(x.mean(axis=1), dtype=np.float32)
    sr = 22050
    y = librosa.resample(mono, orig_sr=SR, target_sr=sr)
    hop = 256                                  # ~11.6 ms resolution
    env = librosa.onset.onset_strength(y=y, sr=sr, hop_length=hop)
    kw = dict(onset_envelope=env, sr=sr, hop_length=hop, units='time', trim=False)
    if bpm_hint:
        kw['start_bpm'] = float(bpm_hint)
    tempo, beats = librosa.beat.beat_track(**kw)
    tempo = float(np.atleast_1d(tempo)[0]) if np.size(tempo) else 0.0
    beats = [round(float(v), 4) for v in np.atleast_1d(beats)]
    onsets = [round(float(v), 4) for v in
              librosa.onset.onset_detect(onset_envelope=env, sr=sr, hop_length=hop, units='time')]
    downbeats = beats[::4]
    method = 'every 4th beat'
    if len(beats) >= 8:
        chroma = librosa.feature.chroma_stft(y=y, sr=sr, hop_length=hop)
        frames = librosa.time_to_frames(np.array(beats), sr=sr, hop_length=hop)
        sync = librosa.util.sync(chroma, frames, aggregate=np.median)
        nov = np.r_[0, np.linalg.norm(np.diff(sync, axis=1), axis=0)][1:len(beats) + 1]
        scores = [float(np.mean(nov[p::4])) if len(nov[p::4]) else 0 for p in range(4)]
        phase = int(np.argmax(scores))
        downbeats = beats[phase::4]
        method = f'chroma change, phase {phase}'
    return {'tempo': round(tempo, 3), 'beats': beats, 'downbeats': downbeats,
            'downbeat_method': method, 'onsets': onsets}


# ------------------------------------------------------------------ sfx placement
def load_sfx(spec):
    if not spec:
        return []
    s = spec.strip()
    data = json.loads(s) if s[:1] in '[{' else json.loads(Path(spec).read_text(encoding='utf-8'))
    return data.get('events', []) if isinstance(data, dict) else data


def mix_sfx(buf, events, grid, seed):
    rng = np.random.default_rng(seed + 991)
    placed = []
    for ev in events:
        typ = ev.get('type')
        if typ not in SFX:
            raise SystemExit(f"unknown sfx type {typ!r}; use one of {sorted(SFX)}")
        if 't' in ev:
            t = float(ev['t'])
        elif 'beat' in ev:
            t = grid['beats'][int(ev['beat'])]
        elif 'downbeat' in ev:
            t = grid['downbeats'][int(ev['downbeat'])]
        else:
            raise SystemExit(f'sfx event needs "t", "beat" or "downbeat": {ev}')
        t += float(ev.get('offset', 0))
        fn = SFX[typ]
        sig, anchor = fn(rng, float(ev['dur'])) if 'dur' in ev else fn(rng)
        gain = 10 ** (float(ev.get('gain', 0)) / 20) * 0.7
        place(buf, sig, t - anchor, gain, float(ev.get('pan', 0)))
        placed.append({**ev, 'time': round(t, 4)})
    return placed


# ------------------------------------------------------------------ io
def write_outputs(x, out, beats_path, grid, meta):
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(out), x.astype(np.float32), SR, subtype='PCM_24')
    bp = Path(beats_path) if beats_path else out.with_name('beats.json')
    doc = {**meta, 'audio': out.name, 'duration': round(len(x) / SR, 4), 'sr': SR, **grid,
           'generated_by': 'python ' + ' '.join(sys.argv)}
    bp.write_text(json.dumps(doc, indent=2), encoding='utf-8')
    print(json.dumps({'wav': str(out), 'beats_json': str(bp), 'duration': doc['duration'],
                      'lufs': doc.get('loudness_lufs'), 'peak_dbfs': doc.get('peak_dbfs'),
                      'tempo': grid['tempo'], 'beats': len(grid['beats']), 'sfx': len(meta.get('sfx', []))}, indent=2))


def cmd_synth(a):
    if a.duration < 0.5:
        raise SystemExit('--duration must be at least 0.5 s (loudness measurement needs 400 ms blocks)')
    bed = synth_music(a.duration, a.bpm, a.key, a.mode, a.style, a.seed)
    bed_n, _, _ = normalize(bed, a.lufs)
    grid = analyze(bed_n, a.bpm)
    mix = bed_n.copy()
    placed = mix_sfx(mix, load_sfx(a.sfx), grid, a.seed)
    mix, loud, peak = normalize(mix, a.lufs)
    meta = {'source': 'synth', 'style': a.style, 'bpm_target': a.bpm, 'key': f'{a.key} {a.mode}', 'seed': a.seed,
            'loudness_lufs': round(loud, 2), 'peak_dbfs': round(peak, 2), 'sfx': placed}
    write_outputs(mix, a.out, a.beats, grid, meta)


def cmd_track(a):
    y, _ = librosa.load(a.input, sr=SR, mono=False, offset=a.start, duration=a.duration)
    x = np.stack([y, y], axis=1) if y.ndim == 1 else y.T[:, :2]
    if x.shape[1] == 1:
        x = np.repeat(x, 2, axis=1)
    x = fade(x.astype(np.float64), 0.005, 0.05)
    bed_n, _, _ = normalize(x, a.lufs)
    grid = analyze(bed_n, a.bpm)
    placed = mix_sfx(bed_n, load_sfx(a.sfx), grid, a.seed)
    mix, loud, peak = normalize(bed_n, a.lufs)
    meta = {'source': f'track:{Path(a.input).name}', 'track_start': a.start,
            'loudness_lufs': round(loud, 2), 'peak_dbfs': round(peak, 2), 'sfx': placed}
    write_outputs(mix, a.out, a.beats, grid, meta)


def cmd_analyze(a):
    y, _ = librosa.load(a.input, sr=SR, mono=False)
    x = np.stack([y, y], axis=1) if y.ndim == 1 else y.T[:, :2]
    loud = pyln.Meter(SR).integrated_loudness(x)
    grid = analyze(x, a.bpm)
    bp = Path(a.beats) if a.beats else Path(a.input).with_name('beats.json')
    doc = {'source': f'analyze:{Path(a.input).name}', 'audio': Path(a.input).name, 'duration': round(len(x) / SR, 4),
           'sr': SR, 'loudness_lufs': round(float(loud), 2), **grid, 'generated_by': 'python ' + ' '.join(sys.argv)}
    bp.write_text(json.dumps(doc, indent=2), encoding='utf-8')
    print(json.dumps({'beats_json': str(bp), 'lufs': doc['loudness_lufs'], 'tempo': grid['tempo'], 'beats': len(grid['beats'])}, indent=2))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest='cmd', required=True)

    s = sub.add_parser('synth', help='synthesize music + SFX')
    s.add_argument('--duration', type=float, required=True)
    s.add_argument('--bpm', type=float, default=120)
    s.add_argument('--key', default='A')
    s.add_argument('--mode', choices=['minor', 'major'], default='minor')
    s.add_argument('--style', choices=['pulse', 'minimal', 'ambient'], default='pulse')
    s.add_argument('--seed', type=int, default=1)
    s.add_argument('--sfx', help='SFX events: JSON file or inline JSON')
    s.add_argument('--lufs', type=float, default=-14.0)
    s.add_argument('--out', required=True)
    s.add_argument('--beats', help='beats.json path (default: next to --out)')
    s.set_defaults(fn=cmd_synth)

    t = sub.add_parser('track', help='normalize a supplied track (+ SFX) and measure it')
    t.add_argument('input')
    t.add_argument('--start', type=float, default=0.0)
    t.add_argument('--duration', type=float, default=None)
    t.add_argument('--bpm', type=float, default=None, help='tempo hint for the beat tracker')
    t.add_argument('--seed', type=int, default=1)
    t.add_argument('--sfx')
    t.add_argument('--lufs', type=float, default=-14.0)
    t.add_argument('--out', required=True)
    t.add_argument('--beats')
    t.set_defaults(fn=cmd_track)

    z = sub.add_parser('analyze', help='write beats.json for an existing file')
    z.add_argument('input')
    z.add_argument('--bpm', type=float, default=None)
    z.add_argument('--beats')
    z.set_defaults(fn=cmd_analyze)

    a = p.parse_args()
    a.fn(a)


if __name__ == '__main__':
    main()
