"""Measure the beat grid of the chosen music section and write 02_src/beats.json.

The track is fitted to a strict tempo grid (best BPM/phase over the whole file), then every
grid beat and half-beat inside the section is snapped to the strongest percussive onset
within +-40 ms (1.45 ms resolution). Video time 0 = section start.
"""
import json, sys, os, numpy as np, librosa

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MUSIC = os.path.join(os.path.dirname(ROOT), '01_assets', 'audio', 'music',
                     'CairoMusic - Arabian Lounge (120 BPM) - pixabay-353872.mp3')
SEC_START_BAR, N_BARS = 29, 14          # track bars 29..42 (bar 1 starts at the grid phase); v3 = 28 s

y, sr = librosa.load(MUSIC, sr=44100)
yp = librosa.effects.percussive(y)
hop = 64
oenv = librosa.onset.onset_strength(y=yp, sr=sr, hop_length=hop)
fr = hop / sr

# 1) strict grid fit over the whole track
best = (0, 0, 0)
for bpm in np.arange(119.0, 121.0, 0.005):
    per = 60 / bpm
    for ph in np.arange(0, per, 0.002):
        fi = np.round(np.arange(ph, len(y) / sr, per) / fr).astype(int)
        fi = fi[fi < len(oenv)]
        s = oenv[fi].mean()
        if s > best[0]:
            best = (s, bpm, ph)
_, bpm, phase = best
per = 60 / bpm
sec_start = phase + (SEC_START_BAR - 1) * 4 * per
sec_len = N_BARS * 4 * per
mx = np.percentile(oenv, 99.5)

def snap(t):
    i = int(round(t / fr)); w = int(0.040 / fr)
    lo, hi = max(0, i - w), min(len(oenv), i + w + 1)
    j = lo + int(np.argmax(oenv[lo:hi]))
    return j * fr, float(oenv[j] / mx)

beats, halves = [], []
for k in range(int(round(sec_len / per)) + 1):
    tg = sec_start + k * per
    tm, s = snap(tg)
    use = tm if s > 0.25 else tg        # weak beat: keep the grid time
    beats.append({'beat': k, 'bar': k // 4 + 1, 'beat_in_bar': k % 4 + 1,
                  'grid_track_s': round(tg, 4), 'measured_track_s': round(tm, 4),
                  'strength': round(s, 3), 't': round(use - sec_start, 4),
                  'frame': int(round((use - sec_start) * 30))})
    th = tg + per / 2
    tm2, s2 = snap(th)
    halves.append({'after_beat': k, 't': round((tm2 if s2 > 0.25 else th) - sec_start, 4),
                   'strength': round(s2, 3)})

out = {'music': os.path.basename(MUSIC), 'bpm': round(bpm, 3), 'grid_phase_s': round(phase, 4),
       'section_track_start_s': round(sec_start, 4), 'section_length_s': round(sec_len, 4),
       'section_track_bars': [SEC_START_BAR, SEC_START_BAR + N_BARS - 1], 'fps': 30,
       'beats': beats, 'half_beats': halves}
json.dump(out, open(os.path.join(ROOT, 'beats.json'), 'w'), indent=1)
d = np.array([b['measured_track_s'] - b['grid_track_s'] for b in beats if b['strength'] > 0.25])
print(f"bpm={bpm:.3f} phase={phase:.4f} section {sec_start:.3f}-{sec_start+sec_len:.3f}s; "
      f"{len(d)}/{len(beats)} beats with a clear hit, measured-grid median {np.median(d)*1000:+.1f} ms, max |{np.abs(d).max()*1000:.1f}| ms")
for b in beats: print(b['beat'], b['bar'], b['beat_in_bar'], b['t'], b['frame'], b['strength'])
