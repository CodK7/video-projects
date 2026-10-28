// film.js: Ratio cafe (@ratio_om) promo, 1080x1920. paint(t) is a pure function of t (render contract).
// Spine = the Instagram bio "Coffee, friends, Art": one word per chapter in a fixed slot, then Google Maps proof,
// then the end card (logo, 7 branches from the bio, @ratio_om; no X/Twitter handle by request). Brand device: the gold dot (the logo's colon)
// opens as an iris into the next chapter (beat 4 and beat 36).
// All photos are the brand's own (Instagram) or from its Google Maps listings: see media/SOURCES.txt.
import { boot, loadGrid, makeGrid, noise1, hash, ease, prog, kf, clamp, lerp } from './studio.js';

const W = 1080, H = 1920, FPS = 60, SEED = 23;   // every move is a function of t (seconds), never of a frame count
const grid = makeGrid(await loadGrid('beats.json'), { bpm: 104 });
const DURATION = grid.duration ?? 26.8;
const B = grid.beat, hit = grid.hit, land = grid.land;
const cut = (n) => B(n) - 0.5 / FPS;               // hard cuts switch on the frame nearest the beat

// ---------------------------------------------------------------- layout constants
// Reels safe area: the account name / caption overlay covers roughly y > 1520 and the action buttons x > 940
// (y 1080-1720), so every line of text ends above y 1520 and left of x 940.
const PH = 1140;                 // photo region height (chapters 1-4); the band below holds the word
const WORD_PX = 240, WORD_BASE = 176;   // baseline offset inside a line-height:1 box (Newsreader 600, 240 px)
const WORD_BASELINE = 1404, WORD_TOP = WORD_BASELINE - WORD_BASE, WORD_H = 232;   // mask: room for the comma
const CAP_Y = 1456;              // caption line; its underline ends at y 1535
const GOLD = 'var(--accent)', INK = 'var(--ink)', PAPER = 'var(--paper)';

// ---------------------------------------------------------------- DOM helpers (static DOM, built once)
const stage = document.getElementById('stage');
const px = (v) => `${v}px`;
function el(tag, cls, parent, css = {}) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  Object.assign(e.style, css);
  parent.appendChild(e);
  return e;
}
function rect(e, x, y, w, h) { const s = e.style; s.left = px(x); s.top = px(y); s.width = px(w); s.height = px(h); }
const show = (e, on) => { e.style.visibility = on ? 'visible' : 'hidden'; };
function scene(bg) { return el('div', 'scene', stage, { background: bg }); }
function win(parent, name, { x = 0, y = 0, w = W, h = PH, r = 0, pos = '50% 50%', cls = '' } = {}) {
  const d = el('div', `win ${cls}`, parent, { borderRadius: px(r) });
  rect(d, x, y, w, h);
  const img = el('img', '', d, { objectPosition: pos });
  img.src = name.includes('/') ? name : `media/${name}.jpg`;
  img.decoding = 'sync';
  return { d, img };
}
function text(parent, cls, str, css = {}) { const e = el('div', cls, parent, css); e.textContent = str; return e; }
// A word that rises out of a baseline mask.
function maskedWord(parent, str, { x, y, size, color, h = Math.round(size * 1.12), cls = 'display', w = 940 - x }) {
  const m = el('div', 'mask', parent);
  rect(m, x, y, w, h);
  const word = text(m, cls, str, { left: '0px', top: '0px', fontSize: px(size), color });
  return { m, word };
}
// 140%, not 112%: the serif ascenders and the Arabic dots reach above the line box, so a shorter travel
// leaves their tips showing at the mask edge before the word arrives.
const RISE = 140;
const rise = (e, p, dir = 1) => { e.style.transform = `translate(0px, ${(1 - p) * RISE * dir}%)`; };
const kb = (img, s, x = 0, y = 0) => { img.style.transform = `translate(${x}px, ${y}px) scale(${s})`; };

// The band: the bio as a caption with the active word underlined.
function caption(parent, color, lineColor) {
  const c = el('div', 'ui', parent, { left: '64px', top: px(CAP_Y), fontSize: '56px', color });
  const words = ['Coffee', 'friends', 'Art'].map((w, i) => {
    const s = el('span', '', c, { position: 'relative' });
    s.textContent = w;
    if (i < 2) c.append(', ');
    return s;
  });
  const line = el('div', '', parent, { height: '7px', background: lineColor, top: px(CAP_Y + 72), left: '64px', width: '0px' });
  return { c, words, line };
}
function underline(cap, from, to, p) {
  const a = cap.words[from], b = cap.words[to];
  const wa = a.offsetWidth, wb = b.offsetWidth;
  cap.line.style.left = px(64 + lerp(a.offsetLeft, b.offsetLeft, p));
  cap.line.style.width = px(lerp(wa, wb, p));
}

// ================================================================= chapter 1: hook (beats 0-4)
const s1 = scene(INK);
const hookShots = [
  ['ig-icedcoffee', '50% 40%'], ['mq-blackcoffee', '50% 50%'], ['mh-pourover', '50% 100%'], ['ig-carafes', '50% 50%'],
].map(([n, pos]) => win(s1, n, { pos }));
const s1Word = el('div', 'mask', s1);
rect(s1Word, 60, WORD_TOP, 880, WORD_H);
const s1Letters = [...'coffee'].map((ch) => text(s1Word, 'display', ch, { position: 'relative', display: 'inline-block', fontSize: px(WORD_PX), color: PAPER }));
s1Word.style.whiteSpace = 'nowrap';
for (const l of s1Letters) l.style.position = 'relative';
const s1Cap = maskedWord(s1, 'Speciality coffee  ·  Muscat', { x: 64, y: CAP_Y - 4, size: 56, color: PAPER, cls: 'ui', h: 76 });
const s1Dot = el('div', 'dot', s1);


// ================================================================= chapter 2: coffee (beats 4-12), paper
const s2 = scene(PAPER);
const RAIL = { x: 180, y: 120, w: 720, h: 900, step: 760 };   // card ends at y 1020, clear of the word
const rail = [
  ['ms-cups', '50% 40%'], ['mh-roaster', '50% 40%'], ['mq-bar', '62% 50%'], ['ms-tumbler', '50% 85%'],
].map(([n, pos]) => win(s2, n, { w: RAIL.w, h: RAIL.h, r: 44, pos, cls: 'shadow' }));
const s2Word = maskedWord(s2, 'coffee,', { x: 60, y: WORD_TOP, size: WORD_PX, color: INK, h: WORD_H });
const s2Cap = caption(s2, INK, GOLD);

// ================================================================= chapter 3: friends (beats 12-20), ink band, split photos
const s3 = scene(INK);
const pairA = [win(s3, 'ig-barista', { pos: '50% 28%' }), win(s3, 'mq-teacups', { pos: '50% 50%' })];
const pairB = [win(s3, 'mh-lounge', { pos: '50% 62%' }), win(s3, 'ms-terrace', { pos: '50% 72%' })];
const s3Word = maskedWord(s3, 'friends,', { x: 60, y: WORD_TOP, size: WORD_PX, color: PAPER, h: WORD_H });
const s3Cap = caption(s3, PAPER, GOLD);

// ================================================================= chapter 4: art (beats 20-28), gold band, gallery wall
const s4 = scene(INK);
const art = [
  win(s4, 'mq-pianoart', { pos: '50% 38%', cls: 'shadow' }),
  win(s4, 'ms-slowbar', { pos: '50% 40%', cls: 'shadow' }),
  win(s4, 'mh-painting', { pos: '50% 40%', cls: 'shadow' }),
];
const ART_RECTS = [
  { x: 70, y: 90, w: 540, h: 670, rot: -3 },
  { x: 470, y: 220, w: 520, h: 660, rot: 3 },
  { x: 150, y: 480, w: 520, h: 610, rot: -1.5 },
];
const s4Band = el('div', '', s4, { background: GOLD });
const s4Word = maskedWord(s4, 'Art.', { x: 60, y: WORD_TOP, size: WORD_PX, color: INK, h: WORD_H });
const s4Cap = caption(s4, INK, INK);

// ================================================================= chapter 5: Google Maps proof (beats 28-36), gold
const s5 = scene(GOLD);
const proofWin = el('div', 'win', s5, { borderRadius: '44px' });
rect(proofWin, 60, 120, 960, 640);
const proofA = el('img', '', proofWin, { objectPosition: '38% 55%' }); proofA.src = 'media/mh-sign.jpg';
const proofB = el('img', '', proofWin, { objectPosition: '30% 50%' }); proofB.src = 'media/mq-sign.jpg';
// "4.7" as an odometer: two digit columns and a round decimal point (the dot that later opens the iris)
const DIG = 330, DIG_W = 220, DIG_BASE = 243;   // Newsreader lining figures: 212 px wide, baseline 243 px down
function odometer(parent, x, y, size, colW) {
  const m = el('div', 'mask', parent); rect(m, x, y, colW, size * 1.0);
  const strip = el('div', 'display', m, { left: '0px', top: '0px', width: px(colW), fontSize: px(size), color: INK, textAlign: 'center', whiteSpace: 'pre', lineHeight: px(size) });
  strip.textContent = ' \n0\n1\n2\n3\n4\n5\n6\n7\n8\n9';   // blank first: rolls in from empty
  return strip;
}
const odoA = odometer(s5, 52, 800, DIG, DIG_W);
const odoB = odometer(s5, 52 + DIG_W + 64, 800, DIG, DIG_W);
const DEC = { x: 52 + DIG_W + 32, y: 800 + DIG_BASE - 26, d: 52 };   // decimal point centre + diameter (sits on the baseline)
const decDot = el('div', 'dot', s5, { background: INK });
function stars(parent, x, y, size, gap, value) {
  return Array.from({ length: 5 }, (_, i) => {
    const holder = el('div', '', parent); rect(holder, x + i * (size + gap), y, size, size);
    const empty = el('div', 'star', holder, { width: px(size), height: px(size), background: 'rgba(42,30,23,0.22)' });
    const fillMask = el('div', 'mask', holder); rect(fillMask, 0, 0, size * clamp(value - i, 0, 1), size);
    el('div', 'star', fillMask, { width: px(size), height: px(size) });
    return holder;
  });
}
const starsA = stars(s5, 600, 880, 70, 12, 4.7);
const lineA1 = maskedWord(s5, 'ratio cafe & roastery  ·  Al Hail', { x: 60, y: 1085, size: 56, color: INK, cls: 'ui', h: 76 });
lineA1.word.style.fontWeight = '700';
const lineA2 = maskedWord(s5, '138 Google reviews', { x: 60, y: 1161, size: 52, color: INK, cls: 'ui', h: 72 });
const divider = el('div', '', s5, { background: INK, transformOrigin: '0 50%' }); rect(divider, 60, 1253, 880, 5);
const row2 = el('div', 'mask', s5); rect(row2, 40, 1283, 900, 230);   // text ends near y 1497 and x 800
const row2In = el('div', '', row2); rect(row2In, 0, 0, 900, 230);
text(row2In, 'display', '4.6', { left: '20px', top: '24px', fontSize: '170px', color: INK });
stars(row2In, 318, 40, 44, 8, 4.6);
text(row2In, 'ui', 'Qurum  ·  Beach One', { left: '318px', top: '92px', fontSize: '52px', color: INK, fontWeight: '700' });
text(row2In, 'ui', '284 Google reviews', { left: '318px', top: '154px', fontSize: '52px', color: INK });

// ================================================================= chapter 6: end card (beats 36-end), paper
const s6 = scene(PAPER);
const logo = el('img', '', s6);   // real logo, traced to SVG from the brand's profile picture (assets/ratio/logo-src)
logo.src = '../../assets/ratio/logo.svg';
logo.decoding = 'sync';
rect(logo, 60, 160, 267.68, 284.09);   // 1.5x the old raster's visible box (178.45 x 189.39): the SVG stays sharp
const nameA = maskedWord(s6, 'Ratio cafe', { x: 372, y: 172, size: 82, color: INK, h: 100 });
const nameB = maskedWord(s6, 'ريشيو', { x: 372, y: 266, size: 72, color: INK, cls: 'ui', h: 104 });
nameB.word.style.fontWeight = '700';
const nameC = maskedWord(s6, 'Coffee, friends, Art', { x: 374, y: 372, size: 52, color: INK, cls: 'ui', h: 72 });
const branchHead = maskedWord(s6, '7 branches', { x: 60, y: 540, size: 88, color: INK, h: 104 });
const BRANCHES = ['Qurum  ·  Beach One', 'Al Khuwair  ·  Investment', 'Al Khoudh  ·  SQU', 'Al Hail  ·  Al Muzn Mall',
  'Ministry of Transport', 'PDO', 'Arab Open University (AOU)'];
const rows = BRANCHES.map((b, i) => {
  const r = maskedWord(s6, b, { x: 110, y: 668 + i * 84, size: 52, color: INK, cls: 'ui', h: 74 });
  const d = el('div', 'dot', s6); rect(d, 64, 668 + i * 84 + 22, 22, 22);
  return { ...r, d };
});
const igLabel = maskedWord(s6, 'Follow us on Instagram', { x: 62, y: 1272, size: 52, color: INK, cls: 'ui', h: 72 });
const handleMask = el('div', 'mask', s6); rect(handleMask, 56, 1330, 880, 170);
const handleLetters = [...'@ratio_om'].map((ch) => text(handleMask, 'display', ch, { position: 'relative', display: 'inline-block', fontSize: '150px', color: INK }));
handleMask.style.whiteSpace = 'nowrap';
const handleLine = el('div', '', s6, { background: GOLD, transformOrigin: '0 50%' });
const HANDLE_LINE_Y = 1330 + 110 + 40;   // handle baseline (110 px into the 150 px line) + clear of the underscore

// iris: gold ring that rides the edge of the circular reveal (created last so it sits above every scene)
const ring = el('div', 'ring', stage);

// Iris reveal of `sc` from a dot centre; returns the radius.
function iris(sc, t, t0, t1, cx, cy, r0, ringColor = GOLD) {
  const p = prog(t, t0, t1, ease.inOutCubic);
  const far = Math.max(Math.hypot(cx, cy), Math.hypot(W - cx, cy), Math.hypot(cx, H - cy), Math.hypot(W - cx, H - cy));
  const r = lerp(r0, far + 24, p);                 // ends exactly when the frame is covered: the whole move stays visible
  ring.style.borderColor = ringColor;
  sc.style.clipPath = p >= 1 ? 'none' : `circle(${r}px at ${cx}px ${cy}px)`;
  const ringOn = t >= t0 && p < 1;
  show(ring, ringOn);
  if (ringOn) { const d = 2 * r + 14; rect(ring, cx - d / 2, cy - d / 2, d, d); }
  return r;
}

// ================================================================= paint
function paint(t) {
  const vis = (sc, a, b) => { const on = t >= a && t < b; show(sc, on); return on; };
  show(ring, false);

  // ---- chapter 1: hook. Hard cuts on beats 1-3, the word is already rising on frame 0.
  if (vis(s1, 0, B(4))) {
    const k = t < cut(1) ? 0 : t < cut(2) ? 1 : t < cut(3) ? 2 : 3;
    hookShots.forEach((s, i) => {
      show(s.d, i === k);
      if (i === k) {
        const t0 = i === 0 ? -0.3 : cut(i);
        kb(s.img, lerp(1.14, 1.02, prog(t, t0, t0 + 0.55, ease.outCubic)), 0, lerp(-18, 0, prog(t, t0, t0 + 0.55, ease.outCubic)));
      }
    });
    s1Letters.forEach((l, i) => rise(l, prog(t, -0.14 + i * 0.03, 0.26 + i * 0.03, ease.outExpo)));
    rise(s1Cap.word, prog(t, hit(2), hit(2) + 0.4, ease.outExpo));
    const ww = s1Word.firstChild ? s1Letters.reduce((a, l) => a + l.offsetWidth, 0) : 0;
    const dp = prog(t, hit(3), hit(3) + 0.3, ease.outBack);
    const dd = 50;
    rect(s1Dot, 60 + ww + 16, WORD_BASELINE - dd, dd, dd);
    s1Dot.style.transform = `scale(${dp})`;
  }

  // ---- chapter 2: coffee. Iris opens from the gold dot (whoosh peaks mid-move), rail of cards steps on 6/8/10.
  if (vis(s2, B(4) - 0.42, cut(12))) {
    const ww = s1Letters.reduce((a, l) => a + l.offsetWidth, 0);
    const cx = 60 + ww + 16 + 25, cy = WORD_BASELINE - 25;
    iris(s2, t, B(4) - 0.42, B(4), cx, cy, 25);
    const idx = [6, 8, 10].reduce((a, b) => a + prog(t, land(b, 0.42), B(b), ease.inOutCubic), 0);
    const enter = prog(t, B(4) - 0.3, B(4) + 0.3, ease.outCubic);
    rail.forEach((c, k) => {
      const off = k - idx;
      const x = RAIL.x + off * RAIL.step;
      const sc = 1 - 0.12 * Math.min(1, Math.abs(off));
      show(c.d, Math.abs(off) < 1.6);
      rect(c.d, x, RAIL.y + (1 - enter) * 90, RAIL.w, RAIL.h);
      c.d.style.transform = `scale(${sc})`;
      const active0 = k === 0 ? B(4) - 0.3 : land(4 + 2 * k, 0.42);
      kb(c.img, lerp(1.12, 1.0, prog(t, active0, active0 + 2.2, ease.outCubic)));
    });
    rise(s2Word.word, 1);
    rise(s2Cap.c, 1);
    underline(s2Cap, 0, 0, 1);
  }

  // ---- chapter 3: friends. Two photos split the region; the split moves to a new ratio on 14/16/18.
  if (vis(s3, cut(12), cut(20))) {
    const s = kf(t, [[B(12), 570], [land(14, 0.42), 570], [B(14), 770, ease.inOutCubic], [land(16, 0.42), 770],
      [B(16), 570, ease.inOutCubic], [land(18, 0.42), 570], [B(18), 380, ease.inOutCubic]]);   // split y, scaled to PH 1140
    const g = 7;
    const swap = prog(t, land(16, 0.42), B(16), ease.inOutCubic);
    const place = ([top, bot], dx) => {
      rect(top.d, dx, 0, W, s - g); rect(bot.d, -dx, s + g, W, PH - s - g);
    };
    place(pairA, -swap * W);
    place(pairB, (1 - swap) * W);
    for (const p of [...pairA, ...pairB]) show(p.d, true);
    const z1 = prog(t, B(12), B(16), ease.linear), z2 = prog(t, B(16) - 0.4, B(20), ease.linear);
    kb(pairA[0].img, lerp(1.04, 1.12, z1)); kb(pairA[1].img, lerp(1.12, 1.04, z1));
    kb(pairB[0].img, lerp(1.04, 1.12, z2)); kb(pairB[1].img, lerp(1.12, 1.04, z2));
    rise(s3Word.word, prog(t, hit(12), hit(12) + 0.36, ease.outExpo));
    underline(s3Cap, 0, 1, prog(t, hit(12), hit(12) + 0.45, ease.inOutCubic));
  }

  // ---- chapter 4: art. The first painting shrinks onto the wall (22), two more are hung on 24 and 26.
  if (vis(s4, cut(20), B(28) + 0.001)) {
    const m = prog(t, land(22, 0.45), B(22), ease.inOutCubic);
    const a = ART_RECTS[0];
    const sway = (i) => noise1(hash(SEED, 'sway', i), t * 0.9) * 0.5;
    rect(art[0].d, lerp(0, a.x, m), lerp(0, a.y, m), lerp(W, a.w, m), lerp(PH, a.h, m));
    art[0].d.style.borderRadius = px(lerp(0, 28, m));
    art[0].d.style.transform = `rotate(${lerp(0, a.rot, m) + sway(0) * m}deg)`;
    kb(art[0].img, lerp(1.1, 1.0, prog(t, B(20), B(22), ease.outCubic)));
    [1, 2].forEach((i) => {
      const r = ART_RECTS[i], b = 22 + 2 * i;
      const t0 = B(b) - 0.42, a = t - B(b);
      const p = prog(t, t0, B(b), (x) => x * x);
      const settle = a > 0 ? Math.exp(-a * 7) : 0;
      show(art[i].d, t >= t0);
      rect(art[i].d, r.x, lerp(-r.h - 60, r.y, p) - (a > 0 ? 22 * Math.abs(Math.sin(a * 16)) * settle : 0), r.w, r.h);
      art[i].d.style.borderRadius = '28px';
      art[i].d.style.transform = `rotate(${r.rot + 9 * (1 - p) + (a > 0 ? 2.4 * Math.sin(a * 13) * settle : 0) + sway(i)}deg)`;
      kb(art[i].img, 1.02);
    });
    // band: gold under the word; grows to fill the frame into the proof chapter (28)
    const top = lerp(PH, 0, prog(t, land(28, 0.42), B(28), ease.inOutCubic));
    rect(s4Band, 0, top, W, H - top);
    const out = prog(t, B(28) - 0.42, B(28) - 0.1, ease.inCubic);
    if (out > 0) s4Word.word.style.transform = `translate(0px, ${out * RISE}%)`;
    else rise(s4Word.word, prog(t, hit(20), hit(20) + 0.36, ease.outExpo));
    s4Cap.c.style.transform = `translate(0px, ${out * 420}px)`;
    underline(s4Cap, 1, 2, prog(t, hit(20), hit(20) + 0.45, ease.inOutCubic));
    s4Cap.line.style.transform = `translate(0px, ${out * 420}px)`;
  }

  // ---- chapter 5: proof (Google Maps ratings, checked on the listings 2026-10-27).
  if (vis(s5, B(28) - 0.06, B(36))) {
    s5.style.background = t >= B(28) ? GOLD : 'transparent';
    const wp = prog(t, B(28) - 0.06, B(28) + 0.45, ease.outExpo);
    proofWin.style.clipPath = `inset(0px 0px ${(1 - wp) * 100}% 0px round 44px)`;
    // slide 1080, not the 960 window width: the photos are scaled up to 1.12 about their centre, so a 960 slide
    // leaves a 48 px sliver of the waiting photo inside the window.
    const sw = prog(t, land(32, 0.42), B(32), ease.inOutCubic);
    proofA.style.transform = `translate(${-sw * 1080}px, 0px) scale(${lerp(1.12, 1.02, prog(t, B(28), B(32), ease.outCubic))})`;
    proofB.style.transform = `translate(${(1 - sw) * 1080}px, 0px) scale(${lerp(1.1, 1.0, prog(t, B(32) - 0.4, B(36), ease.outCubic))})`;
    // odometer: 4 lands first, 7 a little after (type sfx runs under it)
    const pa = prog(t, B(28) - 0.06, B(29), ease.outCubic), pb = prog(t, B(28) - 0.06, B(29.4), ease.outCubic);
    odoA.style.transform = `translate(0px, ${-pa * 5 * DIG}px)`;
    odoB.style.transform = `translate(0px, ${-pb * 8 * DIG}px)`;
    const dp = prog(t, B(28) + 0.05, B(28) + 0.3, ease.outBack);
    const pulse = prog(t, hit(35.5), hit(35.5) + 0.3, ease.outBack);
    const dd = DEC.d * (dp + 0.5 * Math.sin(Math.PI * clamp(pulse)) * (pulse < 1 ? 1 : 0));
    rect(decDot, DEC.x - dd / 2, DEC.y - dd / 2, dd, dd);
    decDot.style.background = t >= hit(35.5) ? PAPER : INK;          // turns the colour of the card it opens into
    starsA.forEach((s, i) => { s.style.transform = `scale(${prog(t, hit(30) + i * 0.05, hit(30) + i * 0.05 + 0.32, ease.outBack)})`; });
    rise(lineA1.word, prog(t, hit(29), hit(29) + 0.4, ease.outExpo));
    rise(lineA2.word, prog(t, hit(29.5), hit(29.5) + 0.4, ease.outExpo));
    divider.style.transform = `scaleX(${prog(t, hit(32) - 0.1, hit(32) + 0.4, ease.outExpo)})`;
    row2In.style.transform = `translate(${(1 - prog(t, hit(32), hit(32) + 0.45, ease.outExpo)) * -105}%, 0px)`;
  }

  // ---- chapter 6: end card. Iris from the decimal point (36), logo, branches (38-41), handle (42), underline (43).
  if (vis(s6, B(36) - 0.42, Infinity)) {
    iris(s6, t, B(36) - 0.42, B(36), DEC.x, DEC.y, DEC.d / 2, INK);   // ink ring: the ground here is gold
    const lp = prog(t, B(36) - 0.42, B(36) + 0.12, ease.outBack);
    const a44 = t - hit(44), bump = a44 > 0 ? 0.07 * Math.sin(Math.min(a44 * 9, Math.PI)) * Math.exp(-a44 * 2) : 0;
    logo.style.transform = `rotate(${lerp(-12, 0, lp)}deg) scale(${lerp(0.55, 1, lp) + bump})`;
    rise(nameA.word, prog(t, B(36) - 0.12, B(36) + 0.3, ease.outExpo));
    rise(nameB.word, prog(t, B(36) - 0.06, B(36) + 0.36, ease.outExpo));
    rise(nameC.word, prog(t, B(36), B(36) + 0.42, ease.outExpo));
    rise(branchHead.word, prog(t, hit(36.5), hit(36.5) + 0.4, ease.outExpo));
    rows.forEach((r, i) => {
      const b = 37 + i * 0.5;
      rise(r.word, prog(t, hit(b), hit(b) + 0.36, ease.outExpo));
      r.d.style.transform = `scale(${prog(t, hit(b), hit(b) + 0.3, ease.outBack)})`;
    });
    rise(igLabel.word, prog(t, hit(41), hit(41) + 0.4, ease.outExpo));
    handleLetters.forEach((l, i) => rise(l, prog(t, hit(42) - 0.12 + i * 0.022, hit(42) + 0.28 + i * 0.022, ease.outExpo)));
    const hw = handleLetters.reduce((a, l) => a + l.offsetWidth, 0);
    rect(handleLine, 62, HANDLE_LINE_Y, hw - 8, 10);
    handleLine.style.transform = `scaleX(${prog(t, hit(43), hit(43) + 0.5, ease.outExpo)})`;
  }
}

boot({
  paint, duration: DURATION, width: W, height: H, fps: FPS, audio: 'audio.wav', grid,
  fonts: ['600 240px "Ratio Display"', '700 52px "Ratio UI"'],
});
