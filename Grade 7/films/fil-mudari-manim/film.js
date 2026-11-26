// الفعل المضارع with Manim drawings: the Grade 7 lesson film, each lesson screen explained by a drawing.
// Text is HTML: the right column in landscape, above the drawing in portrait. Every word lands on its spoken time
// (voice/eleven/words.json); sections, title cards and colour wipes follow cues.json, shared with tools/mix.py.
// A drawing is a Manim PNG sequence (manim/scenes.py → drawings/<name>/), rendered only where something moves:
// its timing.json maps film time to a frame and carries the Arabic labels, which ride on the drawing as HTML.
import { createFilm, clamp, lerp, ease, prog, $, el } from './lib.js';

const COLORS = { intro: '#EFE9FB', dialogue: '#E4EEF9', lesson: '#FBF4E6', recall: '#E4EEF9', end: '#E6F4EC' };
const WIPE = 0.6;  // colour slide into a section, s
const LIFT = 0.22; // exit of a screen before the next one, s

const R = {};        // DOM refs, built once in setup
const scenes = [];   // { el, a, b, cover, lift }
const reveals = [];  // masked slide-up: { el, t, block }
const rules = [];    // purple underlines and table rules drawn right to left: { el, t, d }
const draws = [];    // Manim drawings: { name, img, segs, fps, frames, labs, sc, cur }
const wins = [];     // blocks shown on [a, b) that lift out at b
const dims = [];     // paragraphs that step back when the next one starts: { el, t }
const TM = {};       // drawings/<name>/timing.json
let P = false, VMIN = 10.8, SQ = 900, TL = [], CUES = null;
const W = [];        // W[line][word] = { text, start, end }

const ws = (n, i) => W[n][i].start;
const lineAt = n => TL.find(r => r.n === n);

// '{raf:بُ}' → <span class="raf">بُ</span>
const mk = s => s.replace(/\{(\w+):([^}]*)\}/g, '<span class="$1">$2</span>');
// split into words, keeping each {cls:...} group on every word it covers
const split = s => s.replace(/\{(\w+):([^}]*)\}/g, (m, c, x) => x.split(' ').map(y => `{${c}:${y}}`).join(' ')).split(' ');
const strip = x => x.replace(/[،:.]$/, '');

function mask(parent, t, cls) {
  const m = el('span', 'w' + (cls ? ' ' + cls : ''), parent);
  const i = el('span', 'wi', m);
  reveals.push({ el: i, t });
  return i;
}
function word(parent, html, t, cls) { const i = mask(parent, t, cls); i.innerHTML = mk(html); return i; }
// words of html revealed from t, `step` apart, or at the times in an array
function words(parent, html, t, step = 0.07, cls) {
  split(html).forEach((x, j) => {
    if (j) parent.append(' ');
    word(parent, x, Array.isArray(t) ? t[j] : t + j * step, cls);
  });
}
// spoken words i0..i1 of script line n, each at its own time; fmt may restyle a word
function spoken(parent, n, i0, i1, fmt = (i, x) => x) {
  for (let i = i0; i <= i1; i++) {
    if (i > i0) parent.append(' ');
    word(parent, fmt(i, W[n][i].text), ws(n, i));
  }
}
function seq(parent, items) {
  items.forEach(([html, t, cls], j) => { if (j) parent.append(' '); word(parent, html, t, cls); });
}
function bmask(parent, t, html) {
  const m = el('div', 'bm', parent);
  const i = el('div', 'bi', m);
  i.innerHTML = mk(html);
  reveals.push({ el: i, t, block: true });
  return i;
}
function scene(id, a, b, o = {}) {
  const s = el('section', 'scene', $('#stage'));
  s.id = id;
  scenes.push({ el: s, a, b, cover: o.cover ?? Infinity, lift: !!o.lift });
  return s;
}
const blk = (parent, cls) => el('div', 'blk ' + cls, parent);
const para = (parent, cls) => el('div', 'p' + (cls ? ' ' + cls : ''), parent);
function rule(parent, t, d = 0.5) { const r = el('span', 'rule', parent); rules.push({ el: r, t, d }); return r; }
function title(s, html, t, cls) {
  const h = el('h2', 'ttl' + (cls ? ' ' + cls : ''), s);
  words(h, html, t, 0.08);
  rule(h, t + 0.2);
}

// ------------------------------------------------------------ drawings
// A label is built as manim/measure.html measured it (one masked word per .w/.wi), so its metrics hold here.
function drawing(s, name, cls = 'draw', parent = s) {
  const tm = TM[name];
  const box = el('div', cls, parent);
  const img = el('img', null, box);
  img.alt = '';
  const labs = tm.labels.map(l => {
    const e = el('div', 'lab' + (l.wt === 400 ? ' n400' : '') + (l.cls ? ' ' + l.cls : ''), box);
    e.style.setProperty('--s', l.s);
    l.words.forEach((x, j) => {
      if (j) e.append(' ');
      const wi = el('span', 'wi', el('span', 'w', e));
      wi.innerHTML = x;
      // rev: one time per word, or the first word's time; null = shown as soon as the drawing shows it
      if (l.rev != null) reveals.push({ el: wi, t: Array.isArray(l.rev) ? l.rev[Math.min(j, l.rev.length - 1)] : l.rev + j * 0.08 });
    });
    // the point of the label that the track positions: ink left/centre/right or box right edge; ink centre or baseline
    const rx = { l: l.ink[0], c: (l.ink[0] + l.ink[2]) / 2, r: l.ink[2], R: l.w }[l.al[0]];
    const ry = { c: (l.ink[1] + l.ink[3]) / 2, b: l.base }[l.al[1]];
    return { e, rx, ry, s: l.s, tr: l.tr };
  });
  const d = { name, box, img, segs: tm.segs, fps: tm.fps, frames: tm.frames, labs, sc: scenes.find(x => x.el === s), cur: -1 };
  draws.push(d);
  return d;
}
const src = (d, f) => `drawings/${d.name}/${String(f + 1).padStart(4, '0')}.png`;
// frames exist only inside segments [t0, f0, n]; between them the last frame holds
function frameAt(d, t) {
  let g = d.segs[0];
  for (const x of d.segs) { if (x[0] <= t + 1e-6) g = x; else break; }
  return g[1] + clamp(Math.floor((t - g[0]) * d.fps + 1e-6), 0, g[2] - 1);
}
const fetched = new Set();
function paintDrawing(d, t, preview) {
  const f = frameAt(d, t), u = SQ / 8;
  for (const l of d.labs) {
    let k = 0;
    while (k + 1 < l.tr.length && l.tr[k + 1][0] <= f) k++;
    const [, x, y, sc, op] = l.tr[k], px = l.s * u;
    l.e.style.display = op > 0 ? '' : 'none';
    // never quite 1: a label always paints through its own opacity layer, so a label that has just faded in
    // rasters exactly like one painted fresh (at 1 Chrome switched paths and kept a pixel from the cross-fade)
    l.e.style.opacity = String(Math.min(op, 0.999));
    l.e.style.transformOrigin = `${l.rx * px}px ${l.ry * px}px`;
    l.e.style.transform = `translate(${(x + 4) * u - l.rx * px}px, ${(4 - y) * u - l.ry * px}px) scale(${sc})`;
  }
  if (preview) { // warm the cache for the next second while playing
    for (let g = f + 1; g < Math.min(d.frames, f + 31); g++) {
      const v = src(d, g);
      if (!fetched.has(v)) { fetched.add(v); new Image().src = v; }
    }
  }
  if (f === d.cur) return null;
  d.cur = f;
  d.img.src = src(d, f);
  return d.img.decode().catch(() => {});
}

// ------------------------------------------------------------ scenes
function buildIntro(end) {
  const s = scene('intro', 0, end + WIPE, { cover: end });
  drawing(s, 'intro');
  spoken(blk(s, 'greet'), 1, 0, 3);
}

function buildCard(id, c, b) {
  const s = scene(id, c.t, b, { lift: true });
  s.classList.add('card');
  words(el('div', 'word', s), c.card, c.t + 0.32, 0.12);  // after the wipe has crossed the middle
  rule(s, c.t + 0.5);
}

function buildDialogue(a, end) {
  const s = scene('dlg', a, end + WIPE, { cover: end });
  drawing(s, 'dialogue');
  R.lines = [];
  for (const n of TL.filter(r => r.scene === 2).map(r => r.n)) {
    const row = lineAt(n);
    const box = blk(s, 'ln ' + (row.who === 'salem' ? 'r' : 'l'));
    word(el('div', 'nm', box), row.name, row.start - 0.15);
    spoken(el('div', 'tx', box), n, 0, W[n].length - 1);
    R.lines.push({ el: box, s: row.start, h: 0 });
  }
}

function buildDef(a, b) {
  const s = scene('def', a, b, { lift: true });
  drawing(s, 'definition');
  title(s, 'التَّعْريفُ', a + 0.05);
  const c = blk(s, 'col');
  spoken(para(c, 'lead'), 7, 0, 8, (i, x) => (i >= 6 ? `{b:${x}}` : x));
  spoken(para(c), 7, 9, 13, (i, x) => (i === 10 || i >= 12 ? `{a:${x.replace('،', '')}}` : x));
  const ex = para(c, 'ex');
  word(el('span', 'pre', ex), 'مِثْلُ:', ws(7, 14));
  ex.append(' ');
  word(el('span', 'big', ex), 'يَكْتُبُ', ws(7, 15));
}

function buildLetters(a, b) {
  const s = scene('letters', a, b, { lift: true });
  drawing(s, 'letters');
  title(s, 'أَحْرُفُ المُضارَعَةِ', a + 0.05);
  spoken(para(blk(s, 'col'), 'lead'), 8, 0, 7, (i, x) => (i === 3 || i === 4 ? `{b:${x}}` : i === 7 ? `{a:${x}}` : x));
}

function buildTypes(a, b) {
  const s = scene('types', a, b, { lift: true });
  drawing(s, 'types');
  title(s, 'صَحيحُ الآخِرِ وَمُعْتَلُّ الآخِرِ', a + 0.05, 'sm');
  const c = blk(s, 'col');
  const p9 = para(c);
  spoken(p9, 9, 0, 9, (i, x) => (i === 6 || i === 7 ? `{b:${x}}` : x));
  dims.push({ el: p9, t: lineAt(10).start - 0.1 });
  spoken(para(c), 10, 0, 16, (i, x) => (i === 11 || i === 12 ? `{b:${x}}` : x));
}

function buildRaf(a, b) {
  const s = scene('raf', a, b, { lift: true });
  s.classList.add('cs');
  drawing(s, 'raf');
  title(s, 'الرَّفْعُ', a + 0.05, 'raf');
  const c = blk(s, 'col');
  spoken(para(c), 11, 2, 7, (i, x) => strip(x));
  seq(para(c, 'sign'), [['{g:عَلامَةُ}', ws(11, 8)], ['{g:رَفْعِهِ:}', ws(11, 9)], ['{raf:الضَّمَّةُ}', ws(11, 10), 'b']]);
  const sub = para(c, 'sub');
  spoken(el('div', null, sub), 12, 0, 2, (i, x) => strip(x));
  spoken(el('div', null, sub), 12, 4, 6, (i, x) => strip(x));
}

function buildNasb(a, b) {
  const s = scene('nasb', a, b, { lift: true });
  s.classList.add('cs');
  drawing(s, 'nasb');
  title(s, 'النَّصْبُ', a + 0.05, 'nasb');
  const c = blk(s, 'col');
  spoken(para(c), 13, 1, 4, (i, x) => (i >= 3 ? `{nasb:${strip(x)}}` : x));
  const tools = para(c, 'tools nasb');
  [['أَنْ', 6], ['لَنْ', 7], ['كَيْ', 8], ['إِذَنْ', 9], ['حَتَّى', 10]].forEach(([x, i]) => word(el('span', null, tools), x, ws(13, i)));
  words(el('span', null, tools), 'لامُ التَّعْليلِ', [ws(13, 11), ws(13, 12)]);
  seq(para(c, 'sign'), [['{g:عَلامَةُ}', ws(14, 0)], ['{g:نَصْبِهِ:}', ws(14, 1)], ['{nasb:الفَتْحَةُ}', ws(14, 2), 'b']]);
  spoken(para(c, 'sub'), 14, 9, 11, (i, x) => strip(x));
}

function buildJazm(a, end) {
  const s = scene('jazm', a, end + WIPE, { cover: end });
  s.classList.add('cs');
  drawing(s, 'jazm');
  title(s, 'الجَزْمُ', a + 0.05, 'jazm');
  const c = blk(s, 'col');
  spoken(para(c), 15, 1, 4, (i, x) => (i >= 3 ? `{jazm:${strip(x)}}` : x));
  const tools = para(c, 'tools jazm');
  word(el('span', null, tools), 'لَمْ', ws(15, 5));
  word(el('span', null, tools), 'لَمَّا', ws(15, 6));
  words(el('span', null, tools), 'لا النَّاهِيَةُ', [ws(15, 7), ws(15, 8)]);
  words(el('span', null, tools), 'لامُ الأَمْرِ', [ws(15, 9), ws(15, 10)]);
  const sign = para(c, 'sign');
  seq(el('div', null, sign), [['{g:عَلامَةُ}', ws(16, 0)], ['{g:جَزْمِهِ:}', ws(16, 1)], ['{jazm:السُّكونُ}', ws(16, 2), 'b'],
    ['{g:في}', ws(16, 3)], ['{g:الصَّحيحِ}', ws(16, 4)]]);
  seq(el('div', null, sign), [['{g:وَ}{jazm:حَذْفُ}', ws(16, 7), 'b'], ['{jazm:حَرْفِ}', ws(16, 8), 'b'], ['{jazm:العِلَّةِ}', ws(16, 9), 'b'],
    ['{g:في}', ws(16, 10)], ['{g:المُعْتَلِّ}', ws(16, 11)]]);
}

function buildRecall(a, end) {
  const s = scene('recall', a, end + WIPE, { cover: end });
  drawing(s, 'recall');
  spoken(blk(s, 'q'), 17, 0, 6, (i, x) => (i === 6 ? x.replace(':', '؟') : x));

  const [k0, k1] = CUES.think;
  const think = blk(s, 'think');
  words(el('div', 'tx', think), 'فَكِّرْ قَبْلَ أَنْ يُجيبَ سالِمٌ', k0 + 0.05, 0.08);
  wins.push({ el: think, a: k0, b: k1 });

  const ans = blk(s, 'ans');
  const row = lineAt(18);
  word(el('div', 'nm', ans), row.name, row.start - 0.15);
  spoken(el('div', 'tx', ans), 18, 0, W[18].length - 1);
  wins.push({ el: ans, a: row.start - 0.2, b: ws(19, 0) - 0.03 });
  word(blk(s, 'bravo'), 'أَحْسَنْتَ!', ws(19, 0));
}

function buildEnd(a) {
  const s = scene('end', a, Infinity);
  words(blk(s, 'bye'), 'إِلى اللِّقاءِ', [ws(21, 2), ws(21, 3)]);
  rule(blk(s, 'rl'), ws(21, 3) + 0.4);
  words(blk(s, 'ref'), 'المَرْجِعُ: لُغَتي الجَميلَةُ، الصَّفُّ السَّابِعُ، الفَصْلُ الأَوَّلُ، ص ١٢٦–١٥٥ و١٧١', a + 0.1, 0.03);
}

// ------------------------------------------------------------ measuring (setup only, before any transform)
function measure() {
  SQ = $('.draw').getBoundingClientRect().width;
  R.lines.forEach(l => { l.h = l.el.offsetHeight / VMIN; });
  const stack = ls => ls.reduce((h, l) => h + l.h + 3.2, -3.2);
  const room = P ? 74 : 84;  // the text area beside (landscape) or above (portrait) the drawing
  R.maxLines = 4;
  const fits = m => R.lines.every((l, k) => stack(R.lines.slice(k, k + m)) <= room);
  while (R.maxLines > 2 && !fits(R.maxLines)) R.maxLines--;
  R.mid = P ? 46 : 50;
}

// ------------------------------------------------------------ painting helpers
function win(e, t, a, b) {
  e.style.display = t >= a && t < b ? '' : 'none';
  const k = prog(t, b - 0.2, 0.2, ease.inCubic);
  e.style.opacity = String(1 - k);
  e.style.transform = `translateY(${-2.5 * k}vmin)`;
}

function paintDialogue(t) {
  const L = R.lines, gap = 3.2, max = R.maxLines;
  const p = L.map(l => prog(t, l.s - 0.15, 0.55, ease.outCubic));
  const r = L.map((l, k) => (k + max < L.length ? p[k + max] : 0));
  const w = L.map((l, k) => p[k] * (1 - r[k]));
  const S = L.reduce((h, l, k) => h + w[k] * (l.h + gap), 0) - gap;
  let y = R.mid - Math.max(0, S) / 2;
  L.forEach((l, k) => {
    const top = y - r[k] * (l.h + gap);
    y += w[k] * (l.h + gap);
    const dim = k + 1 < L.length ? lerp(1, 0.5, p[k + 1]) : 1; // older lines step back
    l.el.style.transform = `translateY(${top}vmin)`;
    l.el.style.opacity = String((1 - r[k]) * dim);
  });
}

createFilm({
  fps: 60,
  width: 1920,
  height: 1080,
  duration: 134.275,
  audio: 'audio.wav',  // made by tools/mix.py
  beats: 'beats.json',

  async setup(ctx) {
    P = innerHeight > innerWidth;
    VMIN = Math.min(innerWidth, innerHeight) / 100;
    document.body.classList.add(P ? 'P' : 'L');
    const get = async u => (await fetch(u, { cache: 'no-store' })).json();
    const names = ['intro', 'dialogue', 'definition', 'letters', 'types', 'raf', 'nasb', 'jazm', 'recall'];
    let words, tms;
    [TL, CUES, words, tms] = await Promise.all([get('voice/eleven/timeline.json'), get('cues.json'), get('voice/eleven/words.json'),
      Promise.all(names.map(n => get(`drawings/${n}/timing.json`)))]);
    names.forEach((n, i) => { TM[n] = tms[i]; });
    for (const w of words) (W[w.n] ||= [])[w.i] = w;
    R.bg = $('#bg');
    R.wipe = $('#wipe');
    R.slides = CUES.slides.map(s => ({ t: s.t, color: COLORS[s.section] }));

    // screen windows, mirrored in manim/scenes.py (START): a drawing's first frame is its screen's first frame
    const [, dl, ls, rc, en] = CUES.slides;
    const cut = n => lineAt(n).start - 0.2;  // lesson screens change just before their first line
    const l0 = ls.cardEnd - 0.057;
    buildIntro(dl.t);
    buildDialogue(dl.t, ls.t);  // one line: no title card, the dialogue opens with its wipe
    buildCard('card2', ls, l0);
    buildDef(l0, cut(8));
    buildLetters(cut(8), cut(9));
    buildTypes(cut(9), cut(11));
    buildRaf(cut(11), cut(13));
    buildNasb(cut(13), cut(15));
    buildJazm(cut(15), rc.t);
    buildRecall(rc.t, en.t);
    buildEnd(en.t);

    await document.fonts.load('400 40px Naskh');
    await document.fonts.load('700 40px Naskh');
    await document.fonts.ready;
    measure();
    // preview only: a resize to the other orientation reloads at the same time; the same orientation re-measures
    if (!ctx.RENDER) addEventListener('resize', () => {
      if ((innerHeight > innerWidth) !== P) { location.search = `?t=${window.preview.t.toFixed(3)}`; return; }
      VMIN = Math.min(innerWidth, innerHeight) / 100;
      SQ = parseFloat(getComputedStyle(document.body).getPropertyValue('--sq')) * VMIN;
      window.seek(window.preview.t);
    });
  },

  paint(t, ctx) {
    // ---- background: each section's colour slides in from the right
    let i = 0;
    while (i + 1 < R.slides.length && R.slides[i + 1].t <= t) i++;
    const p = i ? prog(t, R.slides[i].t, WIPE, ease.inOutCubic) : 1;
    R.bg.style.background = p < 1 ? R.slides[i - 1].color : R.slides[i].color;
    R.wipe.style.background = R.slides[i].color;
    R.wipe.style.clipPath = `inset(0 0 0 ${p < 1 ? (1 - p) * 100 : 100}%)`;

    // ---- scenes: shown on [a, b), under the wipe once covered, lift out; no drift, so a finished drawing holds still
    for (const s of scenes) {
      s.on = t >= s.a && t < s.b;
      s.el.style.display = s.on ? '' : 'none';
      s.el.style.zIndex = t >= s.cover ? '1' : '3';
      const lk = s.lift ? prog(t, s.b - LIFT, LIFT, ease.inCubic) : 0;
      s.el.style.transform = `translateY(${-3 * lk}vmin)`;
      s.el.style.opacity = String(1 - lk);
    }

    for (const r of reveals) {
      const k = prog(t, r.t - 0.06, 0.42, ease.outExpo);
      r.el.style.transform = r.block ? `translateY(calc(${(1 - k) * 100}% + ${(1 - k) * 1.2}em))` : `translateY(${(1 - k) * 2.6}em)`;
    }
    for (const r of rules) r.el.style.transform = `scaleX(${prog(t, r.t, r.d, ease.outCubic)})`;
    for (const d of dims) d.el.style.opacity = String(lerp(1, 0.55, prog(t, d.t, 0.5, ease.inOutCubic)));
    for (const w of wins) win(w.el, t, w.a, w.b);

    paintDialogue(t);

    // ---- drawings: the frame for t (decoded before the screenshot) and the labels on their tracks
    const wait = [];
    for (const d of draws) if (d.sc.on) wait.push(paintDrawing(d, t, !ctx.RENDER));
    return Promise.all(wait);
  },
});
