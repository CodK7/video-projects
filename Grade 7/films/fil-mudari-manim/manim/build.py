# Renders the drawings with Manim and moves each scene's frames to ../drawings/<name>/0001.png….
#   cd films/fil-mudari-manim/manim
#   ..\..\..\.venv-manim\Scripts\python build.py             every scene (3 at a time)
#   ..\..\..\.venv-manim\Scripts\python build.py Raf Nasb    only these
# Each scene writes ../drawings/<name>/timing.json itself while it renders; this checks the frame count against it.
import json
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
FILM = HERE.parent
MANIM = HERE.parents[2] / '.venv-manim' / 'Scripts' / 'manim.exe'
SCENES = {
    'Intro': ('intro', 1080), 'Dialogue': ('dialogue', 1080), 'Definition': ('definition', 1080),
    'Letters': ('letters', 1080), 'Types': ('types', 1080), 'Raf': ('raf', 1080), 'Nasb': ('nasb', 1080),
    'Jazm': ('jazm', 1080), 'Recall': ('recall', 1080),
    # 'SymRaf': ('sym_raf', 360), 'SymNasb': ('sym_nasb', 360), 'SymJazm': ('sym_jazm', 360),  # summary: skipped in this cut
}
LIMIT = 300 * 1024 * 1024


def straight(src, dst):
    """Manim's Cairo frames hold premultiplied colour in a straight-alpha PNG, so anything half transparent
    (a fade, an anti-aliased edge) would show darker in the browser. Divide the colour back out."""
    a = np.asarray(Image.open(src).convert('RGBA')).astype(np.float32)
    al = a[..., 3:4]
    rgb = np.clip(a[..., :3] * 255.0 / np.maximum(al, 1.0), 0, 255) * (al > 0)
    Image.fromarray(np.concatenate([rgb, al], axis=2).round().astype(np.uint8), 'RGBA').save(dst)


def build(cls):
    name, res = SCENES[cls]
    src = HERE / 'media' / 'images' / 'scenes' / cls
    shutil.rmtree(src, ignore_errors=True)
    r = subprocess.run([str(MANIM), 'render', 'scenes.py', cls, '--format', 'png-sequence', '-t', '-r', f'{res},{res}',
                        '--fps', '30', '--media_dir', 'media', '--disable_caching', '-v', 'WARNING'],
                       cwd=HERE, capture_output=True, text=True, encoding='utf-8', errors='replace')
    if r.returncode:
        return f'{cls}: manim failed\n{r.stdout[-3000:]}\n{r.stderr[-3000:]}'
    pngs = sorted(src.glob('*.png'))
    dst = FILM / 'drawings' / name
    frames = json.loads((dst / 'timing.json').read_text(encoding='utf-8'))['frames']
    if len(pngs) != frames:
        return f'{cls}: {len(pngs)} PNGs but timing.json says {frames}'
    for old in dst.glob('*.png'):
        old.unlink()
    for i, p in enumerate(pngs, 1):
        straight(p, dst / f'{i:04d}.png')
        p.unlink()
    shutil.rmtree(src, ignore_errors=True)
    size = sum(f.stat().st_size for f in dst.glob('*.png'))
    return f'{cls}: {frames} frames, {size / 2**20:.1f} MB → drawings/{name}/'


if __name__ == '__main__':
    todo = sys.argv[1:] or list(SCENES)
    with ThreadPoolExecutor(3) as ex:
        for line in ex.map(build, todo):
            print(line, flush=True)
    total = sum(f.stat().st_size for f in (FILM / 'drawings').rglob('*') if f.is_file())
    print(f'drawings/: {total / 2**20:.1f} MB (limit {LIMIT / 2**20:.0f} MB)')
    if total > LIMIT:
        sys.exit('drawings/ is over the limit')
