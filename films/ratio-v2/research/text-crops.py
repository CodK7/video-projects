#!/usr/bin/env python
"""text-crops.py: every overlay / still text box from analyze.py, cropped from the source frame, one montage per group.

  py -P films/ratio-v2/research/text-crops.py [--groups reel-own,reel-collab,story,post]

The OCR recogniser cannot read Arabic, so words are counted by eye on these crops and written to
research/text-words.json ({"<video id>": {"words": n, "lines": ["..."], "note": "..."}}), which aggregate.py prefers
over the OCR word count. Output: research/text/<group>-NN.jpg
"""
import argparse, glob, json, math, os, subprocess, tempfile
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))


def grab(file, t, w, h):
    with tempfile.TemporaryDirectory() as td:
        p = os.path.join(td, 'f.png')
        subprocess.run(['ffmpeg', '-hide_banner', '-v', 'error', '-ss', f'{t:.3f}', '-i', file, '-frames:v', '1', p], capture_output=True)
        return Image.open(p).convert('RGB') if os.path.exists(p) else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--groups', default='reel-own,reel-collab,story,post')
    a = ap.parse_args()
    groups = a.groups.split(',')
    font = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 15)
    os.makedirs(os.path.join(HERE, 'text'), exist_ok=True)
    for f in glob.glob(os.path.join(HERE, 'text', '*.jpg')):
        os.remove(f)
    for g in groups:
        items = []
        for f in sorted(glob.glob(os.path.join(HERE, 'data', '*.json'))):
            v = json.load(open(f, encoding='utf-8'))
            if v['group'] != g:
                continue
            for tr in v['text']['tracks']:
                if tr['kind'] not in ('overlay', 'static?'):
                    continue
                mid = (tr['t0'] + tr['t1']) / 2
                im = grab(v['file'], min(mid, v['meta']['duration'] - 0.05), v['meta']['width'], v['meta']['height'])
                if im is None:
                    continue
                W, H = im.size
                x0, y0, x1, y1 = tr['box']
                mx, my = 0.04 * W, 0.02 * H
                c = im.crop((max(0, int(x0 * W - mx)), max(0, int(y0 * H - my)), min(W, int(x1 * W + mx)), min(H, int(y1 * H + my))))
                c.thumbnail((700, 160))
                items.append((f"{v['id']}  {tr['t0']:.1f}-{tr['t1']:.1f}s  h{tr['height_px1920']:.0f}  y{(y0 + y1) / 2:.2f}  {tr['kind']}", c))
        if not items:
            continue
        per = 24
        for k in range(0, len(items), per):
            chunk = items[k:k + per]
            cols = 2
            rows = math.ceil(len(chunk) / cols)
            cw, ch = 720, 190
            im = Image.new('RGB', (cols * cw, rows * ch), (30, 30, 30))
            d = ImageDraw.Draw(im)
            for i, (label, c) in enumerate(chunk):
                x, y = (i % cols) * cw, (i // cols) * ch
                d.text((x + 8, y + 4), label, font=font, fill=(255, 220, 120) if 'overlay' in label else (255, 170, 60))
                im.paste(c, (x + 8, y + 24))
            im.save(os.path.join(HERE, 'text', f'{g}-{k // per + 1:02d}.jpg'), quality=88)
        print(g, len(items), 'boxes')


if __name__ == '__main__':
    main()
