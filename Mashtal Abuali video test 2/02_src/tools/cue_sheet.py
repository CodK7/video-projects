"""Write 03_output/cue-sheet.md: time -> beat -> event, from the render's own event log, beats.json and the SFX placements."""
import json, os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
QC = os.path.join(ROOT, '03_output', 'qc')
bj = json.load(open(os.path.join(ROOT, '02_src', 'beats.json')))
render = json.load(open(os.path.join(QC, 'qc_render.json'), encoding='utf-8'))
sfx = json.load(open(os.path.join(QC, 'sfx_cues.json'), encoding='utf-8'))
vis = {}
for e in render['events']:
    vis.setdefault(e['k'], []).append(e['label'])
sx = {}
for c in sfx:
    sx.setdefault(c['beat'], []).append(f"{c['sfx']} ({c['gain_db']} dB, {'pass-by' if c['align']=='peak' else 'attack'} on the beat)")
start = bj['section_track_start_s']
import sys
OUTNAME = sys.argv[1] if len(sys.argv) > 1 else 'cue-sheet.md'
L = ['# Cue sheet: Mashtal Abuali brand Reel, concept A v3 "ازرع.. اعتنِ.. اقطف"', '',
     f"Music: {bj['music']} — one continuous section, track {start:.3f}–{start+bj['section_length_s']:.3f} s "
     f"(track bars {bj['section_track_bars'][0]}–{bj['section_track_bars'][1]}), no edit. Grid {bj['bpm']} BPM, 1 beat = 0.5 s = 15 frames at 30 fps.",
     'Times are video seconds. Beat times are the measured hits (librosa onset at 1.45 ms, snapped to the grid within ±40 ms). '
     'Pops start 2.5 frames early and peak on the beat; drops and slides land on the beat; slices split on the beat.', '',
     '| time s | frame | beat (bar.beat) | hit strength | picture | SFX |', '|---|---|---|---|---|---|']
keys = sorted(set(list(vis.keys()) + list(sx.keys())), key=float)
for b in bj['beats']:
    k = b['beat']
    rows = [(k, b['t'], b['frame'], f"{k} ({b['bar']}.{b['beat_in_bar']})", b['strength'])]
    h = bj['half_beats'][k] if k < len(bj['half_beats']) else None
    if h and (k + 0.5) in vis:
        rows.append((k + 0.5, h['t'], round(h['t'] * 30), f"{k}+½", h['strength']))
    for kk, t, f, lab, st in rows:
        v = '<br>'.join(vis.get(kk, [])) or ('(hold)' if kk < 52 else '(end card holds, slow push-in, music decays)')
        s = '<br>'.join(sx.get(kk, [])) if kk == int(kk) else ''
        L.append(f"| {t:.3f} | {f} | {lab} | {st:.2f} | {v} | {s} |")
L += ['', 'Ducking: music −3 dB under the slice at beat 16 and −2.5 dB under the badge at beat 46, with 60–120 ms ramps. The v1/v2 "wow" voice is removed.',
      'Sections: ازرع from beat 4 (bar 30), اعتنِ from beat 16 (bar 33, a phrase lift), اقطف from beat 28 (bar 36), "فعلاً" on beat 32 (bar 37, the strongest lift), branches from beat 40, badge on beat 46. Beat 52 is the track’s own final hit (26.0 s); the end card then holds 2.0 s through the decay to 28.0 s.']
open(os.path.join(ROOT, '03_output', OUTNAME), 'w', encoding='utf-8').write('\n'.join(L) + '\n')
print('rows', len(L))
