// Mashtal Abuali brand Reel, concept A "طعّم.. ازرع.. اقطف".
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
      const S = [P[0] - d[0] * 1500, P[1] - d[1] * 1500];
      ctx.save(); ctx.strokeStyle = lineColor; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(S[0], S[1]); ctx.lineTo(S[0] + d[0] * 3000 * g, S[1] + d[1] * 3000 * g); ctx.stroke();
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

// ---------- scene data (built once, after beats load) ----------
let S = {};
function build() {
  const rng = mulberry32(20261021);
  const jit = () => (rng() - 0.5) * 2;   // seeded, fixed at load (not per frame)

  // Hook knife (frame 0), placed so its blade runs across the frame on its own 28 degree angle
  S.hookKnife = { key: 'knife_graft440', s0: 1.19, s1: 1.235, tip: [60, 905] };

  S.knives = [
    { k: 4, key: 'knife_graft_tw', kind: 'cut', cx: 540, cy: 880, s: 1.15, rot: -9, pill: 'سكين التطعيم' },
    { k: 5, key: 'knife_saqar', kind: 'card', cx: 330, cy: 1190, s: 0.92, rot: -4, pill: 'سكين صقر' },
    { k: 6, key: 'knife_colombia', kind: 'cut', cx: 590, cy: 1420, s: 1.12, rot: -8, pill: 'سكين كولومبيا' },
  ];
  S.act2 = [
    { k: 8, key: 'timer_orange', cx: 290, cy: 975, s: 1.12, rot: -5, pill: 'ري' },
    { k: 9, key: 'strawberry_pot', cx: 720, cy: 1010, s: 0.82, rot: 4, pill: 'أصص' },
    { k: 10, key: 'timer_mint', cx: 330, cy: 1370, s: 1.08, rot: 4, pill: 'ري' },
    { k: 11, key: 'fruit_bags', cx: 735, cy: 1395, s: 1.05, rot: -3, pill: 'أكياس حماية الثمار' },
    { k: 12, key: 'balang', cx: 540, cy: 1150, s: 0.62, rot: 3, pill: 'شتلات بالنج' },
    { k: 13, key: 'timer_black', cx: 250, cy: 1210, s: 1.05, rot: -6, pill: 'ري' },
    { k: 14, key: 'watermelon_seed', cx: 790, cy: 960, s: 0.92, rot: 5, pill: 'بذور' },
    { k: 15, key: 'moringa', cx: 520, cy: 1290, s: 1.08, rot: -3, pill: 'شتلة المورنجا' },
  ];
  // burst: half-beat cards (HB index = the beat they follow)
  S.burst = [
    { hk: 16, key: 'tiller_wm450', cx: 320, cy: 800, s: 1.15, rot: -3, pill: 'حراثات' },
    { hk: 16.5, key: 'tillers_shop', cx: 770, cy: 830, s: 1.15, rot: 4, pill: 'حراثات' },
    { hk: 17, key: 'soil_bag', cx: 215, cy: 1180, s: 1.15, rot: 3, pill: 'تربة' },
    { hk: 17.5, key: 'scatto', cx: 545, cy: 1140, s: 1.15, rot: -4, pill: 'مبيدات' },
    { hk: 18, key: 'corn_seed', cx: 860, cy: 1180, s: 1.15, rot: 5, pill: 'بذور' },
    { hk: 18.5, key: 'bean_seed', cx: 420, cy: 1440, s: 0.86, rot: -2, pill: 'بذور' },
  ];
  S.flowers = [
    { k: 20, key: 'bougainvillea', cx: 330, cy: 900, s: 1.2, rot: -5, pill: 'ورد جهنمي' },
    { k: 21, key: 'rose', cx: 770, cy: 1000, s: 1.18, rot: 5, pill: 'ورد كشميري' },
    { k: 22, key: 'adenium', cx: 500, cy: 1250, s: 1.16, rot: -2, pill: 'أدينيوم' },
  ];
  S.act3 = [
    { k: 28, key: 'picking_pole', cx: 330, cy: 1080, s: 1.18, rot: -4, pill: 'أداة قطف الثمار' },
    { k: 29, key: 'guava_worker', cx: 750, cy: 1000, s: 1.18, rot: 5, pill: 'شتلات جوافة' },
    { k: 30, key: 'lemon_rows', cx: 520, cy: 1255, s: 0.84, rot: -2, pill: 'ليمون عماني' },
    { k: 31, key: 'zam_rows', cx: 800, cy: 1330, s: 1.18, rot: 4, pill: 'زام عماني' },
  ];
  S.store = { k: 32, key: 'storefront', cx: 330, cy: 1185, s: 1.2, rot: -4 };

  // events (beat index, label) for the cue sheet
  ev(0, 'hook frame 0: grafting knife 440A + "طعّم"');
  ev(1, 'slice 1 (blade edge) -> lemon seedling + "ازرع"');
  ev(2, 'slice 2 -> guava with fruit in the leaf + "اقطف" (accent)');
  ev(3, 'swash draws under "اقطف"');
  ev(4, 'cut to cream: headline "طعّم" + pill');
  for (const c of S.knives) ev(c.k, `knife lands: ${c.key} / pill "${c.pill}"`);
  ev(7, 'pill "سكاكين" + knives tighten (blade glint starts 4 frames before beat 8)');
  ev(8, 'SLICE along the Colombia blade -> olive, headline "ازرع"');
  for (const c of S.act2) ev(c.k, `card drops: ${c.key} / pill "${c.pill}"`);
  ev(16, 'downbeat: cards scatter, background deep green');
  for (const c of S.burst) ev(c.hk, `burst card pops: ${c.key} / pill "${c.pill}"`, c.hk % 1 !== 0);
  ev(19, 'pill "وأكثر" + collage pulse');
  ev(20, 'cards fall away, cream: flowers');
  for (const c of S.flowers) ev(c.k, `flower card drops: ${c.key} / pill "${c.pill}"`);
  ev(23, 'motion start (not a hit): leaf begins to grow out of the adenium card; its hit is beat 24');
  ev(24, 'leaf fills the frame: lambaj with fruit, headline "اقطف", pill "لمبج عماني"');
  ev(25, 'pop "شتلات"'); ev(26, 'pop "تثمر"'); ev(27, 'pop "فعلاً" (accent) + swash');
  for (const c of S.act3) ev(c.k, `card drops: ${c.key} / pill "${c.pill}"`);
  ev(32, 'cut to cream: "فرعين" + storefront card');
  ev(33, 'pop "لخدمتكم"'); ev(34, 'pin pill "فرع إزكي"'); ev(35, 'pin pill "فرع زكيت"');
  ev(36, 'held breath: the leaf lifts off the storefront card');
  ev(38, 'leaf closes into the badge, logo pops');
  ev(39, 'pop "مشتل أبو علي"'); ev(40, 'pop "جودة.."'); ev(41, 'pop "تنوع.."'); ev(42, 'pop "ثقة"');
  ev(43, 'phone pill'); ev(44, 'final hit: branches line + Google Maps line');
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

// ---------- scenes ----------
// HOOK S0: cream, the grafting knife across the frame, "طعّم"
function knifePose(t) {
  const hk = S.hookKnife, m = MEDIA[hk.key];
  const u = clamp(t / B[1]);
  const s = lerp(hk.s0, hk.s1, u);
  // the native image already holds the knife at ~28 deg; tip at local (25,110)
  const ang = 28.2 * D2R;
  const slide = -34 * u;
  const tip = [hk.tip[0] + Math.cos(ang) * slide, hk.tip[1] + Math.sin(ang) * slide];
  const ox = tip[0] - 25 * s, oy = tip[1] - 110 * s;
  return { s, ox, oy, cx: ox + m.w * s / 2, cy: oy + m.h * s / 2, ang, tip };
}
function hookS0(t) {
  bg(C.cr);
  const k = knifePose(t);
  cutout(S.hookKnife.key, k.cx, k.cy, k.s, 0, { mul: true });
  const settle = lerp(1.04, 1.0, eo3(clamp(t / (5 * F))));
  text('طعّم', HX, HY, HS, C.dg, { s: settle, name: 'hook:طعّم' });
}
// HOOK S1: olive, lemon seedling card, "طعّم / ازرع"
function hookS1(t) {
  bg(C.ol);
  const u = clamp((t - B[1]) / (B[2] - B[1]));
  card('lemon_seedling', 360, 1160 - 18 * u, 1.13, lerp(-2.5, -4.5, u));
  text('طعّم', HX, HY, HS, C.cr, { name: 'hook:طعّم' });
  const p = pop(t, B[1]) || { s: 1, a: 1 };
  text('ازرع', HX, HY + 225, HS, C.cr, { s: p.s, a: p.a, name: 'hook:ازرع' });
}
// HOOK S2: deep green, guava with real fruit in the leaf, "طعّم / ازرع / اقطف" + swash
function hookS2(t) {
  bg(C.dg);
  const u = clamp((t - B[2]) / (B[4] - B[2]));
  leafPhoto('guava_fruit', 330, 1260, 540, 880, -24 * D2R, lerp(1.24, 1.29, u), { ox: 0, oy: 10 });
  text('طعّم', HX, HY, HS, C.cr, { name: 'hook:طعّم' });
  text('ازرع', HX, HY + 225, HS, C.cr, { name: 'hook:ازرع' });
  const p = pop(t, B[2]) || { s: 1, a: 1 };
  const bx = text('اقطف', HX, HY + 450, HS, C.ac, { s: p.s, a: p.a, name: 'hook:اقطف' });
  const sp = clamp((t - (B[3] - 2 * F)) / (8 * F));
  swash(bx.x0, bx.x1, bx.bot + 26, eo3(sp), C.ac);
}
function hook(t) {
  const k0 = knifePose(B[1]);
  const P = [k0.tip[0] - Math.sin(k0.ang) * 22, k0.tip[1] + Math.cos(k0.ang) * 22];
  if (t < B[2] - 4 * F) {
    slice(t, B[1], P, k0.ang, hookS0, hookS1, C.dg);
  } else {
    slice(t, B[2], [540, 1140], k0.ang, hookS1, hookS2, C.cr);
  }
}

// KNIVES: cream, headline "طعّم", knives land one per beat, pill names each, then "سكاكين"
function knivesPose(c, t) {
  if (c.k === 4) {   // first knife is there on the cut, with a small settle
    const v = clamp((t - B[4]) / (6 * F));
    return { dx: 40 * (1 - eo3(v)), k: lerp(1.03, 1, eo3(v)), a: 1 };
  }
  const T = B[c.k], t0 = T - 7 * F;
  if (t < t0) return null;
  if (c.kind === 'card') { const d = drop(t, T, -(c.cy + MEDIA[c.key].h * c.s / 2 + 80)); return d && { dx: 0, dy: d.dy, k: d.k, r: d.r, a: d.a }; }
  const u = clamp((t - t0) / (7 * F));
  const over = t > T ? Math.sin(clamp((t - T) / (6 * F)) * Math.PI) * (1 - clamp((t - T) / (6 * F))) : 0;
  return { dx: 700 * Math.pow(1 - u, 2.2) - 22 * over, k: 1, a: clamp(u * 2.5) };
}
function knives(t) {
  bg(C.cr);
  const tight = t > B[7] - 2.5 * F ? eo3(clamp((t - (B[7] - 2.5 * F)) / (5 * F))) : 0;
  for (const c of S.knives) {
    const p = knivesPose(c, t);
    if (!p) continue;
    const cy = c.cy + (c.k === 4 ? 30 : c.k === 6 ? -30 : 0) * tight;
    if (c.kind === 'card') card(c.key, c.cx + (p.dx || 0), cy + (p.dy || 0), c.s, c.rot, { k: p.k, r: p.r, a: p.a });
    else {
      const r = c.rot * D2R;
      cutout(c.key, c.cx + p.dx * Math.cos(r), cy + p.dx * Math.sin(r), c.s, c.rot, { k: p.k, a: p.a, mul: true });
    }
  }
  headline(t, 'طعّم', C.dg, B[4], { noPop: true });
  catPill(t, [...S.knives.map(c => ({ k: c.k, text: c.pill })), { k: 7, text: 'سكاكين' }], C.dg, C.cr);
}
function colombiaBlade() {
  const c = S.knives[2];
  const tip = toScreen(c.cx, c.cy - 30, c.s, c.rot, c.key, 22, 362);
  const mid = toScreen(c.cx, c.cy - 30, c.s, c.rot, c.key, 400, 280);
  return { P: tip, ang: Math.atan2(mid[1] - tip[1], mid[0] - tip[0]) };
}

// generic card stack with drops; scatter after Ts (cards fly out from the pile centre)
function stack(t, list, o = {}) {
  for (const c of list) {
    const T = tk(c.k ?? c.hk);
    let d;
    if (o.mode === 'pop') { const p = pop(t, T); d = p && { dy: 0, k: p.s, r: 0, a: p.a }; }
    else {
      const m = MEDIA[c.key], hh = m.h * c.s + 60;
      d = drop(t, T, -(c.cy + hh / 2 + 40));
    }
    if (!d) continue;
    let cx = c.cx, cy = c.cy + d.dy, r = d.r, k = d.k, a = d.a;
    if (o.pulse) { const pk = o.pulse(t); k *= pk; }
    if (o.scatter !== undefined && t >= o.scatter) {
      const u = clamp((t - o.scatter) / 0.3);
      let dx = c.cx - 540, dy = c.cy - 1080, L = Math.hypot(dx, dy);
      if (L < 120) { dx = 0.35; dy = 1; L = Math.hypot(dx, dy); }   // the card at the centre drops out downward
      const dist = 1800 * (1 - Math.pow(1 - u, 2.4));
      cx += dx / L * dist; cy += dy / L * dist; r += (dx > 0 ? 1 : -1) * 0.9 * ei3(u);
    }
    if (o.fall !== undefined && t >= o.fall) {
      const u = clamp((t - o.fall) / 0.24);
      const e = 1 - Math.pow(1 - u, 2.2);
      cy += 1500 * e; r += (c.cx > 540 ? 1 : -1) * 0.5 * e;
    }
    card(c.key, cx, cy, c.s, c.rot, { k, r, a });
  }
}

// ACT 2: olive, "ازرع", eight cards drop one per beat
function act2(t, scatterAt) {
  bg(C.ol);
  stack(t, S.act2, { scatter: scatterAt });
  headline(t, 'ازرع', C.cr, B[8], { noPop: t > B[8] + 6 * F });
  catPill(t, S.act2.map(c => ({ k: c.k, text: c.pill })), C.cr, C.dg);
}
// BURST: deep green, half-beat collage
function burst(t, fallAt) {
  bg(C.dg);
  const pulse = tt => {
    if (tt < B[19] - 2.5 * F) return 1;
    const p = pop(tt, B[19]);
    const squeeze = tt > HB[19] - 3 * F ? 1 - 0.06 * eo3(clamp((tt - (HB[19] - 3 * F)) / (4 * F))) : 1;
    return (0.94 + 0.06 * p.s / 1.08 * (p.s > 1 ? 1.03 : 1)) * squeeze;
  };
  stack(t, S.burst, { mode: 'pop', pulse, fall: fallAt });
  headline(t, 'ازرع', C.cr, B[16], { noPop: true });
  catPill(t, [...S.burst.map(c => ({ k: c.hk, text: c.pill })), { k: 19, text: 'وأكثر' }], C.cr, C.dg);
}
// FLOWERS: cream, three flower cards, then the leaf grows out of the adenium card
function flowers(t) {
  bg(C.cr);
  stack(t, S.flowers);
  headline(t, 'ازرع', C.dg, B[20], { noPop: true });
  catPill(t, S.flowers.map(c => ({ k: c.k, text: c.pill })), C.dg, C.cr);
}
function leafGrow(t) {
  const T0 = B[23] - 2 * F, T1 = B[24];
  const u = clamp((t - T0) / (T1 - T0));
  const e = ei3(u) * 0.92 + u * 0.08;
  const h = lerp(70, 3060, e), w = h * 0.6;
  const cx = lerp(500, 540, e), cy = lerp(1250, 960, e), rot = lerp(14, 4, e) * D2R;
  flowers(t);
  const path = segPath(lensSegs(w, h), cx, cy, rot);
  ctx.save(); ctx.clip(path); act3(t); ctx.restore();
  ctx.save(); ctx.lineWidth = 12; ctx.strokeStyle = C.cr; ctx.stroke(path); ctx.restore();
}
// ACT 3: deep green, "اقطف", lambaj with fruit in the leaf, "شتلات تثمر فعلاً", then picking & rows
function act3(t) {
  bg(C.dg);
  const T = B[24];
  // lambaj leaf: present from the leaf growth, eases into place; leaves at beat 28 under the cards
  const v = clamp((t - (B[23] - 2 * F)) / (T - B[23] + 2 * F));
  const away = clamp((t - (B[28] - 6 * F)) / (10 * F));
  const lk = 1 - 0.18 * eo3(away);
  leafPhoto('lambaj_fruit', lerp(420, 320, eo3(v)) - 40 * eo3(away), 1170 - 60 * eo3(away), 560 * lk, 990 * lk, lerp(-4, -9, eo3(v)) * D2R,
    lerp(1.23, 1.28, clamp((t - T) / 2)) * lk, { oy: 0 });
  stack(t, S.act3);
  headline(t, 'اقطف', C.cr, T);
  catPill(t, [{ k: 24, text: 'لمبج عماني' }, ...S.act3.map(c => ({ k: c.k, text: c.pill }))], C.cr, C.dg);
  // subtitle words, right column (x <= 940 in the lower half), exit at beat 28
  const ex = clamp((t - (B[28] - 3 * F)) / (5 * F));
  if (ex < 1) {
    const words = [['شتلات', 25, C.cr], ['تثمر', 26, C.cr], ['فعلاً', 27, C.ac]];
    let accentBox = null;
    words.forEach(([wd, k, col], i) => {
      const p = pop(t, B[k]); if (!p) return;
      const bx = text(wd, 940, 860 + i * 175, 150, col, { s: p.s * (1 - ex), a: p.a, name: 'sub:' + wd });
      if (k === 27) accentBox = bx;
    });
    if (accentBox && t >= B[27] - 2 * F) swash(accentBox.x0, accentBox.x1, accentBox.bot + 24, eo3(clamp((t - (B[27] - 2 * F)) / (8 * F))) * (1 - ex), C.ac);
  }
}
// BRANCHES: cream, "فرعين لخدمتكم", storefront card, two pin pills
function branches(t, exitAt) {
  bg(C.cr);
  const xk = exitAt !== undefined ? exitK(t, exitAt) : 1;
  const st = S.store;
  if (t < B[36] || xk > 0) {
    const d = drop(t, B[32], -(st.cy + 400)) || { dy: 0, k: 1, r: 0, a: 1 };
    const cardK = exitAt !== undefined ? 1 - eo3(clamp((t - exitAt) / (6 * F))) : 1;
    if (cardK > 0.01) card(st.key, st.cx, st.cy + d.dy, st.s, st.rot, { k: d.k * cardK, r: d.r, a: d.a });
  }
  const p1 = pop(t, B[32]); if (p1) text('فرعين', HX, HY, HS, C.dg, { s: p1.s * xk, a: p1.a, name: 'title:فرعين' });
  const p2 = pop(t, B[33]); if (p2) text('لخدمتكم', HX, HY + 200, 160, C.dg, { s: p2.s * xk, a: p2.a, name: 'title:لخدمتكم' });
  const p3 = pop(t, B[34]); if (p3) pill('فرع إزكي', 940, 1020, { size: 56, bg: C.dg, fg: C.cr, icon: 'pin', s: p3.s * xk, a: p3.a });
  const p4 = pop(t, B[35]); if (p4) pill('فرع زكيت', 940, 1160, { size: 56, bg: C.dg, fg: C.cr, icon: 'pin', s: p4.s * xk, a: p4.a });
}
// HELD BREATH: a white leaf lifts off the storefront card and closes into the badge circle
const BADGE = { cx: 540, cy: 650, D: 510, mark: 232 };
function breath(t) {
  branches(t, B[36]);
  const u = clamp((t - B[36]) / (B[38] - B[36]));
  const e = eio(u);
  const st = S.store;
  const cx = lerp(st.cx, BADGE.cx, e), cy = lerp(st.cy - 40, BADGE.cy, e);
  const lw = lerp(210, BADGE.D, e), lh = lerp(380, BADGE.D, e);
  const segs = morphSegs(lensSegs(lw, lh), circleSegs(BADGE.D / 2), ei3(clamp((u - 0.25) / 0.75)));
  const rot = lerp(-24, 0, e) * D2R;
  const path = segPath(segs, cx, cy, rot);
  const g = lerp(0.25, 1, eo3(clamp(u / 0.3)));   // the leaf grows out of the card centre
  ctx.save(); ctx.translate(cx, cy); ctx.scale(g, g); ctx.translate(-cx, -cy);
  ctx.shadowColor = 'rgba(8,16,8,0.28)'; ctx.shadowBlur = 44; ctx.shadowOffsetY = 18;
  ctx.fillStyle = C.wh; ctx.fill(path);
  ctx.restore();
}
// END CARD
function endCard(t) {
  bg(C.cr);
  const hold = clamp((t - B[44]) / (24 - B[44]));
  const G = 1 + 0.025 * eio(hold);                // slow push-in through the hold
  ctx.save(); ctx.translate(540, 1000); ctx.scale(G, G); ctx.translate(-540, -1000);
  // badge disc (closes on beat 38 with a small overshoot)
  const cl = clamp((t - B[38]) / (6 * F));
  const dk = 1 + 0.05 * Math.sin(cl * Math.PI) * (1 - cl);
  ctx.save();
  ctx.translate(BADGE.cx, BADGE.cy); ctx.scale(dk, dk);
  ctx.shadowColor = 'rgba(8,16,8,0.28)'; ctx.shadowBlur = 44; ctx.shadowOffsetY = 18;
  ctx.fillStyle = C.wh; ctx.beginPath(); ctx.arc(0, 0, BADGE.D / 2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  const pm = pop(t, B[38]);
  if (pm) {
    const breathe = 1 + 0.012 * Math.sin((t - B[38]) * 2 * Math.PI / 2.0);
    const ms = BADGE.mark / MEDIA.logo_mark.w * pm.s * breathe;
    ctx.save(); ctx.globalAlpha = pm.a; ctx.translate(BADGE.cx, BADGE.cy + 6); ctx.scale(ms, ms);
    drawImg('logo_mark', -MEDIA.logo_mark.w / 2, -MEDIA.logo_mark.h / 2, MEDIA.logo_mark.w, MEDIA.logo_mark.h);
    ctx.restore();
  }
  const pn = pop(t, B[39]);
  if (pn) text('مشتل أبو علي', 540, 1075, 150, C.dg, { align: 'center', s: pn.s, a: pn.a, name: 'end:name' });
  // tagline word by word, laid out once (RTL, centred)
  setFont(76, 'C');
  const words = ['جودة..', 'تنوع..', 'ثقة'], gap = 26;
  const ws = words.map(w => ctx.measureText(w).width);
  const total = ws.reduce((a, b) => a + b, 0) + gap * 2;
  let xr = 540 + total / 2;
  words.forEach((w, i) => {
    const p = pop(t, B[40 + i]);
    if (p) text(w, xr, 1200, 76, C.ol, { face: 'C', s: p.s, a: p.a, name: 'end:tag:' + w });
    xr -= ws[i] + gap;
  });
  const pp = pop(t, B[43]);
  if (pp) pill('99811008 · 91222978', 540, 1320, { size: 62, h: 116, bg: C.dg, fg: C.cr, icon: 'phone', align: 'center', s: pp.s, a: pp.a });
  const pb = pop(t, B[44]);
  if (pb) {
    // "فرع إزكي · فرع زكيت" with a pin before each branch (RTL)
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
function seek(t) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1; ctx.filter = 'none';
  if (QC.on) { QC.text = []; QC.prod = []; }
  if (t < B[4]) hook(t);
  else if (t < B[8] - 4 * F) knives(t);
  else if (t < B[8] + 0.34) { const bl = colombiaBlade(); slice(t, B[8], bl.P, bl.ang, knives, tt => act2(tt), C.dg); }
  else if (t < B[16]) act2(t);
  else if (t < B[16] + 0.32) { burst(t); scatterOverlay(t); }
  else if (t < B[20]) burst(t);
  else if (t < B[20] + 0.26) { flowers(t); burstFallOverlay(t); }
  else if (t < B[23] - 2 * F) flowers(t);
  else if (t < B[24]) leafGrow(t);
  else if (t < B[32]) act3(t);
  else if (t < B[36]) branches(t);
  else if (t < B[38]) breath(t);
  else endCard(t);
}
// Overlays for the two card exits that happen over the next scene's background.
function scatterOverlay(t) {   // act-2 cards flying out over the burst's deep green
  const qc = QC.on; QC.on = false;
  stack(t, S.act2, { scatter: B[16] });
  QC.on = qc;
}
function burstFallOverlay(t) {
  const qc = QC.on; QC.on = false;
  stack(t, S.burst, { mode: 'pop', fall: B[20] });
  QC.on = qc;
}

async function load() {
  const [beats, media] = await Promise.all([fetch('beats.json').then(r => r.json()), fetch('media.json').then(r => r.json())]);
  B = beats.beats.map(b => b.t);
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
