// studio.js: film runtime. Everything here is a pure helper except boot(), which wires
// window.seek / window.film for render.mjs and starts a preview player when NOT in render mode.
// Copy this file along with the template; do not reach for Math.random, timers or CSS transitions.

export const RENDER = new URLSearchParams(location.search).has('render');

// ---------------------------------------------------------------- seeded randomness
export function mulberry32(a) {
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Hash any mix of numbers/strings into a 32-bit seed.
export function hash(...keys) {
  let h = 0x811c9dc5;
  for (const k of keys) {
    const s = typeof k === 'number' ? String(Math.floor(k)) : String(k);
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  }
  return h >>> 0;
}

export const rand = (...keys) => mulberry32(hash(...keys))();           // one stable number per key
export const randRange = (a, b, ...keys) => a + (b - a) * rand(...keys);

export function shuffle(arr, seed) {
  const r = mulberry32(hash('shuffle', seed));
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

// Smooth 1D value noise in [-1, 1]; noise1(seed, t * speed).
export function noise1(seed, x) {
  const i = Math.floor(x), f = x - i;
  const a = rand(seed, i) * 2 - 1, b = rand(seed, i + 1) * 2 - 1;
  return a + (b - a) * f * f * (3 - 2 * f);
}

// ---------------------------------------------------------------- math + easing
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const ease = {
  linear: (t) => t,
  inCubic: (t) => t * t * t,
  outCubic: (t) => 1 - (1 - t) ** 3,
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  outQuint: (t) => 1 - (1 - t) ** 5,
  inOutQuint: (t) => (t < 0.5 ? 16 * t ** 5 : 1 - (-2 * t + 2) ** 5 / 2),
  inExpo: (t) => (t <= 0 ? 0 : 2 ** (10 * t - 10)),
  outExpo: (t) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t)),
  inOutExpo: (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? 2 ** (20 * t - 10) / 2 : (2 - 2 ** (-20 * t + 10)) / 2),
  outBack: (t, s = 1.70158) => 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2,
  inBack: (t, s = 1.70158) => (s + 1) * t ** 3 - s * t * t,
};

// 0..1 progress of t through [t0, t1], eased.
export const prog = (t, t0, t1, e = ease.linear) => e(clamp((t - t0) / (t1 - t0)));

// Keyframes: kf(t, [[time, value], [time, value, easeIntoThisKey], ...]); values may be arrays.
export function kf(t, keys) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1, e = ease.inOutCubic] = keys[i];
    if (t <= t1) {
      const [t0, v0] = keys[i - 1];
      const p = e(clamp((t - t0) / (t1 - t0)));
      return Array.isArray(v0) ? v0.map((x, k) => lerp(x, v1[k], p)) : lerp(v0, v1, p);
    }
  }
  return keys[keys.length - 1][1];
}

// ---------------------------------------------------------------- beat grid (beats.json from tools/audio.py)
// Entrances that START on a beat read late. hit(n) starts them LEAD seconds (~2 frames) early so the
// motion lands on the beat; land(n, dur) starts a move so it finishes exactly on beat n.
export const LEAD = 0.075;

export async function loadGrid(url = 'beats.json') {
  try {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    return await r.json();
  } catch {
    console.warn(`studio: ${url} not found; using a nominal grid. Run: py tools/audio.py <score.json>`);
    return null;
  }
}

export function makeGrid(data, { bpm = 120, beatsPerBar = 4 } = {}) {
  const beats = data?.beats?.length ? data.beats : [];
  const BPM = data?.bpm || bpm;
  const period = 60 / BPM;
  const bpb = data?.beatsPerBar || beatsPerBar;
  const at = (k) => {
    if (!beats.length) return k * period;
    if (k < 0) return beats[0] + k * period;
    if (k >= beats.length) return beats[beats.length - 1] + (k - beats.length + 1) * period;
    return beats[k];
  };
  const beat = (n) => { const i = Math.floor(n); return at(i) + (n - i) * (at(i + 1) - at(i)); };
  return {
    data, bpm: BPM, period, beatsPerBar: bpb, beats, duration: data?.duration ?? null,
    downbeats: data?.downbeats ?? [], sfx: data?.sfx ?? [],
    beat,                                    // time of beat n (fractional ok, extrapolates)
    bar: (n) => beat(n * bpb),               // time of bar n (0-based)
    hit: (n, lead = LEAD) => beat(n) - lead, // start time for an entrance that should land on beat n
    land: (n, dur) => beat(n) - dur,         // start time for a move of length dur that ends on beat n
    index(t) { let i = 0; while (at(i + 1) <= t) i++; return i; },   // beat index at time t
  };
}

// ---------------------------------------------------------------- media
// Seek a <video preload="auto" muted playsinline> to local time t; return the promise from seek().
export function seekVideo(v, t) {
  if (!(v.readyState >= 1)) return new Promise((r) => v.addEventListener('loadedmetadata', () => r(seekVideo(v, t)), { once: true }));
  const target = clamp(t, 0, Math.max(0, v.duration - 0.001));
  if (Math.abs(v.currentTime - target) < 0.0005 && !v.seeking && v.readyState >= 2) return null;
  return new Promise((r) => { v.addEventListener('seeked', () => r(), { once: true }); v.currentTime = target; });
}

// ---------------------------------------------------------------- boot
// paint(t) must set EVERY animated property from t alone. It may return a Promise (e.g. video seeks).
export function boot({ paint, duration, width = 1920, height = 1080, fps = 30, audio = 'audio.wav', grid = null, title = document.title, fonts = [] }) {
  // A @font-face that fails (missing file, local() font not installed) would silently fall back to another
  // face, so a render on another machine could change the type without a warning. Fail loudly instead.
  const ready = Promise.all([
    ...fonts.map((f) => document.fonts.load(f)),
    document.fonts.ready,
    ...[...document.images].map((i) => i.decode().catch(() => {})),
  ]).then(() => {
    const bad = [...document.fonts].filter((f) => f.status === 'error').map((f) => `${f.weight} ${f.family}`);
    if (bad.length) throw new Error(`fonts failed to load: ${[...new Set(bad)].join(', ')} (put the files in assets/<brand>/fonts/)`);
  });
  window.seek = (t) => paint(t);
  window.film = { duration, width, height, fps, audio, grid: grid?.data ?? null, title, ready };
  if (!RENDER) ready.then(() => preview({ paint, duration, width, height, fps, audio, grid }));
  else paint(0);
}

// Preview player (browser only, never used by render.mjs). Space play/pause, arrows step a frame,
// shift+arrows step a beat, Home rewinds, L toggles loop, click the bar to scrub.
function preview({ paint, duration, width, height, fps, audio, grid }) {
  const stage = document.getElementById('stage');
  const barH = 34;
  const ui = document.createElement('div');
  ui.style.cssText = `position:fixed;left:0;right:0;bottom:0;height:${barH}px;background:#111;color:#bbb;font:12px/34px Consolas,monospace;cursor:pointer;user-select:none;z-index:9`;
  ui.innerHTML = '<div style="position:absolute;inset:0 auto 0 0;background:#333" id="pv-fill"></div><span id="pv-tc" style="position:relative;padding:0 12px"></span>';
  document.body.appendChild(ui);
  const fill = ui.querySelector('#pv-fill'), tc = ui.querySelector('#pv-tc');
  for (const b of grid?.beats ?? []) {
    const m = document.createElement('i');
    m.style.cssText = `position:absolute;top:0;bottom:0;width:1px;background:#555;left:${(b / duration) * 100}%`;
    ui.appendChild(m);
  }
  const fit = () => {
    const s = Math.min(innerWidth / width, (innerHeight - barH) / height);
    stage.style.transform = `translate(${(innerWidth - width * s) / 2}px, ${(innerHeight - barH - height * s) / 2}px) scale(${s})`;
  };
  addEventListener('resize', fit); fit();
  const au = audio ? new Audio(audio) : null;
  let t = 0, playing = false, loop = true, clock0 = 0, t0 = 0;
  const show = () => {
    paint(t);
    fill.style.width = `${(t / duration) * 100}%`;
    tc.textContent = `${t.toFixed(3)}s  f${Math.round(t * fps)}  beat ${grid ? grid.index(t) : '-'}  ${playing ? '▶' : '❚❚'}${loop ? '  loop' : ''}`;
  };
  const seekTo = (x) => { t = clamp(x, 0, duration); if (au) au.currentTime = t; clock0 = performance.now(); t0 = t; show(); };
  const toggle = () => {
    playing = !playing; clock0 = performance.now(); t0 = t;
    if (au) { if (playing) { au.currentTime = t; au.play().catch(() => {}); } else au.pause(); }
    show();
  };
  const tick = () => {
    if (playing) {
      t = au && !au.paused ? au.currentTime : t0 + (performance.now() - clock0) / 1000;
      if (t >= duration) { if (loop) seekTo(0); else { t = duration; toggle(); } }
      show();
    }
    requestAnimationFrame(tick);
  };
  addEventListener('keydown', (e) => {
    const step = e.shiftKey && grid ? null : 1 / fps;
    if (e.code === 'Space') { e.preventDefault(); toggle(); }
    else if (e.code === 'ArrowRight') seekTo(step ? t + step : grid.beat(grid.index(t) + 1));
    else if (e.code === 'ArrowLeft') seekTo(step ? t - step : grid.beat(Math.max(0, grid.index(t - 1e-3) - (t - grid.beat(grid.index(t)) < 1e-3 ? 1 : 0))));
    else if (e.code === 'Home') seekTo(0);
    else if (e.code === 'KeyL') { loop = !loop; show(); }
  });
  ui.addEventListener('pointerdown', (e) => seekTo((e.clientX / innerWidth) * duration));
  show();
  requestAnimationFrame(tick);
}
