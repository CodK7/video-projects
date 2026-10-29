"""edit.py: the cut list, written as code so the beats stay readable. Writes films/ratio-v2/edit.json for film.js and
research/process.py.

  py -P films/ratio-v2/research/edit.py

One row per shot: (shot id, first beat, transition into it). A shot runs to the next row's beat; the last footage row
runs to STAMP_END. For every clip it picks the playback speed and in-point: the used part is centred in the clip,
and a clip shorter than its slot plays slower (never below 0.8 for 24-30 fps sources, 0.5 for 60 fps ones).
The same checks as film.js run here first, plus the style rules that can be counted from the list.
"""
import json, os, math

HERE = os.path.dirname(os.path.abspath(__file__))
FILM = os.path.dirname(HERE)
FPS = 60

# Transitions: pre/post = how long the two shots overlap round the cut T (film.js draws them);
# a = how long the outgoing shot must still play after T, b = how long the incoming one must play before T.
SMEAR = 1 / 60
TRANS = {
    'cut':   dict(pre=0, post=0, a=0, b=0),
    'flash': dict(pre=1.5 / FPS, post=0.22, a=0, b=0),
    'black': dict(pre=0.07, post=0, a=0, b=0),
    'whip':  dict(pre=0.13, post=0.13, a=0.13 + SMEAR, b=0.13 + SMEAR),
    'zoom':  dict(pre=0.15, post=0.15, a=SMEAR, b=SMEAR),
    'split': dict(pre=0, post=0.3, a=0.3, b=0),
    'card':  dict(pre=0, post=0.42, a=0.42, b=0),
}

CUTS = [
    # hook: four fast different things, then the room (two cuts inside the first 2 s, moving first shot, no title)
    ('DX4ec0HNi6b-s13', 0, 'cut'),        # milk into iced espresso, push-in
    ('DNlCuXtIxY_-s20', 2, 'cut'),        # friends celebrating
    ('DFrs5oPqztF-s03', 3, 'cut'),        # painting of friends round a table
    ('DQmbLqxDL4l-s23', 4, 'zoom'),       # the lit sign
    ('DUabB7piAXt-s04', 5, 'cut'),        # waiter serves under the paintings
    # coffee
    ('C7JHG5kqsGG-s07', 8, 'whip'),       # cold brew over ice
    ('DYWwUg1oHgs-s04', 10, 'cut'),       # "Coffee,"
    ('Dd8UtZ9uykX-s08', 12, 'cut'),       # "قهوة"
    ('DQUEdU3iKBb-s10', 14, 'zoom'),      # barista at the machine
    ('DUabB7piAXt-s13', 16, 'cut'),       # barista smiling
    ('DS4Mz1biOT9-s05', 18, 'cut'),       # coffee macro
    ('DTKS0BACGd3-s08', 21, 'flash'),     # waffles
    ('DVWIo7eiMz5-s05', 23, 'cut'),       # barista at the counter
    ('DLAqtfNojx3-s15', 25, 'cut'),       # pineapple drink
    # friends
    ('post-Da0d8EXDLnE-02', 28, 'card'),  # friends round a table
    ('C9sSwl6qJKZ-s23', 30, 'cut'),       # "friends,"
    ('DQUEdU3iKBb-s23', 32, 'cut'),       # "أصحاب"
    ('DNlCuXtIxY_-s18', 34, 'whip'),      # crowd cheering
    ('DYzsq38oKWm-s02', 36, 'cut'),       # two friends talking
    ('C9sSwl6qJKZ-s26', 37, 'cut'),       # a hug
    ('C9sSwl6qJKZ-s25', 38, 'zoom'),      # arms up
    ('DQUEdU3iKBb-s21', 40, 'cut'),       # breakfast together
    ('DYzsq38oKWm-s18', 42, 'cut'),       # two friends on the cushions
    ('DYzsq38oKWm-s09', 44, 'flash'),     # two friends share a cake
    ('C9sSwl6qJKZ-s27', 46, 'cut'),       # crowd clapping
    # art (music breakdown 48-56, build 56-68)
    ('DQUEdU3iKBb-s04', 48, 'split'),     # painter at the mural
    ('DL601U_KQkR-s03', 50, 'cut'),       # "Art."
    ('DbGJhqpoWIg-s20', 52, 'cut'),       # "فن"
    ('DVjIz1BCGX4-s07', 54, 'zoom'),      # painted thermos
    ('DbGJhqpoWIg-s13', 56, 'cut'),       # matcha into a painted cup
    ('C_-kikaqs4h-s12', 58, 'cut'),       # the painted kiosk
    ('DYWwUg1oHgs-s08', 60, 'black'),     # guest under the paintings
    ('post-DaieRQcCLhL-07', 62, 'cut'),   # painting between candles
    ('DVjIz1BCGX4-s08', 65, 'cut'),       # blue thermos
    # place
    ('DbGJhqpoWIg-s01', 68, 'whip'),      # storefront
    ('DQd-zDviFOJ-s19', 70, 'cut'),       # library room
    ('DPRH7Z0CMP5-s03', 72, 'cut'),       # arcade, SQU
    ('DQMXAj0jHBk-s13', 74, 'zoom'),      # heritage room, carpets
    ('DWElOtQiJfA-s13', 76, 'cut'),       # guest in the library room
    ('DPRH7Z0CMP5-s06', 78, 'cut'),       # arch at sunset
    ('DPRH7Z0CMP5-s01', 82, 'flash'),     # the last shot, logo stamp over it
]
STAMP = {'from': 82, 'to': 88, 'w': 360}
CARD = {'from': 88}
STAMP_END = 88

# One line at a time, cut in with its shot (their words change on the cut), middle third.
WORDS = [
    {'text': 'Coffee,', 'from': 10, 'to': 12, 'tag': 'coffee'},
    {'text': 'قهوة', 'from': 12, 'to': 14, 'tag': 'coffee', 'cls': 'ui'},
    {'text': 'friends,', 'from': 30, 'to': 32, 'tag': 'friends'},
    {'text': 'أصحاب', 'from': 32, 'to': 34, 'tag': 'friends', 'cls': 'ui'},
    {'text': 'Art.', 'from': 50, 'to': 52, 'tag': 'art'},
    {'text': 'فن', 'from': 52, 'to': 54, 'tag': 'art', 'cls': 'ui'},
]

# Framing and slow moves the source lacks (every locked-off shot gets a slow push: rule 6).
MOVES = {
    'DFrs5oPqztF-s03': {'s': [1.0, 1.08]},
    'C7JHG5kqsGG-s07': {'s': [1.0, 1.06]},
    'DUabB7piAXt-s13': {'s': [1.04, 1.0]},
    'DQUEdU3iKBb-s23': {'s': [1.0, 1.07]},
    'DQUEdU3iKBb-s22': {'s': [1.0, 1.07]},
    'DQUEdU3iKBb-s21': {'s': [1.06, 1.0]},
    'C9sSwl6qJKZ-s25': {'s': [1.0, 1.06]},
    'C9sSwl6qJKZ-s27': {'s': [1.06, 1.0]},
    'C9sSwl6qJKZ-s23': {'s': [1.0, 1.05]},
    'DWElOtQiJfA-s13': {'s': [1.0, 1.07]},
    'post-Da0d8EXDLnE-02': {'s': [1.0, 1.1], 'x': [20, -20]},
    'post-DaieRQcCLhL-07': {'s': [1.12, 1.0]},
}


def main():
    beats = json.load(open(os.path.join(FILM, 'beats.json'), encoding='utf-8'))['beats']
    cut = lambda n: beats[n] - 0.5 / FPS
    cand = {c['id']: c for c in json.load(open(os.path.join(HERE, 'shots', 'candidates.json'), encoding='utf-8'))['all']}
    labels = json.load(open(os.path.join(HERE, 'shots', 'labels.json'), encoding='utf-8'))
    final = os.path.join(FILM, 'media', 'final', 'index.json')
    index = json.load(open(final, encoding='utf-8')) if os.path.exists(final) else {}

    rows = [(s, f, tr) for s, f, tr in CUTS]
    segs = []
    for k, (shot, frm, tr) in enumerate(rows):
        to = rows[k + 1][1] if k + 1 < len(rows) else STAMP_END
        nxt = rows[k + 1][2] if k + 1 < len(rows) else 'cut'
        assert shot in labels and labels[shot].get('keep'), f'{shot} is not in the kept library'
        c = cand[shot]
        seg = {'shot': shot, 'from': frm, 'to': to, 'trans': tr, 'tags': labels[shot]['content']}
        if c['kind'] == 'video':
            if shot in index:
                clip = index[shot]['dur'] - 1 / index[shot]['fps']
            else:                                   # before process.py: the exported clip, 2 frames off each end
                clip = (round(c['dur'] * c['fps']) - 5) / c['fps']
            need = TRANS[tr]['b'] + (cut(to) - cut(frm)) + TRANS[nxt]['a']
            floor = 0.5 if c['fps'] >= 50 else 0.8
            speed = min(1.0, math.floor(clip / need * 100) / 100)
            if speed < floor:
                raise SystemExit(f'{shot}: needs {need:.2f} s, clip has {clip:.2f} s (speed {speed:.2f} < {floor})')
            spare = clip - need * speed
            seg.update(speed=speed, **{'in': round(TRANS[tr]['b'] * speed + spare / 2, 3)})
        if shot in MOVES:
            seg['move'] = MOVES[shot]
        segs.append(seg)

    # the same checks film.js makes, plus the countable style rules
    effects = [s['trans'] for s in segs[1:] if s['trans'] != 'cut']
    for a, b in zip(effects, effects[1:]):
        assert a != b, f'{a} twice in a row'
    run = 0
    for s in segs[1:]:
        run = run + 1 if s['trans'] == 'cut' else 0
        assert run <= 2, f'three hard cuts in a row at beat {s["from"]}'
    for w in WORDS:
        for s in segs:
            if s['from'] < w['to'] and s['to'] > w['from']:
                assert w['tag'] in s['tags'], f'"{w["text"]}" over {s["shot"]}, not tagged {w["tag"]}'
    shots = [cut(s['to']) - cut(s['from']) for s in segs]
    foot = cut(STAMP_END)
    dur = json.load(open(os.path.join(FILM, 'beats.json'), encoding='utf-8'))['duration']
    words_s = sum(cut(w['to']) - cut(w['from']) for w in WORDS)
    n_cuts = len(segs)                                   # cuts between shots + the cut to the end card
    print(f'{len(segs)} shots, footage {foot:.1f} s, film {dur:.1f} s')
    print(f'ASL {sum(shots[:-1]) / (len(shots) - 1):.2f} s (without the stamp shot), longest {max(shots[:-1]):.2f} s, '
          f'cuts per 10 s {n_cuts / dur * 10:.1f} (film) / {(len(segs) - 1) / foot * 10:.1f} (footage)')
    print(f'hard cuts {sum(1 for s in segs[1:] if s["trans"] == "cut") / (len(segs) - 1) * 100:.0f} %, effects {effects}')
    print(f'cuts in the first 2 s: {sum(1 for s in segs[1:] if cut(s["from"]) < 2.0)}')
    print(f'words on screen {words_s:.1f} s = {words_s / dur * 100:.1f} % of the film')
    slow = [(s['shot'], s['speed']) for s in segs if s.get('speed', 1) < 1]
    print('slowed:', slow)
    json.dump({'segments': segs, 'words': WORDS, 'stamp': STAMP, 'card': CARD}, open(os.path.join(FILM, 'edit.json'), 'w', encoding='utf-8'),
              ensure_ascii=False, indent=1)
    print('edit.json written')


if __name__ == '__main__':
    main()
