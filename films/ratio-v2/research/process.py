#!/usr/bin/env python
"""process.py: phase 4, clean up the shots and photos the film uses. Content is never changed: no generation, no retouching.

  py -P films/ratio-v2/research/process.py <plan.json> [--only id,id] [--compare]

plan.json (written while building the film): [{"id": "<shot id>", "src": "media/clips/<id>.mp4", "in": 0.0, "out": 1.8,
  "w": 1080, "h": 1920, "stab": "auto|on|off", "denoise": "auto|off", "crop": [x, y, w, h] (source px, optional)}, ...]
  and photos: {"id": "...", "src": "<image>", "photo": true, "w": <display px wide at 2x>, "h": ...}

Video, per shot, in this order:
  1 stabilise   vidstab two passes (detect shakiness 6 / accuracy 15, transform smoothing 18, optzoom 1 = the
                smallest zoom that keeps the frame full) when the shot's measured jitter is > 0.35 % of the width per
                0.1 s (handheld); off for tripod and smooth moves, where it only adds wobble.
  2 denoise     hqdn3d scaled to the measured noise (sigma 2.5 -> nothing, 6 -> 2:1.5:4:3); off for clean shots.
  3 colour      one film look: each shot moves 60 % of the way from its own Lab mean/spread to the target
                (the median of all used shots, warmed slightly); written as a 33^3 .cube LUT and applied by lut3d.
  4 size        Lanczos to the display size (never above 2x the source; anything narrower than 1080 never goes full screen)
  5 encode      H.264 High, yuv420p BT.709, constant frame rate = the source rate (no interpolation unless the
                --minterp test passes at 300 %), keyframe every 0.5 s, no B-frames (fast exact seeks), CRF 10.
Photos: the same colour step, then Lanczos to the display size (<= 2x), saved as JPEG q 95.
--compare writes research/compare/<id>-<step>.png: the same frame before / after each step, cropped and zoomed 300 %.
"""
import argparse, json, math, os, subprocess, tempfile
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
FILM = os.path.dirname(HERE)
ROOT = os.path.dirname(os.path.dirname(FILM))
OUTV = os.path.join(FILM, 'media', 'final')


def run(cmd, binary=False, cwd=None):
    p = subprocess.run(cmd, capture_output=True, cwd=cwd)
    if p.returncode != 0:
        raise RuntimeError(f"{cmd[0]} failed: {p.stderr.decode('utf-8', 'replace')[-600:]}")
    return p.stdout if binary else p.stdout.decode('utf-8', 'replace')


def srgb_to_lab(rgb):
    import cv2
    return cv2.cvtColor(rgb.astype(np.float32) / 255.0, cv2.COLOR_RGB2Lab)


def lab_stats(frames):
    lab = np.concatenate([srgb_to_lab(f).reshape(-1, 3) for f in frames])
    return lab.mean(axis=0), lab.std(axis=0)


def write_cube(path, src_mean, src_std, dst_mean, dst_std, amount=(0.25, 0.5, 0.5), amount_std=(0.25, 0.3, 0.3), n=33):
    """Partial Reinhard transfer in Lab as a 3D LUT. L moves least, so a dark low-key shot stays dark and a bright
    one stays bright; a and b (the colour cast) move half way to the film's common look."""
    import cv2
    am, asd = np.array(amount, np.float32), np.array(amount_std, np.float32)
    g = np.linspace(0, 1, n, dtype=np.float32)
    b, gg, r = np.meshgrid(g, g, g, indexing='ij')          # .cube order: red changes fastest
    rgb = np.stack([r, gg, b], axis=-1).reshape(-1, 1, 3)
    lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2Lab).reshape(-1, 3)
    scale = np.clip(1 + asd * (dst_std / np.maximum(src_std, 1e-3) - 1), 0.85, 1.18)   # never stretch contrast or colour much
    out = (lab - src_mean) * scale + src_mean + am * (dst_mean - src_mean)
    out[:, 0] = np.clip(out[:, 0], 0, 100)
    # midtone lift (+5 L* at L* 50, none at black or white): their reels sit at luma ~115, the shots median ~98
    out[:, 0] += 0.002 * out[:, 0] * (100 - out[:, 0])
    rgb2 = cv2.cvtColor(out.reshape(-1, 1, 3).astype(np.float32), cv2.COLOR_Lab2RGB).reshape(-1, 3)
    rgb2 = np.clip(rgb2, 0, 1)
    with open(path, 'w') as f:
        f.write(f'LUT_3D_SIZE {n}\n')
        for row in rgb2:
            f.write(f'{row[0]:.6f} {row[1]:.6f} {row[2]:.6f}\n')


def sample_frames(src, t0, t1, n=6, w=270):
    out = []
    for k in range(n):
        t = t0 + (t1 - t0) * (k + 0.5) / n
        raw = run(['ffmpeg', '-hide_banner', '-v', 'error', '-ss', f'{t:.3f}', '-i', src, '-frames:v', '1', '-vf', f'scale={w}:-2', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], binary=True)
        h = len(raw) // (w * 3)
        out.append(np.frombuffer(raw[:w * h * 3], np.uint8).reshape(h, w, 3))
    return out


def probe(src):
    j = json.loads(run(['ffprobe', '-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', src]))
    v = next(s for s in j['streams'] if s['codec_type'] == 'video')
    num, den = map(int, v['r_frame_rate'].split('/'))
    return {'w': v['width'], 'h': v['height'], 'fps': num / den, 'fps_str': v['r_frame_rate'], 'dur': float(j['format']['duration'])}


def noise_filter(sigma):
    if sigma is None or sigma < 2.5:
        return None
    k = min(1.0, (sigma - 2.5) / 3.5)
    return f'hqdn3d={2 * k:.2f}:{1.5 * k:.2f}:{4 * k:.2f}:{3 * k:.2f}'


def process_video(item, target, a):
    src = os.path.join(FILM, item['src']) if not os.path.isabs(item['src']) else item['src']
    info = probe(src)
    t0, t1 = item.get('in', 0.0), item.get('out', info['dur'])
    os.makedirs(OUTV, exist_ok=True)
    out = os.path.join(OUTV, f"{item['id']}.mp4")
    pre = []
    if item.get('crop'):
        x, y, w, h = item['crop']
        pre.append(f'crop={w}:{h}:{x}:{y}')
    steps = {}
    with tempfile.TemporaryDirectory() as td:
        stab = item.get('stab', 'auto')
        if stab == 'on' or (stab == 'auto' and item.get('jitter', 0) > 0.35):
            # vidstab does not parse an escaped drive letter ("C\:/..."), so both passes run inside the temp folder
            # and name the transforms file relatively
            trf = 't.trf'
            run(['ffmpeg', '-hide_banner', '-v', 'error', '-ss', f'{t0:.3f}', '-to', f'{t1:.3f}', '-i', src, '-vf',
                 ','.join(pre + [f'vidstabdetect=shakiness=6:accuracy=15:result={trf}']), '-f', 'null', '-'], cwd=td)
            pre.append(f'vidstabtransform=input={trf}:smoothing=18:optzoom=1:interpol=bicubic')
            steps['stab'] = True
        dn = noise_filter(item.get('noise')) if item.get('denoise', 'auto') != 'off' else None
        if dn:
            pre.append(dn)
            steps['denoise'] = dn
        frames = sample_frames(src, t0, t1)
        sm, ss = lab_stats(frames)
        cube = os.path.join(td, 'look.cube')
        write_cube(cube, sm, ss, np.array(target['mean']), np.array(target['std']))
        pre.append('lut3d=file=look.cube:interp=tetrahedral')          # relative: ffmpeg runs inside td
        steps['look'] = [round(float(x), 2) for x in (np.array(target['mean']) - sm)]
        W, H = item.get('w', 1080), item.get('h', 1920)
        pre.append(f'scale={W}:{H}:flags=lanczos+accurate_rnd+full_chroma_int:force_original_aspect_ratio=increase,crop={W}:{H}')
        pre.append('setsar=1')
        gop = max(1, round(info['fps'] / 2))
        run(['ffmpeg', '-hide_banner', '-v', 'error', '-y', '-ss', f'{t0:.3f}', '-to', f'{t1:.3f}', '-i', src, '-an', '-vf', ','.join(pre),
             '-fps_mode', 'cfr', '-r', info['fps_str'], '-c:v', 'libx264', '-preset', 'slow', '-crf', '10', '-profile:v', 'high',
             '-pix_fmt', 'yuv420p', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
             '-g', str(gop), '-bf', '0', '-movflags', '+faststart', out], cwd=td)
    return out, steps


def nb_frames(path):
    j = json.loads(run(['ffprobe', '-v', 'error', '-count_packets', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_packets,width,height,r_frame_rate',
                        '-print_format', 'json', path]))
    st = j['streams'][0]
    num, den = map(int, st['r_frame_rate'].split('/'))
    return int(st['nb_read_packets']), st['width'], st['height'], num / den


def process_photo(item, target):
    from PIL import Image
    im = Image.open(item['src']).convert('RGB')
    if item.get('crop'):
        x, y, w, h = item['crop']
        im = im.crop((x, y, x + w, y + h))
    arr = np.asarray(im)
    sm, ss = lab_stats([arr[::4, ::4]])
    with tempfile.TemporaryDirectory() as td:
        cube = os.path.join(td, 'look.cube')
        write_cube(cube, sm, ss, np.array(target['mean']), np.array(target['std']))
        tmp = os.path.join(td, 'in.png')
        im.save(tmp)
        out = os.path.join(OUTV, f"{item['id']}.jpg")
        W, H = item['w'], item['h']
        run(['ffmpeg', '-hide_banner', '-v', 'error', '-y', '-i', tmp, '-vf',
             f"lut3d=file=look.cube:interp=tetrahedral,scale={W}:{H}:flags=lanczos+accurate_rnd+full_chroma_int:force_original_aspect_ratio=increase,crop={W}:{H}",
             '-q:v', '1', '-qmin', '1', out], cwd=td)
    return out, {'look': [round(float(x), 2) for x in (np.array(target['mean']) - sm)]}


def plan_items(edit, cand, labels):
    """One item per shot the edit uses, with the measurements process_video needs."""
    items = []
    for seg in edit['segments']:
        sid = seg['shot']
        c, l = cand[sid], labels.get(sid, {})
        crop = l.get('crop')
        src = c['file'] if c['kind'] == 'photo' else os.path.join(FILM, 'media', 'clips', f'{sid}.mp4')
        sw, sh = (crop[2], crop[3]) if crop else (c['width'], c['height'])
        # full screen only from a source that covers 1080 x 1920 without upscaling more than the crop needs:
        # >= 1080 wide (portrait) after the crop; anything narrower keeps its own size and is shown in a window.
        # A photo may take a modest Lanczos upscale (a 1440 x 1800 post needs 1.07 to fill 9:16); video never.
        cover = max(1080 / sw, 1920 / sh)
        if sw >= 1080 and cover <= (1.12 if c['kind'] == 'photo' else 1.0) + 1e-6:
            w, h, full = 1080, 1920, True
            if c['kind'] == 'photo' and max(2160 / sw, 3840 / sh) <= 1.0:
                w, h = 2160, 3840                           # the delivery renders at 2x: keep a big photo's detail
        else:
            k = min(1.0, 1080 / sw)
            w, h, full = int(sw * k) // 2 * 2, int(sh * k) // 2 * 2, False
        items.append({'id': sid, 'src': src, 'photo': c['kind'] == 'photo', 'w': w, 'h': h, 'window': not full,
                      'crop': crop, 'stab': l.get('stab', 'auto'), 'denoise': l.get('denoise', 'auto'),
                      'jitter': (c.get('camera') or {}).get('jitter', 0) or 0, 'noise': c.get('noise')})
    return items


def target_look(items):
    """The film's common look: median Lab mean and spread of the shots it uses, a touch warmer (b* + 1.5)."""
    from PIL import Image
    means, stds = [], []
    for it in items:
        if it['photo']:
            fr = [np.asarray(Image.open(it['src']).convert('RGB').resize((270, 480)))]
        else:
            fr = sample_frames(it['src'], 0.05, probe(it['src'])['dur'] - 0.05, n=4)
        m, sd = lab_stats(fr)
        means.append(m); stds.append(sd)
    mean, std = np.median(means, axis=0), np.median(stds, axis=0)
    mean[2] += 1.5
    return {'mean': mean.tolist(), 'std': std.tolist()}


def one(item, target):
    if item['photo']:
        return item, process_photo(item, target)
    return item, process_video(item, target, None)


def compare(items):
    """Before/after of each kind of clean-up: the same frame, the most detailed 180 px square, zoomed 300 % with
    nearest neighbour (the pixels the film gets). research/compare/<step>-<id>.png"""
    from PIL import Image, ImageDraw, ImageFont
    import cv2
    font = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 22)
    cdir = os.path.join(HERE, 'compare')
    os.makedirs(cdir, exist_ok=True)
    picks = {'stabilise': [i for i in items if not i['photo'] and (i['stab'] == 'on' or (i['stab'] == 'auto' and i['jitter'] > 0.35))],
             'denoise': [i for i in items if not i['photo'] and i['denoise'] != 'off' and noise_filter(i['noise'])],
             'colour': [i for i in items if not i['photo']],
             'photo': [i for i in items if i['photo']],
             'window': [i for i in items if i['window'] and not i['photo']]}
    done = {}
    for step, its in picks.items():
        for it in its[:2]:
            after = os.path.join(OUTV, f"{it['id']}.{'jpg' if it['photo'] else 'mp4'}")
            if it['photo']:
                b = np.asarray(Image.open(after).convert('RGB'))
                a = np.asarray(Image.open(it['src']).convert('RGB').resize((b.shape[1], b.shape[0]), Image.LANCZOS))
            else:
                dur = probe(after)['dur']

                def grab(src):
                    raw = run(['ffmpeg', '-hide_banner', '-v', 'error', '-ss', f'{dur / 2:.3f}', '-i', src, '-frames:v', '1', '-vf',
                               f"scale={it['w']}:{it['h']}:flags=lanczos:force_original_aspect_ratio=increase,crop={it['w']}:{it['h']}",
                               '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], binary=True)
                    return np.frombuffer(raw, np.uint8).reshape(it['h'], it['w'], 3)
                a, b = grab(it['src']), grab(after)
            h, w = b.shape[:2]
            lap = np.abs(cv2.Laplacian(cv2.cvtColor(b, cv2.COLOR_RGB2GRAY), cv2.CV_32F))
            cs = 180
            best, by, bx = -1.0, 0, 0
            for y in range(0, h - cs, cs // 2):          # the most detailed square: where artefacts would show first
                for x in range(0, w - cs, cs // 2):
                    v = float(lap[y:y + cs, x:x + cs].mean())
                    if v > best:
                        best, by, bx = v, y, x
            ca = Image.fromarray(np.ascontiguousarray(a[by:by + cs, bx:bx + cs])).resize((cs * 3, cs * 3), Image.NEAREST)
            cb = Image.fromarray(np.ascontiguousarray(b[by:by + cs, bx:bx + cs])).resize((cs * 3, cs * 3), Image.NEAREST)
            im = Image.new('RGB', (cs * 6 + 30, cs * 3 + 46), (20, 20, 20))
            im.paste(ca, (10, 40)); im.paste(cb, (cs * 3 + 20, 40))
            d = ImageDraw.Draw(im)
            d.text((10, 8), f'{step}: {it["id"]}  before', font=font, fill=(255, 220, 120))
            d.text((cs * 3 + 20, 8), 'after  (300 %)', font=font, fill=(255, 220, 120))
            im.save(os.path.join(cdir, f'{step}-{it["id"]}.png'))
            done.setdefault(step, []).append(it['id'])
    json.dump(done, open(os.path.join(cdir, 'index.json'), 'w'), indent=1)
    print('compare:', done)


def main():
    from concurrent.futures import ProcessPoolExecutor, as_completed
    ap = argparse.ArgumentParser()
    ap.add_argument('edit', nargs='?', default=os.path.join(FILM, 'edit.json'))
    ap.add_argument('--only', default='')
    ap.add_argument('--compare', action='store_true')
    ap.add_argument('-j', type=int, default=4)
    a = ap.parse_args()
    edit = json.load(open(a.edit, encoding='utf-8'))
    cand = {c['id']: c for c in json.load(open(os.path.join(HERE, 'shots', 'candidates.json'), encoding='utf-8'))['all']}
    labels = json.load(open(os.path.join(HERE, 'shots', 'labels.json'), encoding='utf-8'))
    items = plan_items(edit, cand, labels)
    os.makedirs(OUTV, exist_ok=True)
    target = target_look(items)
    json.dump(target, open(os.path.join(OUTV, 'look.json'), 'w'), indent=1)
    only = set(a.only.split(',')) if a.only else None
    idx_path = os.path.join(OUTV, 'index.json')
    index = json.load(open(idx_path, encoding='utf-8')) if os.path.exists(idx_path) else {}
    todo = [it for it in items if only is None or it['id'] in only]
    with ProcessPoolExecutor(a.j) as ex:
        for f in as_completed([ex.submit(one, it, target) for it in todo]):
            it, (out, steps) = f.result()
            rel = os.path.relpath(out, FILM).replace('\\', '/')
            if it['photo']:
                index[it['id']] = {'file': rel, 'photo': True, 'w': it['w'], 'h': it['h'], 'window': it['window'], 'steps': steps}
            else:
                n, w, h, fps = nb_frames(out)
                index[it['id']] = {'file': rel, 'fps': fps, 'frames': n, 'dur': n / fps, 'w': w, 'h': h, 'window': it['window'], 'steps': steps}
            print(it['id'], steps, flush=True)
    used = {it['id'] for it in items}
    index = {k: v for k, v in index.items() if k in used}
    json.dump(index, open(idx_path, 'w'), indent=1)
    if a.compare:
        compare(items)
    print(len(index), 'clips in media/final/index.json')


if __name__ == '__main__':
    main()
