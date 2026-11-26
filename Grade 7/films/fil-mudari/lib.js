// Studio film runtime. Implements the render contract; copy it with the template.
//
//   window.FILM      { fps, width, height, duration, audio, beats }  read by render.mjs
//   window.filmReady  promise: beats.json loaded, setup() done, fonts ready
//   window.seek(t)    paints frame t. Pure: same t → same pixels, in any order.
//
// Render mode (?render=1, set by render.mjs) never starts a clock, timer or rAF.
// Preview mode (open the film over http) plays the audio and drives seek() from it.

// ------------------------------------------------------------ seeded randomness
// Never use Math.random. Use these: same seed → same numbers on every frame and every run.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// Integer hash of any number of ints → uint32.
export function hash(...n) {
  let h = 0x811C9DC5;
  for (const v of n) { h = Math.imul(h ^ (v | 0), 0x01000193); h ^= h >>> 13; }
  return h >>> 0;
}

// Stateless random in [0,1) for (seed, i, j...): safe to call from paint(t).
export const rand = (seed, ...i) => mulberry32(hash(seed, ...i))();
export const randRange = (lo, hi, seed, ...i) => lo + (hi - lo) * rand(seed, ...i);

// Smooth 1D/2D value noise in [-1, 1].
const fade5 = (t) => t * t * t * (t * (t * 6 - 15) + 10);
export function noise1(seed, x) {
  const i = Math.floor(x), f = x - i;
  return lerp(rand(seed, i) * 2 - 1, rand(seed, i + 1) * 2 - 1, fade5(f));
}
export function noise2(seed, x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = fade5(x - ix), fy = fade5(y - iy);
  const v = (a, b) => rand(seed, a, b) * 2 - 1;
  return lerp(lerp(v(ix, iy), v(ix + 1, iy), fx), lerp(v(ix, iy + 1), v(ix + 1, iy + 1), fx), fy);
}

// ------------------------------------------------------------ math + easing
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const invlerp = (a, b, x) => clamp((x - a) / (b - a));
export const remap = (x, a, b, c, d) => lerp(c, d, invlerp(a, b, x));
export const smoothstep = (a, b, x) => { const t = invlerp(a, b, x); return t * t * (3 - 2 * t); };

export const ease = {
  linear: t => t,
  inCubic: t => t * t * t,
  outCubic: t => 1 - (1 - t) ** 3,
  inOutCubic: t => t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2,
  outQuart: t => 1 - (1 - t) ** 4,
  inExpo: t => t === 0 ? 0 : 2 ** (10 * t - 10),
  outExpo: t => t === 1 ? 1 : 1 - 2 ** (-10 * t),
  inOutExpo: t => t === 0 ? 0 : t === 1 ? 1 : t < 0.5 ? 2 ** (20 * t - 10) / 2 : (2 - 2 ** (-20 * t + 10)) / 2,
  outBack: (t, s = 1.70158) => 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2,
  outElastic: t => t === 0 ? 0 : t === 1 ? 1 : 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * (2 * Math.PI / 3)) + 1,
};

// 0→1 progress of a tween that starts at `start` and lasts `dur`, eased.
export const prog = (t, start, dur, e = ease.linear) => e(clamp((t - start) / dur));

// ------------------------------------------------------------ beat grid (beats.json)
// Index of the last beat at or before t (-1 before the first beat).
export function stepAt(beats, t) {
  let lo = 0, hi = beats.length - 1, r = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (beats[m] <= t + 1e-6) { r = m; lo = m + 1; } else hi = m - 1; }
  return r;
}
// { index, time, since, next } for the beat at or before t.
export function beatInfo(beats, t) {
  const index = stepAt(beats, t);
  const time = index >= 0 ? beats[index] : -Infinity;
  return { index, time, since: t - time, next: beats[index + 1] ?? Infinity };
}
// 1 on a beat, decaying exponentially to 0 (time constant `decay` seconds).
export function pulse(beats, t, decay = 0.18) {
  const { since } = beatInfo(beats, t);
  return Number.isFinite(since) ? Math.exp(-since / decay) : 0;
}
// Nearest beat time to x.
export function nearestBeat(beats, x) {
  let best = x, d = Infinity;
  for (const b of beats) if (Math.abs(b - x) < d) { d = Math.abs(b - x); best = b; }
  return best;
}

// ------------------------------------------------------------ DOM helpers
export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];
export function el(tag, cls, parent, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}
// Wrap each character in <span class="mask"><span class="ch">c</span></span> for masked reveals.
export function splitChars(node) {
  const text = node.textContent;
  node.textContent = '';
  return [...text].map(c => {
    const m = el('span', 'mask', node);
    return el('span', 'ch', m, c === ' ' ? ' ' : c);
  });
}
// Preload + decode images before rendering (call from setup).
export async function loadImages(urls) {
  const out = {};
  await Promise.all(urls.map(async u => { const i = new Image(); i.src = u; await i.decode(); out[u] = i; }));
  return out;
}

// ------------------------------------------------------------ the film
export function createFilm(o) {
  const RENDER = !!window.__RENDER__ || new URLSearchParams(location.search).has('render');
  const FILM = window.FILM = {
    fps: o.fps ?? 30, width: o.width ?? 1920, height: o.height ?? 1080,
    duration: o.duration ?? null, audio: o.audio ?? null, beats: [],
  };
  const ctx = { RENDER, fps: FILM.fps, beats: [], downbeats: [], onsets: [], sfx: [], grid: null };

  window.filmReady = (async () => {
    if (o.beats) {
      try {
        const g = await (await fetch(o.beats, { cache: 'no-store' })).json();
        Object.assign(ctx, { grid: g, beats: g.beats || [], downbeats: g.downbeats || [], onsets: g.onsets || [], sfx: g.sfx || [] });
        if (FILM.duration == null) FILM.duration = g.duration;
      } catch (e) { console.warn(`[film] could not load ${o.beats}; run tools/audio.py first`, e); }
    }
    if (FILM.duration == null) FILM.duration = 10;
    FILM.beats = ctx.beats;
    ctx.duration = FILM.duration;
    if (o.setup) await o.setup(ctx);
    await document.fonts.ready;
  })();

  window.seek = async (t) => {
    await window.filmReady;
    const r = o.paint(t, ctx);
    if (r && typeof r.then === 'function') await r;
  };

  if (!RENDER) preview(FILM);
}

// Preview player (not used in render mode): Space play/pause, ←/→ one frame
// (Shift: one second), Home restart, click to play. ?t=1.5 opens paused at 1.5 s.
function preview(FILM) {
  let t = Number(new URLSearchParams(location.search).get('t') || 0);
  let playing = false, clock0 = 0;
  const audio = FILM.audio ? new Audio(FILM.audio) : null;
  const draw = () => window.seek(t);
  const loop = () => {
    if (!playing) return;
    t = audio && !audio.paused ? audio.currentTime : (performance.now() - clock0) / 1000;
    if (t >= FILM.duration) { t = FILM.duration - 1 / FILM.fps; pause(); }
    draw();
    requestAnimationFrame(loop);
  };
  const play = () => {
    if (t >= FILM.duration - 1 / FILM.fps) t = 0;
    playing = true; clock0 = performance.now() - t * 1000;
    if (audio) { audio.currentTime = t; audio.play().catch(() => {}); }
    requestAnimationFrame(loop);
  };
  const pause = () => { playing = false; if (audio) audio.pause(); };
  const step = (d) => { pause(); t = Math.max(0, Math.min(FILM.duration, t + d)); draw(); };
  window.addEventListener('keydown', e => {
    if (e.code === 'Space') { e.preventDefault(); playing ? pause() : play(); }
    else if (e.code === 'ArrowRight') step(e.shiftKey ? 1 : 1 / FILM.fps);
    else if (e.code === 'ArrowLeft') step(e.shiftKey ? -1 : -1 / FILM.fps);
    else if (e.code === 'Home') { pause(); t = 0; draw(); }
  });
  window.addEventListener('click', () => (playing ? pause() : play()));
  window.preview = { play, pause, step, get t() { return t; } };
  window.filmReady.then(draw);
  console.log('[film] preview: Space play/pause · ←/→ frame · Shift+←/→ 1s · Home restart · ?t=sec');
}
