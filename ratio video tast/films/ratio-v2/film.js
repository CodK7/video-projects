// film.js: Ratio cafe (@ratio_om) v2, 1080x1920 @ 60 fps, cut from their own footage. paint(t) is a pure function of t.
//
// The edit (which clip plays on which beats, entry transition, move) is edit.json, shared with research/process.py,
// which cleans exactly those clips into media/final/ and lists them in media/final/index.json.
// Footage is drawn into one canvas. The <video> elements are never put on the page: a video on screen gets its own
// GPU layer and output stops being bit-exact. Each frame seeks the clip to the middle of the source frame that
// covers that instant, so a frame never depends on what was drawn before it.
import { boot, loadGrid, makeGrid, seekVideo, hash, mulberry32, ease, prog, clamp, lerp } from './studio.js';

const W = 1080, H = 1920, FPS = 60, SEED = 41;
const grid = makeGrid(await loadGrid('beats.json'), { bpm: 120 });
const B = grid.beat, hit = grid.hit;
const cut = (n) => B(n) - 0.5 / FPS;                  // hard cuts fall on the frame nearest the beat at any fps
const getJSON = async (u) => { const r = await fetch(u, { cache: 'no-store' }); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); };
const edit = await getJSON('edit.json');
const media = await getJSON('media/final/index.json');
const $ = (s) => document.querySelector(s);
const stage = $('#stage');
const px = (v) => `${v}px`;
const INK = 'var(--ink)', PAPER = 'var(--paper)', GOLD = 'var(--accent)';

// ---------------------------------------------------------------- transitions (entry into a segment)
// pre/post = how long before/after the cut the two shots overlap; a = how long the outgoing shot must still play
// after the cut, b = how long the incoming one must play before it (the motion-blur shutter reaches 1/60 s across).
// Most cuts are hard (their 69 %): never three hard cuts in a row, and no effect twice in a row (checked below).
const SMEAR = 1 / 60;
const TRANS = {
  cut:   { pre: 0, post: 0, a: 0, b: 0 },
  flash: { pre: 1.5 / FPS, post: 0.22, a: 0, b: 0 },   // warm light leak peaking on the cut (their colour flash)
  black: { pre: 0.07, post: 0, a: 0, b: 0 },           // four black frames, then the beat (their flash to black)
  whip:  { pre: 0.13, post: 0.13, a: 0.13 + SMEAR, b: 0.13 + SMEAR },   // both shots slide; the seam crosses on the beat
  zoom:  { pre: 0.15, post: 0.15, a: SMEAR, b: SMEAR }, // zoom through the cut, blurred along the zoom
  split: { pre: 0, post: 0.3, a: 0.3, b: 0 },          // the new shot opens out of a centre strip (their split wipe)
  card:  { pre: 0, post: 0.42, a: 0.42, b: 0 },        // the new shot lands as a rounded card and grows to full frame
};

const segs = edit.segments.map((s, i) => {
  const m = media[s.shot];
  if (!m) throw new Error(`edit: ${s.shot} is not in media/final/index.json (run research/process.py)`);
  const tr = TRANS[s.trans ?? 'cut'];
  if (!tr) throw new Error(`edit: unknown transition ${s.trans}`);
  return { ...s, i, m, trans: s.trans ?? 'cut', t0: cut(s.from), t1: cut(s.to), ...tr, speed: s.speed ?? 1, in: s.in ?? 0 };
});
const seen = new Set();
let lastFx = null, run = 0;
segs.forEach((s, i) => {
  if (seen.has(s.shot)) throw new Error(`edit: ${s.shot} is used twice`);
  seen.add(s.shot);
  if (i > 0) {
    run = s.trans === 'cut' ? run + 1 : 0;
    if (run > 2) throw new Error(`edit: three hard cuts in a row at ${s.shot}`);
    if (s.trans !== 'cut' && s.trans === lastFx) throw new Error(`edit: ${s.trans} twice in a row at ${s.shot}`);
    if (s.trans !== 'cut') lastFx = s.trans;
  }
  const n = segs[i + 1];
  if (n && n.from !== s.to) throw new Error(`edit: gap or overlap between ${s.shot} and ${n.shot}`);
  if (n && n.pre + s.post > s.t1 - s.t0 - 2 / FPS) throw new Error(`edit: ${s.shot} is too short for its transitions`);
  if (!s.m.photo) {   // the clip must cover its own pre-roll, the segment, and the next transition's tail
    const need = s.in + (s.t1 + (n?.a ?? 0) - s.t0) * s.speed;
    if (s.in < s.b * s.speed - 1e-6) throw new Error(`edit: ${s.shot} needs in >= ${(s.b * s.speed).toFixed(3)} for its ${s.trans}`);
    if (need > s.m.dur + 1e-6) throw new Error(`edit: ${s.shot} needs ${need.toFixed(2)} s, clip has ${s.m.dur.toFixed(2)} s`);
  }
});
const END = segs.length ? segs[segs.length - 1].t1 : 0;    // footage ends here; the end card follows

// ---------------------------------------------------------------- media
const DPR = window.devicePixelRatio || 1;
const cv = $('#cv');
cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
// willReadFrequently keeps the canvas on the software rasteriser. It still gets a "Canvas" layer, and the text and logo
// above it share one full-frame "Overlap" layer; neither moves, so frames stay bit-exact (checked with --hash).
const cx = cv.getContext('2d', { alpha: false, willReadFrequently: true });
cx.imageSmoothingEnabled = true;
cx.imageSmoothingQuality = 'high';

const imgs = new Map();                                   // photos: <img> in a hidden box, so boot() waits for decode
for (const s of segs) if (s.m.photo) {
  const im = document.createElement('img');
  im.decoding = 'sync'; im.src = s.m.file;
  $('#media').appendChild(im);
  imgs.set(s.shot, im);
}
const vids = new Map();                                   // clips near the playhead only; released when far away
function video(s) {
  let v = vids.get(s.shot);
  if (!v) {
    v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.src = s.m.file;
    vids.set(s.shot, v);
  }
  return v;
}
function release(t) {
  const keep = new Set(segs.filter((s) => s.t1 > t - 1.5 && s.t0 < t + 1.5).map((s) => s.shot));
  for (const [id, v] of vids) if (!keep.has(id)) { v.removeAttribute('src'); v.load(); vids.delete(id); }
}
// The source frame on screen at time t: the clip is seeked to the middle of that frame (never to a frame edge).
async function source(s, t) {
  if (s.m.photo) return imgs.get(s.shot);
  const local = Math.max(0, s.in + (t - s.t0) * s.speed);
  const k = clamp(Math.floor(local * s.m.fps + 1e-6), 0, s.m.frames - 1);
  const v = video(s);
  const p = seekVideo(v, (k + 0.5) / s.m.fps);
  if (p) await p;
  return v;
}

// ---------------------------------------------------------------- drawing
// Cover a bw x bh box with the shot, plus its slow move: move = { s: [from, to], x: [..], y: [..], fx, fy }.
// The move runs on past the segment while a transition overlaps it; the scale never drops below cover (a 1.06 -> 1
// push-out runs on to 0.98 and left the last 3 px of the frame unpainted).
function place(s, t, extra = 1, bw = W, bh = H) {
  const mv = s.move || {};
  const u = clamp((t - s.t0) / (s.t1 - s.t0), -0.3, 1.3);
  const sc = Math.max(1, lerp(mv.s?.[0] ?? 1, mv.s?.[1] ?? 1, u)) * extra;
  const k = Math.max(bw / s.m.w, bh / s.m.h) * sc;
  const dw = s.m.w * k, dh = s.m.h * k;
  const x = clamp((bw - dw) * (mv.fx ?? 0.5) + lerp(mv.x?.[0] ?? 0, mv.x?.[1] ?? 0, u) * bw / W, bw - dw, 0);
  const y = clamp((bh - dh) * (mv.fy ?? 0.5) + lerp(mv.y?.[0] ?? 0, mv.y?.[1] ?? 0, u) * bh / H, bh - dh, 0);
  return { x, y, w: dw, h: dh };
}
// A source narrower than 1080 is never stretched to the full frame. It plays at its own size in a rounded frame over
// a blurred, darkened copy of itself (their framed-window look: DdTH-grNFRP, CukC8thKQy_). The blur is a downscale
// to 27 x 48 and back up in two smooth steps, so it is plain drawImage, the same on every frame and machine.
const tiny = Object.assign(document.createElement('canvas'), { width: 27, height: 48 });
const mid = Object.assign(document.createElement('canvas'), { width: 108, height: 192 });
const tx = tiny.getContext('2d', { alpha: false }), mx = mid.getContext('2d', { alpha: false });
for (const c of [tx, mx]) { c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; }
function drawWindow(src, s, t, dx, dy, extra) {
  const r = place(s, t, 1, 27, 48);
  tx.drawImage(src, r.x, r.y, r.w, r.h);
  mx.drawImage(tiny, 0, 0, 108, 192);
  const bw = W * extra, bh = H * extra;
  cx.drawImage(mid, (W - bw) / 2 + dx, (H - bh) / 2 + dy, bw, bh);
  cx.fillStyle = 'rgba(16, 10, 6, 0.42)';
  cx.fillRect(0, 0, W, H);
  const fit = Math.min(1, 920 / s.m.w, 1560 / s.m.h) * extra;   // keep a margin of the blurred copy round it
  const cw = s.m.w * fit, ch = s.m.h * fit;
  const x = (W - cw) / 2 + dx, y = (H - ch) / 2 + dy;
  const p = place(s, t, 1, cw, ch);
  cx.save();
  cx.beginPath(); cx.roundRect(x, y, cw, ch, 36 * extra); cx.clip();
  cx.drawImage(src, x + p.x, y + p.y, p.w, p.h);
  cx.restore();
}
function draw(src, s, t, { dx = 0, dy = 0, extra = 1 } = {}) {
  if (s.m.window) return drawWindow(src, s, t, dx, dy, extra);
  const r = place(s, t, extra);
  cx.drawImage(src, r.x + dx, r.y + dy, r.w, r.h);
}
// Shot shown whole inside a rounded card (x, y, w, h in frame px).
function drawCard(src, s, t, x, y, w, h, radius) {
  const r = place(s, t);
  const k = w / W;
  cx.save();
  cx.beginPath(); cx.roundRect(x, y, w, h, radius); cx.clip();
  cx.drawImage(src, x + r.x * k, y + r.y * k, r.w * k, r.h * k);
  cx.restore();
}
// Motion blur: the mean of n draws spread over the shutter (draw k at alpha 1/(k+1) keeps a running mean).
function smear(n, fn) {
  for (let k = 0; k < n; k++) { cx.globalAlpha = 1 / (k + 1); fn(n === 1 ? 0 : k / (n - 1) - 0.5); }
  cx.globalAlpha = 1;
}
function leak(a, i) {
  if (a <= 0.002) return;
  const r = mulberry32(hash(SEED, 'leak', i));
  const gx = W * (0.15 + 0.7 * r()), gy = H * (0.1 + 0.8 * r());
  cx.save();
  cx.globalCompositeOperation = 'screen';
  const g = cx.createRadialGradient(gx, gy, 0, gx, gy, H * 0.95);
  g.addColorStop(0, `rgba(255, 238, 205, ${a})`);
  g.addColorStop(0.4, `rgba(255, 184, 96, ${0.8 * a})`);
  g.addColorStop(1, `rgba(214, 112, 38, ${0.25 * a})`);
  cx.fillStyle = g; cx.fillRect(0, 0, W, H);
  cx.restore();
}

// Paint the transition from shot a into shot b around the cut time T = b.t0.
function transition(a, A, b, Bs, t) {
  const T = b.t0;
  switch (b.trans) {
    case 'cut': return t < T ? draw(A, a, t) : draw(Bs, b, t);
    case 'flash':
      if (t < T) { draw(A, a, t); leak(0.5, b.i); } else { draw(Bs, b, t); leak(1 - prog(t, T, T + b.post, ease.outCubic), b.i); }
      return;
    case 'black':
      if (t < T) { cx.fillStyle = '#000'; cx.fillRect(0, 0, W, H); } else draw(Bs, b, t);
      return;
    case 'whip': {                                       // seam travels up the frame; 1/30 s shutter
      const dir = b.dir === 'down' ? -1 : 1;
      smear(9, (u) => {
        const tt = t + u / 30;
        const p = prog(tt, T - b.pre, T + b.post, ease.inOutCubic);
        draw(A, a, t, { dy: -dir * p * H });
        draw(Bs, b, t, { dy: dir * (1 - p) * H });
      });
      return;
    }
    case 'zoom':
      smear(9, (u) => {
        const tt = t + u / 40;
        if (tt < T) draw(A, a, t, { extra: 1 + 1.3 * prog(tt, T - b.pre, T, ease.inCubic) });
        else draw(Bs, b, t, { extra: 1 + 0.8 * (1 - prog(tt, T, T + b.post, ease.outCubic)) });
      });
      return;
    case 'split': {
      draw(A, a, t);
      if (t < T) return;
      const hw = (W / 2) * lerp(0.16, 1, prog(t, T, T + b.post, ease.outExpo));
      cx.save(); cx.beginPath(); cx.rect(W / 2 - hw, 0, 2 * hw, H); cx.clip();
      draw(Bs, b, t);
      cx.restore();
      return;
    }
    case 'card': {
      draw(A, a, t);
      if (t < T) return;
      const p = prog(t, T, T + b.post, ease.outExpo);
      cx.fillStyle = `rgba(16, 10, 6, ${0.5 * (1 - p)})`; cx.fillRect(0, 0, W, H);
      const c = lerp(0.6, 1, p), w = W * c, h = H * c;
      drawCard(Bs, b, t, (W - w) / 2, (H - h) / 2, w, h, 56 * (1 - p));
      return;
    }
  }
}

// ---------------------------------------------------------------- DOM layer (text, logo, end card)
function el(tag, cls, parent, css = {}) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  Object.assign(e.style, css);
  parent.appendChild(e);
  return e;
}
function rect(e, x, y, w, h) { const s = e.style; s.left = px(x); s.top = px(y); s.width = px(w); s.height = px(h); }
function show(e, on) { e.style.visibility = on ? 'visible' : 'hidden'; }
const RISE = 140;   // % of the line box: serif ascenders and Arabic dots reach above it
// A centred line that rises out of its own mask.
function line(parent, str, { y, size, h = Math.round(size * 1.3), cls = 'display', color = '#fff', x = 0, w = W, align = 'center', weight = null }) {
  const m = el('div', 'mask', parent);
  rect(m, x, y, w, h);
  m.style.textAlign = align;
  const s = el('span', cls, m, { display: 'inline-block', position: 'relative', fontSize: px(size), lineHeight: px(h), color });
  if (weight) s.style.fontWeight = weight;
  s.textContent = str;
  return { m, s, h, rise(p) { s.style.transform = `translateY(${(1 - p) * RISE}%)`; } };
}

const words = el('div', 'layer', stage);
const stampLayer = el('div', 'layer', stage);
const card = el('div', 'layer', stage, { background: PAPER });
// One line at a time in the middle third, cut in with its shot (their words change on the cut): English in the
// display face, Arabic in Dubai Bold at the same visual height.
const WORDS = (edit.words ?? []).map((w) => {
  const cls = w.cls ?? 'display', size = w.size ?? (cls === 'ui' ? 190 : 230);
  return { ...w, l: line(words, w.text, { y: w.y ?? 790, size, h: Math.round(size * 1.3), cls: `${cls} word`, color: w.color ?? '#fff' }) };
});
// every word sits only on shots that show it (labels from research/shots/labels.json, copied into edit.json as tags)
for (const w of WORDS) for (const s of segs) {
  if (cut(w.to) > s.t0 && cut(w.from) < s.t1 && !(s.tags ?? []).includes(w.tag)) throw new Error(`edit: "${w.text}" sits on ${s.shot}, which is not tagged ${w.tag}`);
}

const stamp = el('img', '', stampLayer);
stamp.src = '../../assets/ratio/logo.svg'; stamp.decoding = 'sync';
const ST = edit.stamp ?? { from: 0, to: 0, w: 330 };
const stH = ST.w * 1004 / 946;                        // logo.svg viewBox 946 x 1004
rect(stamp, (W - ST.w) / 2, (H - stH) / 2 - 60, ST.w, stH);

// End card: their white card with the gold logo, then the facts. Everything above y 1520; in the y 1080-1720
// band nothing reaches x 940 (Reels buttons).
const EC = edit.card ?? { from: 1e9 };
const ecLogo = el('img', '', card);
ecLogo.src = '../../assets/ratio/logo.svg'; ecLogo.decoding = 'sync';
const LOGO_W = 250, LOGO_H = LOGO_W * 1004 / 946;
rect(ecLogo, (W - LOGO_W) / 2, 120, LOGO_W, LOGO_H);
const ecHead = line(card, '7 branches', { y: 430, size: 96, color: INK });
const BRANCHES = ['Qurum  ·  Beach One', 'Al Khuwair  ·  Investment', 'Al Khoudh  ·  SQU', 'Al Hail  ·  Al Muzn Mall',
  'Ministry of Transport', 'PDO', 'Arab Open University (AOU)'];
const ecRows = BRANCHES.map((b, i) => line(card, b, { y: 572 + i * 76, size: 52, h: 70, cls: 'ui', color: INK }));
const ecFollow = line(card, 'Follow us on Instagram', { y: 1150, size: 52, h: 70, cls: 'ui', color: INK });
const ecHandle = line(card, '@ratio_om', { y: 1226, size: 150, h: 196, color: INK });
const ecRule = el('div', '', card, { background: GOLD, transformOrigin: '50% 50%' });
rect(ecRule, (W - 560) / 2, 1440, 560, 10);

// ---------------------------------------------------------------- paint
let token = 0;
async function paint(t) {
  const my = ++token;
  // which shots are on screen: the current one, plus the neighbour while a transition overlaps
  let i = segs.length - 1;
  while (i > 0 && segs[i].t0 > t) i--;
  const cur = segs[i], nxt = segs[i + 1], prv = segs[i - 1];
  let pair = null;
  if (nxt && t >= nxt.t0 - nxt.pre) pair = [cur, nxt];
  else if (prv && t < cur.t0 + cur.post) pair = [prv, cur];
  const footage = t < END + (nxt?.pre ?? 0);
  let A = null, Bs = null;
  if (footage) {
    release(t);
    [A, Bs] = await Promise.all(pair ? [source(pair[0], t), source(pair[1], t)] : [source(cur, t), null]);
    if (my !== token) return;                              // preview only: a newer frame was asked for
    cx.setTransform(DPR, 0, 0, DPR, 0, 0);
    // every frame starts from black: an edge or seam not fully covered would otherwise keep the previous frame's
    // pixels, and the output would depend on render order
    cx.fillStyle = '#000';
    cx.fillRect(0, 0, W, H);
    if (pair) transition(pair[0], A, pair[1], Bs, t); else draw(A, cur, t);
    // a soft dark oval behind the word on screen (no box), so white reads on pale walls and murals
    for (const w of WORDS) {
      if (t < cut(w.from) || t >= cut(w.to)) continue;
      const a = 0.4 * prog(t, cut(w.from), cut(w.from) + 0.2, ease.outCubic);
      cx.save();
      cx.translate(W / 2, (w.y ?? 790) + w.l.h / 2);
      cx.scale(1, 0.42);
      const g = cx.createRadialGradient(0, 0, 0, 0, 0, 600);
      g.addColorStop(0, `rgba(18, 11, 7, ${a})`);
      g.addColorStop(0.55, `rgba(18, 11, 7, ${a * 0.6})`);
      g.addColorStop(1, 'rgba(18, 11, 7, 0)');
      cx.fillStyle = g;
      cx.fillRect(-600, -600, 1200, 1200);
      cx.restore();
    }
    // under the logo stamp the shot dims with it, so the gold reads on their bright walls
    if (t >= cut(ST.from) && t < cut(ST.to)) {
      cx.fillStyle = `rgba(18, 11, 7, ${0.45 * prog(t, cut(ST.from), cut(ST.from) + 4 / FPS, ease.outCubic)})`;
      cx.fillRect(0, 0, W, H);
    }
  }

  // words: in on the cut with their shot (a 0.2 s rise out of the mask), hard out on the next cut
  for (const w of WORDS) {
    const on = t >= cut(w.from) && t < cut(w.to);
    show(w.l.m, on);
    if (on) w.l.rise(prog(t, cut(w.from), cut(w.from) + 0.2, ease.outExpo));
  }

  // logo stamp over the last shots (their ending): cuts in on the beat, settles in 4 frames
  const stOn = t >= cut(ST.from) && t < cut(ST.to);
  show(stamp, stOn);
  if (stOn) stamp.style.transform = `scale(${lerp(1.06, 1, prog(t, cut(ST.from), cut(ST.from) + 4 / FPS, ease.outCubic))})`;

  // end card
  const cOn = t >= cut(EC.from);
  show(card, cOn);
  if (cOn) {
    const r = (n, d = 0.36) => prog(t, hit(EC.from + n) - 0.18, hit(EC.from + n) - 0.18 + d, ease.outExpo);
    ecLogo.style.transform = `scale(${lerp(0.9, 1, r(0, 0.3))})`;
    ecHead.rise(r(1));
    ecRows.forEach((row, k) => row.rise(prog(t, hit(EC.from + 2) - 0.18 + k * 0.07, hit(EC.from + 2) + 0.2 + k * 0.07, ease.outExpo)));
    ecFollow.rise(r(4));
    ecHandle.rise(r(5, 0.42));
    ecRule.style.transform = `scaleX(${prog(t, hit(EC.from + 6), hit(EC.from + 6) + 0.5, ease.outExpo)})`;
  }
}

boot({ paint, duration: grid.duration ?? 48, width: W, height: H, fps: FPS, audio: 'audio.wav', grid,
  fonts: ['600 100px "Ratio Display"', '700 52px "Ratio UI"'] });
