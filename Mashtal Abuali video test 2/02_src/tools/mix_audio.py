"""Build the soundtrack: one continuous music section (no edit) + few SFX snapped to beats.json.

Each SFX is placed so that its own attack (first point within 20 dB of its RMS peak) lands on
its beat; whooshes are placed by their loudest point (the pass-by) instead. Music dips ~3 dB
under the key SFX. Output: 03_output/qc/mix_raw.wav, sfx_stem.wav, and sfx_cues.json.
Loudness normalisation to -14 LUFS / -1 dBTP is done afterwards by tools/loudness.py.
"""
import json, os, subprocess
import numpy as np

SRC = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(SRC)
AUD = os.path.join(ROOT, '01_assets', 'audio')
QC = os.path.join(ROOT, '03_output', 'qc')
SR = 48000
DUR = None   # set from beats.json below

beats = json.load(open(os.path.join(SRC, 'beats.json')))
B = [b['t'] for b in beats['beats']]
START = beats['section_track_start_s']
DUR = round(beats['section_length_s'] * 30) / 30   # whole frames

SFX_FILES = {
    'blade': 'sfx/blade-steel-slice-2-floraphonic-188214.mp3',
    'sword': 'sfx/blade-sword-slice-2-dragon-studio-393845.mp3',
    'pop': 'sfx/pop-bubble-06-universfield-351337.mp3',
    'air': 'sfx/whoosh-air-swoosh-universfield-352049.mp3',
    'thin': 'sfx/whoosh-thin-swoosh-universfield-352756.mp3',
    'thump': 'sfx/thump-low-kick-reverb-black-kumizhi-494833.mp3',
    'sparkle': 'sfx/reaction-twinkle-sparkle-shidenbeatsmusic-115095.mp3',
}
# (beat, sfx, align, gain dB, action)
CUES = [   # v3 "ازرع.. اعتنِ.. اقطف" (the "wow" voice is removed, owner 2026-10-25)
    (1, 'blade', 'attack', -9, 'slice 1: ازرع -> اعتنِ (grafting knife)'),
    (2, 'blade', 'attack', -12, 'slice 2: اعتنِ -> اقطف (guava fruit)'),
    (4, 'thump', 'attack', -11, 'section downbeat: ازرع'),
    (16, 'sword', 'attack', -8, 'slice wipe: ازرع -> اعتنِ'),
    (16, 'thump', 'attack', -11, 'section downbeat: اعتنِ'),
    (28, 'air', 'peak', -10, 'leaf grows to fill the frame'),
    (28, 'thump', 'attack', -13, 'section downbeat: اقطف'),
    (40, 'thump', 'attack', -11, 'section downbeat: branches'),
    (42, 'pop', 'attack', -12, 'pin pill فرع إزكي'),
    (46, 'thin', 'peak', -11, 'leaf closes into the badge'),
    (46, 'sparkle', 'attack', -14, 'reaction: badge + logo'),
    (51, 'pop', 'attack', -12, 'phone pill'),
]
DUCK = [(16, -3.0), (46, -2.5)]   # (beat, dB) short dips under key SFX


def decode(path, ss=None, t=None):
    cmd = ['ffmpeg', '-v', 'error', '-i', path]
    if ss is not None:
        cmd += ['-ss', f'{ss:.4f}']
    if t is not None:
        cmd += ['-t', f'{t:.4f}']
    cmd += ['-ac', '2', '-ar', str(SR), '-f', 'f32le', '-']
    raw = subprocess.check_output(cmd)
    return np.frombuffer(raw, np.float32).reshape(-1, 2).copy()


def write_wav(x, path):
    p = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-i', '-',
                        '-c:a', 'pcm_f32le', path], input=x.astype(np.float32).tobytes())
    assert p.returncode == 0


def env_db(x, hop=96):
    m = np.abs(x).max(1)
    n = len(m) // hop
    r = np.sqrt((m[:n * hop].reshape(n, hop) ** 2).mean(1))
    return 20 * np.log10(r + 1e-9), hop


def anchor(x, mode):
    db, hop = env_db(x)
    pk = int(np.argmax(db))
    if mode == 'peak':   # pass-by: energy centre of the loudest 6 dB
        sel = db > db[pk] - 6
        e = (10 ** (db / 10)) * sel
        return float((np.arange(len(db)) * e).sum() / e.sum()) * hop / SR
    i = int(np.argmax(db > db[pk] - 20))
    return i * hop / SR


def main():
    os.makedirs(QC, exist_ok=True)
    music = decode(os.path.join(AUD, 'music', 'CairoMusic - Arabian Lounge (120 BPM) - pixabay-353872.mp3'), START, DUR)
    n = int(round(DUR * SR))
    music = np.pad(music, ((0, max(0, n - len(music))), (0, 0)))[:n]
    # tiny tail fade on the last 0.25 s (the track has already decayed by then) to avoid any click
    fl = int(0.25 * SR)
    music[-fl:] *= np.linspace(1, 0, fl)[:, None] ** 2

    # duck envelope
    g = np.zeros(n)
    tt = np.arange(n) / SR
    for k, db in DUCK:
        T = B[k]
        a, b = T - 0.06, T + 0.45
        w = np.clip(np.minimum((tt - (a - 0.06)) / 0.06, ((b + 0.12) - tt) / 0.12), 0, 1)
        g = np.minimum(g, db * w)
    music *= (10 ** (g / 20))[:, None]

    stem = np.zeros((n, 2), np.float32)
    cache, placed, solos = {}, [], []
    for k, name, mode, gain, label in CUES:
        if name not in cache:
            cache[name] = decode(os.path.join(AUD, SFX_FILES[name]))
        x = cache[name]
        off = anchor(x, mode)
        start = B[k] - off
        i0 = int(round(start * SR))
        seg = x * 10 ** (gain / 20)
        if i0 < 0:
            seg = seg[-i0:]; i0 = 0
        seg = seg[:n - i0]
        stem[i0:i0 + len(seg)] += seg
        solo = np.zeros(n, np.float32); solo[i0:i0 + len(seg)] = seg.mean(1)
        solos.append(solo)
        placed.append(dict(beat=k, t=round(B[k], 4), sfx=name, file=SFX_FILES[name], align=mode,
                           anchor_in_file_s=round(off, 4), gain_db=gain, action=label))
    mix = music + stem
    write_wav(mix, os.path.join(QC, 'mix_raw.wav'))
    write_wav(stem, os.path.join(QC, 'sfx_stem.wav'))
    np.savez_compressed(os.path.join(QC, 'sfx_solos.npz'), a=np.array(solos))
    json.dump(placed, open(os.path.join(QC, 'sfx_cues.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    print('mix peak', 20 * np.log10(np.abs(mix).max()), 'dBFS;', len(placed), 'sfx')


if __name__ == '__main__':
    main()
