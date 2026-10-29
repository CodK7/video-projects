#!/usr/bin/env python
"""shots.py: the shot library. Every shot from analyze.py and every photo, measured, de-duplicated, put on grids to label.

  py -P films/ratio-v2/research/shots.py measure -j 6     -> research/shots/candidates.json, thumbs/, grid-*.jpg
  py -P films/ratio-v2/research/shots.py export           -> media/clips/<id>.mp4 for every kept shot + research/SHOTS.md

measure
  video shots   decoded once per video at 6 fps, frames scaled to 1080 wide (so a 720p shot is judged as it would look
                full screen). Per shot (2 frames trimmed off each end): sharpness = Laplacian variance (median and best
                frame), noise = Immerkaer sigma on the native-size middle frame, shake = path jitter from analyze.py,
                brightness, saturation, a 64-bit dHash of 5 frames (duplicates across reels), overlay text from the OCR tracks.
  photos        Instagram posts, highlights, Google Maps: size, sharpness, noise, dHash, OCR text boxes (edit text, stickers
                with words). Duplicates (same photo in a post and a highlight) are grouped.
export
  reads research/shots/labels.json (hand labels: content, keep, crop, notes; written after looking at the grids) and
  cuts each kept shot to its own file: H.264 yuv420p, constant frame rate (the source rate), CRF 10, no other change.
"""
import argparse, glob, json, math, os, subprocess, sys
from concurrent.futures import ProcessPoolExecutor, as_completed
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
FILM = os.path.dirname(HERE)
ROOT = os.path.dirname(os.path.dirname(FILM))
OUT = os.path.join(HERE, 'shots')
FPS = 6
MIN_DUR = 0.6


def run(cmd, binary=False):
    p = subprocess.run(cmd, capture_output=True)
    if p.returncode != 0:
        raise RuntimeError(f"{cmd[0]} failed: {p.stderr.decode('utf-8', 'replace')[-400:]}")
    return p.stdout if binary else p.stdout.decode('utf-8', 'replace')


def dhash(gray):
    import cv2
    s = cv2.resize(gray, (9, 8), interpolation=cv2.INTER_AREA)
    bits = (s[:, 1:] > s[:, :-1]).flatten()
    return int(''.join('1' if b else '0' for b in bits), 2)


def noise_sigma(gray):
    """Immerkaer (1996) fast noise estimate on a grayscale uint8 image, flat areas only (edges would read as noise)."""
    import cv2
    g = gray.astype(np.float32)
    k = np.array([[1, -2, 1], [-2, 4, -2], [1, -2, 1]], np.float32)
    r = np.abs(cv2.filter2D(g, -1, k))[1:-1, 1:-1]
    gx = cv2.Sobel(g, cv2.CV_32F, 1, 0)[1:-1, 1:-1]
    gy = cv2.Sobel(g, cv2.CV_32F, 0, 1)[1:-1, 1:-1]
    mag = np.hypot(gx, gy)
    flat = mag < np.percentile(mag, 50)
    if flat.sum() < 1000:
        flat = np.ones_like(mag, bool)
    return float(math.sqrt(math.pi / 2) * r[flat].mean() / 6)


def frame_stats(rgb):
    import cv2
    g = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    hsv = cv2.cvtColor(rgb[::4, ::4], cv2.COLOR_RGB2HSV)
    return {'sharp': float(cv2.Laplacian(g, cv2.CV_32F).var()), 'bright': float(g.mean()), 'sat': float(hsv[..., 1].mean() / 2.55), 'hash': dhash(g)}


def measure_video(v):
    """v: analyze.py JSON. Streams frames at FPS, 1080 wide; returns one record per candidate shot."""
    import cv2
    from PIL import Image
    m = v['meta']
    W, H = m['width'], m['height']
    sw = 1080 if W <= H else 1920
    sh = int(round(H * sw / W / 2)) * 2
    shots = [s for s in v['shots'] if s['dur'] >= MIN_DUR]
    if not shots:
        return []
    proc = subprocess.Popen(['ffmpeg', '-hide_banner', '-v', 'error', '-i', v['file'], '-vf', f'fps={FPS},scale={sw}:{sh}:flags=lanczos',
                             '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], stdout=subprocess.PIPE)
    size = sw * sh * 3
    per = {s['i']: [] for s in shots}
    thumbs = {}
    k = 0
    while True:
        buf = proc.stdout.read(size)
        if len(buf) < size:
            break
        t = k / FPS                      # the fps filter emits the input frame nearest to k / FPS
        k += 1
        for s in shots:
            a, b = s['t0'] + 0.1, s['t1'] - 0.1
            if a <= t <= b:
                f = np.frombuffer(buf, np.uint8).reshape(sh, sw, 3)
                per[s['i']].append((t, frame_stats(f)))
                mid = (s['t0'] + s['t1']) / 2
                if s['i'] not in thumbs or abs(t - mid) < abs(thumbs[s['i']][0] - mid):
                    thumbs[s['i']] = (t, Image.fromarray(f).resize((180, int(180 * sh / sw)), Image.LANCZOS))
    proc.wait()
    out = []
    os.makedirs(os.path.join(OUT, 'thumbs'), exist_ok=True)
    for s in shots:
        fr = per[s['i']]
        if not fr:
            continue
        sid = f"{v['id']}-s{s['i'] + 1:02d}"
        mid = (s['t0'] + s['t1']) / 2
        # native-size middle frame for the noise estimate
        raw = run(['ffmpeg', '-hide_banner', '-v', 'error', '-ss', f'{mid:.3f}', '-i', v['file'], '-frames:v', '1', '-pix_fmt', 'gray', '-f', 'rawvideo', '-'], binary=True)
        noise = noise_sigma(np.frombuffer(raw[:W * H], np.uint8).reshape(H, W)) if len(raw) >= W * H else None
        idx = np.linspace(0, len(fr) - 1, min(5, len(fr))).round().astype(int)
        text = [t for t in v['text']['tracks'] if t['kind'] in ('overlay', 'static?') and t['t0'] < s['t1'] and t['t1'] > s['t0']]
        thumbs[s['i']][1].save(os.path.join(OUT, 'thumbs', f'{sid}.jpg'), quality=85)
        out.append({
            'id': sid, 'kind': 'video', 'video': v['id'], 'group': v['group'], 'file': v['file'], 'source': v['source'],
            't0': s['t0'], 't1': s['t1'], 'dur': s['dur'], 'width': W, 'height': H, 'fps': m['fps'],
            'camera': s['camera'], 'sharp_med': round(float(np.median([f['sharp'] for _, f in fr])), 1),
            'sharp_max': round(float(max(f['sharp'] for _, f in fr)), 1), 'noise': round(noise, 2) if noise is not None else None,
            'bright': round(float(np.mean([f['bright'] for _, f in fr])), 1), 'sat': round(float(np.mean([f['sat'] for _, f in fr])), 1),
            'hashes': [fr[i][1]['hash'] for i in idx],
            'text': [{'kind': t['kind'], 'box': t['box'], 'text': t['text'], 'h': t['height_px1920']} for t in text],
        })
    return out


def measure_photo(p):
    import cv2
    from PIL import Image
    from rapidocr_onnxruntime import RapidOCR
    im = Image.open(p['file']).convert('RGB')
    W, H = im.size
    sw = 1080 if W <= H else 1920
    sm = np.asarray(im.resize((sw, int(round(H * sw / W))), Image.LANCZOS))
    st = frame_stats(sm)
    noise = noise_sigma(np.asarray(im.convert('L')))
    o = np.asarray(im.resize((960, int(960 * H / W)) if W >= H else (int(960 * W / H), 960), Image.LANCZOS))
    res, _ = RapidOCR()(cv2.cvtColor(o, cv2.COLOR_RGB2BGR))
    text = []
    for b in res or []:
        pts = np.array(b[0], np.float32)
        x0, y0 = pts.min(axis=0); x1, y1 = pts.max(axis=0)
        if (y1 - y0) / o.shape[0] < 0.012:
            continue
        text.append({'box': [round(float(x0 / o.shape[1]), 4), round(float(y0 / o.shape[0]), 4), round(float(x1 / o.shape[1]), 4), round(float(y1 / o.shape[0]), 4)],
                     'text': b[1][:60], 'h': round(float((y1 - y0) / o.shape[0]) * 1920, 1)})
    os.makedirs(os.path.join(OUT, 'thumbs'), exist_ok=True)
    im.resize((180, int(180 * H / W)), Image.LANCZOS).save(os.path.join(OUT, 'thumbs', f"{p['id']}.jpg"), quality=85)
    return [{**p, 'kind': 'photo', 'width': W, 'height': H, 'sharp_med': round(st['sharp'], 1), 'sharp_max': round(st['sharp'], 1),
             'noise': round(noise, 2), 'bright': round(st['bright'], 1), 'sat': round(st['sat'], 1), 'hashes': [st['hash']], 'text': text}]


def photo_list():
    A = os.path.join(ROOT, 'assets', 'ratio')
    out = []
    m = json.load(open(os.path.join(A, 'ig-posts', 'manifest.json'), encoding='utf-8'))
    for a in m['assets']:
        if a['type'] == 'image':
            out.append({'id': 'post-' + os.path.splitext(a['file'])[0], 'file': os.path.join(A, 'ig-posts', a['file']), 'group': 'post', 'source': a['sourceUrl']})
    m = json.load(open(os.path.join(A, 'ig-highlights', 'manifest.json'), encoding='utf-8'))
    for a in m['assets']:
        if a['type'] == 'image':
            out.append({'id': 'hl-' + os.path.splitext(os.path.basename(a['file']))[0], 'file': os.path.join(A, 'ig-highlights', a['file']), 'group': 'story', 'source': a['sourceUrl']})
    m = json.load(open(os.path.join(A, 'maps-gallery', 'manifest.json'), encoding='utf-8'))
    for a in m['assets']:
        if a['type'] == 'image':
            out.append({'id': 'maps-' + os.path.splitext(os.path.basename(a['file']))[0], 'file': os.path.join(A, 'maps-gallery', a['file']), 'group': 'maps', 'source': a['sourceUrl']})
    return out


def ham(a, b):
    return bin(a ^ b).count('1')


def dedupe(cands):
    """Union-find: two items are the same footage when at least two of their frame hashes (one for a photo or a
    one-hash shot) are within 6 bits of a hash of the other. One lone match is too easy between two dark frames."""
    n = len(cands)
    k = max(len(c['hashes']) for c in cands)
    hs = np.zeros((n, k), np.uint64)
    cnt = np.array([len(c['hashes']) for c in cands])
    for i, c in enumerate(cands):
        row = c['hashes'] + [c['hashes'][-1]] * (k - len(c['hashes']))
        hs[i] = np.array(row, dtype=np.uint64)
    par = list(range(n))

    def f(i):
        while par[i] != i:
            par[i] = par[par[i]]; i = par[i]
        return i
    for i in range(n - 1):
        d = np.bitwise_count(hs[i][:, None, None] ^ hs[None, i + 1:, :])      # (k, n-i-1, k)
        hit = (d <= 6).any(axis=2)                                          # per own frame: matches some frame of j
        own = np.minimum(cnt[i], 5)
        matches = hit[:own].sum(axis=0)
        need = np.minimum(2, np.minimum(cnt[i], cnt[i + 1:]))
        for j in np.nonzero(matches >= need)[0]:
            par[f(i)] = f(i + 1 + j)
    groups = {}
    for i, c in enumerate(cands):
        groups.setdefault(f(i), []).append(c)
    return list(groups.values())


def quality(c):
    """Higher is better: sharp, clean, steady, big, long enough; edit text and odd exposure cost."""
    q = math.log10(max(1.0, c['sharp_med'])) * 2.0
    q -= 0.15 * max(0.0, (c['noise'] or 0) - 2.0)
    q += 0.6 if min(c['width'], c['height']) >= 1080 else 0.0
    if c['kind'] == 'video':
        j = c['camera'].get('jitter', 0) or 0
        q -= 1.5 * max(0.0, j - 0.25)
        q += 0.3 * min(c['dur'], 3.0) / 3.0
    q -= 0.8 * sum(1 for t in c['text'] if t.get('kind', 'overlay') == 'overlay' or c['kind'] == 'photo')
    q -= 0.5 if c['bright'] < 35 or c['bright'] > 225 else 0.0
    return round(q, 3)


def grids(cands):
    """Contact grids to label by eye: one tile per duplicate group (best member), id + size + quality under it."""
    from PIL import Image, ImageDraw, ImageFont
    font = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 12)
    small = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 11)
    tiles = sorted(cands, key=lambda c: (c['kind'], c['group'], c['id']))
    per, cols, tw, th = 40, 10, 180, 320
    for g in range(0, len(tiles), per):
        chunk = tiles[g:g + per]
        rows = math.ceil(len(chunk) / cols)
        im = Image.new('RGB', (cols * (tw + 4) + 4, rows * (th + 46) + 4), (22, 22, 22))
        d = ImageDraw.Draw(im)
        for k, c in enumerate(chunk):
            x, y = 4 + (k % cols) * (tw + 4), 4 + (k // cols) * (th + 46)
            t = Image.open(os.path.join(OUT, 'thumbs', f"{c['id']}.jpg"))
            t.thumbnail((tw, th))
            im.paste(t, (x + (tw - t.width) // 2, y + (th - t.height) // 2))
            d.text((x, y + th + 2), c['id'][-22:], font=font, fill=(255, 220, 120) if c['kind'] == 'video' else (150, 220, 255))
            info = f"{c['width']}x{c['height']}" + (f" {c['dur']:.1f}s {c['camera']['class']}" if c['kind'] == 'video' else '') + f" q{c['q']:.1f}"
            d.text((x, y + th + 17), info, font=small, fill=(220, 220, 220))
            if c.get('dups'):
                d.text((x, y + th + 30), f"+{c['dups']} dup", font=small, fill=(200, 140, 255))
            if c['text']:
                d.text((x + 3, y + 3), 'TEXT', font=font, fill=(255, 60, 60))
        im.save(os.path.join(OUT, f'grid-{g // per + 1:02d}.jpg'), quality=86)


def cmd_measure(a):
    vids = [json.load(open(f, encoding='utf-8')) for f in sorted(glob.glob(os.path.join(HERE, 'data', '*.json')))]
    photos = photo_list()
    cands = []
    with ProcessPoolExecutor(a.j) as ex:
        futs = [ex.submit(measure_video, v) for v in vids] + [ex.submit(measure_photo, p) for p in photos]
        for n, f in enumerate(as_completed(futs)):
            try:
                cands += f.result()
            except Exception as e:
                print('FAILED', repr(e)[:300], flush=True)
            if n % 20 == 0:
                print(f'{n + 1}/{len(futs)}', flush=True)
    for c in cands:
        c['q'] = quality(c)
    groups = dedupe(cands)
    best = []
    for g in groups:
        g.sort(key=lambda c: -c['q'])
        b = g[0]
        b['dups'] = len(g) - 1
        b['dup_ids'] = [c['id'] for c in g[1:]]
        best.append(b)
    os.makedirs(OUT, exist_ok=True)
    json.dump({'all': cands, 'best': [b['id'] for b in best]}, open(os.path.join(OUT, 'candidates.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    for f in glob.glob(os.path.join(OUT, 'grid-*.jpg')):
        os.remove(f)
    grids(best)
    print(f'{len(cands)} candidates ({sum(1 for c in cands if c["kind"] == "video")} shots, {sum(1 for c in cands if c["kind"] == "photo")} photos), '
          f'{len(best)} after de-duplication')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['measure', 'export'])
    ap.add_argument('-j', type=int, default=6)
    ap.add_argument('--force', action='store_true')
    a = ap.parse_args()
    if a.cmd == 'measure':
        cmd_measure(a)
    else:
        cmd_export(a)


def grade(c):
    """Sharpness / shake / noise as words, from the measured numbers (thresholds set from the measured spread)."""
    s = c['sharp_med']
    sharp = 'sharp' if s >= 120 else 'good' if s >= 50 else 'soft' if s >= 20 else 'blurry'
    j = (c.get('camera') or {}).get('jitter') or 0
    shake = '-' if c['kind'] == 'photo' else 'steady' if j < 0.15 else 'slight' if j < 0.35 else 'shaky'
    n = c['noise'] or 0
    noise = 'clean' if n < 2.5 else 'light' if n < 4.5 else 'noisy'
    return sharp, shake, noise


def cmd_export(a):
    """Cut every kept shot to media/clips/<id>.mp4 (2 frames trimmed off each end, CFR at the source rate, CRF 10,
    nothing else changed) and write SHOTS.md from candidates.json + labels.json."""
    cand = json.load(open(os.path.join(OUT, 'candidates.json'), encoding='utf-8'))
    byid = {c['id']: c for c in cand['all']}
    labels = json.load(open(os.path.join(OUT, 'labels.json'), encoding='utf-8'))
    clips = os.path.join(FILM, 'media', 'clips')
    os.makedirs(clips, exist_ok=True)
    kept = [i for i, l in labels.items() if l.get('keep')]
    jobs = []
    for i in kept:
        c = byid[i]
        if c['kind'] != 'video':
            continue
        out = os.path.join(clips, f'{i}.mp4')
        if os.path.exists(out) and not a.force:
            continue
        trim = 2 / c['fps']
        num, den = (c['fps'], 1) if float(c['fps']).is_integer() else (round(c['fps'] * 1001), 1001)
        jobs.append(['ffmpeg', '-hide_banner', '-v', 'error', '-y', '-ss', f"{c['t0'] + trim:.3f}", '-to', f"{c['t1'] - trim:.3f}", '-i', c['file'], '-an',
                     '-fps_mode', 'cfr', '-r', f'{int(num)}/{den}', '-c:v', 'libx264', '-preset', 'medium', '-crf', '10', '-pix_fmt', 'yuv420p',
                     '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-g', str(max(1, round(c['fps'] / 2))), '-bf', '0',
                     '-movflags', '+faststart', out])
    with ProcessPoolExecutor(a.j) as ex:
        for f in as_completed([ex.submit(run, j) for j in jobs]):
            f.result()
    print(f'{len(jobs)} clips cut')

    rows_v, rows_p = [], []
    for i in kept:
        c, l = byid[i], labels[i]
        sharp, shake, noise = grade(c)
        txt = l.get('text') or ('edit text: ' + ', '.join(sorted({t.get('kind', 'text') for t in c['text']})) if c['text'] else 'none')
        full = min(c['width'], c['height']) >= 1080 and not l.get('window_only')
        use = 'full screen' if full else 'window only (< 1080 wide)' if min(c['width'], c['height']) < 1080 else 'window only'
        src = f"[{c.get('video', c['id'])}]({c['source']})"
        if c['kind'] == 'video':
            rows_v.append(f"| `clips/{i}.mp4` | {src} {c['t0']:.2f}–{c['t1']:.2f} s | {', '.join(l.get('content', []))} | {c['width']}×{c['height']} @{c['fps']:g}, "
                          f"{c['dur'] - 4 / c['fps']:.2f} s | {sharp} ({c['sharp_med']:.0f}), {shake} ({(c['camera'] or {}).get('jitter', 0):.2f}), {noise} ({c['noise']:.1f}) | "
                          f"{txt} | {use}{'; ' + l['note'] if l.get('note') else ''} |")
        else:
            rel = os.path.relpath(c['file'], ROOT).replace('\\', '/')
            rows_p.append(f"| `{rel}` | [{c['group']}]({c['source']}) | {', '.join(l.get('content', []))} | {c['width']}×{c['height']} | "
                          f"{sharp} ({c['sharp_med']:.0f}), {noise} ({c['noise']:.1f}) | {txt} | {use}{'; ' + l['note'] if l.get('note') else ''} |")
    nv = sum(1 for c in cand['all'] if c['kind'] == 'video')
    npht = sum(1 for c in cand['all'] if c['kind'] == 'photo')
    best = set(cand['best'])
    L = ['# Ratio v2: shot library\n',
         'Built by `research/shots.py` from every video analysed in STYLE.md and every photo collected (Instagram posts, highlights, '
         'Google Maps). Each kept video shot is its own file in `media/clips/` (2 frames trimmed off each end, constant frame rate at the '
         'source rate, H.264 CRF 10, no other change). Phase 4 (`research/process.py`) cleans only the shots the film uses.\n',
         f"Candidates: {nv} video shots ≥ {MIN_DUR} s and {npht} photos → {len(best)} after removing duplicates (the same footage "
         f"re-posted in another reel or story) → **{len(rows_v)} shots and {len(rows_p)} photos kept** (the best only).\n",
         'Quality words come from measurements: sharpness = Laplacian variance on frames scaled to 1080 wide (sharp ≥ 120, good ≥ 50, '
         'soft ≥ 20); shake = camera path jitter, % of the width per 0.1 s (steady < 0.15, slight < 0.35, shaky = stabilise); '
         'noise = Immerkær sigma on the native frame (clean < 2.5, light < 4.5). Nothing narrower than 1080 is shown full screen.\n',
         '## Video shots\n', '| file | source | content | size, length | quality | their edit text / stickers | use |', '|---|---|---|---|---|---|---|']
    L += sorted(rows_v)
    L += ['', '## Photos\n', '| file | source | content | size | quality | text / stickers | use |', '|---|---|---|---|---|---|---|']
    L += sorted(rows_p)
    rej = json.load(open(os.path.join(OUT, 'rejects.json'), encoding='utf-8')) if os.path.exists(os.path.join(OUT, 'rejects.json')) else {}
    if rej:
        L += ['', '## Not kept\n', '| reason | count |', '|---|---|'] + [f'| {k} | {v} |' for k, v in rej.items()]
    open(os.path.join(HERE, 'SHOTS.md'), 'w', encoding='utf-8').write('\n'.join(L) + '\n')
    print('SHOTS.md:', len(rows_v), 'shots,', len(rows_p), 'photos')


if __name__ == '__main__':
    main()
