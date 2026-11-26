"""QC on the rendered media (after `node render.mjs video` and the audio mix/mux).

1. visual impact: per event, the frame of largest picture change in [beat-6, beat+4] (frame diff)
2. SFX timing: each SFX's attack (or pass-by peak for whooshes) measured in the SFX stem vs its beat
3. safe bands: on settled beat frames, rows 0-249 and 1671-1919 must hold only background
   (or soft shadow of the background) - no text, no product pixels
4. palette: on settled beat frames, pixels outside photo/product boxes must be a palette colour,
   an anti-aliased blend of two palette colours, or a palette colour under the soft shadow
5. loudness of the final file (ffmpeg ebur128, true peak)
usage: py tools/qc_media.py <final.mp4>
"""
import json, os, re, subprocess, sys
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
QC = os.path.join(ROOT, '03_output', 'qc')
FINAL = sys.argv[1]
beats = json.load(open(os.path.join(ROOT, '02_src', 'beats.json')))
B = [b['t'] for b in beats['beats']]; HB = [h['t'] for h in beats['half_beats']]
render = json.load(open(os.path.join(QC, 'qc_render.json'), encoding='utf-8'))
out = {}

def frames(path, w, h, fmt='gray'):
    raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', path, '-vf', f'scale={w}:{h}:flags=area', '-f', 'rawvideo', '-pix_fmt', fmt, '-'])
    c = 1 if fmt == 'gray' else 3
    return np.frombuffer(raw, np.uint8).reshape(-1, h, w, c) if c == 3 else np.frombuffer(raw, np.uint8).reshape(-1, h, w)

# 1) visual impact frames
g = frames(FINAL, 135, 240).astype(np.float32)
diff = np.r_[0, np.abs(np.diff(g, axis=0)).mean(axis=(1, 2))]
vis = []
for e in render['events']:
    k = e['k']; half = isinstance(k, float) and k % 1
    T = HB[int(k)] if half else B[int(k)]
    fT = round(T * 30)
    lo, hi = max(0, fT - 6), min(len(diff) - 1, fT + 4)
    if half:
        lo, hi = max(0, fT - 4), min(len(diff) - 1, fT + 2)
    f = lo + int(np.argmax(diff[lo:hi + 1]))
    vis.append({'k': k, 'beat_frame': fT, 'peak_change_frame': f, 'offset': f - fT, 'label': e['label']})
out['visual'] = vis

# 2) SFX timing in the stem
def decode(path):
    raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'])
    return np.frombuffer(raw, np.float32)
solos = np.load(os.path.join(QC, 'sfx_solos.npz'))['a']
sfx = json.load(open(os.path.join(QC, 'sfx_cues.json'), encoding='utf-8'))
sres = []
for c, x in zip(sfx, solos):
    # each SFX measured alone (as placed in the mix), 1 ms envelope
    hop = 48
    env = np.sqrt(np.convolve(x ** 2, np.ones(hop) / hop, 'same'))[::hop]
    edb = 20 * np.log10(env + 1e-9); pk = int(np.argmax(edb)); T = c['t']
    if c['align'] == 'peak':
        sel = edb > edb[pk] - 6; e = (10 ** (edb / 10)) * sel
        tm = float((np.arange(len(edb)) * e).sum() / e.sum()) / 1000
    else:
        tm = int(np.argmax(edb > edb[pk] - 20)) / 1000
    sres.append({'beat': c['beat'], 'sfx': c['sfx'], 'align': c['align'], 'cue_s': round(T, 3), 'measured_s': round(tm, 3),
                 'offset_ms': round((tm - T) * 1000, 1), 'action': c['action']})
out['sfx'] = sres

# 3 + 4) safe bands and palette on settled beat frames (full res, RGB)
PAL = {'dg': (0x1B, 0x2E, 0x1A), 'ol': (0x5E, 0x76, 0x33), 'ac': (0xA6, 0xA0, 0x17), 'cr': (0xF5, 0xF0, 0xE2), 'wh': (255, 255, 255)}
SH = np.array((8, 16, 8), np.float32)
P = np.array(list(PAL.values()), np.float32)
segs = [(P[i], P[j]) for i in range(len(P)) for j in range(i + 1, len(P))] + [(P[i], SH) for i in range(len(P))]
def dist_to_allowed(px):
    best = np.min(np.linalg.norm(px[:, None, :] - P[None], axis=2), axis=1)
    for a, b in segs:
        ab = b - a; u = np.clip(((px - a) @ ab) / (ab @ ab), 0, 1)
        d = np.linalg.norm(px - (a + u[:, None] * ab), axis=1)
        best = np.minimum(best, d)
    return best
rgb = frames(FINAL, 1080, 1920, 'rgb24')
settled = [min(len(rgb) - 1, round(t * 30) + 7) for t in B[:-1]]
band_fail, pal = [], []
byf = {fr['f']: fr for fr in render['frames']}
for f in settled:
    im = rgb[f].astype(np.float32)
    for name, rows in (('top', slice(0, 250)), ('bottom', slice(1671, 1920))):
        px = im[rows].reshape(-1, 3)
        d = dist_to_allowed(px[::7])
        frac = float((d > 28).mean())
        if frac > 0.002: band_fail.append({'frame': f, 'band': name, 'non_palette_frac': round(frac, 4)})
    mask = np.ones((1920, 1080), bool)
    for p in byf.get(f, {}).get('prod', []):
        x0, y0, x1, y1 = [int(round(v)) for v in p['b']]
        mask[max(0, y0 - 4):min(1920, y1 + 4), max(0, x0 - 4):min(1080, x1 + 4)] = False
    for tx in byf.get(f, {}).get('text', []):
        pass   # text is drawn in palette colours, keep it in the check
    px = im[mask][::23]
    if len(px):
        d = dist_to_allowed(px)
        pal.append({'frame': f, 'checked_px': int(len(px)), 'off_palette_frac': round(float((d > 28).mean()), 4)})
out['safe_bands_fail'] = band_fail
out['palette'] = pal

# 5) loudness of the final file
r = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', FINAL, '-map', '0:a', '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True)
s = r.stderr[r.stderr.rfind('Summary:'):]
out['loudness'] = {'I_LUFS': float(re.search(r'I:\s+(-?[\d.]+) LUFS', s).group(1)),
                   'TP_dBTP': float(re.search(r'Peak:\s+(-?[\d.]+) dBFS', s).group(1)),
                   'LRA_LU': float(re.search(r'LRA:\s+(-?[\d.]+) LU', s).group(1))}
json.dump(out, open(os.path.join(QC, 'qc_media.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)

vo = [v['offset'] for v in vis]
print('visual peak-change offsets (frames):', {o: vo.count(o) for o in sorted(set(vo))})
print('  outside +-1:', [(v['k'], v['offset'], v['label'][:40]) for v in vis if abs(v['offset']) > 1 and not v['label'].startswith('motion start')])
print('sfx offsets (ms):', [(x['beat'], x['sfx'], x['offset_ms']) for x in sres])
print('safe band fails:', band_fail)
print('palette worst:', sorted(pal, key=lambda x: -x['off_palette_frac'])[:5])
print('loudness:', out['loudness'])
