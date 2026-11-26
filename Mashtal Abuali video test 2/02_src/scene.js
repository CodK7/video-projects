// Mashtal Abuali brand Reel, concept A v3 "ازرع.. اعتنِ.. اقطف".
// Render contract: window.seek(t) paints frame t as a pure function of time. No CSS animation,
// no timers, no requestAnimationFrame, no state carried between frames. Every impact time is a
// measured beat from beats.json (B[k]) or, inside the one burst, a measured half-beat (HB[k]).
'use strict';

const W = 1080, H = 1920, FPS = 30, F = 1 / FPS;
const C = { dg: '#1B2E1A', ol: '#5E7633', ac: '#A6A017', cr: '#F5F0E2', wh: '#FFFFFF' };
const cv = document.getElementById('c');
const ctx = cv.getContext('2d');
let B = [], HB = [], MEDIA = {}, IMG = {};

// QC hooks: when QC.on, drawing records max on-screen scale per photo and text/product boxes.
const QC = { on: false, scale: {}, text: [], prod: [] };
window.QC = QC;
const EVENTS = [];           // every timed visual event (beat index + label), for the cue sheet
window.EVENTS = EVENTS;

// ---------- math ----------
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a, b, u) => a + (b - a) * u;
const eo3 = u => 1 - Math.pow(1 - u, 3);
const ei3 = u => u * u * u;
const eio = u => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
const D2R = Math.PI / 180;
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- timing primitives ----------
// pop: element appears 2.5 frames before its beat, peaks at 1.08 on the beat, settles to 1.0.
function pop(t, T) {
  const t0 = T - 2.5 * F;
  if (t < t0) return null;
  const s = t <= T ? lerp(0.6, 1.08, eo3((t - t0) / (2.5 * F))) : lerp(1.08, 1.0, eio(clamp((t - T) / (3.5 * F))));
  return { s, a: clamp((t - t0) / (1.5 * F) + 0.34) };
}
// drop: card slams in from above the frame over 5 frames (accelerating), lands on the beat, small bounce.
// dy0 = start offset (negative), chosen so the card starts just above the top edge.
function drop(t, T, dy0 = -700) {
  const t0 = T - 5 * F;
  if (t < t0) return null;
  if (t < T) {
    const u = (t - t0) / (5 * F), e = u * u;
    return { dy: dy0 * (1 - e), k: 1.05 - 0.05 * e, r: 0.08 * (1 - e), a: 1 };
  }
  const v = clamp((t - T) / (6 * F));
  const b = Math.sin(v * Math.PI) * (1 - v);
  return { dy: -14 * b, k: 1 - 0.03 * Math.sin(v * Math.PI) * (1 - v), r: 0, a: 1 };
}
// exit: quick shrink-away (used before the held breath)
function exitK(t, T, dur = 5 * F) { return 1 - ei3(clamp((t - T) / dur)); }

// ---------- drawing helpers ----------
function bg(color) { ctx.fillStyle = color; ctx.fillRect(0, 0, W, H); }

function screenBox(x0, y0, x1, y1) {
  const m = ctx.getTransform();
  const pts = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function drawImg(key, dx, dy, dw, dh) {
  const m = MEDIA[key];
  if (QC.on) {
    const T = ctx.getTransform();
    const eff = Math.hypot(T.a, T.b) * dw / m.w;
    QC.scale[key] = Math.max(QC.scale[key] || 0, eff);
  }
  if (m.kind === 'photo') ctx.filter = 'contrast(1.05) saturate(1.04)';
  ctx.drawImage(IMG[key], 0, 0, m.w, m.h, dx, dy, dw, dh);
  ctx.filter = 'none';
}

function setFont(size, face) { ctx.font = `700 ${size}px ${face === 'C' ? 'Cairo' : 'ReemKufi'}`; }

// Text: (x, y) = anchor (right edge for align 'right', centre for 'center') on the baseline.
// Scaling/rotation is about the text box centre. Returns the unscaled box.
function text(str, x, y, size, color, o = {}) {
  ctx.save();
  setFont(size, o.face);
  ctx.direction = 'rtl'; ctx.textAlign = o.align || 'right'; ctx.textBaseline = 'alphabetic';
  const m = ctx.measureText(str);
  const w = m.width, asc = m.actualBoundingBoxAscent, desc = m.actualBoundingBoxDescent;
  const x0 = (o.align === 'center') ? x - w / 2 : x - w, x1 = x0 + w;
  const box = { x0, x1, top: y - asc, bot: y + desc, w };
  const s = o.s ?? 1, a = o.a ?? 1;
  if (s > 0.001 && a > 0.001) {
    const [cx, cy] = o.pivot || [(x0 + x1) / 2, (box.top + box.bot) / 2];
    ctx.globalAlpha *= a;
    ctx.translate(cx, cy); ctx.rotate(o.rot || 0); ctx.scale(s, s); ctx.translate(-cx, -cy);
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
    if (QC.on && a > 0.5 && s > 0.5) QC.text.push({ name: o.name || str, box: screenBox(x0, box.top, x1, box.bot), size });
  }
  ctx.restore();
  return box;
}

function rrect(x, y, w, h, r) {
  const p = new Path2D();
  p.roundRect(x, y, w, h, r);
  return p;
}

const ICON = {
  pin: new Path2D('M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z'),
  phone: new Path2D('M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z'),
};
function icon(name, cx, cy, size, color) {
  ctx.save(); ctx.translate(cx - size / 2, cy - size / 2); ctx.scale(size / 24, size / 24);
  ctx.fillStyle = color; ctx.fill(ICON[name]); ctx.restore();
}

// Pill: fully rounded. anchor = right edge (align right) or centre. Optional leading icon (RTL: on the right).
function pill(str, x, cy, o = {}) {
  const size = o.size || 54, h = o.h || Math.round(size * 1.8), padX = o.padX || 42;
  setFont(size, 'C');
  const tw = ctx.measureText(str).width;
  const iw = o.icon ? size * 1.0 + 14 : 0;
  const pw = tw + 2 * padX + iw;
  const x0 = o.align === 'center' ? x - pw / 2 : x - pw;
  const s = o.s ?? 1, a = o.a ?? 1;
  if (s < 0.001 || a < 0.001) return { x0, x1: x0 + pw };
  ctx.save();
  ctx.globalAlpha *= a;
  const cx = x0 + pw / 2;
  ctx.translate(cx, cy); ctx.scale(s, s); ctx.translate(-cx, -cy);
  ctx.fillStyle = o.bg; ctx.fill(rrect(x0, cy - h / 2, pw, h, h / 2));
  if (o.icon) icon(o.icon, x0 + pw - padX - size * 0.5, cy, size * 1.0, o.iconColor || C.ac);
  ctx.restore();
  // text drawn through text() so QC records it
  text(str, x0 + pw - padX - iw, cy + size * 0.36, size, o.fg, { face: 'C', s, a, name: 'pill:' + str, pivot: [cx, cy] });
  return { x0, x1: x0 + pw };
}

// ---------- shapes: lens leaf, circle, morph ----------
function splitCubic(p, u = 0.5) {
  const L = (a, b) => [lerp(a[0], b[0], u), lerp(a[1], b[1], u)];
  const [p0, p1, p2, p3] = p;
  const a = L(p0, p1), b = L(p1, p2), c = L(p2, p3), d = L(a, b), e = L(b, c), f = L(d, e);
  return [[p0, a, d, f], [f, e, c, p3]];
}
function lensSegs(w, h) {
  const R = [[0, -h / 2], [0.66 * w, -0.30 * h], [0.66 * w, 0.30 * h], [0, h / 2]];
  const Lf = [[0, h / 2], [-0.66 * w, 0.30 * h], [-0.66 * w, -0.30 * h], [0, -h / 2]];
  return [...splitCubic(R), ...splitCubic(Lf)];
}
function circleSegs(r) {
  const k = 0.5523 * r;
  return [[[0, -r], [k, -r], [r, -k], [r, 0]], [[r, 0], [r, k], [k, r], [0, r]],
          [[0, r], [-k, r], [-r, k], [-r, 0]], [[-r, 0], [-r, -k], [-k, -r], [0, -r]]];
}
function morphSegs(A, Bs, u) { return A.map((s, i) => s.map((p, j) => [lerp(p[0], Bs[i][j][0], u), lerp(p[1], Bs[i][j][1], u)])); }
function segPath(segs, cx, cy, rot) {
  const c = Math.cos(rot), s = Math.sin(rot);
  const T = ([x, y]) => [cx + x * c - y * s, cy + x * s + y * c];
  const p = new Path2D();
  const st = T(segs[0][0]); p.moveTo(st[0], st[1]);
  for (const sg of segs) { const a = T(sg[1]), b = T(sg[2]), d = T(sg[3]); p.bezierCurveTo(a[0], a[1], b[0], b[1], d[0], d[1]); }
  p.closePath();
  return p;
}
// photo inside the leaf, cream outline. s = photo scale (the photo rotates with the leaf).
function leafPhoto(key, cx, cy, w, h, rot, s, o = {}) {
  const path = segPath(lensSegs(w, h), cx, cy, rot);
  const m = MEDIA[key];
  ctx.save();
  if (o.shadow !== false) {
    ctx.save(); ctx.shadowColor = 'rgba(8,16,8,0.35)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 16;
    ctx.fillStyle = C.cr; ctx.fill(path); ctx.restore();
  }
  ctx.clip(path);
  ctx.translate(cx, cy); ctx.rotate(rot);
  const iw = m.w * s, ih = m.h * s;
  drawImg(key, -iw / 2 + (o.ox || 0) * s, -ih / 2 + (o.oy || 0) * s, iw, ih);
  ctx.restore();
  ctx.save(); ctx.lineWidth = o.stroke || 12; ctx.strokeStyle = C.cr; ctx.stroke(path); ctx.restore();
  if (QC.on) {   // exact bounds of the rotated leaf outline (sampled curve)
    const c = Math.cos(rot), sn = Math.sin(rot), xs = [], ys = [];
    for (const sg of lensSegs(w, h)) for (let i = 0; i <= 16; i++) {
      const u = i / 16, v = 1 - u;
      const x = v * v * v * sg[0][0] + 3 * v * v * u * sg[1][0] + 3 * v * u * u * sg[2][0] + u * u * u * sg[3][0];
      const y = v * v * v * sg[0][1] + 3 * v * v * u * sg[1][1] + 3 * v * u * u * sg[2][1] + u * u * u * sg[3][1];
      xs.push(cx + x * c - y * sn); ys.push(cy + x * sn + y * c);
    }
    const T = ctx.getTransform();
    const P = xs.map((x, i) => [T.a * x + T.c * ys[i] + T.e, T.b * x + T.d * ys[i] + T.f]);
    QC.prod.push({ name: key, box: [Math.min(...P.map(p => p[0])), Math.min(...P.map(p => p[1])), Math.max(...P.map(p => p[0])), Math.max(...P.map(p => p[1]))] });
  }
}

// Card: white frame (14 px for photos, roomier padding for cut-outs on white), radius 38, soft shadow.
function card(key, cx, cy, s, rotDeg, o = {}) {
  const m = MEDIA[key];
  const pad = m.kind === 'cut' ? 30 : 14;
  const iw = m.w * s, ih = m.h * s, cw = iw + 2 * pad, ch = ih + 2 * pad;
  const k = o.k ?? 1;
  if (k < 0.01) return;
  ctx.save();
  ctx.globalAlpha *= (o.a ?? 1);
  ctx.translate(cx, cy); ctx.rotate(rotDeg * D2R + (o.r || 0)); ctx.scale(k, k);
  ctx.save();
  ctx.shadowColor = 'rgba(8,16,8,0.30)'; ctx.shadowBlur = 44; ctx.shadowOffsetY = 18;
  ctx.fillStyle = C.wh; ctx.fill(rrect(-cw / 2, -ch / 2, cw, ch, 38));
  ctx.restore();
  ctx.save();
  if (m.kind !== 'cut') ctx.clip(rrect(-iw / 2, -ih / 2, iw, ih, 26));
  drawImg(key, -iw / 2, -ih / 2, iw, ih);
  ctx.restore();
  if (QC.on) QC.prod.push({ name: key, box: screenBox(-cw / 2, -ch / 2, cw / 2, ch / 2) });
  ctx.restore();
}
// Cut-out straight on the background (knives on cream)
function cutout(key, cx, cy, s, rotDeg, o = {}) {
  const m = MEDIA[key];
  const k = o.k ?? 1;
  const iw = m.w * s, ih = m.h * s;
  ctx.save();
  ctx.globalAlpha *= (o.a ?? 1);
  ctx.translate(cx, cy); ctx.rotate(rotDeg * D2R + (o.r || 0)); ctx.scale(k, k);
  // products shot on white sit on cream with multiply (brief): no halo, the photo's own soft shadow stays
  if (o.mul) ctx.globalCompositeOperation = 'multiply';
  else if (o.shadow !== false) { ctx.shadowColor = 'rgba(8,16,8,0.22)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 16; }
  drawImg(key, -iw / 2, -ih / 2, iw, ih);
  if (QC.on) QC.prod.push({ name: key, box: screenBox(-iw / 2, -ih / 2, iw / 2, ih / 2) });
  ctx.restore();
}
function toScreen(cx, cy, s, rotDeg, key, lx, ly) {
  const m = MEDIA[key];
  const x = (lx - m.w / 2) * s, y = (ly - m.h / 2) * s, r = rotDeg * D2R;
  return [cx + x * Math.cos(r) - y * Math.sin(r), cy + x * Math.sin(r) + y * Math.cos(r)];
}

// Hand-drawn swash under an accent word, drawn on from right to left (progress p 0..1).
function swash(x0, x1, y, p, color) {
  if (p <= 0) return;
  const N = 48, pts = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const x = lerp(x1 + 6, x0 - 26, u);
    const yy = y + 10 * Math.sin(u * Math.PI * 0.95) + 4 * Math.sin(u * 7.0) - (u > 0.82 ? ((u - 0.82) / 0.18) ** 2 * 34 : 0);
    pts.push([x, yy]);
  }
  const n = Math.max(1, Math.floor(p * N));
  ctx.save(); ctx.strokeStyle = color; ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const u = i / N;
    ctx.lineWidth = 6 + 9 * Math.sin(Math.PI * clamp(u * 1.05));
    ctx.beginPath(); ctx.moveTo(pts[i][0], pts[i][1]); ctx.lineTo(pts[i + 1][0], pts[i + 1][1]); ctx.stroke();
  }
  ctx.restore();
}

// Slice transition: before T the blade line draws across the frame (anticipation, 4 frames),
// from T scene A splits along the line and both halves fly apart, revealing scene B.
function slice(t, T, P, ang, drawA, drawB, lineColor) {
  const d = [Math.cos(ang), Math.sin(ang)], n = [-d[1], d[0]];
  if (t < T) {
    drawA(t);
    const g = clamp((t - (T - 4 * F)) / (4 * F));
    if (g > 0) {
      const S = [P[0] - d[0] * 900, P[1] - d[1] * 900];      // the blade line sweeps through P over 4 frames
      ctx.save(); ctx.strokeStyle = lineColor; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(S[0], S[1]); ctx.lineTo(S[0] + d[0] * 1800 * g, S[1] + d[1] * 1800 * g); ctx.stroke();
      ctx.restore();
    }
    return;
  }
  drawB(t);
  const u = clamp((t - T) / 0.30);
  if (u >= 1) return;
  const s = 34 + 1900 * (1 - Math.pow(1 - u, 2.2));
  for (const sg of [1, -1]) {
    ctx.save();
    ctx.translate(n[0] * s * sg + d[0] * s * 0.3 * sg, n[1] * s * sg + d[1] * s * 0.3 * sg);
    const far = 4000;
    ctx.beginPath();
    ctx.moveTo(P[0] - d[0] * far, P[1] - d[1] * far);
    ctx.lineTo(P[0] + d[0] * far, P[1] + d[1] * far);
    ctx.lineTo(P[0] + d[0] * far + n[0] * far * sg, P[1] + d[1] * far + n[1] * far * sg);
    ctx.lineTo(P[0] - d[0] * far + n[0] * far * sg, P[1] - d[1] * far + n[1] * far * sg);
    ctx.closePath();
    ctx.clip();
    const qc = QC.on; QC.on = false;   // frozen frame of A, already QC'd
    drawA(T - 0.0001);
    QC.on = qc;
    ctx.restore();
  }
}

// ---------- layout constants ----------
const HX = 1000, HY = 455, HS = 200;      // headline: right edge, baseline, size
const PILL_Y = 610, PILL_S = 54;          // category pill
const ev = (k, label, half = false) => EVENTS.push({ k, half, label });
let DUR = 28;                             // set from beats.json at load

// ---------- scene data (built once, after beats load) ----------
// v3 "ازرع.. اعتنِ.. اقطف": the hook names the three sections in order, each section keeps the
// colour its hook word had (ازرع cream, اعتنِ olive, اقطف deep green). Section starts sit on the
// track's phrase lifts; "فعلاً" lands on the strongest lift (beat 32); the contact lines land on
// the track's final hit (beat 52), then the end card holds through the decay.
let S = {};
function build() {
  S.hookBalang = { key: 'balang', cx: 420, cy: 1150, s0: 0.93, s1: 0.98 };
  S.hookKnife = { key: 'knife_graft440', cx: 500, cy: 1190, s: 0.78 };

  // ازرع (cream): three hero cut-outs on cream (multiply), 2 beats each
  S.heroes = [
    { k: 4, key: 'lemon_seedling', cx: 320, cy: 1150, s: 1.24, rot: -3, pill: 'شتلات' },
    { k: 6, key: 'moringa', cx: 770, cy: 1130, s: 1.26, rot: 3, pill: 'شتلة المورنجا' },
    { k: 8, key: 'strawberry_pot', cx: 540, cy: 1170, s: 0.95, rot: 0, pill: 'أصص' },
  ];
  // the one half-beat burst: the small photos (seeds, soil, tillers)
  S.burst = [
    { hk: 10, key: 'watermelon_seed', cx: 285, cy: 930, s: 0.9, rot: -4, pill: 'بذور' },
    { hk: 10.5, key: 'bean_seed', cx: 775, cy: 900, s: 0.9, rot: 4, pill: 'بذور' },
    { hk: 11, key: 'corn_seed', cx: 215, cy: 1300, s: 1.2, rot: 3, pill: 'بذور' },
    { hk: 11.5, key: 'soil_bag', cx: 520, cy: 1270, s: 1.2, rot: -3, pill: 'تربة' },
    { hk: 12, key: 'tiller_wm450', cx: 820, cy: 1290, s: 1.15, rot: 5, pill: 'حراثات' },
    { hk: 12.5, key: 'tillers_shop', cx: 560, cy: 1505, s: 1.12, rot: -2, pill: 'حراثات' },
  ];
  S.flowers = [
    { k: 13, key: 'bougainvillea', cx: 330, cy: 900, s: 1.2, rot: -5, pill: 'ورد جهنمي' },
    { k: 14, key: 'rose', cx: 770, cy: 1000, s: 1.18, rot: 5, pill: 'ورد كشميري' },
    { k: 15, key: 'adenium', cx: 500, cy: 1250, s: 1.16, rot: -2, pill: 'أدينيوم' },
  ];
  // اعتنِ (olive): knives hold 2 beats each, then irrigation, pesticide, fruit-protection bags
  S.care = [
    { k: 16, key: 'knife_graft_tw', cx: 545, cy: 930, s: 1.12, rot: -5, pill: 'سكين التطعيم' },
    { k: 18, key: 'knife_saqar', cx: 360, cy: 1180, s: 0.95, rot: -4, pill: 'سكين صقر' },
    { k: 20, key: 'knife_colombia', cx: 600, cy: 1380, s: 1.02, rot: -6, pill: 'سكين كولومبيا' },
    { k: 22, key: 'timer_orange', cx: 250, cy: 930, s: 1.08, rot: -5, pill: 'ري' },
    { k: 23, key: 'timer_mint', cx: 560, cy: 1010, s: 1.02, rot: 4, pill: 'ري' },
    { k: 24, key: 'timer_black', cx: 840, cy: 1130, s: 1.02, rot: -5, pill: 'ري' },
    { k: 25, key: 'scatto', cx: 300, cy: 1450, s: 1.12, rot: 3, pill: 'مبيدات' },
    { k: 26, key: 'fruit_bags', cx: 650, cy: 1250, s: 1.05, rot: -3, pill: 'أكياس حماية الثمار' },
  ];
  // اقطف (deep green)
  S.harvest = [
    { k: 34, key: 'picking_pole', cx: 330, cy: 1080, s: 1.18, rot: -4, pill: 'أداة قطف الثمار' },
    { k: 36, key: 'guava_worker', cx: 750, cy: 1000, s: 1.18, rot: 5, pill: 'شتلات جوافة' },
    { k: 37, key: 'lemon_rows', cx: 520, cy: 1255, s: 0.84, rot: -2, pill: 'ليمون عماني' },
    { k: 38, key: 'zam_rows', cx: 800, cy: 1330, s: 1.18, rot: 4, pill: 'زام عماني' },
  ];
  S.store = { k: 40, key: 'storefront', cx: 330, cy: 1185, s: 1.2, rot: -4 };

  // events (beat index, label) for the cue sheet
  ev(0, 'hook frame 0: بالنج seedlings + "ازرع"');
  ev(1, 'slice 1 -> grafting knife 440A card + "اعتنِ"');
  ev(2, 'slice 2 -> guava with fruit in the leaf + "اقطف" (accent)');
  ev(3, 'swash draws under "اقطف"');
  ev(4, 'cut to cream: headline "ازرع" + pill; lemon seedling');
  ev(6, 'moringa slides in / pill "شتلة المورنجا"');
  ev(8, 'push: the pot replaces the seedlings / pill "أصص"');
  for (const c of S.burst) ev(c.hk, `burst card pops: ${c.key} / pill "${c.pill}"`, c.hk % 1 !== 0);
  for (const c of S.flowers) ev(c.k, `flower card drops: ${c.key} / pill "${c.pill}"` + (c.k === 13 ? ' (burst cards fall away)' : ''));
  ev(16, 'SLICE (blade line) -> olive, headline "اعتنِ"; grafting knife card');
  for (const c of S.care.slice(1)) ev(c.k, `card drops: ${c.key} / pill "${c.pill}"`);
  ev(27, 'motion start (not a hit): leaf begins to grow out of the fruit-bags card; its hit is beat 28');
  ev(28, 'leaf fills the frame: لمبج عماني with fruit, headline "اقطف"');
  ev(30, 'pop "شتلات"'); ev(31, 'pop "تثمر"'); ev(32, 'pop "فعلاً" (accent) + swash, on the strongest lift');
  for (const c of S.harvest) ev(c.k, `card drops: ${c.key} / pill "${c.pill}"`);
  ev(40, 'cut to cream: "فرعين" + storefront card');
  ev(41, 'pop "لخدمتكم"'); ev(42, 'pin pill "فرع إزكي"'); ev(43, 'pin pill "فرع زكيت"');
  ev(44, 'held breath: the leaf lifts off the storefront card');
  ev(46, 'leaf closes into the badge, logo pops');
  ev(47, 'pop "مشتل أبو علي"'); ev(48, 'pop "جودة.."'); ev(49, 'pop "تنوع.."'); ev(50, 'pop "ثقة"');
  ev(51, 'phone pill'); ev(52, 'final hit: branches line + Google Maps line');
}
const tk = k => (Number.isInteger(k) ? B[k] : HB[Math.floor(k)]);

// ---------- headline + pill ----------
function headline(t, word, color, T, o = {}) {
  const p = o.noPop ? { s: 1, a: 1 } : pop(t, T);
  if (!p) return null;
  return text(word, HX, HY, HS, color, { s: p.s, a: p.a, name: 'headline:' + word });
}
// pill whose text follows a list [{k, text}] (each change pops on its beat)
function catPill(t, list, bgc, fgc) {
  let cur = null;
  for (const it of list) if (t >= tk(it.k) - 2.5 * F) cur = it;
  if (!cur) return;
  const p = pop(t, tk(cur.k));
  pill(cur.text, HX, PILL_Y, { size: PILL_S, bg: bgc, fg: fgc, s: p.s, a: p.a });
}

// generic card stack with drops; scatter after Ts (cards fly out from the pile centre)
function stack(t, list, o = {}) {
  for (const c of list) {
    const T = tk(c.k ?? c.hk);
    let d;
    if (o.inPlace && o.inPlace(c)) {        // first card of a scene revealed by a transition: settles
      const v = clamp((t - T) / (6 * F));
      d = { dy: 0, k: lerp(1.03, 1, eo3(v)), r: 0, a: 1 };
    } else if (o.mode === 'pop') { const p = pop(t, T); d = p && { dy: 0, k: p.s, r: 0, a: p.a }; }
    else {
      const m = MEDIA[c.key], hh = m.h * c.s + 60;
      d = drop(t, T, -(c.cy + hh / 2 + 40));
    }
    if (!d) continue;
    let cx = c.cx, cy = c.cy + d.dy, r = d.r, k = d.k, a = d.a;
    if (o.scatter !== undefined && t >= o.scatter) {
      const u = clamp((t - o.scatter) / 0.3);
      let dx = c.cx - 540, dy = c.cy - 1080, L = Math.hypot(dx, dy);
      if (L < 120) { dx = 0.35; dy = 1; L = Math.hypot(dx, dy); }
      const dist = 1800 * (1 - Math.pow(1 - u, 2.4));
      cx += dx / L * dist; cy += dy / L * dist; r += (dx > 0 ? 1 : -1) * 0.9 * ei3(u);
    }
    let qcOff = false;
    if (o.fall !== undefined && t >= o.fall) {
      if (t > o.fall + 0.26) continue;     // gone below the frame
      qcOff = true;
      const u = clamp((t - o.fall) / 0.24);
      const e = 1 - Math.pow(1 - u, 2.2);
      cy += 1500 * e; r += (c.cx > 540 ? 1 : -1) * 0.5 * e;
    }
    const qc = QC.on; if (qcOff) QC.on = false;
    card(c.key, cx, cy, c.s, c.rot, { k, r, a });
    QC.on = qc;
  }
}

// ---------- scenes ----------
// HOOK S0: cream, بالنج seedlings (multiply, the photo's own shadow), "ازرع"
function hookS0(t) {
  bg(C.cr);
  const hb = S.hookBalang;
  const u = clamp(t / B[1]);
  cutout(hb.key, hb.cx - 14 * u, hb.cy - 10 * u, lerp(hb.s0, hb.s1, u), 0, { mul: true });
  const settle = lerp(1.04, 1.0, eo3(clamp(t / (5 * F))));
  text('ازرع', HX, HY, HS, C.dg, { s: settle, name: 'hook:ازرع' });
}
// HOOK S1: olive, the 440A grafting knife on a white card, "ازرع / اعتنِ"
function hookS1(t) {
  bg(C.ol);
  const hk = S.hookKnife;
  const u = clamp((t - B[1]) / (B[2] - B[1]));
  card(hk.key, hk.cx - 20 * u, hk.cy - 14 * u, hk.s, lerp(-2, -4.5, u));
  text('ازرع', HX, HY, HS, C.cr, { name: 'hook:ازرع' });
  const p = pop(t, B[1]) || { s: 1, a: 1 };
  text('اعتنِ', HX, HY + 225, HS, C.cr, { s: p.s, a: p.a, name: 'hook:اعتنِ' });
}
// HOOK S2: deep green, guava with real fruit in the leaf, "ازرع / اعتنِ / اقطف" + swash
function hookS2(t) {
  bg(C.dg);
  const u = clamp((t - B[2]) / (B[4] - B[2]));
  leafPhoto('guava_fruit', 330, 1260, 540, 880, -24 * D2R, lerp(1.24, 1.29, u), { ox: 0, oy: 10 });
  text('ازرع', HX, HY, HS, C.cr, { name: 'hook:ازرع' });
  text('اعتنِ', HX, HY + 225, HS, C.cr, { name: 'hook:اعتنِ' });
  const p = pop(t, B[2]) || { s: 1, a: 1 };
  const bx = text('اقطف', HX, HY + 450, HS, C.ac, { s: p.s, a: p.a, name: 'hook:اقطف' });
  const sp = clamp((t - (B[3] - 2 * F)) / (8 * F));
  swash(bx.x0, bx.x1, bx.bot + 26, eo3(sp), C.ac);
}
const HOOK_ANG = 28.2 * D2R;               // the grafting knife's own blade angle
function hook(t) {
  if (t < B[2] - 4 * F) slice(t, B[1], [540, 1150], HOOK_ANG, hookS0, hookS1, C.dg);
  else slice(t, B[2], [540, 1140], HOOK_ANG, hookS1, hookS2, C.cr);
}

// ازرع: cream. Seedling heroes (2 beats each), the half-beat burst, then three flower cards.
function heroPose(i, t) {
  const c = S.heroes[i], T = B[c.k];
  let dx = 0, a = 1;
  if (i === 0) {                           // there on the cut, small settle
    if (t < T) return null;
  } else {                                 // slides in from the right, accelerating into the beat, recoil
    const t0 = T - 6 * F;
    if (t < t0) return null;
    const u = clamp((t - t0) / (6 * F));
    const v = clamp((t - T) / (6 * F));
    dx = 760 * (1 - u * u) - (t > T ? 22 * Math.sin(v * Math.PI) * (1 - v) : 0);   // accelerates into a hard stop on the beat
  }
  // exits. Beat 8 is a conveyor push: the seedlings move left exactly as far as the pot moves in, so the
  // gap between them never closes (no overlap), then clear the frame after the stop. The pot leaves at beat 10.
  if (i < 2) {
    const T8 = B[8], t0 = T8 - 6 * F;
    if (t > t0) {
      const u = clamp((t - t0) / (6 * F));
      dx -= 760 * u * u;                    // same curve as the pot: the gap never closes
      if (t > T8) dx -= 700 * eo3(clamp((t - T8) / (5 * F)));
    }
  } else if (t > B[10] - 2 * F) {
    const u = clamp((t - (B[10] - 2 * F)) / (6 * F));
    dx -= 1300 * (1 - Math.pow(1 - u, 2));
  }
  return { dx, a };
}
function zraa(t) {
  bg(C.cr);
  S.heroes.forEach((c, i) => {
    const p = heroPose(i, t);
    if (!p) return;
    const settle = i === 0 ? lerp(1.03, 1, eo3(clamp((t - B[4]) / (6 * F)))) : 1;
    const make = i === 0 ? 170 * (1 - eo3(clamp((t - (B[6] - 6 * F)) / (9 * F)))) : 0;   // room for the moringa
    cutout(c.key, c.cx + p.dx + make, c.cy, c.s, c.rot, { mul: true, k: settle });
  });
  stack(t, S.burst, { mode: 'pop', fall: B[13] - 1 * F });
  stack(t, S.flowers);
  headline(t, 'ازرع', C.dg, B[4], { noPop: true });
  catPill(t, [...S.heroes.map(c => ({ k: c.k, text: c.pill })), ...S.burst.map(c => ({ k: c.hk, text: c.pill })),
    ...S.flowers.map(c => ({ k: c.k, text: c.pill }))], C.dg, C.cr);
}
// اعتنِ: olive, cards drop and stack; the first knife card is revealed by the slice
function care(t) {
  bg(C.ol);
  stack(t, S.care, { inPlace: c => c.k === 16 });
  headline(t, 'اعتنِ', C.cr, B[16], { noPop: t > B[16] + 6 * F });
  catPill(t, S.care.map(c => ({ k: c.k, text: c.pill })), C.cr, C.dg);
}
// leaf grows out of the fruit-bags card and fills the frame exactly on beat 28
function leafGrow(t) {
  const T0 = B[27] - 2 * F, T1 = B[28];
  const u = clamp((t - T0) / (T1 - T0));
  const e = Math.pow(u, 4) * 0.95 + u * 0.05;
  const h = lerp(70, 3060, e), w = h * 0.6;
  const fb = S.care[7];
  const cx = lerp(fb.cx, 540, e), cy = lerp(fb.cy, 960, e), rot = lerp(14, 4, e) * D2R;
  care(t);
  const path = segPath(lensSegs(w, h), cx, cy, rot);
  ctx.save(); ctx.clip(path); harvest(t); ctx.restore();
  ctx.save(); ctx.lineWidth = 12; ctx.strokeStyle = C.cr; ctx.stroke(path); ctx.restore();
}
// اقطف: deep green, لمبج عماني with fruit in the leaf, "شتلات تثمر فعلاً", then picking & rows
function harvest(t) {
  bg(C.dg);
  const T = B[28];
  const v = clamp((t - (B[27] - 2 * F)) / (T - B[27] + 2 * F));
  const away = clamp((t - (B[34] - 6 * F)) / (10 * F));
  const lk = 1 - 0.18 * eo3(away);
  leafPhoto('lambaj_fruit', lerp(420, 320, eo3(v)) - 40 * eo3(away), 1170 - 60 * eo3(away), 560 * lk, 990 * lk, lerp(-4, -9, eo3(v)) * D2R,
    lerp(1.23, 1.28, clamp((t - T) / 3)) * lk, { oy: 0 });
  stack(t, S.harvest);
  headline(t, 'اقطف', C.cr, T);
  catPill(t, [{ k: 28, text: 'لمبج عماني' }, ...S.harvest.map(c => ({ k: c.k, text: c.pill }))], C.cr, C.dg);
  const ex = clamp((t - (B[34] - 3 * F)) / (5 * F));
  if (ex < 1) {
    const words = [['شتلات', 30, C.cr], ['تثمر', 31, C.cr], ['فعلاً', 32, C.ac]];
    let accentBox = null;
    words.forEach(([wd, k, col], i) => {
      const p = pop(t, B[k]); if (!p) return;
      const bx = text(wd, 940, 860 + i * 175, 150, col, { s: p.s * (1 - ex), a: p.a, name: 'sub:' + wd });
      if (k === 32) accentBox = bx;
    });
    if (accentBox && t >= B[32] - 2 * F) swash(accentBox.x0, accentBox.x1, accentBox.bot + 24, eo3(clamp((t - (B[32] - 2 * F)) / (8 * F))) * (1 - ex), C.ac);
  }
}
// BRANCHES: cream, "فرعين لخدمتكم", storefront card, two pin pills
function branches(t, exitAt) {
  bg(C.cr);
  const xk = exitAt !== undefined ? exitK(t, exitAt) : 1;
  const st = S.store;
  const d = drop(t, B[40], -(st.cy + 400)) || { dy: 0, k: 1, r: 0, a: 1 };
  const cardK = exitAt !== undefined ? 1 - eo3(clamp((t - exitAt) / (6 * F))) : 1;
  if (cardK > 0.01) card(st.key, st.cx, st.cy + d.dy, st.s, st.rot, { k: d.k * cardK, r: d.r, a: d.a });
  const p1 = pop(t, B[40]); if (p1) text('فرعين', HX, HY, HS, C.dg, { s: p1.s * xk, a: p1.a, name: 'title:فرعين' });
  const p2 = pop(t, B[41]); if (p2) text('لخدمتكم', HX, HY + 200, 160, C.dg, { s: p2.s * xk, a: p2.a, name: 'title:لخدمتكم' });
  const p3 = pop(t, B[42]); if (p3) pill('فرع إزكي', 940, 1020, { size: 56, bg: C.dg, fg: C.cr, icon: 'pin', s: p3.s * xk, a: p3.a });
  const p4 = pop(t, B[43]); if (p4) pill('فرع زكيت', 940, 1160, { size: 56, bg: C.dg, fg: C.cr, icon: 'pin', s: p4.s * xk, a: p4.a });
}
// HELD BREATH: a white leaf lifts off the storefront card and closes into the badge circle
const BADGE = { cx: 540, cy: 650, D: 510, mark: 232 };
function breath(t) {
  branches(t, B[44]);
  const u = clamp((t - B[44]) / (B[46] - B[44]));
  const e = eio(u);
  const st = S.store;
  const cx = lerp(st.cx, BADGE.cx, e), cy = lerp(st.cy - 40, BADGE.cy, e);
  const lw = lerp(210, BADGE.D, e), lh = lerp(380, BADGE.D, e);
  const segs = morphSegs(lensSegs(lw, lh), circleSegs(BADGE.D / 2), ei3(clamp((u - 0.25) / 0.75)));
  const rot = lerp(-24, 0, e) * D2R;
  const path = segPath(segs, cx, cy, rot);
  const g = lerp(0.25, 1, eo3(clamp(u / 0.3)));
  ctx.save(); ctx.translate(cx, cy); ctx.scale(g, g); ctx.translate(-cx, -cy);
  ctx.shadowColor = 'rgba(8,16,8,0.28)'; ctx.shadowBlur = 44; ctx.shadowOffsetY = 18;
  ctx.fillStyle = C.wh; ctx.fill(path);
  ctx.restore();
}
// END CARD
function endCard(t) {
  bg(C.cr);
  const hold = clamp((t - B[52]) / (DUR - B[52]));
  const G = 1 + 0.025 * eio(hold);                // slow push-in through the hold
  ctx.save(); ctx.translate(540, 1000); ctx.scale(G, G); ctx.translate(-540, -1000);
  const cl = clamp((t - B[46]) / (6 * F));
  const dk = 1 + 0.05 * Math.sin(cl * Math.PI) * (1 - cl);
  ctx.save();
  ctx.translate(BADGE.cx, BADGE.cy); ctx.scale(dk, dk);
  ctx.shadowColor = 'rgba(8,16,8,0.28)'; ctx.shadowBlur = 44; ctx.shadowOffsetY = 18;
  ctx.fillStyle = C.wh; ctx.beginPath(); ctx.arc(0, 0, BADGE.D / 2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  const pm = pop(t, B[46]);
  if (pm) {
    const breathe = 1 + 0.012 * Math.sin((t - B[46]) * 2 * Math.PI / 2.0);
    const ms = BADGE.mark / MEDIA.logo_mark.w * pm.s * breathe;
    ctx.save(); ctx.globalAlpha = pm.a; ctx.translate(BADGE.cx, BADGE.cy + 6); ctx.scale(ms, ms);
    drawImg('logo_mark', -MEDIA.logo_mark.w / 2, -MEDIA.logo_mark.h / 2, MEDIA.logo_mark.w, MEDIA.logo_mark.h);
    ctx.restore();
  }
  const pn = pop(t, B[47]);
  if (pn) text('مشتل أبو علي', 540, 1075, 150, C.dg, { align: 'center', s: pn.s, a: pn.a, name: 'end:name' });
  setFont(76, 'C');
  const words = ['جودة..', 'تنوع..', 'ثقة'], gap = 26;
  const ws = words.map(w => ctx.measureText(w).width);
  const total = ws.reduce((a, b) => a + b, 0) + gap * 2;
  let xr = 540 + total / 2;
  words.forEach((w, i) => {
    const p = pop(t, B[48 + i]);
    if (p) text(w, xr, 1200, 76, C.ol, { face: 'C', s: p.s, a: p.a, name: 'end:tag:' + w });
    xr -= ws[i] + gap;
  });
  const pp = pop(t, B[51]);
  if (pp) pill('99811008 · 91222978', 540, 1320, { size: 62, h: 116, bg: C.dg, fg: C.cr, icon: 'phone', align: 'center', s: pp.s, a: pp.a });
  const pb = pop(t, B[52]);
  if (pb) {
    setFont(56, 'C');
    const parts = ['فرع إزكي', 'فرع زكيت'];
    const pw = parts.map(s => ctx.measureText(s).width);
    const isz = 50, gapIn = 10, sep = 70;
    const tot = pw[0] + pw[1] + 2 * (isz + gapIn) + sep;
    let x = 540 + tot / 2;
    ctx.save();
    const cx = 540, cy = 1440;
    ctx.translate(cx, cy); ctx.scale(pb.s, pb.s); ctx.translate(-cx, -cy); ctx.globalAlpha = pb.a;
    parts.forEach((s, i) => {
      icon('pin', x - isz / 2, 1440, isz, C.ac);
      x -= isz + gapIn;
      text(s, x, 1460, 56, C.dg, { face: 'C', name: 'end:branch:' + s });
      x -= pw[i];
      if (i === 0) { text('·', x - sep / 2 + 8, 1460, 56, C.dg, { face: 'C', name: 'end:dot' }); x -= sep; }
    });
    ctx.restore();
    text('ابحث عنا في خرائط Google', 540, 1556, 50, C.ol, { face: 'C', align: 'center', s: pb.s, a: pb.a, name: 'end:maps' });
  }
  ctx.restore();
}

// ---------- master ----------
const SLICE2_P = [500, 1250], SLICE2_ANG = -20 * D2R;   // blade line across the adenium card, ازرع -> اعتنِ
function seek(t) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1; ctx.filter = 'none'; ctx.globalCompositeOperation = 'source-over';
  if (QC.on) { QC.text = []; QC.prod = []; }
  if (t < B[4]) hook(t);
  else if (t < B[16] + 0.34) slice(t, B[16], SLICE2_P, SLICE2_ANG, zraa, care, C.dg);
  else if (t < B[27] - 2 * F) care(t);
  else if (t < B[28]) leafGrow(t);
  else if (t < B[40]) harvest(t);
  else if (t < B[44]) branches(t);
  else if (t < B[46]) breath(t);
  else endCard(t);
}

async function load() {
  const [beats, media] = await Promise.all([fetch('beats.json').then(r => r.json()), fetch('media.json').then(r => r.json())]);
  B = beats.beats.map(b => b.t);
  DUR = beats.section_length_s;
  HB = beats.half_beats.map(h => h.t);
  MEDIA = media;
  await Promise.all(Object.entries(MEDIA).map(([k, m]) => new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => { IMG[k] = im; res(); };
    im.onerror = () => rej(new Error('image ' + m.file));
    im.src = m.file;
  })));
  await Promise.all(Object.values(IMG).map(im => im.decode()));
  await document.fonts.load('700 100px ReemKufi');
  await document.fonts.load('700 100px Cairo');
  await document.fonts.ready;
  build();
  window.seek = seek;
  window.BEATS = { B, HB };
  seek(0);
  return true;
}
window.ready = load();
