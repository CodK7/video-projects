"""Lengthen the long ā of «أَنْسى» in «لَمْ أَنْسى الدَّرْسَ» (lines 3 and 17).

In connected speech the ى before «الدّرس» comes out as short as the فتحة of «أَنْسَ» in line 18 (about 80 ms
in every take), and the lesson is about exactly that difference. This repeats a stretch of whole pitch periods from the
steady middle of that vowel until it is FACTOR times longer, with one-period crossfades, so pitch and
formants stay the same. Nothing else in the line changes.

  py -3.14 films/fil-mudari/tools/long_vowel.py films/fil-mudari/voice/eleven/lines/03_salem.mp3 [out.mp3]
"""
import subprocess
import sys
import tempfile
import warnings
from pathlib import Path

warnings.filterwarnings("ignore")
import librosa
import numpy as np
import soundfile as sf

import stt_check as sc

FACTOR = 2.0


def loop_length(y, p, lo, hi, w):
    """Loop length L in [lo, hi) whose start matches the waveform at p best (whole pitch periods)."""
    ref = y[p - w:p]
    best, best_l = -2.0, lo
    for L in range(lo, hi):
        c = y[p - L - w:p - L]
        r = np.dot(ref, c) / (np.linalg.norm(ref) * np.linalg.norm(c) + 1e-12)
        if r > best:
            best, best_l = r, L
    return best_l, best


def lengthen(y, sr, t0, t1, factor=FACTOR):
    i0, i1 = int(t0 * sr), int(t1 * sr)
    n = i1 - i0
    w = int(0.006 * sr)  # crossfade, about one pitch period
    p = i0 + int(0.6 * n)
    # repeat y[p-L:p] after p; L is chosen so the joint falls on the same point of the pitch cycle
    L, r = loop_length(y, p, int(0.3 * n), min(int(0.55 * n), p - i0 - w), w)
    reps = max(1, round((factor - 1) * n / L))
    fade = np.hanning(2 * w)[:w]
    seg = y[p - L - w:p]  # the loop plus one crossfade in front
    out = y[:p].copy()
    for _ in range(reps):
        out[-w:] = out[-w:] * fade[::-1] + seg[:w] * fade
        out = np.concatenate([out, seg[w:]])
    return np.concatenate([out, y[p:]]), (L, round(r, 3)), reps * L


def main(src, out):
    words = sc.transcribe(src, "")
    hits = [w for w in words if sc.norm_word(w["word"]) in ("انسي", "انس")]
    if not hits:
        sys.exit(f"{src}: «أنسى» not found by Whisper")
    y16, _ = librosa.load(src, sr=sc.SR, mono=True)
    span = sc.vowel_span(y16, hits[-1])
    if not span:
        sys.exit(f"{src}: vowel after س not found")
    y, sr = librosa.load(src, sr=None, mono=True)
    y2, (L, r), added = lengthen(y, sr, *span)
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / "v.wav"
        sf.write(wav, y2, sr, subtype="PCM_24")
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(wav), "-c:a", "libmp3lame", "-b:a", "256k", str(out)],
                       check=True)
    print(f"{out}: vowel {span[0]:.3f}-{span[1]:.3f}s ({span[1] - span[0]:.3f}s), loop {L / sr:.3f}s "
          f"(match {r}), +{added / sr:.3f}s")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else sys.argv[1])
