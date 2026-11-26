"""Automatic QC on the render log (03_output/qc/qc_render.json) written by `node render.mjs qc`.

Checks: photo scale <= 1.3x native; text sizes (titles >= 110 px Reem Kufi, small text >= 44 px);
text and settled product boxes inside the safe area (y 250..1670, and x <= 940 for text in the
lower half); every visual event on a measured beat (frame offset). Prints a report, writes qc_checks.json.
"""
import json, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
QC = os.path.join(ROOT, '03_output', 'qc')
d = json.load(open(os.path.join(QC, 'qc_render.json'), encoding='utf-8'))
beats = json.load(open(os.path.join(ROOT, '02_src', 'beats.json')))
B = [b['t'] for b in beats['beats']]; HB = [h['t'] for h in beats['half_beats']]
res = {}

# 1) scale
over = {k: round(v, 3) for k, v in d['scale'].items() if v > 1.3 + 1e-6}
res['scale_max'] = {k: round(v, 3) for k, v in sorted(d['scale'].items(), key=lambda x: -x[1])}
res['scale_fail'] = over

# settled frames: from 6 frames after each beat to 2 frames before the next one
settled = set()
for k in range(len(B) - 1):
    f0, f1 = round(B[k] * 30) + 6, round(B[k + 1] * 30) - 6
    settled.update(range(f0, f1 + 1))

# 2) text sizes and safe zones (text checked on settled frames, where nothing is mid-pop or mid-slice)
size_fail, text_zone, seen = [], [], set()
for fr in d['frames']:
    for t in fr['text']:
        n, (x0, y0, x1, y1), s = t['n'], t['b'], t['s']
        title = n.split(':')[0] in ('hook', 'headline', 'title', 'sub', 'end') and not n.startswith(('end:tag', 'end:branch', 'end:maps', 'end:dot'))
        lim = 110 if title else 44
        if s < lim and n not in seen:
            size_fail.append((n, s, lim)); seen.add(n)
        if fr['f'] in settled:
            bad = []
            if y0 < 250: bad.append(f'top {y0}')
            if y1 > 1670: bad.append(f'bottom {y1}')
            if y1 > 960 and x1 > 940: bad.append(f'right {x1} in lower half')
            if x0 < 0 or x1 > 1080: bad.append('off frame')
            if bad: text_zone.append((fr['f'], n, bad))
res['text_size_fail'] = size_fail
res['text_zone_fail'] = text_zone[:50]
res['text_zone_fail_count'] = len(text_zone)

# 3) settled product boxes in the safe area (vertical); the hook knife is allowed to exit the right edge
prod_zone = []
for fr in d['frames']:
    if fr['f'] not in settled: continue
    for p in fr['prod']:
        x0, y0, x1, y1 = p['b']
        if y0 < 250 or y1 > 1670:
            prod_zone.append((fr['f'], p['n'], [x0, y0, x1, y1]))
agg = {}
for f, n, b in prod_zone:
    a = agg.setdefault(n, {'frames': 0, 'worst': b})
    a['frames'] += 1
    if b[1] < a['worst'][1] or b[3] > a['worst'][3]: a['worst'] = b
res['product_zone_fail'] = agg

# 4) events on beats: impact time = B[k] (or HB for half beats); report frame offset vs the measured beat
ev = []
for e in d['events']:
    k = e['k']
    t = HB[int(k)] if (isinstance(k, float) and k % 1) else B[int(k)]
    grid = (beats['beats'][int(k)]['grid_track_s'] - beats['section_track_start_s']) + (0.25 if (isinstance(k, float) and k % 1) else 0)
    ev.append({'k': k, 't': round(t, 3), 'frame': round(t * 30), 'grid_t': round(grid, 3),
               'off_frames': round((t - grid) * 30, 2), 'label': e['label']})
res['events'] = ev
res['events_off_max_frames'] = max(abs(e['off_frames']) for e in ev)

json.dump(res, open(os.path.join(QC, 'qc_checks.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
print('scale > 1.3:', over or 'none')
print('text size fails:', size_fail or 'none')
print('text zone fails (settled frames):', len(text_zone), text_zone[:12])
print('product zone fails (settled):', {k: v for k, v in agg.items()})
print('events:', len(ev), 'max |offset| vs beat grid (frames):', res['events_off_max_frames'])
