"""Crop the owner's photos into 02_src/media/ and write media.json (native crop sizes).

Two kinds of item:
  photo : a plain rectangular crop of a real photo (prices, title pills, phone strips,
          handles and logo overlays are left outside the rectangle).
  cut   : a product shot on white. The rectangle (optionally limited by a polygon that keeps
          card text out) is segmented: the product is the set of non-white connected
          components touching the seed points, holes filled. Everything else (white card
          background and its faint repeating watermark) becomes transparent. Product pixels
          are copied unchanged; only the background is removed.

Originals in 01_assets are never written. Image I/O goes through ffmpeg (no Pillow needed).
"""
import json, os, subprocess, sys
import numpy as np
from scipy import ndimage as ndi

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.dirname(HERE)
RAW = os.path.join(os.path.dirname(SRC), '01_assets', 'raw_images')
OUT = os.path.join(SRC, 'media')
os.makedirs(OUT, exist_ok=True)


def find(prefix):
    if prefix.startswith('logo-'):
        return os.path.join(os.path.dirname(RAW), 'brand', 'logo', prefix + '.png')
    for f in os.listdir(RAW):
        if f.startswith(prefix):
            return os.path.join(RAW, f)
    raise FileNotFoundError(prefix)


def probe(path):
    o = subprocess.check_output(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries',
                                 'stream=width,height', '-of', 'csv=p=0', path]).decode().strip()
    w, h = map(int, o.split(','))
    return w, h


def read_rgb(path, fmt='rgb24'):
    w, h = probe(path)
    raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', path, '-f', 'rawvideo', '-pix_fmt', fmt, '-'])
    return np.frombuffer(raw, np.uint8).reshape(h, w, 4 if fmt == 'rgba' else 3).copy()


def write_png(arr, path):
    h, w, c = arr.shape
    fmt = 'rgba' if c == 4 else 'rgb24'
    p = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', fmt, '-s', f'{w}x{h}',
                        '-i', '-', '-frames:v', '1', path], input=np.ascontiguousarray(arr).tobytes())
    assert p.returncode == 0, path


def poly_mask(h, w, poly, ox, oy):
    yy, xx = np.mgrid[0:h, 0:w]
    xx = xx + ox + 0.5; yy = yy + oy + 0.5
    inside = np.zeros((h, w), bool)
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]; x2, y2 = poly[(i + 1) % n]
        cond = ((y1 > yy) != (y2 > yy))
        xint = (x2 - x1) * (yy - y1) / ((y2 - y1) if y2 != y1 else 1e-9) + x1
        inside ^= cond & (xx < xint)
    return inside


# key: (file prefix, kind, rect [x0,y0,x1,y1], extra)
ITEMS = {
    # hook
    'knife_graft440': ('213bfcb0', 'cut', [80, 300, 1195, 1098], dict(
        poly=[(80, 380), (196, 300), (300, 300), (520, 470), (535, 535), (1195, 900), (1195, 1098),
              (1060, 1098), (420, 660), (80, 455)],
        seeds=[(800, 800), (300, 420), (450, 540)], thr=232)),
    'lemon_seedling': ('f14ab4a5', 'cut', [270, 130, 660, 895], dict(
        poly=[(270, 130), (660, 130), (660, 445), (568, 445), (568, 895), (270, 895)],
        seeds=[(430, 810), (430, 420), (440, 200), (600, 200), (350, 380), (360, 500)], thr=225, comp_all=True)),
    'guava_fruit': ('6d326abc', 'photo', [80, 185, 575, 985], {}),
    # knives
    'knife_colombia': ('66310626', 'cut', [150, 340, 870, 742], dict(seeds=[(720, 420), (400, 620), (600, 520)], thr=232)),
    'knife_graft_tw': ('fb3750b5', 'cut', [120, 290, 895, 606], dict(seeds=[(600, 540), (250, 575), (800, 380), (860, 505)], thr=232)),
    'knife_saqar': ('410b319c', 'photo', [165, 200, 775, 695], {}),
    # irrigation, pots, bags, seedlings (act 2)
    'timer_orange': ('fd926f5d', 'cut', [128, 202, 382, 634], dict(seeds=[(250, 400), (240, 240), (250, 600)], thr=232)),
    'timer_mint': ('b7bad2fe', 'cut', [98, 226, 412, 662], dict(
        poly=[(98, 325), (124, 325), (124, 226), (252, 226), (252, 325), (412, 325), (412, 662), (98, 662)],
        seeds=[(250, 450), (185, 280), (210, 630)], thr=232)),
    'timer_black': ('bd3d849a', 'cut', [92, 206, 342, 684], dict(
        poly=[(100, 206), (190, 206), (190, 292), (342, 292), (342, 684), (92, 684), (92, 292), (100, 292)],
        seeds=[(210, 450), (145, 240), (150, 660)], thr=232)),
    'strawberry_pot': ('d5b9476f', 'cut', [330, 315, 975, 940], dict(seeds=[(650, 600), (650, 880), (450, 430)], thr=235)),
    'fruit_bags': ('deeff348', 'photo', [790, 1000, 1250, 1445], {}),
    'balang': ('7f5680f4', 'cut', [0, 415, 782, 1450], dict(seeds=[(300, 800), (300, 1380), (150, 700), (480, 800)], thr=235, comp_all=True)),
    'moringa': ('bf027193', 'cut', [360, 250, 680, 785], dict(seeds=[(530, 740), (530, 500)], thr=232, comp_all=True)),
    'watermelon_seed': ('02f33a68', 'photo', [15, 400, 468, 940], {}),
    # burst
    'tiller_wm450': ('54ce0441', 'photo', [112, 188, 432, 376], {}),
    'tillers_shop': ('0f36bee3', 'photo', [0, 392, 360, 625], {}),
    'soil_bag': ('2696310f', 'photo', [198, 222, 360, 556], {}),
    'scatto': ('41804d03', 'photo', [148, 272, 425, 520], {}),
    'corn_seed': ('46e70c5e', 'photo', [846, 618, 1058, 864], {}),
    'bean_seed': ('150010df', 'photo', [0, 0, 480, 445], {}),
    # flowers
    'bougainvillea': ('e56a6088', 'photo', [0, 128, 360, 512], {}),
    'rose': ('f9bfc72d', 'photo', [48, 105, 322, 555], {}),
    'adenium': ('5cb426d4', 'photo', [0, 0, 360, 640], {}),
    # act 3
    'lambaj_fruit': ('7288fd46', 'photo', [70, 180, 572, 1000], {}),
    'picking_pole': ('cd678d26', 'photo', [38, 120, 328, 562], {}),
    'guava_worker': ('44668778', 'photo', [45, 115, 325, 550], {}),
    'lemon_rows': ('92ac6720', 'photo', [80, 160, 570, 995], {}),
    'zam_rows': ('b68ea021', 'photo', [40, 118, 335, 556], {}),
    # badge: the approved vector rebuild, leaf-heart mark only (wordmark is set in Reem Kufi on the end card)
    'logo_mark': ('logo-rebuild-1200', 'logo', [436, 322, 735, 616], {}),
    # branches
    'storefront': ('a523e73a', 'photo', [0, 105, 345, 565], {}),
}


def cut(img, rect, poly=None, seeds=(), thr=232, comp_all=False):
    x0, y0, x1, y1 = rect
    a = img[y0:y1, x0:x1].astype(np.float32)
    h, w, _ = a.shape
    lum = a @ np.array([0.299, 0.587, 0.114], np.float32)
    mx, mn = a.max(2), a.min(2)
    sat = (mx - mn) / np.maximum(mx, 1)
    fg = (lum < thr) | (sat > 0.16)
    allow = poly_mask(h, w, poly, x0, y0) if poly else np.ones((h, w), bool)
    fg &= allow
    fg = ndi.binary_closing(fg, iterations=2) & allow
    lab, n = ndi.label(fg)
    keep = np.zeros(n + 1, bool)
    for sx, sy in seeds:
        keep[lab[sy - y0, sx - x0]] = True
    keep[0] = False
    if comp_all:  # plants: keep every sizeable component inside the allowed region (leaves are separate blobs)
        sizes = ndi.sum(np.ones_like(lab), lab, index=np.arange(n + 1))
        # the card's faint background watermark is pale and colourless: drop such components
        msat = ndi.mean(sat, lab, index=np.arange(n + 1))
        mlum = ndi.mean(lum, lab, index=np.arange(n + 1))
        pale = (msat < 0.13) & (mlum > 165)
        keep |= (sizes > 60) & ~pale
        keep[0] = False
    m = keep[lab]
    m = ndi.binary_fill_holes(m)
    m = ndi.binary_dilation(m, iterations=2) & allow
    alpha = ndi.gaussian_filter(m.astype(np.float32), 0.8)
    alpha = np.clip((alpha - 0.15) / 0.7, 0, 1)
    rgba = np.dstack([img[y0:y1, x0:x1], (alpha * 255).astype(np.uint8)])
    return rgba, m


def main(only=None):
    manifest = {}
    proof = []
    for key, (pre, kind, rect, extra) in ITEMS.items():
        if only and key not in only:
            continue
        path = find(pre)
        img = read_rgb(path)
        x0, y0, x1, y1 = rect
        x1 = min(x1, img.shape[1]); y1 = min(y1, img.shape[0])
        rect = [x0, y0, x1, y1]
        if kind == 'logo':
            out = read_rgb(path, 'rgba')[y0:y1, x0:x1]
            write_png(out, os.path.join(OUT, key + '.png'))
            fn = key + '.png'
        elif kind == 'photo':
            out = img[y0:y1, x0:x1]
            fn = key + '.png'
            write_png(out, os.path.join(OUT, fn))
        else:
            out, m = cut(img, rect, **extra)
            fn = key + '.png'
            write_png(out, os.path.join(OUT, fn))
        manifest[key] = dict(file='media/' + fn, src=os.path.basename(path), kind=kind, rect=rect,
                             w=x1 - x0, h=y1 - y0)
        print(f'{key:16s} {kind:5s} {x1-x0}x{y1-y0}  <- {os.path.basename(path)}')
    mpath = os.path.join(SRC, 'media.json')
    old = json.load(open(mpath)) if (only and os.path.exists(mpath)) else {}
    old.update(manifest)
    json.dump(old, open(mpath, 'w'), indent=1, ensure_ascii=False)


if __name__ == '__main__':
    main(sys.argv[1:] or None)
