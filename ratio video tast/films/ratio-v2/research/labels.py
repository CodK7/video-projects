"""labels.py: the hand labels for the shot library, written after looking at every grid (research/shots/grid-*.jpg and the
filtered grids of the >= 1080 candidates). Writes research/shots/labels.json and rejects.json for `shots.py export`.

  py -P films/ratio-v2/research/labels.py

content tags: coffee, barista, food, drink, friends, crowd, people, art, place, sign, carpet.
A word in the film may only sit on a shot whose tags include it (film.js checks this).
stab: 'on' forces vidstab, 'auto' stabilises when jitter > 0.35 (process.py). Unlisted = not kept.
"""
import json, os

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'shots')

K = {
    # ---- coffee and the bar
    'DX4ec0HNi6b-s13': ('coffee drink', 'milk poured into iced espresso, slow push-in'),
    'DX4ec0HNi6b-s12': ('coffee', 'nitro tap pour, pull-out'),
    'DX4ec0HNi6b-s11': ('coffee place sign', 'nitro bar and its neon'),
    'DX4ec0HNi6b-s09': ('coffee barista', 'pour-over at the bar', {'stab': 'on'}),
    'DYWwUg1oHgs-s04': ('coffee', 'espresso runs from the spout into a glass of ice'),
    'Dd8UtZ9uykX-s08': ('coffee', 'coffee poured from a carafe into a cup (collab reel)'),
    'Dd8UtZ9uykX-s16': ('coffee', 'carafe and cups on a tiled table (collab reel)'),
    'C7JHG5kqsGG-s02': ('coffee barista', 'barista at the pour-over, very shallow focus'),
    'C7JHG5kqsGG-s05': ('coffee barista', 'pour-over, gloved hands'),
    'C7JHG5kqsGG-s07': ('coffee drink', 'cold brew poured over ice and lemon'),
    'C7JHG5kqsGG-s17': ('barista', 'barista at a carpet-covered bar'),
    'DQON2RhDSwm-s17': ('coffee barista', 'barista pours the kettle over a V60 (collab reel)'),
    'DQON2RhDSwm-s19': ('coffee', 'coffee poured into two cups (collab reel)'),
    'DQON2RhDSwm-s14': ('coffee', 'a cup set down on a sunlit table (collab reel)'),
    'DUabB7piAXt-s02': ('coffee', 'pour in hard window light'),
    'DUabB7piAXt-s13': ('barista people', 'barista smiling over her work'),
    'DQUEdU3iKBb-s10': ('coffee barista', 'barista at the grinders and the espresso machine (60 fps)'),
    'DS4Mz1biOT9-s05': ('coffee', 'macro of coffee swirling in a cup'),
    'DNlCuXtIxY_-s36': ('coffee', 'espresso poured into martini glasses'),
    'DNlCuXtIxY_-s45': ('coffee', 'pour, push-in'),
    'DVWIo7eiMz5-s05': ('barista people place', 'barista at the counter, push-in'),
    'DdTH-grNFRP-s09': ('barista people', 'waitress sets a drink down'),
    'DLAqtfNojx3-s15': ('drink', 'iced drink garnished with pineapple'),
    'DLAqtfNojx3-s01': ('place sign', '"nitro bar" neon over the taps'),
    # ---- food
    'DTKS0BACGd3-s08': ('food', 'waffles with chocolate and almonds, pull-out'),
    'DUabB7piAXt-s05': ('food people', 'croissant plate served'),
    'DUabB7piAXt-s06': ('food', 'breakfast plate, top-down'),
    'DUabB7piAXt-s07': ('food', 'eggs and salad, top-down'),
    'DUabB7piAXt-s11': ('food', 'plates on a tray, top-down'),
    'DQON2RhDSwm-s20': ('food', 'table of plates (collab reel)'),
    'DQON2RhDSwm-s23': ('food', 'table of plates by the sofa (collab reel)'),
    'DX4ec0HNi6b-s15': ('food', 'creme brulee'),
    'DYWwUg1oHgs-s09': ('food', 'pastry on a plate, top-down'),
    'DS4Mz1biOT9-s07': ('food', 'cookies and cinnamon'),
    'DdN-cmCNS9M-s01': ('food', 'baker dusts a croissant'),
    'DdN-cmCNS9M-s05': ('food', 'baker flours the dough'),
    # ---- friends and crowds
    'DNlCuXtIxY_-s18': ('friends crowd', 'crowd cheering at the barista event, pull-out'),
    'DNlCuXtIxY_-s20': ('friends crowd', 'friends celebrating round the winner'),
    'DNlCuXtIxY_-s37': ('crowd barista', 'competition bar and crowd'),
    'C9sSwl6qJKZ-s17': ('friends crowd', 'group round the brewing table'),
    'C9sSwl6qJKZ-s18': ('crowd', 'crowd watching the brewers'),
    'C9sSwl6qJKZ-s22': ('friends', 'group posing round the champion'),
    'C9sSwl6qJKZ-s23': ('friends', 'a group of friends, one crouching in front'),
    'C9sSwl6qJKZ-s24': ('friends crowd', 'friends at the brewing table'),
    'C9sSwl6qJKZ-s25': ('friends crowd', 'two friends cheer with raised arms'),
    'C9sSwl6qJKZ-s26': ('friends', 'a hug'),
    'C9sSwl6qJKZ-s27': ('friends crowd', 'crowd clapping'),
    'C9sSwl6qJKZ-s28': ('friends crowd', 'brewers and judges'),
    'C9sSwl6qJKZ-s33': ('crowd', 'crowd with phones up'),
    'C9sSwl6qJKZ-s34': ('friends crowd', 'friends and the judges'),
    'DQUEdU3iKBb-s21': ('friends food', 'friends round a table of breakfast plates (60 fps)'),
    'DQUEdU3iKBb-s22': ('friends art', 'two friends on the sofa under the paintings (60 fps)'),
    'DQUEdU3iKBb-s23': ('friends art', 'friends on the sofa under three paintings (60 fps)'),
    'DYzsq38oKWm-s01': ('friends art', 'two friends on the sofa under the paintings'),
    'DYzsq38oKWm-s02': ('friends', 'two friends talking by the window'),
    'DYzsq38oKWm-s09': ('friends food', 'two friends sharing cake'),
    'DYzsq38oKWm-s18': ('friends art', 'two friends on floor cushions with a phone'),
    'DYzsq38oKWm-s11': ('people coffee', 'man smiling over his cup'),
    'DazbPdPNA4k-s06': ('friends crowd', 'men clapping at the opening'),
    'DazbPdPNA4k-s11': ('friends', 'guests at the opening'),
    'DazbPdPNA4k-s16': ('friends', 'friends round a table, push-in'),
    'DazbPdPNA4k-s20': ('friends', 'friends seated together'),
    'DazbPdPNA4k-s24': ('friends', 'two men in conversation'),
    'DazbPdPNA4k-s18': ('people coffee', 'a guest drinks his coffee'),
    # ---- art
    'DQUEdU3iKBb-s04': ('art people', 'painter at work on the mural (60 fps)'),
    'DFrs5oPqztF-s03': ('art', 'painting of friends round a table'),
    'DL601U_KQkR-s03': ('art', 'painting of a woman with a cup', {'stab': 'on'}),
    'DVjIz1BCGX4-s04': ('art coffee', 'coffee into a painted thermos', {'stab': 'on'}),
    'DVjIz1BCGX4-s07': ('art', 'painted thermos, close'),
    'DVjIz1BCGX4-s08': ('art', 'blue painted thermos, pull-out'),
    'DS4Mz1biOT9-s01': ('art', 'painted cups on the table'),
    'DbGJhqpoWIg-s13': ('art coffee drink', 'matcha poured into a painted cup'),
    'DbGJhqpoWIg-s18': ('art drink', 'pink drink poured into a painted cup'),
    'DbGJhqpoWIg-s20': ('art', 'painted mural of an old town'),
    'DQON2RhDSwm-s11': ('art', 'wall of paintings (collab reel)'),
    'DQmbLqxDL4l-s20': ('art place', 'painting beside the piano (collab reel)'),
    'C_-kikaqs4h-s12': ('art drink place', 'iced drink at the painted kiosk'),
    'DX4ec0HNi6b-s01': ('art people place', 'a drink set down under the paintings'),
    'DYWwUg1oHgs-s08': ('art people place', 'a guest on the sofa under the paintings'),
    'Dd8UtZ9uykX-s04': ('art place', 'painting over the tile cabinet (collab reel)'),
    # ---- place
    'DPRH7Z0CMP5-s01': ('place people', 'a student walks past the arches in low sun'),
    'DPRH7Z0CMP5-s02': ('place', 'courtyard path, push-in'),
    'DPRH7Z0CMP5-s03': ('place people', 'arcade with students, push-in'),
    'DPRH7Z0CMP5-s04': ('place', 'palms against the sky'),
    'DPRH7Z0CMP5-s05': ('place people', 'students under the arches'),
    'DPRH7Z0CMP5-s06': ('place people', 'arch at sunset, a group walking'),
    'C_-kikaqs4h-s01': ('place', 'SQU clock tower, pull-out'),
    'C_-kikaqs4h-s02': ('place', 'SQU clock tower, push-in'),
    'DQON2RhDSwm-s12': ('place', 'chandelier room (collab reel)'),
    'DQON2RhDSwm-s13': ('place', 'the long bar (collab reel)'),
    'DUabB7piAXt-s04': ('place people art food', 'waiter serves under the paintings, push-in'),
    'DUabB7piAXt-s12': ('place art', 'sofa room with paintings, pull-out'),
    'DUabB7piAXt-s01': ('place', 'window shadows on the table'),
    'DbGJhqpoWIg-s01': ('place', 'bright storefront, push-in'),
    'DbGJhqpoWIg-s04': ('place sign', 'counter under the lit "ratio" sign'),
    'DbGJhqpoWIg-s07': ('barista', 'barista builds a drink'),
    'DQmbLqxDL4l-s21': ('place', 'piano and the cup wall (collab reel)'),
    'DQmbLqxDL4l-s23': ('place sign', 'the lit "ratio" sign, pull-out (collab reel)'),
    'DQd-zDviFOJ-s19': ('place', 'library room (collab reel)'),
    'De8t1C_I6Cm-s15': ('place sign', 'the lit "ratio" sign on green tiles', {'stab': 'on'}),
    'DVLq5srCLmb-s07': ('place people sign', 'chef in front of the lit storefront'),
    'DWElOtQiJfA-s01': ('place people art', 'guest walks through the painted room'),
    'DWElOtQiJfA-s08': ('people coffee', 'guest drinks at the table'),
    'DWElOtQiJfA-s13': ('place people', 'guest with a cup in the library room'),
    'DVWIo7eiMz5-s08': ('place', 'wall lamp and frames'),
    'DQMXAj0jHBk-s03': ('carpet place', 'hands spread a carpet'),
    'DQMXAj0jHBk-s04': ('carpet people', 'man holds up a carpet'),
    'DQMXAj0jHBk-s11': ('place', 'lamp on a carved table'),
    'DQMXAj0jHBk-s13': ('carpet people place', 'man with a carpet in the heritage room'),
    'DQUEdU3iKBb-s02': ('carpet place', 'hall of carpets (60 fps)'),
    # ---- photos (Instagram posts, the brand's own photography)
    'post-Da0d8EXDLnE-01': ('friends people', 'handshake over the opening cake'),
    'post-Da0d8EXDLnE-02': ('friends', 'friends round a table under the paintings'),
    'post-Da0d8EXDLnE-04': ('friends people', 'guests greeting at the bar'),
    'post-Da0d8EXDLnE-05': ('barista people', 'barista in a cloud of steam'),
    'post-DaieRQcCLhL-01': ('place art', 'sofa room under three paintings'),
    'post-DaieRQcCLhL-07': ('art', 'painting between candles'),
    'post-DaieRQcCLhL-08': ('barista art', 'barista at the painted espresso machine'),
    'post-Dd6wCk3iBDK-02': ('barista art', 'barista with the painted cups'),
    'post-Dd6wCk3iBDK-04': ('people place', 'guests at the bar'),
    'post-DeGlBZgoPzY-01': ('people food place', 'breakfast served in the heritage room'),
    'post-DYguxPoCMwq-02': ('coffee barista', 'gloved barista pouring'),
    'post-DXCAZy1iIJF-01': ('drink art', 'iced drink in a gold frame'),
    'post-DW0hOdOiIvE-01': ('coffee', 'matcha latte art'),
    'post-DdD3Q8aiFOc-01': ('food people', 'baker with a tray of pastries'),
    'post-DfB2Lb9iFWY-01': ('food carpet', 'plates on a carpet, top-down'),
}

labels = {}
for i, v in K.items():
    tags, note = v[0], v[1]
    extra = v[2] if len(v) > 2 else {}
    labels[i] = {'keep': True, 'content': tags.split(), 'note': note, **extra}

cand = json.load(open(os.path.join(OUT, 'candidates.json'), encoding='utf-8'))
by = {c['id']: c for c in cand['all']}
missing = [i for i in labels if i not in by]
assert not missing, missing
best = [by[i] for i in cand['best']]
rest = [c for c in best if c['id'] not in labels]
narrow = [c for c in rest if min(c['width'], c['height']) < 1080]
rest = [c for c in rest if min(c['width'], c['height']) >= 1080]
# the filtered grids skipped text the OCR found (any text on a photo, edit overlays on a video) and short or soft shots
texted = [c for c in rest if c['text'] and (c['kind'] == 'photo' or any(t.get('kind', 'overlay') == 'overlay' for t in c['text']))]
rest = [c for c in rest if c not in texted]
weak = [c for c in rest if c['kind'] == 'video' and not (c['dur'] >= 0.6 and (c['sharp_med'] >= 15 or c['sharp_max'] >= 30))]
looked = [c for c in rest if c not in weak]
rejects = {
    'duplicate of a kept shot (the same footage re-posted)': len(cand['all']) - len(cand['best']),
    'narrower than 1080 (720p reels and stories); every subject is covered at 1080': len(narrow),
    'their edit words or stickers (found by OCR)': len(texted),
    'shorter than 0.6 s or soft (sharpness median < 15)': len(weak),
    'looked at on the grids, not kept: Arabic edit words the OCR missed, shake, influencer reviews, '
    'Google Maps photos by visitors, a weaker take of a kept subject': len(looked),
}
json.dump(labels, open(os.path.join(OUT, 'labels.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
json.dump(rejects, open(os.path.join(OUT, 'rejects.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(len(labels), 'kept;', rejects)
