"""Mix the Fil Mudari soundtrack: dialogue + ducked music bed + whooshes + answer chime.

Usage (from the project root):
    py -3.14 films/fil-mudari-manim/tools/mix.py [--out films/fil-mudari-manim/audio.wav]

Inputs : voice/eleven/voice.wav, voice/eleven/timeline.json, cues.json, music.wav (tools/audio.py synth)
Output : audio.wav, stereo 48 kHz 24-bit, -14 LUFS integrated, true peak <= -1 dBFS.
"""
import argparse
import json
import math
import sys
from pathlib import Path

import numpy as np
import pyloudnorm as pyln
import soundfile as sf

ROOT = Path(__file__).resolve().parents[3]
FILM = ROOT / 'films' / 'fil-mudari-manim'
sys.path.insert(0, str(ROOT / 'tools'))
import audio as A  # noqa: E402  (studio audio tool: SR, filt, place, reverb, limit, normalize, sfx_whoosh)

SR = A.SR
MUSIC_BELOW_SPEECH = 19.0   # dB, normal music level under the speech loudness
DUCK_DB = 7.0               # further reduction while someone speaks
LIFT_DB = 3.0               # lift in the think pause and the title-card gaps
ATTACK, RELEASE = 0.150, 0.400
LOOKAHEAD = 0.10            # duck starts this early so the music is already down on the first syllable
MERGE_GAP = 0.8             # keep the duck held across gaps shorter than this
WHOOSH_BELOW = 14.0         # dB under the speech loudness
CHIME_BELOW = 10.0
FADE_IN, FADE_OUT = 0.5, 1.5
CEILING_DB = -1.5           # sample-peak ceiling; leaves headroom for true peak <= -1 dBFS


def lufs(x):
    return float(pyln.Meter(SR).integrated_loudness(x))


def db(x):
    return 10 ** (x / 20)


def merged(intervals, gap):
    out = []
    for a, b in intervals:
        if out and a - out[-1][1] < gap:
            out[-1][1] = b
        else:
            out.append([a, b])
    return out


def mask(intervals, n, pad_start=0.0):
    m = np.zeros(n)
    for a, b in intervals:
        m[max(0, int((a - pad_start) * SR)):int(b * SR)] = 1.0
    return m


def smooth_gain_db(target_db, n):
    """Asymmetric one-pole follower in dB (fast down, slow up) run at 1 kHz, then interpolated to SR."""
    ctrl = 1000
    steps = np.interp(np.arange(0, n, SR // ctrl), np.arange(n), target_db)
    ka, kr = 1 - math.exp(-1 / (ATTACK * ctrl)), 1 - math.exp(-1 / (RELEASE * ctrl))
    y = np.empty_like(steps)
    cur = steps[0]
    for i, s in enumerate(steps):
        cur += (s - cur) * (ka if s < cur else kr)
        y[i] = cur
    return np.interp(np.arange(n), np.arange(len(steps)) * (SR // ctrl), y)


def whoosh(rng):
    w, _ = A.sfx_whoosh(rng, 0.6)
    return A.filt(w, 'highpass', 700)          # airy: no low body


def chime(rng):
    """D6 then F#6 (major third), sine with a faint bell partial, exponential decay, light reverb."""
    n = int(1.4 * SR)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for f, delay in ((1174.66, 0.0), (1479.98, 0.09)):
        i = int(delay * SR)
        tt = t[: n - i]
        note = (np.sin(2 * np.pi * f * tt) + 0.2 * np.sin(2 * np.pi * f * 2.76 * tt) * np.exp(-tt / 0.08))
        env = np.minimum(1, tt / 0.004) * np.exp(-tt / 0.2)
        out[i:] += note * env
    out /= np.max(np.abs(out))
    return A.reverb(out, rng, 1.0, 0.25)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--out', default=str(FILM / 'audio.wav'))
    out_path = Path(ap.parse_args().out)

    voice, sr = sf.read(FILM / 'voice/eleven/voice.wav', dtype='float64')
    assert sr == SR, f'voice.wav is {sr} Hz, expected {SR}'
    n = len(voice)
    lines = json.loads((FILM / 'voice/eleven/timeline.json').read_text(encoding='utf-8'))
    cues = json.loads((FILM / 'cues.json').read_text(encoding='utf-8'))
    byn = {l['n']: l for l in lines}

    voice_st = A.to_stereo(voice)
    speech_lufs = lufs(voice_st)

    # music bed: trim to the voice length, set the normal level, fades
    music, _ = sf.read(FILM / 'music.wav', dtype='float64')
    music = music[:n]
    music = music * db(speech_lufs - MUSIC_BELOW_SPEECH - lufs(music))
    t = np.arange(n) / SR
    music *= np.clip(t / FADE_IN, 0, 1)[:, None] * np.clip((n / SR - t) / FADE_OUT, 0, 1)[:, None]

    # gain envelope: duck while speaking, lift in the think pause and the title-card gaps
    speech = merged([[l['start'], l['end']] for l in lines], MERGE_GAP)
    lift = [cues['think']] + [[s['t'] - 0.05, s['cardEnd']] for s in cues['slides'] if 'cardEnd' in s]
    target = -DUCK_DB * mask(speech, n, LOOKAHEAD) + LIFT_DB * mask(lift, n)
    gain_db = smooth_gain_db(target, n)
    music_env = music * (10 ** (gain_db / 20))[:, None]

    # SFX
    rng = np.random.default_rng(3)
    sfx = np.zeros((n, 2))
    w = whoosh(rng)
    w = w * db(speech_lufs - WHOOSH_BELOW - lufs(w))
    for s in cues['slides']:
        A.place(sfx, w, max(0.0, s['t'] - 0.2))        # swell centre ~0.1 s after the wipe
    c = chime(rng)
    A.place(sfx, c * db(speech_lufs - CHIME_BELOW - lufs(c)), cues['chime'])

    # stem levels before the final limiter, for the report
    talk = mask([[l['start'], l['end']] for l in lines], n) > 0
    print(f'speech {speech_lufs:.2f} LUFS | music normal {lufs(music):.2f} LUFS (-{speech_lufs - lufs(music):.1f}) | '
          f'while speaking: speech {lufs(voice_st[talk]):.2f}, music {lufs(music_env[talk]):.2f} '
          f'(-{lufs(voice_st[talk]) - lufs(music_env[talk]):.1f})')

    mix = voice_st + music_env + sfx
    mix, loud, peak = A.normalize(mix, -14.0, CEILING_DB)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(out_path), mix.astype(np.float32), SR, subtype='PCM_24')
    print(f'{out_path}  {len(mix) / SR:.3f} s  {loud:.2f} LUFS  sample peak {peak:.2f} dBFS')


if __name__ == '__main__':
    main()
