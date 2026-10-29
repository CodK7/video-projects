#!/usr/bin/env python
"""aggregate.py: research/data/*.json (from analyze.py) -> research/STYLE.md

  py -P films/ratio-v2/research/aggregate.py [--music <music.json>]

Tables by group, then one row per video. Hand-written parts (what I saw on the contact sheets, the style rules)
live in research/style-notes.md and are included as they are, so the tables can be rebuilt without losing them.
Style numbers come from ratio_om's own reels (reel-own); collab reels, stories and post videos are shown for contrast,
Google Maps videos (customer uploads) are listed but never used for style.
"""
import argparse, glob, json, os, re
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
GROUPS = ['reel-own', 'reel-collab', 'story', 'post', 'maps']
LOGO = {'ratio', 'ratiocafe', 'ratiocoffee', 'ريشيو', 'ratioom', 'ratio_om'}


def norm(s):
    return re.sub(r'[\s\W_]+', '', s.lower())


# the square logo stacks "ra" over "tio", so the OCR often reads the halves (or misreads them: retio, tid)
LOGO_PARTS = {'ra', 'rat', 'rati', 'tio', 'tid', 'retio'}


def is_logo(n):
    return n in LOGO or n in LOGO_PARTS or (len(n) <= 8 and 'ratio' in n)


def text_tracks(v):
    """Overlay tracks split into words vs logo; returns (word_tracks, logo_tracks, ambiguous)."""
    words, logo, amb = [], [], []
    for t in v['text']['tracks']:
        if t['kind'] not in ('overlay', 'static?'):
            continue
        lg = is_logo(norm(t['text']))
        if t['kind'] == 'overlay':
            (logo if lg else words).append(t)
        elif not lg:
            amb.append(t)
    return words, logo, amb


def span_tracks(v, spans):
    """Text boxes inside the spans checked by eye: the edit words (some sit on still shots and come out as
    'static?' or 'scene'). Logo halves, OCR noise, small signs (< 45 px) and boxes running past a span are left out."""
    out = []
    for t in v['text']['tracks']:
        if t['kind'] == 'noise' or is_logo(norm(t['text'])) or (t.get('height_px1920') or 0) < 45:
            continue
        mid = (t['t0'] + t['t1']) / 2
        if any(a - 0.25 <= mid <= b + 0.25 and t['t0'] >= a - 0.6 and t['t1'] <= b + 0.6 for a, b in spans):
            out.append(t)
    return out


def logo_end(v):
    """Seconds the logo stays on screen at the end (stamp over the last shot or a logo card), 0 if it does not end on it.
    A logo there for most of the video is a watermark or the account sticker (stories), not a closing stamp."""
    d = v['meta']['duration']
    t0 = [t['t0'] for t in v['text']['tracks'] if t['kind'] != 'noise' and is_logo(norm(t['text'])) and t['t1'] >= d - 0.6]
    return round(d - min(t0), 1) if t0 and min(t0) >= 0.4 * d else 0.0


def union_s(tr):
    rs = sorted((t['t0'], t['t1']) for t in tr)
    tot, cur = 0.0, None
    for a, b in rs:
        if cur is None or a > cur[1]:
            if cur:
                tot += cur[1] - cur[0]
            cur = [a, b]
        else:
            cur[1] = max(cur[1], b)
    return tot + (cur[1] - cur[0] if cur else 0.0)


def word_count(tr):
    seen, n = [], 0
    for t in sorted(tr, key=lambda t: -len(t['text'])):
        k = norm(t['text'])
        if not k or any(k in s for s in seen):
            continue
        seen.append(k)
        n += len(t['text'].split())
    return n


def med(x, nd=2):
    x = [a for a in x if a is not None]
    return round(float(np.median(x)), nd) if x else None


def pct(a, b):
    return f"{100 * a / b:.0f}%" if b else '-'


def q(x, p):
    x = [a for a in x if a is not None]
    return round(float(np.percentile(x, p)), 2) if x else None


def load_extra():
    """likes + date from yt-dlp info.json (reels), audio attribution from the reel pages."""
    likes = {}
    for f in glob.glob(os.path.join(HERE, '../../../assets/ratio/ig-reels/social/Instagram/*/*.info.json')):
        j = json.load(open(f, encoding='utf-8'))
        likes[j['id'] if 'id' in j else os.path.basename(f).split('.')[0]] = {'likes': j.get('like_count'), 'date': j.get('upload_date'), 'uploader': j.get('uploader') or j.get('channel')}
    return likes


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--music', default='')
    a = ap.parse_args()
    vids = [json.load(open(f, encoding='utf-8')) for f in sorted(glob.glob(os.path.join(HERE, 'data', '*.json')))]
    extra = load_extra()
    music = {}
    if a.music and os.path.exists(a.music):
        for m in json.load(open(a.music, encoding='utf-8')):
            music[m['code']] = m
    manual = {}
    mp = os.path.join(HERE, 'text-words.json')
    if os.path.exists(mp):
        manual = json.load(open(mp, encoding='utf-8'))
    for v in vids:
        w, lg, amb = text_tracks(v)
        mv = manual.get(v['id'])
        v['_counted'] = mv is not None
        if mv is not None:
            # words counted and spans checked by eye on research/text/ crops (the recogniser cannot read Arabic,
            # and the 'overlay' class also catches signs, cups, logos on clothes)
            v['_w'] = span_tracks(v, mv['spans'])
            v['_spans'] = mv['spans']
            v['_text_s'] = sum(b - a for a, b in mv['spans'])
            v['_words'] = mv['words']
        else:
            v['_w'], v['_spans'] = w, [(t['t0'], t['t1']) for t in w]
            v['_text_s'] = union_s(w)
            v['_words'] = word_count(w)
        v['_logo'], v['_amb'] = lg, amb
        v['_logo_s'] = union_s(lg)
        v['_logo_end'] = mv['logo_end'] if mv is not None and mv.get('logo_end') is not None else logo_end(v)
        v['_x'] = extra.get(v['id'], {})
        v['_m'] = music.get(v['id'])

    L = []
    L.append('# Ratio: style analysis of their own videos\n')
    L.append('Measured with `research/analyze.py` (ffmpeg scdet cuts, ORB camera motion, RapidOCR text, librosa music) and rebuilt with '
             '`research/aggregate.py`. Contact sheets: `research/sheets/<id>.jpg` (first 2 s strip + the middle frame of every shot).\n')
    L.append('Groups: **reel-own** = reels posted by @ratio_om (the style reference); **reel-collab** = collab reels that show up on their '
             'profile but were cut by someone else (creators, events); **story** = highlight stories; **post** = videos inside photo posts; '
             '**maps** = customer videos on Google Maps (not their style, listed only as footage).\n')
    L.append('Definitions: a *shot* ends at a hard cut (scdet ≥ 10, cuts < 0.2 s apart merged) or a detected dissolve/fade. '
             '*Overlay text* = an OCR box that survives a cut or stays put while the camera moves (edit text, not signs or cups); '
             'the logo wordmark is counted apart. *Text size* = box height in px on a 1920-tall frame. *Beat-sync* = share of cuts within '
             '±80 ms of a tracked beat, against the chance rate for that tempo; only videos whose tempo two methods agree on.\n')

    # ---------- group table
    L.append('## By group\n')
    L.append('Word rows are filled only for a group counted by eye (reel-own, the style reference): for the others the OCR cannot read the '
             'Arabic words and also boxes signs, so their numbers would mislead ("-").\n')

    def counted(fn):
        return lambda g: fn(g) if g and all(v['_counted'] for v in g) else '-'

    def words_with(g):
        n = [v['_words'] for v in g if v['_words']]
        return f"{med(n, 0):.0f} ({min(n)}–{max(n)})" if n else '-'

    def logo_hold(g):
        h = [v['_logo_end'] for v in g if v['_logo_end'] > 0]
        return f"{med(h, 1)} ({q(h, 10)}–{q(h, 90)})" if h else '-'

    rows = [('videos', lambda g: str(len(g))),
            ('total minutes', lambda g: f"{sum(v['meta']['duration'] for v in g) / 60:.1f}"),
            ('duration, median (p25–p75) s', lambda g: f"{med([v['meta']['duration'] for v in g], 1)} ({q([v['meta']['duration'] for v in g], 25)}–{q([v['meta']['duration'] for v in g], 75)})"),
            ('shots per video, median', lambda g: f"{med([v['n_shots'] for v in g], 0):.0f}"),
            ('average shot length per video, median s', lambda g: str(med([v['shot_len']['mean'] for v in g]))),
            ('all shots pooled: median (p10–p90) s', lambda g: f"{med([s['dur'] for v in g for s in v['shots']])} ({q([s['dur'] for v in g for s in v['shots']], 10)}–{q([s['dur'] for v in g for s in v['shots']], 90)})"),
            ('shortest / longest shot, median of videos s', lambda g: f"{med([v['shot_len']['min'] for v in g])} / {med([v['shot_len']['max'] for v in g])}"),
            ('cuts per 10 s', lambda g: f"{10 * sum(v['n_shots'] - 1 for v in g) / max(1e-9, sum(v['meta']['duration'] for v in g)):.1f}"),
            ('time with overlay words', counted(lambda g: pct(sum(v['_text_s'] for v in g), sum(v['meta']['duration'] for v in g)))),
            ('videos with no overlay words', counted(lambda g: pct(sum(1 for v in g if v['_words'] == 0), len(g)))),
            ('words in a video that has words, median (range)', counted(words_with)),
            ('overlay text height px@1920, median (p10–p90)', counted(lambda g: (lambda h: f"{med(h, 0)} ({q(h, 10)}–{q(h, 90)})" if h else '-')([t['height_px1920'] for v in g for t in v['_w']]))),
            ('overlay text position top / middle / bottom', counted(lambda g: (lambda ys: ' / '.join(pct(sum(1 for y in ys if lo <= y < hi), len(ys)) for lo, hi in ((0, .33), (.33, .66), (.66, 1.01))) if ys else '-')([(t['box'][1] + t['box'][3]) / 2 for v in g for t in v['_w']]))),
            ('words only in the last third of the video', counted(lambda g: (lambda wv: f"{sum(1 for v in wv if min(a for a, b in v['_spans']) >= v['meta']['duration'] * 2 / 3)} of {len(wv)}")([v for v in g if v['_words']]))),
            ('ends on the logo (stamp or logo card), videos', lambda g: pct(sum(1 for v in g if v['_logo_end'] > 0), len(g))),
            ('logo held at the end, median (p10–p90) s', logo_hold),
            ]
    cams = ['static', 'drift', 'handheld', 'move', 'push-in', 'pull-out', 'n/a']
    for c in cams:
        rows.append((f'camera: {c} (share of shot time)', lambda g, c=c: pct(sum(s['dur'] for v in g for s in v['shots'] if s['camera']['class'] == c), sum(s['dur'] for v in g for s in v['shots']))))
    kinds = ['cut', 'whip', 'zoom', 'match', 'dissolve', 'fade']
    for k in kinds:
        rows.append((f'transition: {k}', lambda g, k=k: pct(sum(1 for v in g for t in v['transitions'] if t['kind'] == k), sum(len(v['transitions']) for v in g))))
    rows += [('brightness / contrast (0–255), median', lambda g: f"{med([v['colour']['brightness'] for v in g], 0)} / {med([v['colour']['contrast'] for v in g], 0)}"),
             ('saturation % / warmth (R−B), median', lambda g: f"{med([v['colour']['saturation'] for v in g], 0)} / {med([v['colour']['warmth'] for v in g], 0)}"),
             ('music with a clear tempo', lambda g: pct(sum(1 for v in g if v['audio'].get('tempo_agree')), len(g))),
             ('tempo of those, median (range) BPM', lambda g: (lambda b: f"{med(b, 1)} ({min(b):.0f}–{max(b):.0f})" if b else '-')([v['audio']['bpm'] for v in g if v['audio'].get('tempo_agree')])),
             ('percussive share / brightness Hz, median', lambda g: f"{med([v['audio'].get('percussive') for v in g])} / {med([v['audio'].get('centroid_hz') for v in g], 0)}"),
             ('clear-tempo music in a minor key', lambda g: (lambda ks: pct(sum(1 for k in ks if 'minor' in k), len(ks)) if ks else '-')([v['audio']['key'] for v in g if v['audio'].get('tempo_agree') and v['audio'].get('key')])),
             ('audio credited as original (reel page)', lambda g: (lambda ms: pct(sum(1 for m in ms if not m.get('song')), len(ms)) if ms else '-')([v['_m'] for v in g if v['_m']])),
             ('cuts on the beat (±80 ms) vs chance', lambda g: (lambda bs: f"{100 * sum(b['share'] * b['n'] for b in bs) / sum(b['n'] for b in bs):.0f}% vs {100 * sum(b['chance'] * b['n'] for b in bs) / sum(b['n'] for b in bs):.0f}%" if bs else '-')([v['beat_sync'] for v in g if v['beat_sync'] and v['audio'].get('tempo_agree')])),
             ('first 2 s: videos with a cut', lambda g: pct(sum(1 for v in g if v['first2s']['cuts'] > 0), len(g))),
             ('first 2 s: cuts, median (max)', lambda g: f"{med([v['first2s']['cuts'] for v in g], 0):.0f} ({max(v['first2s']['cuts'] for v in g)})"),
             ('first 2 s: overlay words', counted(lambda g: pct(sum(1 for v in g if any(a < 2 for a, b in v['_spans'])), len(g)))),
             ('first shot camera: moving (not static)', lambda g: pct(sum(1 for v in g if v['shots'][0]['camera']['class'] not in ('static', 'n/a')), len(g))),
             ]
    present = [g for g in GROUPS if any(v['group'] == g for v in vids)]
    L.append('| measure | ' + ' | '.join(present) + ' |')
    L.append('|---|' + '---|' * len(present))
    for name, fn in rows:
        L.append(f'| {name} | ' + ' | '.join(fn([v for v in vids if v['group'] == g]) for g in present) + ' |')
    L.append('')

    # ---------- own reels: what the most-liked third does differently
    own = [v for v in vids if v['group'] == 'reel-own' and v['_x'].get('likes') is not None]
    if len(own) >= 9:
        own.sort(key=lambda v: -v['_x']['likes'])
        k = len(own) // 3
        top, bot = own[:k], own[-k:]
        L.append('## Own reels: most-liked third vs least-liked third\n')
        L.append(f"Likes from the reel pages (logged out). Top third: {top[-1]['_x']['likes']}–{top[0]['_x']['likes']} likes; bottom third: {bot[-1]['_x']['likes']}–{bot[0]['_x']['likes']}.\n")
        L.append('| measure | top third | bottom third |')
        L.append('|---|---|---|')
        for name, f in [('duration s, median', lambda g: med([v['meta']['duration'] for v in g], 1)),
                        ('average shot length s, median', lambda g: med([v['shot_len']['mean'] for v in g])),
                        ('cuts per 10 s', lambda g: round(10 * sum(v['n_shots'] - 1 for v in g) / sum(v['meta']['duration'] for v in g), 1)),
                        ('time with overlay words', lambda g: pct(sum(v['_text_s'] for v in g), sum(v['meta']['duration'] for v in g))),
                        ('cut in first 2 s', lambda g: pct(sum(1 for v in g if v['first2s']['cuts'] > 0), len(g))),
                        ('clear-tempo music', lambda g: pct(sum(1 for v in g if v['audio'].get('tempo_agree')), len(g))),
                        ('1080-wide or more', lambda g: pct(sum(1 for v in g if v['meta']['width'] >= 1080), len(g)))]:
            L.append(f'| {name} | {f(top)} | {f(bot)} |')
        L.append('')

    # ---------- hand-written notes
    notes = os.path.join(HERE, 'style-notes.md')
    if os.path.exists(notes):
        L.append(open(notes, encoding='utf-8').read().rstrip() + '\n')

    # ---------- per video
    L.append('## Every video\n')
    L.append('Text = seconds with overlay words (word count, counted by eye); "≈ s (OCR)" = OCR seconds not checked by eye, which include '
             'signs and cups. Logo = seconds the logo is held at the end. Cam = main camera class by shot time. Trans = transitions other '
             'than plain cuts. BPM in brackets = no clear tempo (speech, ambience or rubato). Audio: song or "original" from the reel page.\n')
    for g in present:
        gv = [v for v in vids if v['group'] == g]
        gv.sort(key=lambda v: v['_x'].get('date') or v.get('takenAt') or '', reverse=True)
        L.append(f'### {g} ({len(gv)})\n')
        L.append('| video | size@fps | dur s | shots | ASL s | min–max s | text s (words) | logo s | cam | trans | BPM | beat-sync | first 2 s | likes | audio |')
        L.append('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
        for v in gv:
            m = v['meta']
            camt = {}
            for s in v['shots']:
                camt[s['camera']['class']] = camt.get(s['camera']['class'], 0) + s['dur']
            top = max(camt, key=camt.get)
            tk = {}
            for t in v['transitions']:
                if t['kind'] != 'cut':
                    tk[t['kind']] = tk.get(t['kind'], 0) + 1
            au = v['audio']
            bpm = '-' if au.get('silent') else (f"{au['bpm']}" if au.get('tempo_agree') else f"({au.get('bpm') or au.get('bpm_ac')})")
            bs = v['beat_sync']
            bsx = f"{bs['share']:.0%}/{bs['chance']:.0%}" if bs and au.get('tempo_agree') else '-'
            f2 = v['first2s']
            first = f"{f2['cuts']} cut{'s' if f2['cuts'] != 1 else ''}, {v['shots'][0]['camera']['class']}" + (', text' if any(a < 2 for a, b in v['_spans']) else '')
            txt = f"{v['_text_s']:.1f} ({v['_words']})" if v['_counted'] else (f"≈{v['_text_s']:.1f} (OCR)" if v['_text_s'] else '-')
            mu = v['_m']
            aud = '' if not mu else (f"{mu['song']['title']} – {mu['song']['artist']}" if mu.get('song') else ('original' + (f" ({mu['original']['owner']})" if mu.get('original') and mu['original'].get('owner') else '')))
            name = f"[{v['id']}]({v['source']})"
            L.append(f"| {name} | {m['width']}×{m['height']}@{m['fps']:g} | {m['duration']:.1f} | {v['n_shots']} | {v['shot_len']['mean']} | {v['shot_len']['min']}–{v['shot_len']['max']} | "
                     f"{txt} | {v['_logo_end'] or '-'} | {top} {pct(camt[top], sum(camt.values()))} | {', '.join(f'{k}×{n}' for k, n in tk.items()) or '-'} | {bpm} | {bsx} | {first} | "
                     f"{v['_x'].get('likes', '') if v['_x'].get('likes') is not None else ''} | {aud.replace('|', '/')[:40]} |")
        L.append('')
    # ---------- the style rules close the file
    rules = os.path.join(HERE, 'style-rules.md')
    if os.path.exists(rules):
        L.append(open(rules, encoding='utf-8').read().rstrip() + '\n')
    with open(os.path.join(HERE, 'STYLE.md'), 'w', encoding='utf-8') as f:
        f.write('\n'.join(L))
    print('STYLE.md:', len(vids), 'videos')


if __name__ == '__main__':
    main()
