# The explanatory drawings of films/fil-mudari-manim: one Manim scene per drawing.
# Every scene is a timeline in film seconds, taken from the spoken words (voice/eleven/words.json),
# and only the moments where something moves are rendered (holds reuse the last frame).
#
#   cd films/fil-mudari-manim/manim
#   ..\..\..\.venv-manim\Scripts\python scenes.py --labels    → labels.json, then: node measure.mjs → measured.json
#   ..\..\..\.venv-manim\Scripts\python build.py [Scene ...]  → ../drawings/<name>/0001.png… + timing.json
#
# Arabic text never goes through Manim. Each label is HTML that film.js lays over the image and moves along
# the track recorded here (position, scale, opacity per frame). Cards are sized from measured.json, which
# measures every label in the film's own font and CSS (measure.html shares drawings.css with the film).
import json
import math
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
FILM = HERE.parent
ROOT = FILM.parents[1]
FPS = 30
ZWJ = '‍'


def _load(p):
    return json.loads((FILM / p).read_text(encoding='utf-8'))


WORDS = {}
for _w in _load('voice/eleven/words.json'):
    WORDS.setdefault(_w['n'], {})[_w['i']] = _w
TL = {r['n']: r for r in _load('voice/eleven/timeline.json')}
CUES = _load('cues.json')


def ws(n, i):
    return WORDS[n][i]['start']


# screen windows, mirrored in film.js: a drawing's first frame is its screen's first frame
_cut = lambda n: TL[n]['start'] - 0.2
_dl, _ls, _rc, _en = CUES['slides'][1:5]
START = {
    'intro': 0.0,
    'dialogue': _dl['t'],  # one dialogue line: no title card, the scene opens with the wipe
    'definition': _ls['cardEnd'] - 0.057,
    'letters': _cut(8),
    'types': _cut(9),
    'raf': _cut(11),
    'nasb': _cut(13),
    'jazm': _cut(15),
    'recall': _rc['t'],
}
if 20 in WORDS:  # the summary line is skipped in this cut, so its symbols have no screen
    START.update(sym_raf=ws(20, 1) - 0.05, sym_nasb=ws(20, 3) - 0.05, sym_jazm=ws(20, 5) - 0.05)

# ------------------------------------------------------------ labels (HTML over the drawing)
LAB = {}


def _mk(s):
    return re.sub(r'\{(\w+):([^}]*)\}', r'<span class="\1">\2</span>', s)


def _split(s):
    return re.sub(r'\{(\w+):([^}]*)\}', lambda m: ' '.join('{%s:%s}' % (m[1], y) for y in m[2].split(' ')), s).split(' ')


def L(key, text, cls=None, weight=700, diff=None):
    """Register a label. cls colours the whole label; {cls:...} colours part of it; diff names the bare
    version of a letter so measure.html can find where its haraka sits."""
    LAB[key] = {'key': key, 'words': [_mk(w) for w in _split(text)], 'cls': cls, 'weight': weight, 'diff': diff}


# intro
L('i_title', 'الفِعْلُ المُضارِعُ', 'a')
for _k, _c in (('i_n1', '١'), ('i_n2', '٢'), ('i_n3', '٣')):
    L(_k, _c, 'a')
# dialogue
L('d_salem', TL[3]['name'], 'g')
L('d_khalid', TL[1]['name'], 'g')
L('d_sent', 'لَمْ أَنْسى الدَّرْسَ')
L('d_q', '؟', 'a')
# definition
L('f_now', 'الآنَ')
L('f_later', 'فيما بَعْدُ')
# letters
for _k, _c in (('n', 'نَ'), ('a', 'أَ'), ('y', 'يَ'), ('t', 'تَ')):
    L('l_' + _k, _c, 'a')
    L('l_w' + _k, '{a:%s}كْتُبُ' % _c)
L('l_join', 'نَأَيْتُ', 'a')
# rows: the verb split into its body and its last letter (ZWJ keeps the joined forms)
for _k, _v in (('ktb', 'يَكْتُ'), ('rd', 'يَرْضَ'), ('dc', 'يَدْعُ'), ('qd', 'يَقْضِ')):
    L('b_' + _k, _v + ZWJ)
L('b_rd_cut', 'يَرْ{jazm:ضَ}')
L('b_dc_cut', 'يَدْ{jazm:عُ}')
L('b_qd_cut', 'يَقْ{jazm:ضِ}')
L('p_b', ZWJ + 'ب')
L('p_alif', ZWJ + 'ى')
L('p_w', ZWJ + 'و')
L('p_y', ZWJ + 'ي')
L('p_bu_a', ZWJ + 'بُ', 'a')
for _k in ('alif', 'w', 'y'):
    for _c in ('a', 'raf', 'nasb'):
        L(f'p_{_k}_{_c}', {'alif': ZWJ + 'ى', 'w': ZWJ + 'و', 'y': ZWJ + 'ي'}[_k], _c)
L('p_bu_raf', ZWJ + 'بُ', 'raf', diff='p_b')
L('p_ba_nasb', ZWJ + 'بَ', 'nasb', diff='p_b')
L('p_wa_nasb', ZWJ + 'وَ', 'nasb', diff='p_w')
L('p_ya_nasb', ZWJ + 'يَ', 'nasb', diff='p_y')
L('p_bs_jazm', ZWJ + 'بْ', 'jazm', diff='p_b')
L('tl_lan', 'لَنْ', 'nasb')
L('tl_lam', 'لَمْ', 'jazm')
L('n_zahira', 'ظاهِرَةٌ', 'g')
L('n_muqaddara', 'مُقَدَّرَةٌ', 'g')
L('n_sukun', 'السُّكونُ', 'g')
L('n_alif', 'حُذِفَتِ الأَلِفُ', 'g')
L('n_waw', 'حُذِفَتِ الواوُ', 'g')
L('n_ya', 'حُذِفَتِ الياءُ', 'g')
L('t_alif', 'الأَلِفُ', 'g')
L('t_waw', 'الواوُ', 'g')
L('t_ya', 'الياءُ', 'g')
L('t_sahih', 'صَحيحُ الآخِرِ')
L('t_mutall', 'مُعْتَلُّ الآخِرِ')
# recall
L('r_lam', 'لَمْ')
L('r_lam_j', 'لَمْ', 'jazm')
L('r_ans', 'أَنْس' + ZWJ)
L('r_alif', ZWJ + 'ى')
L('r_alif_a', ZWJ + 'ى', 'a')
L('r_ans_cut', 'أَنْ{jazm:سَ}')
L('r_dars', 'الدَّرْسَ')
for _k, _c in (('r_5', '٥'), ('r_4', '٤'), ('r_3', '٣'), ('r_2', '٢'), ('r_1', '١')):
    L(_k, _c, 'a')

if __name__ == '__main__' and '--labels' in sys.argv:
    (HERE / 'labels.json').write_text(json.dumps(list(LAB.values()), ensure_ascii=False, indent=1), encoding='utf-8')
    print(f'{len(LAB)} labels → manim/labels.json')
    sys.exit(0)

_MEAS = json.loads((HERE / 'measured.json').read_text(encoding='utf-8')) if (HERE / 'measured.json').exists() else {}


def met(key):
    return _MEAS.get(key) or {'w': 1, 'h': 1.6, 'base': 1.1, 'ink': [0, 0.5, 1, 1.4], 'words': [[0, 1]]}


def iw(key, s):
    i = met(key)['ink']
    return (i[2] - i[0]) * s


def asc(key):  # ink above the baseline, em
    m = met(key)
    return m['base'] - m['ink'][1]


def dsc(key):  # ink below the baseline, em
    m = met(key)
    return m['ink'][3] - m['base']


def R_at(key, s, x, how='c'):
    """x of the box's right edge (where an RTL label starts) that puts the label's ink left/centre/right at x."""
    m = met(key)
    i = m['ink']
    ref = {'l': i[0], 'c': (i[0] + i[2]) / 2, 'r': i[2]}[how]
    return x + (m['w'] - ref) * s


# ------------------------------------------------------------ Manim
import numpy as np  # noqa: E402
from manim import *  # noqa: E402,F403

config.frame_width = 8
config.frame_height = 8

INK, DIM, MUTE, LINE, PAPER = '#1E293B', '#475569', '#94A3B8', '#CBD5E1', '#FFFFFF'
SLATE = '#64748B'
ACCENT, RAF, NASB, JAZM = '#6D28D9', '#1D4ED8', '#166534', '#B23A0C'
TINT = {ACCENT: '#EDE7FB', RAF: '#E1E9FB', NASB: '#DFEFE3', JAZM: '#F7E3DA'}
out_cubic = rate_functions.ease_out_cubic
in_out = rate_functions.ease_in_out_cubic


def P(x, y=None):
    if y is None:
        return np.array([float(x[0]), float(x[1]), 0.0])
    return np.array([float(x), float(y), 0.0])


def split(m):
    """A filled shape as (fill, outline), so it can be drawn: outline first, the fill coming in under it."""
    return VGroup(m.copy().set_stroke(width=0), m.copy().set_fill(opacity=0))


def card(w, h, stroke=LINE, fill=PAPER, r=0.13, sw=3.5):
    return split(RoundedRectangle(width=w, height=h, corner_radius=r, stroke_color=stroke, stroke_width=sw,
                                  fill_color=fill, fill_opacity=1))


def dashed(w, h, color, r=0.13, sw=3.5, n=None):
    d = DashedVMobject(RoundedRectangle(width=w, height=h, corner_radius=r), num_dashes=n or int(round((w + h) * 6)),
                       dashed_ratio=0.55)
    return d.set_stroke(color, sw).set_fill(opacity=0)


_FONT = None
_GH = {}


def glyph(ch, color, h):
    """A haraka drawn from the film's own font (Noto Naskh Arabic Bold), so its shape is the real one."""
    global _FONT
    from fontTools.pens.svgPathPen import SVGPathPen
    from fontTools.ttLib import TTFont
    if _FONT is None:
        _FONT = TTFont(str(ROOT / 'assets/fonts/noto-naskh-arabic/NotoNaskhArabic-Bold.ttf'))
    p = HERE / 'media' / 'glyphs' / f'u{ord(ch):04x}.svg'
    if ch not in _GH:
        gs = _FONT.getGlyphSet()
        pen = SVGPathPen(gs)
        gs[_FONT.getBestCmap()[ord(ch)]].draw(pen)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(f'<svg xmlns="http://www.w3.org/2000/svg"><path transform="scale(1,-1)" d="{pen.getCommands()}"/></svg>')
        _GH[ch] = True
    m = SVGMobject(str(p), height=h)
    return m.set_fill(color, 1).set_stroke(width=0)


DAMMA, FATHA, SUKUN = 'ُ', 'َ', 'ْ'


class Ride(Animation):
    """Moves a group so its first member (a tip marker) rides along `path` by arc length."""

    def __init__(self, mob, path, **kw):
        self.path = path
        super().__init__(mob, **kw)

    def interpolate_mobject(self, alpha):
        d = self.path.point_from_proportion(self.rate_func(alpha)) - self.starting_mobject[0].get_center()
        for m, s in zip(self.mobject.family_members_with_points(), self.starting_mobject.family_members_with_points()):
            m.points = s.points + d


class Lab:
    def __init__(self, key, s, pos, al, rev, op):
        self.key, self.s, self.al, self.rev = key, s, al, rev
        self.anchor = Line(LEFT * 0.5, RIGHT * 0.5, stroke_opacity=0, stroke_width=0).move_to(pos)
        self.op = ValueTracker(op)
        self.tr, self.last = [], None


class Drawing(Scene):
    NAME = None

    def construct(self):
        self.tl, self.labs = [], []
        self.t0 = START[self.NAME]
        self.build()
        self.run()

    # ---- authoring
    def lab(self, key, s, pos, al='cc', rev=None, op=1.0):
        assert key in LAB, key
        lb = Lab(key, s, P(pos), al, rev, op)
        self.labs.append(lb)
        return lb

    def rlab(self, key, s, x, base, how='c', rev=None, op=1.0):
        """A label sitting on baseline `base` whose ink left/centre/right is at x (anchored by its box's right edge,
        so a variant of the same word with another haraka or last letter lines up letter for letter)."""
        return self.lab(key, s, (R_at(key, s, x, how), base), 'Rb', rev, op)

    def at(self, t, dur, *anims, rate=None, lag=None):
        """Schedule animations at film time t. Declare in time order: each one starts from where the last ended."""
        for a in anims:
            if hasattr(a, 'build'):
                a = a.build()
            if rate is not None:
                a.rate_func = rate
            if lag is not None:
                a.lag_ratio = lag
            a.run_time = max(dur, 1e-3)
            a.begin()
            a.finish()
            self.tl.append((t, max(dur, 1e-3), a))

    def draw(self, m, t, dur=0.55, rate=None):
        """Draw a split() shape: its outline traced, its fill coming in under it."""
        self.at(t, dur, Create(m[1]), rate=rate or out_cubic)
        self.at(t + dur * 0.3, dur * 0.7, FadeIn(m[0]), rate=linear)

    def fade(self, lb, t, to, dur=0.2):
        self.at(t, dur, lb.op.animate.set_value(to), rate=linear)

    def tip_to(self, mob, t, dur, point, angle=0.0, rate=None, path_arc=0.0):
        """Move a group (first member = its tip marker) so the tip lands on point, turning it by angle."""
        tgt = mob.copy()
        if angle:
            tgt.rotate(angle, about_point=tgt[0].get_center())
        tgt.shift(P(point) - tgt[0].get_center())
        self.at(t, dur, Transform(mob, tgt, path_arc=path_arc), rate=rate)

    # ---- rendering: pure function of time, frames only where something moves
    def pose(self, t):
        for t0, d, a in self.tl:
            if t + 1e-9 >= t0:
                a.interpolate(min(1.0, (t - t0) / d))

    def record(self, f):
        for lb in self.labs:
            pts = lb.anchor.points
            c = (pts[0] + pts[-1]) / 2
            st = (round(float(c[0]), 3), round(float(c[1]), 3), round(float(np.linalg.norm(pts[-1] - pts[0])), 3),
                  round(min(1.0, max(0.0, float(lb.op.get_value()))), 3))
            if st != lb.last:
                lb.tr.append([f, *st])
                lb.last = st

    def run(self):
        for t0, d, a in reversed(self.tl):
            a.interpolate(0)
        spans = sorted([(t0, t0 + d) for t0, d, a in self.tl] + [(self.t0, self.t0)])
        segs = []
        for a, b in spans:
            if segs and a <= segs[-1][1] + 1.5 / FPS:
                segs[-1][1] = max(segs[-1][1], b)
            else:
                segs.append([a, b])
        out, f = [], 0
        for a, b in segs:
            n = int(math.ceil((b - a) * FPS - 1e-6)) + 1
            out.append([round(a, 4), f, n])
            for k in range(n):
                self.pose(a + k / FPS)
                self.record(f)
                self.renderer.update_frame(self)
                self.renderer.add_frame(self.renderer.get_frame())
                f += 1
        d = FILM / 'drawings' / self.NAME
        d.mkdir(parents=True, exist_ok=True)
        labs = []
        for lb in self.labs:
            m, e = met(lb.key), LAB[lb.key]
            labs.append({'key': lb.key, 'words': e['words'], 'cls': e['cls'], 'wt': e['weight'], 's': lb.s, 'al': lb.al,
                         'rev': lb.rev, 'w': round(m['w'], 4), 'base': round(m['base'], 4),
                         'ink': [round(v, 4) for v in m['ink']], 'tr': lb.tr})
        (d / 'timing.json').write_text(json.dumps({'fps': FPS, 'frames': f, 'segs': out, 'labels': labs},
                                                  ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


# ------------------------------------------------------------ shared pieces
def tip():
    return Dot(ORIGIN, radius=0.001, fill_opacity=0, stroke_width=0)


def marker():
    """Board marker lying flat, tip (first member) on the left."""
    body = RoundedRectangle(width=0.78, height=0.2, corner_radius=0.08, stroke_width=0, fill_color=ACCENT, fill_opacity=1)
    body.move_to(P(0.47, 0))
    cap = RoundedRectangle(width=0.2, height=0.2, corner_radius=0.06, stroke_width=0, fill_color=INK, fill_opacity=1)
    cap.move_to(P(0.96, 0))
    nib = Polygon(P(0, 0), P(0.1, 0.07), P(0.1, -0.07), stroke_width=0, fill_color=INK, fill_opacity=1)
    return VGroup(tip(), nib, body, cap)


def pencil():
    """Pencil lying flat, tip (first member) on the left."""
    wood = Polygon(P(0, 0), P(0.34, 0.15), P(0.34, -0.15), stroke_width=0, fill_color='#F3D3A8', fill_opacity=1)
    lead = Polygon(P(0, 0), P(0.11, 0.05), P(0.11, -0.05), stroke_width=0, fill_color=INK, fill_opacity=1)
    body = Rectangle(width=1.3, height=0.3, stroke_width=0, fill_color=ACCENT, fill_opacity=1).move_to(P(0.99, 0))
    band = Rectangle(width=0.14, height=0.3, stroke_width=0, fill_color=MUTE, fill_opacity=1).move_to(P(1.71, 0))
    rub = RoundedRectangle(width=0.2, height=0.3, corner_radius=0.07, stroke_width=0, fill_color=TINT[JAZM],
                           fill_opacity=1).move_to(P(1.86, 0))
    return VGroup(tip(), wood, lead, body, band, rub)


def scissors(op=0.3):
    """Scissors pointing left, pivot (first member) at the origin, blades opened by `op` radians each."""
    def half(s):
        blade = Polygon(P(0.16, 0), P(-1.0, 0), P(-0.14, 0.15 * s), stroke_width=0, fill_color=SLATE, fill_opacity=1)
        arm = Line(P(0.08, 0.02 * s), P(0.42, 0.14 * s), stroke_color=JAZM, stroke_width=8)
        ring = Circle(radius=0.17, stroke_color=JAZM, stroke_width=8).move_to(P(0.6, 0.2 * s))
        return VGroup(blade, arm, ring).rotate(op * s, about_point=ORIGIN)
    screw = Circle(radius=0.05, stroke_color=SLATE, stroke_width=2, fill_color=PAPER, fill_opacity=1)
    return VGroup(tip(), half(1), half(-1), screw)


def notebook(w, h, center, rules):
    c = P(center)
    page = card(w, h, LINE, PAPER, 0.12, 3)
    lines = VGroup(*[Line(P(-w / 2 + 0.25, y), P(w / 2 - 0.25, y), stroke_color='#D3DFEE', stroke_width=2.5) for y in rules])
    margin = Line(P(w / 2 - 0.55, -h / 2 + 0.08), P(w / 2 - 0.55, h / 2 - 0.08), stroke_color='#EBC2B2', stroke_width=2.5)
    rings = VGroup(*[Circle(radius=0.09, stroke_color=MUTE, stroke_width=3, fill_color=PAPER, fill_opacity=1)
                     .move_to(P(x, h / 2)) for x in np.linspace(-w / 2 + 0.45, w / 2 - 0.45, 10)])
    return VGroup(page, lines, margin, rings).shift(c)


def badge(center, color):
    return split(Circle(radius=0.52, stroke_color=color, stroke_width=5, fill_color=PAPER, fill_opacity=1).move_to(P(center)))


def on_bar(ch, color, h, center, w, lift, drop, sw):
    """A haraka shown alone the way schoolbooks show it, on a short tatweel bar: (haraka, bar).
    Alone, a damma reads as a small waw; on the bar it reads as a mark above a letter."""
    c = P(center)
    m = glyph(ch, color, h).move_to(c + P(0, lift))
    bar = Line(c + P(w / 2, -drop), c + P(-w / 2, -drop), stroke_color=MUTE, stroke_width=sw)
    return m, bar


def badge_mark(ch, color, h, center):
    return on_bar(ch, color, h, center, 0.5, 0.09, 0.2, 5)


# ------------------------------------------------------------ intro: the board and the lesson's title
class Intro(Drawing):
    """Only the greeting is spoken in this cut, so the board names the lesson while it is said, then holds."""
    NAME = 'intro'

    def build(self):
        by, bw, bh = 1.55, 7.1, 3.3
        board = card(bw, bh, DIM, PAPER, 0.14, 10).move_to(P(0, by))
        ty = by - bh / 2 - 0.2
        tray = Line(P(2.7, ty), P(-2.7, ty), stroke_color=DIM, stroke_width=9)
        mk = marker().shift(P(1.6, ty + 0.12) - ORIGIN)
        s_title = 0.92
        title_y = by + 0.3
        tw = iw('i_title', s_title)
        uy = title_y - 0.62
        under = Line(P(tw / 2 + 0.12, uy), P(-tw / 2 - 0.12, uy), stroke_color=ACCENT, stroke_width=9)
        self.add(board, tray, under, mk)

        # all drawn by 1.9 s, so the board holds still for the rest of the greeting and the wipe
        self.draw(board, 0.0, 1.1, in_out)
        self.at(0.9, 0.4, Create(tray))
        self.lab('i_title', s_title, (0, title_y), rev=[0.8, 0.95])
        self.at(1.25, 0.6, Create(under), rate=in_out)
        self.at(1.3, 0.45, FadeIn(mk, shift=LEFT * 0.6), rate=out_cubic)


# ------------------------------------------------------------ dialogue: Salem, Khalid and the notebook
class Dialogue(Drawing):
    NAME = 'dialogue'

    def person(self, x, color):
        head = Circle(radius=0.42, stroke_width=0, fill_color=color, fill_opacity=1).move_to(P(x, -0.72))
        body = RoundedRectangle(width=1.7, height=1.85, corner_radius=0.6, stroke_width=0, fill_color=color,
                                fill_opacity=1).move_to(P(x, -2.33))
        return VGroup(body, head)

    def bubble(self, x, dots=True):
        b = RoundedRectangle(width=0.95, height=0.62, corner_radius=0.26, stroke_color=ACCENT, stroke_width=3.5,
                             fill_color=PAPER, fill_opacity=1).move_to(P(x, 0.0))
        tail = Polygon(P(x + 0.12 * np.sign(x), -0.28), P(x + 0.4 * np.sign(x), -0.48), P(x + 0.3 * np.sign(x), -0.24),
                       stroke_width=0, fill_color=ACCENT, fill_opacity=1)
        g = VGroup(tail, b)
        if dots:
            g.add(*[Dot(P(x + dx, 0.0), radius=0.055, color=ACCENT) for dx in (-0.22, 0, 0.22)])
        return g

    def build(self):
        t0 = self.t0
        salem, khalid = self.person(2.35, SLATE), self.person(-2.35, '#334155')
        nb_c, nb_w, nb_h = (0, 1.88), 6.0, 2.7
        base = 1.6
        nb = notebook(nb_w, nb_h, nb_c, [2.62 - nb_c[1], base - nb_c[1], 0.95 - nb_c[1]])
        s = 0.62
        m = met('d_sent')
        sx = 0.0
        R = R_at('d_sent', s, sx, 'c')
        left = R - m['w'] * s
        wx = [(left + a * s, left + b * s) for a, b in m['words']]
        top, bot = base + asc('d_sent') * s, base - dsc('d_sent') * s
        wave = ParametricFunction(lambda u: P(wx[0][1] + 0.1 - u * (wx[0][1] - wx[2][0] + 0.2), bot - 0.12 + 0.05 * math.sin(u * 2 * PI * 9)),
                                  t_range=[0, 1, 0.004], stroke_color=JAZM, stroke_width=4)
        xc = P(nb_w / 2 - 0.27, 2.55)
        cross = VGroup(Line(xc + P(-0.17, 0.17), xc + P(0.17, -0.17)), Line(xc + P(0.17, 0.17), xc + P(-0.17, -0.17)))
        cross.set_stroke(JAZM, 6)
        bubble = self.bubble(1.2)
        self.add(nb, salem, khalid, bubble, wave, cross)

        self.at(t0, 0.6, FadeIn(salem, shift=UP * 0.3), rate=out_cubic)
        self.at(t0 + 0.1, 0.6, FadeIn(khalid, shift=UP * 0.3), rate=out_cubic)
        self.lab('d_salem', 0.36, (2.35, -3.62), rev=t0 + 0.2)
        self.lab('d_khalid', 0.36, (-2.35, -3.62), rev=t0 + 0.3)
        # who is speaking: a small bubble beside Salem while he speaks
        self.at(TL[3]['start'] - 0.12, 0.25, FadeIn(bubble, scale=0.85), rate=out_cubic)
        self.at(TL[3]['end'] - 0.05, 0.22, FadeOut(bubble), rate=linear)
        # «كَتَبْتُ في واجِبي»: the notebook, then the sentence word by word
        self.draw(nb[0], ws(3, 2), 1.0, in_out)
        self.at(ws(3, 2) + 0.5, 0.6, Create(nb[1]), Create(nb[2]), FadeIn(nb[3]))
        self.lab('d_sent', s, (R, base), 'Rb', rev=[ws(3, 5), ws(3, 6), ws(3, 7)])
        # «فيها خَطَأٌ!»: the teacher's red marks, without showing where
        self.at(ws(3, 10), 0.75, Create(wave), rate=in_out)
        self.at(ws(3, 11), 0.45, Create(cross), lag=1)


# ------------------------------------------------------------ definition: a time line, now and later
class Definition(Drawing):
    NAME = 'definition'

    def build(self):
        y = 0.55
        nx = 1.35
        axis = Arrow(P(3.5, y), P(-3.6, y), buff=0, stroke_width=4, color=MUTE, tip_length=0.2,
                     max_tip_length_to_length_ratio=1, max_stroke_width_to_length_ratio=100)
        fut = Arrow(P(nx, y), P(-3.55, y), buff=0, stroke_width=12, color=ACCENT, tip_length=0.38,
                    max_tip_length_to_length_ratio=1, max_stroke_width_to_length_ratio=100)
        ring = Circle(radius=0.24, stroke_color=ACCENT, stroke_width=5, fill_color=PAPER, fill_opacity=1).move_to(P(nx, y))
        dot = Dot(P(nx, y), radius=0.13, color=ACCENT)
        wy = -1.05
        path = ParametricFunction(lambda u: P(nx - 0.05 - u * 4.15, wy + 0.1 * math.sin(u * 2 * PI * 7.5)),
                                  t_range=[0, 1, 0.002], stroke_color=INK, stroke_width=4)
        pen = pencil().rotate(0.72, about_point=ORIGIN).shift(P(nx - 0.05, wy))
        self.add(axis, fut, ring, dot, path, pen)

        self.at(ws(7, 0), 1.3, Create(axis), rate=in_out)
        # «في الحالِ»: now; «أَوِ الاسْتِقْبالِ»: and on into later
        self.at(ws(7, 6), 0.35, GrowFromCenter(ring), rate=out_cubic)
        self.at(ws(7, 6) + 0.1, 0.3, GrowFromCenter(dot), rate=out_cubic)
        self.at(ws(7, 8), 1.0, Create(fut), rate=in_out)
        self.lab('f_now', 0.62, (nx, y + 0.95), rev=ws(7, 10))
        self.lab('f_later', 0.62, (-1.45, y + 0.95), rev=[ws(7, 12), ws(7, 13)])
        # «مِثْلُ: يَكْتُبُ»: a pencil writes from now towards later
        self.at(ws(7, 14), 0.5, FadeIn(pen, shift=DOWN * 0.4), rate=out_cubic)
        self.at(ws(7, 15), 2.1, Create(path), rate=linear)
        self.at(ws(7, 15), 2.1, Ride(pen, path), rate=linear)


# ------------------------------------------------------------ letters: ن أ ي ت, then نَأَيْتُ
class Letters(Drawing):
    NAME = 'letters'

    def build(self):
        xs, y, c = (2.7, 0.9, -0.9, -2.7), 2.35, 1.5
        keys = ('n', 'a', 'y', 't')
        times = (ws(8, 3), ws(8, 4), ws(8, 5), ws(8, 5) + 0.6)
        holes = [dashed(c, c, MUTE, 0.16, 3.5).move_to(P(x, y)) for x in xs]
        cards = [card(c, c, ACCENT, PAPER, 0.16, 5).move_to(P(x, y)) for x in xs]
        arrows = [Arrow(P(x, y - 0.95), P(x, y - 1.5), buff=0, stroke_width=5, color=MUTE, tip_length=0.18,
                        max_tip_length_to_length_ratio=1, max_stroke_width_to_length_ratio=100) for x in xs]
        gx, gy, k = (1.2, 0.4, -0.4, -1.2), -2.05, 0.53
        cl = [self.lab('l_' + key, 1.0, (x, y), op=0.0) for x, key in zip(xs, keys)]  # copies that gather
        copies = [VGroup(card(c, c, ACCENT, PAPER, 0.16, 5).move_to(P(x, y)), lb.anchor) for x, lb in zip(xs, cl)]
        word = card(3.9, 1.55, ACCENT, TINT[ACCENT], 0.2, 5).move_to(P(0, gy))
        self.add(*holes, *cards, *arrows, word, *copies)

        self.at(ws(8, 0), 0.8, *[Create(h) for h in holes])
        for i, (x, key, T) in enumerate(zip(xs, keys, times)):
            self.at(T - 0.05, 0.3, FadeOut(holes[i]), rate=linear)
            self.at(T - 0.05, 0.35, FadeIn(cards[i], scale=0.9), rate=out_cubic)
            self.lab('l_' + key, 1.0, (x, y), rev=T)
            self.at(T + 0.15, 0.3, Create(arrows[i]))
            self.lab('l_w' + key, 0.56, (x, y - 1.95), rev=T + 0.15)
        # «تَجْمَعُها كَلِمَةُ نَأَيْتُ»: the four letters gather into one word
        tj = ws(8, 7)
        for i, lb in enumerate(cl):
            self.fade(lb, tj - 0.04, 1.0, 1 / FPS)
            self.at(tj - 0.04, 1 / FPS, FadeIn(copies[i]))
        for i in range(4):
            g = copies[i]
            tgt = g.copy().scale(k).move_to(P(gx[i], gy))
            self.at(tj + 0.02 * i, 0.6, Transform(g, tgt), rate=in_out)
        tw = tj + 0.66
        joined = self.lab('l_join', 1.08, (0, gy), op=0.0)
        self.at(tw, 0.3, FadeIn(word, scale=0.92), rate=out_cubic)
        for i in range(4):
            self.at(tw, 0.25, FadeOut(copies[i]), rate=linear)
            self.fade(cl[i], tw, 0.0, 0.22)
        self.fade(joined, tw + 0.05, 1.0, 0.3)


# ------------------------------------------------------------ the four verbs as rows: body | last letter
VS = 0.62
BODIES = ('b_ktb', 'b_rd', 'b_dc', 'b_qd')
PIECES = ('p_b', 'p_alif', 'p_w', 'p_y')
ROW_Y = (1.75, 0.25, -1.25, -2.75)


class Geo:
    def __init__(self, xr, slot):
        allb = list(BODIES) + ['b_rd_cut', 'b_dc_cut', 'b_qd_cut']
        allp = list(PIECES) + ['p_bu_raf', 'p_ba_nasb', 'p_wa_nasb', 'p_ya_nasb', 'p_bs_jazm']
        self.BW = max(iw(k, VS) for k in allb) + 0.42
        self.PW = max(iw(k, VS) for k in PIECES) + 0.46
        self.RH = 1.0
        a = max(asc(k) for k in allb + allp)
        d = max(dsc(k) for k in allb + allp)
        self.boff = (a - d) / 2 * VS
        self.SW, self.SH = 1.3, 0.84
        self.SX = xr - self.SW / 2
        self.BR = xr - (self.SW + 0.22 if slot else 0)
        self.BL = self.BR - self.BW
        self.PX = self.BL - self.PW / 2
        self.PL = self.BL - self.PW
        self.NR = self.PL - 0.26


class Rows(Drawing):
    """Shared by types, raf, nasb and jazm: the same verb in the same row on every screen."""
    SLOT = True
    COLOR = INK
    NOTES = ()

    def rows(self):
        nw = max([iw(k, 0.42) for k in self.NOTES] or [0])
        total = (1.3 + 0.22 if self.SLOT else 0) + Geo(0, self.SLOT).BW + Geo(0, self.SLOT).PW + 0.26 + nw
        g = self.g = Geo(total / 2, self.SLOT)
        self.R = []
        for i, y in enumerate(ROW_Y):
            r = type('Row', (), {})()
            r.y, r.base = y, y - g.boff
            r.body = card(g.BW, g.RH).move_to(P(g.BL + g.BW / 2, y))
            if i == 0:
                r.fill = card(g.PW, g.RH, SLATE, PAPER, 0.1, 3.5).move_to(P(g.PX, y))
                r.edge = VGroup()
            else:
                r.fill = RoundedRectangle(width=g.PW, height=g.RH, corner_radius=0.34, stroke_width=0, fill_color=PAPER,
                                          fill_opacity=1).move_to(P(g.PX, y))
                r.edge = dashed(g.PW, g.RH, SLATE, 0.34, 3.5, 16).move_to(P(g.PX, y))
            r.slot = dashed(g.SW, g.SH, self.COLOR, 0.12, 3.5).move_to(P(g.SX, y)) if self.SLOT else VGroup()
            r.bkey, r.pkey = BODIES[i], PIECES[i]
            self.R.append(r)
        for r in self.R:
            self.add(r.slot, r.body, r.fill, r.edge)
        return g

    def draw_rows(self, t, step=0.12):
        for i, r in enumerate(self.R):
            self.draw(r.body, t + step * i)
            if i == 0:
                self.draw(r.fill, t + step * i + 0.1)
            else:
                self.at(t + step * i + 0.1, 0.3, FadeIn(r.fill), rate=linear)
                self.at(t + step * i + 0.1, 0.55, Create(r.edge))

    def draw_slots(self, t, step=0.1):
        for i, r in enumerate(self.R):
            self.at(t + step * i, 0.5, Create(r.slot))

    def verb(self, i, T, pkey=None, bkey=None):
        """Body and last letter of row i appear at T; returns (body label, piece label)."""
        r, g = self.R[i], self.g
        b = self.rlab(bkey or r.bkey, VS, g.BL + 0.05, r.base, 'l', rev=T)
        p = self.rlab(pkey or r.pkey, VS, g.PX, r.base, 'c', rev=T)
        return b, p

    def swap(self, old, key, t, dur=0.22):
        """Cross-fade a label into a variant anchored at the same place."""
        new = self.lab(key, old.s, old.anchor.get_center(), old.al, op=0.0)
        self.fade(old, t, 0.0, dur)
        self.fade(new, t, 1.0, dur)
        return new

    def note(self, i, key, rev):
        r = self.R[i]
        return self.lab(key, 0.42, (self.g.NR, r.base), 'rb', rev=rev)

    def tool(self, i, key, T):
        r, g = self.R[i], self.g
        c = card(g.SW, g.SH, self.COLOR, TINT[self.COLOR], 0.12, 4).move_to(P(g.SX, r.y))
        lb = self.rlab(key, 0.54, g.SX, r.base, 'c', rev=T)
        grp = VGroup(c, lb.anchor)
        self.add(grp)
        self.at(T, 0.4, FadeIn(grp, shift=DOWN * 0.35), rate=out_cubic)

    def mark_spot(self, key_marked, i):
        """Where the haraka of a marked last letter sits (centre, height), from measure.html's pixel diff."""
        r, m = self.R[i], met(key_marked)
        mk = m.get('mark') or [0.3, 0.2, 0.6, 0.45]
        rx = R_at(r.pkey, VS, self.g.PX, 'c')
        cx = rx - (m['w'] - (mk[0] + mk[2]) / 2) * VS
        cy = r.base + (m['base'] - (mk[1] + mk[3]) / 2) * VS
        return P(cx, cy), (mk[3] - mk[1]) * VS

    def fly(self, ch, src, h0, to, h1, T, dur=0.6, sink=False):
        """A copy of the badge's haraka flies to a letter; with sink it slips behind a weak last letter."""
        m = glyph(ch, self.COLOR, h0).move_to(src)
        self.add(m)
        self.at(T, 1 / FPS, FadeIn(m))
        self.at(T + 1 / FPS, dur, m.animate(path_arc=0.55).move_to(to).scale(h1 / h0), rate=in_out)
        e = T + 1 / FPS + dur
        if sink:
            self.at(e + 0.05, 0.4, m.animate.shift(DOWN * 0.42).set_opacity(0), rate=rate_functions.ease_in_cubic)
            return e + 0.45
        self.at(e, 0.16, FadeOut(m), rate=linear)
        return e


class Types(Rows):
    NAME = 'types'
    SLOT = False
    NOTES = ('t_alif', 't_waw', 't_ya')

    def build(self):
        g = self.rows()
        ky, ks = 3.3, 0.44
        w1, w2 = iw('t_sahih', ks), iw('t_mutall', ks)
        band = 0.46 + 0.14 + w1 + 0.7 + 0.46 + 0.14 + w2
        k1c = band / 2 - 0.23
        k1 = card(0.46, 0.46, ACCENT, TINT[ACCENT], 0.06, 4).move_to(P(k1c, ky))
        k1x = k1c - 0.37
        k2c = k1x - w1 - 0.7 - 0.23
        k2f = RoundedRectangle(width=0.46, height=0.46, corner_radius=0.17, stroke_width=0, fill_color=PAPER,
                               fill_opacity=1).move_to(P(k2c, ky))
        k2 = dashed(0.46, 0.46, ACCENT, 0.17, 4, 12).move_to(P(k2c, ky))
        solid = card(g.PW, g.RH, ACCENT, TINT[ACCENT], 0.1, 5).move_to(P(g.PX, ROW_Y[0]))
        soft = [RoundedRectangle(width=g.PW, height=g.RH, corner_radius=0.34, stroke_width=0, fill_color=TINT[ACCENT],
                                 fill_opacity=1).move_to(P(g.PX, y)) for y in ROW_Y[1:]]
        softe = [dashed(g.PW, g.RH, ACCENT, 0.34, 4.5, 16).move_to(P(g.PX, y)) for y in ROW_Y[1:]]
        self.add(solid, *soft, *softe, k1, k2f, k2)
        kb = ky - (asc('t_sahih') - dsc('t_sahih')) / 2 * ks
        # «وَإِذا كانَ آخِرُهُ حَرْفًا صَحيحًا»: the last piece is solid
        r0 = self.R[0]
        self.draw(r0.body, ws(9, 2))
        self.draw(r0.fill, ws(9, 2) + 0.12)
        self.at(ws(9, 4), 0.4, FadeIn(solid, scale=1.08), rate=out_cubic)
        self.draw(k1, ws(9, 6) - 0.1, 0.4)
        self.lab('t_sahih', ks, (k1x, kb), 'rb', rev=[ws(9, 6), ws(9, 7)])
        self.verb(0, ws(9, 9), pkey='p_bu_a')
        # «وَإِذا كانَ آخِرُهُ حَرْفَ عِلَّةٍ»: three soft last pieces, then their names and their verbs
        for i in (1, 2, 3):
            r = self.R[i]
            T = ws(10, 0) + 0.15 * (i - 1)
            self.draw(r.body, T)
            self.at(T + 0.1, 0.3, FadeIn(r.fill), rate=linear)
            self.at(T + 0.1, 0.55, Create(r.edge))
            T2 = ws(10, 3) + 0.15 * (i - 1)
            self.at(T2, 0.45, FadeIn(soft[i - 1]), rate=linear)
            self.at(T2, 0.6, Create(softe[i - 1]))
        names = (('p_alif_a', 't_alif', 5), ('p_w_a', 't_waw', 7), ('p_y_a', 't_ya', 9))
        for i, (pk, nk, iw_) in enumerate(names, 1):
            r = self.R[i]
            self.rlab(pk, VS, g.PX, r.base, 'c', rev=ws(10, iw_))
            self.note(i, nk, ws(10, iw_) + 0.1)
        self.at(ws(10, 11) - 0.1, 0.4, FadeIn(k2f), rate=linear)
        self.at(ws(10, 11) - 0.1, 0.5, Create(k2))
        self.lab('t_mutall', ks, (k2c - 0.37, kb), 'rb', rev=[ws(10, 11), ws(10, 12)])
        for i, iw_ in ((1, 14), (2, 15), (3, 16)):
            r = self.R[i]
            self.rlab(r.bkey, VS, g.BL + 0.05, r.base, 'l', rev=ws(10, iw_))


class Raf(Rows):
    NAME = 'raf'
    COLOR = RAF
    NOTES = ('n_alif', 'n_waw', 'n_ya', 'n_sukun', 'n_zahira', 'n_muqaddara')

    def build(self):
        g = self.rows()
        bc = P(0, 3.28)
        bd = badge(bc, RAF)
        h0 = 0.4
        mark, bar = badge_mark(DAMMA, RAF, h0, bc)
        self.add(bd, bar, mark)
        self.draw_rows(ws(11, 0))
        # «إِذا لَمْ يُسْبَقْ بِناصِبٍ أَوْ جازِمٍ»: nothing stands before the verb
        self.draw_slots(ws(11, 3))
        self.draw(bd, ws(11, 10) - 0.05, 0.45)
        self.at(ws(11, 10) + 0.1, 0.3, Create(bar))
        self.at(ws(11, 10) + 0.2, 0.35, GrowFromCenter(mark), rate=out_cubic)
        bc = mark.get_center()
        # «تَظْهَرُ عَلى الصَّحيحِ: يَكْتُبُ»
        T = ws(12, 3)
        b, p = self.verb(0, T)
        to, h1 = self.mark_spot('p_bu_raf', 0)
        e = self.fly(DAMMA, bc, h0, to, h1, T + 0.15)
        self.swap(p, 'p_bu_raf', e - 0.06)
        self.note(0, 'n_zahira', e + 0.1)
        # «وَتُقَدَّرُ عَلى المُعْتَلِّ: يَرْضَى، يَدْعُو، يَقْضِي»: the damma slips behind the weak letter
        for i, iw_, ck in ((1, 7, 'p_alif_raf'), (2, 8, 'p_w_raf'), (3, 9, 'p_y_raf')):
            T = ws(12, iw_)
            r = self.R[i]
            b, p = self.verb(i, T)
            e = self.fly(DAMMA, bc, h0, P(g.PX, r.y + g.RH / 2 + 0.22), h1, T + 0.12, sink=True)
            self.swap(p, ck, e - 0.35, 0.3)
            self.note(i, 'n_muqaddara', e - 0.3)


class Nasb(Rows):
    NAME = 'nasb'
    COLOR = NASB
    NOTES = Raf.NOTES

    def build(self):
        g = self.rows()
        bc = P(0, 3.28)
        bd = badge(bc, NASB)
        h0 = 0.3
        mark, bar = badge_mark(FATHA, NASB, h0, bc)
        self.add(bd, bar, mark)
        self.draw_rows(ws(13, 0))
        # «إِذا سَبَقَهُ حَرْفُ نَصْبٍ»: a place before the verb
        self.draw_slots(ws(13, 3))
        self.draw(bd, ws(14, 2) - 0.05, 0.45)
        self.at(ws(14, 2) + 0.1, 0.3, Create(bar))
        self.at(ws(14, 2) + 0.2, 0.35, GrowFromCenter(mark), rate=out_cubic)
        bc = mark.get_center()
        # «لَنْ يَكْتُبَ، لَنْ يَدْعُوَ، لَنْ يَقْضِيَ»: the fatha shows
        for i, il, mk in ((0, 3, 'p_ba_nasb'), (2, 5, 'p_wa_nasb'), (3, 7, 'p_ya_nasb')):
            self.tool(i, 'tl_lan', ws(14, il))
            T = ws(14, il + 1)
            b, p = self.verb(i, T)
            to, h1 = self.mark_spot(mk, i)
            e = self.fly(FATHA, bc, h0, to, h1, T + 0.12)
            self.swap(p, mk, e - 0.06)
            self.note(i, 'n_zahira', e + 0.1)
        # «وَتُقَدَّرُ عَلى الأَلِفِ: لَنْ يَرْضَى»: never on the alif; it slips behind it
        self.tool(1, 'tl_lan', ws(14, 12))
        T = ws(14, 13)
        r = self.R[1]
        b, p = self.verb(1, T)
        _, h1 = self.mark_spot('p_ba_nasb', 0)
        e = self.fly(FATHA, bc, h0, P(g.PX, r.y + g.RH / 2 + 0.22), h1, T + 0.12, sink=True)
        self.swap(p, 'p_alif_nasb', e - 0.35, 0.3)
        self.note(1, 'n_muqaddara', e - 0.3)


class Jazm(Rows):
    NAME = 'jazm'
    COLOR = JAZM
    NOTES = Raf.NOTES

    def build(self):
        g = self.rows()
        sc_c, sk_c = P(0.72, 3.28), P(-0.72, 3.28)
        b1, b2 = badge(sc_c, JAZM), badge(sk_c, JAZM)
        k = 0.42
        big = scissors().scale(k, about_point=ORIGIN).shift(sc_c + P(0.18, 0))
        h0 = 0.32
        sk, bar = badge_mark(SUKUN, JAZM, h0, sk_c)
        self.add(b1, b2, big, bar, sk)
        self.draw_rows(ws(15, 0))
        # «إِذا سَبَقَهُ حَرْفُ جَزْمٍ»: a place before the verb, and the cutting tool
        self.draw_slots(ws(15, 3))
        self.draw(b1, ws(15, 4) - 0.05, 0.45)
        self.at(ws(15, 4) + 0.15, 0.4, FadeIn(big, scale=0.6), rate=out_cubic)
        # «وَعَلامَةُ جَزْمِهِ السُّكونُ»
        self.draw(b2, ws(16, 2) - 0.05, 0.45)
        self.at(ws(16, 2) + 0.1, 0.3, Create(bar))
        self.at(ws(16, 2) + 0.2, 0.35, GrowFromCenter(sk), rate=out_cubic)
        self.tool(0, 'tl_lam', ws(16, 5))
        T = ws(16, 6)
        b, p = self.verb(0, T)
        to, h1 = self.mark_spot('p_bs_jazm', 0)
        e = self.fly(SUKUN, sk.get_center(), h0, to, h1, T + 0.12)
        self.swap(p, 'p_bs_jazm', e - 0.06)
        self.note(0, 'n_sukun', e + 0.1)
        # «وَحَذْفُ حَرْفِ العِلَّةِ»: the scissors open and close once
        self.snip(big, ws(16, 7), 0.3)
        # «لَمْ يَرْضَ، لَمْ يَدْعُ، لَمْ يَقْضِ»: a cut line at the last letter (the scissors snip with it),
        # then the weak letter drops away and the verb closes up
        for i, il, cut, nk in ((1, 12, 'b_rd_cut', 'n_alif'), (2, 14, 'b_dc_cut', 'n_waw'), (3, 16, 'b_qd_cut', 'n_ya')):
            self.tool(i, 'tl_lam', ws(16, il))
            T = ws(16, il + 1)
            r = self.R[i]
            b, p = self.verb(i, T)
            seam = DashedLine(P(g.BL, r.y + g.RH / 2 + 0.16), P(g.BL, r.y - g.RH / 2 - 0.16), dash_length=0.1,
                              dashed_ratio=0.6, stroke_color=JAZM, stroke_width=7)
            self.add(seam)
            self.at(T + 0.3, 0.3, Create(seam), rate=in_out)
            self.snip(big, T + 0.3, 0.15)
            fall = VGroup(r.fill, r.edge, p.anchor)
            self.at(T + 0.7, 0.5, fall.animate.shift(DOWN * 0.55 + LEFT * 0.12).rotate(-0.22).set_opacity(0),
                    rate=rate_functions.ease_in_cubic)
            self.fade(p, T + 0.7, 0.0, 0.32)
            self.swap(b, cut, T + 0.8, 0.24)
            self.at(T + 1.2, 0.3, FadeOut(seam), rate=linear)
            self.note(i, nk, [T + 0.92, T + 1.04])

    def snip(self, big, t, d):
        piv = big[0].get_center()
        self.at(t, d, Rotate(big[1], 0.22, about_point=piv), Rotate(big[2], -0.22, about_point=piv), rate=in_out)
        self.at(t + d, d, Rotate(big[1], -0.22, about_point=piv), Rotate(big[2], 0.22, about_point=piv), rate=in_out)


# ------------------------------------------------------------ recall: the notebook, the countdown, the fix
class Recall(Drawing):
    NAME = 'recall'

    def build(self):
        a = self.t0
        nb_c, nb_w, nb_h = (0, 2.05), 6.6, 2.7
        base = 1.72
        nb = notebook(nb_w, nb_h, nb_c, [2.75 - nb_c[1], base - nb_c[1], 1.0 - nb_c[1]])
        s = 0.76
        sp = 0.26 * s
        W = {k: met(k)['w'] * s for k in ('r_lam', 'r_ans', 'r_alif', 'r_dars', 'r_ans_cut')}
        total = W['r_lam'] + sp + W['r_ans'] + W['r_alif'] + sp + W['r_dars']
        x_lam = total / 2
        x_ans = x_lam - W['r_lam'] - sp
        x_alif = x_ans - W['r_ans']
        x_dars = x_alif - W['r_alif'] - sp
        x_dars2 = x_ans - W['r_ans_cut'] - sp
        top = base + max(asc(k) for k in ('r_lam', 'r_ans', 'r_alif', 'r_dars')) * s
        bot = base - max(dsc(k) for k in ('r_lam', 'r_ans', 'r_alif', 'r_dars')) * s
        hl = Line(P(x_lam + 0.1, bot - 0.1), P(x_dars - W['r_dars'] - 0.1, bot - 0.1), stroke_color=ACCENT, stroke_width=6,
                  stroke_opacity=0.55)
        lm = met('r_lam')
        lam_l, lam_r = x_lam - (lm['w'] - lm['ink'][0]) * s, x_lam - (lm['w'] - lm['ink'][2]) * s
        under = Line(P(lam_r + 0.04, bot - 0.1), P(lam_l - 0.04, bot - 0.1), stroke_color=JAZM, stroke_width=7)
        am = met('r_alif')
        al_l, al_r = x_alif - (am['w'] - am['ink'][0]) * s, x_alif - (am['w'] - am['ink'][2]) * s
        al_t, al_b = base + asc('r_alif') * s, base - dsc('r_alif') * s
        soft = dashed(al_r - al_l + 0.3, al_t - al_b + 0.26, ACCENT, 0.22, 4, 16).move_to(P((al_l + al_r) / 2, (al_t + al_b) / 2))
        rc = P(0, -1.55)
        track = Circle(radius=1.15, stroke_color='#D3DCE7', stroke_width=12).move_to(rc)
        ring = Circle(radius=1.15, stroke_color=ACCENT, stroke_width=12).rotate(PI / 2).move_to(rc)
        check = VMobject(stroke_color=ACCENT, stroke_width=16).set_points_as_corners(
            [rc + P(-0.72, 0.02), rc + P(-0.2, -0.5), rc + P(0.8, 0.66)])
        er = VGroup(RoundedRectangle(width=1.0, height=0.48, corner_radius=0.1, stroke_color=JAZM, stroke_width=3,
                                     fill_color=TINT[JAZM], fill_opacity=1),
                    RoundedRectangle(width=0.42, height=0.48, corner_radius=0.08, stroke_color=SLATE, stroke_width=3,
                                     fill_color=PAPER, fill_opacity=1).shift(LEFT * 0.29))
        er.rotate(-0.3).move_to(P(-4.9, 2.9))
        self.add(nb, hl, under, soft, track, ring, check, er)

        self.draw(nb[0], a, 0.9, in_out)
        self.at(a + 0.3, 0.6, Create(nb[1]), Create(nb[2]), FadeIn(nb[3]))
        lam = self.lab('r_lam', s, (x_lam, base), 'Rb', rev=a + 0.45)
        ans = self.lab('r_ans', s, (x_ans, base), 'Rb', rev=a + 0.57)
        alif = self.lab('r_alif', s, (x_alif, base), 'Rb', rev=a + 0.57)
        dars = self.lab('r_dars', s, (x_dars, base), 'Rb', rev=a + 0.69)
        # «أَيْنَ الخَطَأُ في جُمْلَتِكَ: لَمْ أَنْسى الدَّرْسَ؟»
        self.at(ws(17, 7), ws(17, 9) + 0.4 - ws(17, 7), Create(hl), rate=linear)
        # think: five seconds, the ring runs out, ٥ ٤ ٣ ٢ ١ (one digit per second of the pause)
        k0, k1 = CUES['think']
        self.at(k0 - 0.25, 0.25, FadeOut(hl), rate=linear)
        self.at(k0 - 0.3, 0.3, FadeIn(track), rate=linear)
        self.at(k0 - 0.3, 0.3, Create(ring), rate=out_cubic)
        self.at(k0, k1 - k0, Uncreate(ring), rate=linear)
        keys = ('r_5', 'r_4', 'r_3', 'r_2', 'r_1')[-round(k1 - k0):]
        for i, key in enumerate(keys):
            d = self.lab(key, 1.1, rc, rev=k0 + i)
            self.fade(d, k0 + i + 1 - 1 / FPS, 0.0, 1 / FPS)
        self.at(k1, 0.3, FadeOut(track), rate=linear)
        # «لَمْ» حَرْفُ جَزْمٍ
        lam_j = self.lab('r_lam_j', s, (x_lam, base), 'Rb', op=0.0)
        self.fade(lam, ws(18, 0) + 0.1, 0.0, 0.25)
        self.fade(lam_j, ws(18, 0) + 0.1, 1.0, 0.25)
        self.at(ws(18, 1), 0.4, Create(under), rate=in_out)
        # وَ«أَنْسى» مُعْتَلُّ الآخِرِ
        alif_a = self.lab('r_alif_a', s, (x_alif, base), 'Rb', op=0.0)
        self.fade(alif, ws(18, 3) + 0.1, 0.0, 0.25)
        self.fade(alif_a, ws(18, 3) + 0.1, 1.0, 0.25)
        self.at(ws(18, 4), 0.6, Create(soft))
        # فَتُحْذَفُ الأَلِفُ: the eraser rubs it out
        T = ws(18, 6)
        spot = P((al_l + al_r) / 2, (al_t + al_b) / 2)
        self.at(T, 0.45, er.animate.move_to(spot), rate=in_out)
        self.at(T + 0.45, 0.25, er.animate.shift(RIGHT * 0.22), rate=in_out)
        self.at(T + 0.7, 0.25, er.animate.shift(LEFT * 0.36), rate=in_out)
        self.at(T + 0.95, 0.2, er.animate.shift(RIGHT * 0.14), rate=in_out)
        self.fade(alif_a, T + 0.45, 0.0, 0.55)
        self.at(T + 0.45, 0.55, FadeOut(soft), rate=linear)
        self.at(T + 1.2, 0.45, er.animate.move_to(P(-4.9, 2.9)), rate=in_out)
        # «لَمْ أَنْسَ الدَّرْسَ»!
        self.swap_to(ans, 'r_ans_cut', ws(18, 9), 0.3)
        self.at(ws(18, 9), 0.4, dars.anchor.animate.shift(RIGHT * (x_dars2 - x_dars)), rate=in_out)
        # أَحْسَنْتَ!
        self.at(ws(19, 0), 0.5, Create(check), rate=out_cubic)

    def swap_to(self, old, key, t, dur):
        new = self.lab(key, old.s, old.anchor.get_center(), old.al, op=0.0)
        self.fade(old, t, 0.0, dur)
        self.fade(new, t, 1.0, dur)


# ------------------------------------------------------------ summary symbols (small, 360 × 360)
class Sym(Drawing):
    """The case's haraka on its bar, as on the lesson badges (the summary text names حذف حرف العلة)."""
    COLOR, CH, GH = INK, DAMMA, 2.6

    def build(self):
        T = self.t0
        c = split(Circle(radius=3.3, stroke_color=self.COLOR, stroke_width=26, fill_color=PAPER, fill_opacity=1))
        m, bar = on_bar(self.CH, self.COLOR, self.GH, ORIGIN, 3.0, 0.55, 1.5, 26)
        self.add(c, bar, m)
        self.draw(c, T, 0.45)
        self.at(T + 0.15, 0.3, Create(bar))
        self.at(T + 0.25, 0.4, GrowFromCenter(m), rate=out_cubic)


class SymRaf(Sym):
    NAME, COLOR, CH, GH = 'sym_raf', RAF, DAMMA, 2.6


class SymNasb(Sym):
    NAME, COLOR, CH, GH = 'sym_nasb', NASB, FATHA, 1.9


class SymJazm(Sym):
    NAME, COLOR, CH, GH = 'sym_jazm', JAZM, SUKUN, 2.1
