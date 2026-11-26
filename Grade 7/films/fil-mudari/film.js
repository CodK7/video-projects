// الفعل المضارع: Grade 7 lesson film. Every word lands on its spoken time (voice/eleven/words.json);
// sections, title cards and colour wipes follow cues.json, which tools/mix.py shares for the whooshes.
// One film for both orientations: setup() reads the viewport and builds the portrait or landscape layout.
import { createFilm, clamp, lerp, ease, prog, $, el } from './lib.js';

const COLORS = { intro: '#EFE9FB', dialogue: '#E4EEF9', lesson: '#FBF4E6', recall: '#E4EEF9', summary: '#E6F4EC' };
const INK = '#1E293B', JAZM = '#B23A0C', ACCENT = '#6D28D9';
const WIPE = 0.6;  // colour slide into a section, s
const LIFT = 0.22; // exit of a screen before the next one, s

const R = {};        // DOM refs, built once in setup
const scenes = [];   // { el, a, b, cover, lift, span }
const reveals = [];  // masked slide-up: { el, t, block }
const rules = [];    // purple underlines and table rules drawn right to left: { el, t, d }
const drops = [];    // weak letter struck and slid out (jazm, recall)
const marks = [];    // dotted damma / fatha over a weak ending
let P = false, VMIN = 10.8, SW = 177.78, TL = [], CUES = null;
const W = [];        // W[line][word] = { text, start, end }

const ws = (n, i) => W[n][i].start;
const lineAt = n => TL.find(r => r.n === n);

// '{raf:بُ}' → <span class="raf">بُ</span>
const mk = s => s.replace(/\{(\w+):([^}]*)\}/g, '<span class="$1">$2</span>');
// split into words, keeping each {cls:...} group on every word it covers
const split = s => s.replace(/\{(\w+):([^}]*)\}/g, (m, c, x) => x.split(' ').map(y => `{${c}:${y}}`).join(' ')).split(' ');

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
}
function scene(id, a, b, o = {}) {
  const s = el('section', 'scene', $('#stage'));
  s.id = id;
  scenes.push({ el: s, a, b, cover: o.cover ?? Infinity, lift: !!o.lift });
  return s;
}
const blk = (parent, cls) => el('div', 'blk ' + cls, parent);
function rule(parent, t, d = 0.5) { const r = el('span', 'rule', parent); rules.push({ el: r, t, d }); return r; }
function title(s, html, t, cls) {
  const h = el('h2', 'ttl' + (cls ? ' ' + cls : ''), s);
  words(h, html, t, 0.08);
  rule(h, t + 0.2);
}
// weak verb whose last letter is struck and slides out: layer A = full verb, layer B = verb after the cut
function drop(parent, a, wk, b, T) {
  const wi = mask(parent, T);
  const A = el('span', null, wi);
  A.innerHTML = mk(a) + `<span class="wk">${wk}</span>`;
  const B = el('span', 'lyB', wi);
  B.innerHTML = mk(b);
  const st = el('span', 'st', wi);
  const fl = el('span', 'fl', wi);
  fl.textContent = '‍' + wk; // ZWJ keeps the joined (final) form of the letter
  const d = { wi, A, B, wk: A.querySelector('.wk'), st, fl, hi: null, strike: T + 0.25, out: T + 0.55 };
  drops.push(d);
  return d;
}
function mark(wi, cls, kind, T) {
  marks.push({ wi, cls, kind, T, el: el('span', (kind === 'ring' ? 'ring ' : 'fbar ') + cls, wi) });
}

// ------------------------------------------------------------ scenes
function buildIntro(end) {
  const s = scene('intro', 0, end + WIPE, { cover: end });
  R.greet = blk(s, 'greet');
  spoken(R.greet, 1, 0, 3);
  words(blk(s, 'title'), 'الفِعْلُ المُضارِعُ', [ws(2, 6), ws(2, 7)]);
  const list = blk(s, 'list');
  [['١', 'التَّعْريفُ وَأَحْرُفُ المُضارَعَةِ', ws(2, 8), 0.07],
   ['٢', 'صَحيحُ الآخِرِ وَمُعْتَلُّ الآخِرِ', ws(2, 9), 0.07],
   ['٣', '{raf:الرَّفْعُ}، {nasb:النَّصْبُ}، {jazm:الجَزْمُ}', ws(2, 10), 0.4]].forEach(([n, html, t, step]) => {
    const it = el('div', 'it', list);
    word(it, n, t, 'num');
    words(it, html, t + 0.08, step);
  });
}

function buildCard(id, c, b) {
  const s = scene(id, c.t, b, { lift: true });
  s.classList.add('card');
  words(el('div', 'word', s), c.card, c.t + 0.32, 0.12);  // after the wipe has crossed the middle
  rule(s, c.t + 0.5);
}

function buildDialogue(a, end) {
  const s = scene('dlg', a, end + WIPE, { cover: end });
  R.lines = [];
  for (let n = 3; n <= 6; n++) {
    const row = lineAt(n);
    const box = blk(s, 'ln ' + (row.who === 'salem' ? 'r' : 'l'));
    word(el('div', 'nm', box), row.name, row.start - 0.15);
    spoken(el('div', 'tx', box), n, 0, W[n].length - 1);
    R.lines.push({ el: box, s: row.start, h: 0 });
  }
}

function buildDef(a, b) {
  const s = scene('def', a, b, { lift: true });
  title(s, 'التَّعْريفُ', a + 0.05);
  const se = blk(s, 'sent');
  spoken(se, 7, 0, 8, (i, x) => (i >= 6 ? `{b:${x}}` : x));
  const ex2 = el('div', null, se);
  ex2.style.cssText = 'font-size:.9em;margin-top:1.6vmin';
  spoken(ex2, 7, 9, 13, (i, x) => (i === 10 || i >= 12 ? `{a:${x.replace('،', '')}}` : x));
  const ex = blk(s, 'ex');
  word(el('span', 'lab', ex), 'مِثْلُ:', ws(7, 14));
  word(el('span', 'big', ex), 'يَكْتُبُ', ws(7, 15));
}

function buildLetters(a, b) {
  const s = scene('letters', a, b, { lift: true });
  title(s, 'أَحْرُفُ المُضارَعَةِ', a + 0.05);
  spoken(blk(s, 'cap'), 8, 0, 6, (i, x) => (i === 3 || i === 4 ? `{b:${x}}` : x));
  const gap = P ? 21 : 34, close = 8.5;
  const times = [ws(8, 3), ws(8, 4), ws(8, 5), ws(8, 5) + 0.6];
  R.letters = { tj: ws(8, 7), lts: [] };
  ['نَ', 'أَ', 'يَ', 'تَ'].forEach((c, i) => {
    const dx = (1.5 - i) * gap; // first letter on the right
    const lt = el('div', 'lt', s);
    lt.style.left = `calc(50% + ${dx}vmin)`;
    word(lt, c, times[i]);
    const ex = el('div', 'exw', s);
    ex.style.left = `calc(50% + ${dx}vmin)`;
    ex.style.transform = 'translateX(-50%)';
    word(ex, `{a:${c}}كْتُبُ`, times[i] + 0.1);
    R.letters.lts.push({ el: lt, dx, fx: (1.5 - i) * close });
  });
  R.letters.join = el('div', 'join', s, 'نَأَيْتُ');
}

function buildTypes(a, b) {
  const s = scene('types', a, b, { lift: true });
  title(s, 'صَحيحُ الآخِرِ وَمُعْتَلُّ الآخِرِ', a + 0.05);
  const cs = blk(s, 'col s');
  words(el('span', 'hd', cs), 'صَحيحُ الآخِرِ', ws(9, 4));
  word(el('span', 'vb', cs), 'يَكْتُ{a:بُ}', ws(9, 9));
  const ck = blk(s, 'col k');
  words(el('span', 'hd', ck), 'مُعْتَلُّ الآخِرِ', ws(10, 3));
  const row = el('div', 'row', ck);
  [['يَرْضَ{a:ى}', 'الأَلِفُ', 5, 14], ['يَدْعُ{a:و}', 'الواوُ', 7, 15], ['يَقْضِ{a:ي}', 'الياءُ', 9, 16]].forEach(([v, lb, il, iv]) => {
    const sl = el('div', 'sl', row);
    word(el('span', 'vb', sl), v, ws(10, iv));
    word(el('span', 'lb', sl), lb, ws(10, il));
  });
}

// the four verbs keep the same place on the raf, nasb and jazm screens
function slot(s, i, top, label) {
  const x = P ? 7 + 86 * (i % 2 ? 0.75 : 0.25) : 9 + (SW - 18) * (i + 0.5) / 4;
  const y = P ? top + Math.floor(i / 2) * 30 : top;
  const sl = blk(s, 'slot');
  sl.style.right = x + 'vmin';
  sl.style.top = y + 'vmin';
  const vb = el('div', 'vb', sl);
  const lb = el('div', 'lb', sl);
  if (label) words(lb, label[0], label[1]);
  return vb;
}
const strip = x => x.replace(/[،:]$/, '');

function buildRaf(a, b) {
  const s = scene('raf', a, b, { lift: true });
  s.classList.add('cs');
  title(s, 'الرَّفْعُ', a + 0.05, 'raf');
  spoken(blk(s, 'cond'), 11, 2, 7, (i, x) => strip(x));
  seq(blk(s, 'sign'), [['{g:عَلامَةُ}', ws(11, 8)], ['{g:رَفْعِهِ:}', ws(11, 9)], ['{raf:الضَّمَّةُ}', ws(11, 10), 'b']]);
  const top = P ? 102 : 57;
  word(slot(s, 0, top, ['ظاهِرَةٌ', ws(12, 3) + 0.3]), 'يَكْتُ{raf:بُ}', ws(12, 3));
  [['يَرْضَ{raf:ى}', 7], ['يَدْعُ{raf:و}', 8], ['يَقْضِ{raf:ي}', 9]].forEach(([v, iw], j) => {
    const T = ws(12, iw);
    mark(word(slot(s, j + 1, top, ['مُقَدَّرَةٌ', T + 0.3]), v, T), 'raf', 'ring', T + 0.3);
  });
}

function buildNasb(a, b) {
  const s = scene('nasb', a, b, { lift: true });
  s.classList.add('cs');
  title(s, 'النَّصْبُ', a + 0.05, 'nasb');
  spoken(blk(s, 'cond'), 13, 1, 4, (i, x) => (i >= 3 ? `{nasb:${strip(x)}}` : x));
  const tools = blk(s, 'tools nasb');
  [['أَنْ', 6], ['لَنْ', 7], ['كَيْ', 8], ['إِذَنْ', 9], ['حَتَّى', 10]].forEach(([x, i]) => word(el('span', null, tools), x, ws(13, i)));
  words(el('span', null, tools), 'لامُ التَّعْليلِ', [ws(13, 11), ws(13, 12)]);
  seq(blk(s, 'sign'), [['{g:عَلامَةُ}', ws(14, 0)], ['{g:نَصْبِهِ:}', ws(14, 1)], ['{nasb:الفَتْحَةُ}', ws(14, 2), 'b']]);
  const top = P ? 102 : 57;
  [[0, 'يَكْتُ{nasb:بَ}', 3], [2, 'يَدْعُ{nasb:وَ}', 5], [3, 'يَقْضِ{nasb:يَ}', 7]].forEach(([k, v, il]) => {
    seq(slot(s, k, top, ['ظاهِرَةٌ', ws(14, il + 1) + 0.3]), [['{nasb:لَنْ}', ws(14, il)], [v, ws(14, il + 1)]]);
  });
  const vb = slot(s, 1, top, ['مُقَدَّرَةٌ', ws(14, 9)]);
  word(vb, '{nasb:لَنْ}', ws(14, 12));
  vb.append(' ');
  const T = ws(14, 13);
  mark(word(vb, 'يَرْضَ{nasb:ى}', T), 'nasb', 'fbar', T + 0.3);
}

function buildJazm(a, end) {
  const s = scene('jazm', a, end + WIPE, { cover: end });
  s.classList.add('cs');
  title(s, 'الجَزْمُ', a + 0.05, 'jazm');
  spoken(blk(s, 'cond'), 15, 1, 4, (i, x) => (i >= 3 ? `{jazm:${strip(x)}}` : x));
  const tools = blk(s, 'tools jazm');
  word(el('span', null, tools), 'لَمْ', ws(15, 5));
  word(el('span', null, tools), 'لَمَّا', ws(15, 6));
  words(el('span', null, tools), 'لا النَّاهِيَةُ', [ws(15, 7), ws(15, 8)]);
  words(el('span', null, tools), 'لامُ الأَمْرِ', [ws(15, 9), ws(15, 10)]);
  seq(blk(s, 'sign'), [['{g:عَلامَةُ}', ws(16, 0)], ['{g:جَزْمِهِ:}', ws(16, 1)], ['{jazm:السُّكونُ}', ws(16, 2), 'b'],
    ['{g:أَوْ}', ws(16, 7)], ['{jazm:حَذْفُ}', ws(16, 7), 'b'], ['{jazm:حَرْفِ}', ws(16, 8), 'b'], ['{jazm:العِلَّةِ}', ws(16, 9), 'b']]);
  const top = P ? 102 : 57;
  seq(slot(s, 0, top, ['السُّكونُ', ws(16, 6) + 0.3]), [['{jazm:لَمْ}', ws(16, 5)], ['يَكْتُ{jazm:بْ}', ws(16, 6)]]);
  [['يَرْضَ', 'ى', 'يَرْ{jazm:ضَ}', 'حُذِفَتِ الأَلِفُ', 12], ['يَدْعُ', 'و', 'يَدْ{jazm:عُ}', 'حُذِفَتِ الواوُ', 14],
   ['يَقْضِ', 'ي', 'يَقْ{jazm:ضِ}', 'حُذِفَتِ الياءُ', 16]].forEach(([a1, wk, b1, lb, il], j) => {
    const T = ws(16, il + 1);
    const vb = slot(s, j + 1, top, [lb, T + 0.75]);
    word(vb, '{jazm:لَمْ}', ws(16, il));
    vb.append(' ');
    drop(vb, a1, wk, b1, T);
  });
}

function buildRecall(a, end) {
  const s = scene('recall', a, end + WIPE, { cover: end });
  spoken(blk(s, 'q'), 17, 0, 6, (i, x) => (i === 6 ? x.replace(':', '؟') : x));
  const big = blk(s, 'big');
  const t0 = a + 0.35;
  word(big, '{lam:لَمْ}', t0);
  big.append(' ');
  const d = drop(big, 'أَنْس', 'ى', 'أَنْ{jazm:سَ}', t0 + 0.12);
  Object.assign(d, { hi: ws(18, 3), strike: ws(18, 6), out: ws(18, 7) });
  big.append(' ');
  word(big, 'الدَّرْسَ', t0 + 0.24);
  R.lam = big.querySelector('.lam');

  const [k0, k1] = CUES.think;
  R.think = blk(s, 'think');
  words(el('div', 'tx', R.think), 'فَكِّرْ قَبْلَ أَنْ يُجيبَ سالِمٌ', k0 + 0.05, 0.08);
  R.thinkWin = [k0, k1];
  R.digits = ['٣', '٢', '١'].map((c, i) => ({ el: el('div', 'digit', s, c), t: k0 + i, e: k0 + i + 1 }));

  R.ans = blk(s, 'ans');
  const row = lineAt(18);
  word(el('div', 'nm', R.ans), row.name, row.start - 0.15);
  spoken(el('div', 'tx', R.ans), 18, 0, W[18].length - 1);
  R.ansWin = [row.start - 0.2, ws(19, 0) - 0.03];
  word(blk(s, 'bravo'), 'أَحْسَنْتَ!', ws(19, 0));
}

function buildSummary(a, b) {
  const s = scene('sum', a, b, { lift: true });
  title(s, 'الخُلاصَةُ', a + 0.12);
  const rows = [
    [ws(20, 1), '{raf:الرَّفْعُ}', 'إِذا لَمْ يَسْبِقْهُ ناصِبٌ وَلا جازِمٌ', '{raf:الضَّمَّةُ}: يَكْتُ{raf:بُ}',
      '{raf:ضَمَّةٌ مُقَدَّرَةٌ}: يَرْضَ{raf:ى}، يَدْعُ{raf:و}، يَقْضِ{raf:ي}'],
    [ws(20, 3), '{nasb:النَّصْبُ}', 'بَعْدَ: {nasb:أَنْ، لَنْ، كَيْ، إِذَنْ، حَتَّى، لامِ التَّعْليلِ}', '{nasb:الفَتْحَةُ}: لَنْ يَكْتُ{nasb:بَ}',
      'تَظْهَرُ: لَنْ يَدْعُ{nasb:وَ}، لَنْ يَقْضِ{nasb:يَ} / تُقَدَّرُ: لَنْ يَرْضَ{nasb:ى}'],
    [ws(20, 5), '{jazm:الجَزْمُ}', 'بَعْدَ: {jazm:لَمْ، لَمَّا، لا النَّاهِيَةِ، لامِ الأَمْرِ}', '{jazm:السُّكونُ}: لَمْ يَكْتُ{jazm:بْ}',
      '{jazm:حَذْفُ حَرْفِ العِلَّةِ}: لَمْ يَرْ{jazm:ضَ}، لَمْ يَدْ{jazm:عُ}، لَمْ يَقْ{jazm:ضِ}'],
  ];
  if (!P) {
    const g = blk(s, 'tbl');
    ['الحالَةُ', 'مَتى؟', 'صَحيحُ الآخِرِ', 'مُعْتَلُّ الآخِرِ'].forEach((h, j) => bmask(el('div', 'th', g), ws(20, 0) + j * 0.06, h));
    for (const [t, ...cells] of rows) {
      rules.push({ el: el('div', 'sep', g), t: t - 0.1, d: 0.5 });
      cells.forEach((html, j) => bmask(el('div', 'td' + (j ? '' : ' case'), g), t + j * 0.1, html));
    }
  } else {
    const st = blk(s, 'stack');
    for (const [t, cn, when, snd, wk] of rows) {
      const cb = el('div', 'cb', st);
      bmask(el('div', 'cn', cb), t, cn);
      [`{g:مَتى؟} ${when}`, `{g:صَحيحُ الآخِرِ:} ${snd}`, `{g:مُعْتَلُّ الآخِرِ:} ${wk}`]
        .forEach((h, j) => bmask(el('div', 'cl', cb), t + 0.12 + j * 0.1, h));
    }
  }
}

function buildEnd(a) {
  const s = scene('end', a, Infinity);
  words(blk(s, 'bye'), 'إِلى اللِّقاءِ', [ws(21, 2), ws(21, 3)]);
  rule(blk(s, 'rl'), ws(21, 3) + 0.4);
  words(blk(s, 'ref'), 'المَرْجِعُ: لُغَتي الجَميلَةُ، الصَّفُّ السَّابِعُ، الفَصْلُ الأَوَّلُ، ص ١٢٦–١٥٥ و١٧١', a + 0.1, 0.03);
}

// ------------------------------------------------------------ measuring (setup only, before any transform)
function measure(duration) {
  for (const s of scenes) s.span = Math.min(s.b, duration) - s.a;
  R.lines.forEach(l => { l.h = l.el.offsetHeight / VMIN; });
  const stack = ls => ls.reduce((h, l) => h + l.h + 3.2, -3.2);
  const room = P ? 130 : 84;
  R.maxLines = P ? 3 : 4;
  const fits = m => R.lines.every((l, k) => stack(R.lines.slice(k, k + m)) <= room);
  while (R.maxLines > 2 && !fits(R.maxLines)) R.maxLines--;
  R.mid = P ? 92 : 52;

  const rel = (e, wi) => { const r = e.getBoundingClientRect(), o = wi.getBoundingClientRect(); return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height, right: o.right - r.right }; };
  for (const d of drops) {
    const r = rel(d.wk, d.wi);
    Object.assign(d.st.style, { right: `${r.right - r.w * 0.2}px`, width: `${r.w * 1.4}px`, top: `${r.y + r.h * 0.5}px` });
    d.fl.style.right = `${r.right}px`;
    d.wA = d.A.getBoundingClientRect().width;
    d.wB = d.B.getBoundingClientRect().width;
  }
  for (const m of marks) {
    const r = rel(m.wi.querySelector('.' + m.cls), m.wi);
    const em = parseFloat(getComputedStyle(m.wi).fontSize);
    const w = em * (m.kind === 'ring' ? 0.3 : 0.36);
    Object.assign(m.el.style, { width: `${w}px`, left: `${r.x + r.w / 2 - w / 2}px`, top: `${r.y + r.h * 0.2}px` });
    if (m.kind === 'ring') m.el.style.height = `${w}px`;
  }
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
  duration: 153.526,
  audio: 'audio.wav',  // made by tools/mix.py
  beats: 'beats.json',

  async setup(ctx) {
    P = innerHeight > innerWidth;
    VMIN = Math.min(innerWidth, innerHeight) / 100;
    SW = innerWidth / VMIN;
    document.body.classList.add(P ? 'P' : 'L');
    const get = async u => (await fetch(u, { cache: 'no-store' })).json();
    let words;
    [TL, CUES, words] = await Promise.all([get('voice/eleven/timeline.json'), get('cues.json'), get('voice/eleven/words.json')]);
    for (const w of words) (W[w.n] ||= [])[w.i] = w;
    R.bg = $('#bg');
    R.wipe = $('#wipe');
    R.slides = CUES.slides.map(s => ({ t: s.t, color: COLORS[s.section] }));

    const [, dl, ls, rc, sm] = CUES.slides;
    const cut = n => lineAt(n).start - 0.2;  // lesson screens change just before their first line
    const d0 = dl.cardEnd - 0.085, l0 = ls.cardEnd - 0.057, endAt = 151.2;
    buildIntro(dl.t);
    buildCard('card1', dl, d0);
    buildDialogue(d0, ls.t);
    buildCard('card2', ls, l0);
    buildDef(l0, cut(8));
    buildLetters(cut(8), cut(9));
    buildTypes(cut(9), cut(11));
    buildRaf(cut(11), cut(13));
    buildNasb(cut(13), cut(15));
    buildJazm(cut(15), rc.t);
    buildRecall(rc.t, sm.t);
    buildSummary(sm.t, endAt);  // the table stays more than 2 s after the summary line
    buildEnd(endAt);

    await document.fonts.load('400 40px Naskh');
    await document.fonts.load('700 40px Naskh');
    await document.fonts.ready;
    measure(ctx.duration);
  },

  paint(t) {
    // ---- background: each section's colour slides in from the right
    let i = 0;
    while (i + 1 < R.slides.length && R.slides[i + 1].t <= t) i++;
    const p = i ? prog(t, R.slides[i].t, WIPE, ease.inOutCubic) : 1;
    R.bg.style.background = p < 1 ? R.slides[i - 1].color : R.slides[i].color;
    R.wipe.style.background = R.slides[i].color;
    R.wipe.style.clipPath = `inset(0 0 0 ${p < 1 ? (1 - p) * 100 : 100}%)`;

    // ---- scenes: shown on [a, b), under the wipe once covered, slight push-in, lift out
    for (const s of scenes) {
      s.el.style.display = t >= s.a && t < s.b ? '' : 'none';
      s.el.style.zIndex = t >= s.cover ? '1' : '3';
      const lk = s.lift ? prog(t, s.b - LIFT, LIFT, ease.inCubic) : 0;
      const drift = 1 + 0.012 * clamp((t - s.a) / s.span);
      s.el.style.transform = `translateY(${-3 * lk}vmin) scale(${drift})`;
      s.el.style.opacity = String(1 - lk);
    }

    for (const r of reveals) {
      const k = prog(t, r.t - 0.06, 0.42, ease.outExpo);
      r.el.style.transform = r.block ? `translateY(calc(${(1 - k) * 100}% + ${(1 - k) * 1.2}em))` : `translateY(${(1 - k) * 2.6}em)`;
    }
    for (const r of rules) r.el.style.transform = `scaleX(${prog(t, r.t, r.d, ease.outCubic)})`;

    // ---- intro: the greeting rises and shrinks into a header when the second line starts
    const g = prog(t, 2.62, 0.8, ease.inOutCubic);
    const [y0, y1, sc] = P ? [64, 13, 0.55] : [36, 7, 0.45];
    R.greet.style.transform = `translateY(${(y1 - y0) * g}vmin) scale(${lerp(1, sc, g)})`;

    paintDialogue(t);

    // ---- نأيت: letters arrive one by one, then gather into the word
    const Lt = R.letters;
    const kj = prog(t, Lt.tj, 0.45, ease.inOutCubic);
    const joined = t >= Lt.tj + 0.45;
    for (const l of Lt.lts) {
      l.el.style.display = joined ? 'none' : '';
      l.el.style.transform = `translateX(-50%) translateX(${(l.fx - l.dx) * kj}vmin)`;
    }
    Lt.join.style.display = joined ? '' : 'none';
    Lt.join.style.transform = `translateX(-50%) scale(${1.12 - 0.12 * prog(t, Lt.tj + 0.45, 0.4, ease.outCubic)})`;

    // ---- dotted marks over weak endings
    for (const m of marks) {
      const k = prog(t, m.T, 0.35, ease.outBack);
      m.el.style.display = k > 0 ? '' : 'none';
      m.el.style.transform = `${m.kind === 'ring' ? '' : 'rotate(-16deg) '}scale(${k})`;
    }

    // ---- weak letter: struck, then slides out under its mask; the verb switches to its cut form
    for (const d of drops) {
      const ks = prog(t, d.strike, 0.25, ease.outCubic);
      const ko = prog(t, d.out, 0.5, ease.inCubic);
      const gone = t >= d.out;
      const lit = d.hi != null && t >= d.hi ? ACCENT : INK;
      d.A.style.visibility = gone ? 'hidden' : 'visible';
      d.B.style.visibility = gone ? 'visible' : 'hidden';
      d.wk.style.color = lit;
      d.fl.style.color = lit;
      d.fl.style.display = gone && ko < 1 ? '' : 'none';
      d.fl.style.transform = `translateY(${ko * 1.1}em) rotate(${ko * -14}deg)`;
      d.st.style.display = ks > 0 && ko < 1 ? '' : 'none';
      d.st.style.transform = `translateY(${ko * 1.1}em) rotate(-18deg) scaleX(${ks})`;
      // close the gap the letter leaves (B is anchored right, so only the end moves)
      d.wi.style.width = gone ? `${lerp(d.wA, d.wB, prog(t, d.out + 0.4, 0.3, ease.inOutCubic))}px` : '';
    }

    // ---- recall
    R.lam.style.color = t >= R.ansWin[0] + 0.2 ? JAZM : INK;
    win(R.think, t, ...R.thinkWin);
    win(R.ans, t, ...R.ansWin);
    for (const d of R.digits) {
      d.el.style.display = t >= d.t && t < d.e ? '' : 'none';
      const k = prog(t, d.t, 0.4, ease.outExpo);
      d.el.style.transform = `translateX(-50%) translateY(${(1 - k) * 6}vmin) scale(${1.3 - 0.3 * k})`;
    }
  },
});
