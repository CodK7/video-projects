// Film runtime — the render contract in one file. Copied with the template so
// every film stays reproducible on its own.
//
//   createFilm({ title, width, height, fps, audio, beats, setup, render })
//     - render(t, ctx) must paint frame t from scratch: a pure function of t.
//     - window.seek(t) calls it; render.mjs calls window.seek for every frame.
//     - window.ready resolves after setup() (fonts, images, beats.json).
//   In render mode (?render=1) there is no clock, no rAF and no preview UI.
//   In preview mode (open the film through `node tools/serve.mjs`) a small
//   transport plays the audio and drives seek() from audio.currentTime.

export const RENDER = new URLSearchParams(location.search).has('render');

// ---------- seeded randomness (never Math.random) ----------
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Stable integer hash of any number of ints/strings → uint32 seed.
export function hash(...parts) {
  let h = 2166136261 >>> 0;
  for (const p of parts) {
    const s = String(p);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    h ^= 0x9e3779b9; h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

// One deterministic random number in [0,1) for (seed, ...keys). Stateless.
export const rand = (...keys) => mulberry32(hash(...keys))();

// Smooth 1D value noise in [-1, 1], seeded.
export function noise1(x, seed = 0) {
  const i = Math.floor(x), f = x - i;
  const u = f * f * (3 - 2 * f);
  return lerp(rand(seed, i) * 2 - 1, rand(seed, i + 1) * 2 - 1, u);
}

// Smooth 2D value noise in [-1, 1], seeded.
export function noise2(x, y, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const r = (a, b) => rand(seed, a, b) * 2 - 1;
  return lerp(lerp(r(xi, yi), r(xi + 1, yi), u), lerp(r(xi, yi + 1), r(xi + 1, yi + 1), u), v);
}

// ---------- math + easing ----------
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, x) => (b === a ? 0 : (x - a) / (b - a));
export const remap = (x, a, b, c, d) => lerp(c, d, invLerp(a, b, x));
export const smoothstep = (a, b, x) => { const t = clamp(invLerp(a, b, x)); return t * t * (3 - 2 * t); };

export const ease = {
  linear: (t) => t,
  inQuad: (t) => t * t,
  outQuad: (t) => 1 - (1 - t) * (1 - t),
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  outQuart: (t) => 1 - Math.pow(1 - t, 4),
  outQuint: (t) => 1 - Math.pow(1 - t, 5),
  inOutQuart: (t) => (t < 0.5 ? 8 * t ** 4 : 1 - Math.pow(-2 * t + 2, 4) / 2),
  outExpo: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  inExpo: (t) => (t <= 0 ? 0 : Math.pow(2, 10 * t - 10)),
  inOutExpo: (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? Math.pow(2, 20 * t - 10) / 2 : (2 - Math.pow(2, -20 * t + 10)) / 2),
  outBack: (t, s = 1.70158) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2),
};

// 0→1 progress of t through [start, start+dur], eased. The workhorse.
export const progress = (t, start, dur, fn = ease.linear) => fn(clamp((t - start) / dur));

// ---------- beats ----------
// Wraps beats.json (written by tools/audio.py). Every lookup is stateless.
export function makeBeats(data, fallback = {}) {
  const bpm = data?.bpm || fallback.bpm || 120;
  const period = 60 / bpm;
  const perBar = data?.beats_per_bar || 4;
  const duration = data?.duration || fallback.duration || 0;
  const beats = data?.beats?.length ? data.beats : Array.from({ length: Math.ceil(duration / period) + 1 }, (_, i) => i * period);
  const downbeats = data?.downbeats?.length ? data.downbeats : beats.filter((_, i) => i % perBar === 0);
  const sfx = data?.sfx || [];
  const env = data?.envelope || null;

  // Time of (fractional) index n in a sorted list, extrapolating past the ends.
  const at = (list, n, step) => {
    if (!list.length) return n * step;
    if (n <= 0) return list[0] + n * step;
    const i = Math.floor(n);
    if (i >= list.length - 1) return list[list.length - 1] + (n - (list.length - 1)) * step;
    return lerp(list[i], list[i + 1], n - i);
  };
  // Index of the last entry <= t (binary search), -1 if none.
  const last = (list, t) => {
    let lo = 0, hi = list.length - 1, r = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (list[m] <= t) { r = m; lo = m + 1; } else hi = m - 1; }
    return r;
  };

  return {
    data, bpm, period, perBar, duration, beats, downbeats, sfx,
    beat: (n) => at(beats, n, period),               // time of beat n (fractions ok: 2.5 = the "and" of beat 2)
    bar: (n) => at(downbeats, n, period * perBar),   // time of bar n's downbeat
    index(t) {                                       // fractional beat position at time t
      const i = last(beats, t);
      if (i < 0) return (t - (beats[0] ?? 0)) / period;
      const a = beats[i], b = beats[i + 1] ?? a + period;
      return i + (t - a) / (b - a);
    },
    // 1 on each beat, decaying exponentially. `list` can be downbeats or cue times.
    pulse(t, decay = 0.18, list = beats) {
      const i = last(list, t);
      return i < 0 ? 0 : Math.exp(-(t - list[i]) / decay);
    },
    cue(type, k = 0) {                               // time of the k-th SFX cue of a type
      const hits = sfx.filter((s) => s.type === type);
      return hits[k]?.t ?? null;
    },
    env(t, band = 'rms') {                           // loudness envelope 0..1 (precomputed, so still pure)
      const v = env?.[band];
      if (!v?.length) return 0;
      const x = clamp(t * env.rate, 0, v.length - 1), i = Math.floor(x);
      return lerp(v[i], v[Math.min(i + 1, v.length - 1)], x - i);
    },
  };
}

// ---------- film ----------
export function createFilm(cfg) {
  const film = (window.film = {
    title: cfg.title || 'Untitled',
    width: cfg.width || 1920,
    height: cfg.height || 1080,
    fps: cfg.fps || 30,
    duration: cfg.duration || null,
    audio: cfg.audio === undefined ? 'audio.wav' : cfg.audio,
    beats: null,
  });

  const stage = document.getElementById('stage');
  stage.style.width = film.width + 'px';
  stage.style.height = film.height + 'px';
  document.documentElement.classList.add(RENDER ? 'render' : 'preview');

  const ctx = { film, stage, beats: null, RENDER, frame: (t) => Math.round(t * film.fps) };

  window.ready = (async () => {
    let data = null;
    if (cfg.beats !== false) {
      try {
        const r = await fetch(cfg.beats || 'beats.json');
        if (!r.ok) throw new Error(r.status);
        data = await r.json();
      } catch (e) {
        console.warn(`beats.json not loaded (${e.message}) — using a ${cfg.bpm || 120} bpm grid. Run tools/audio.py.`);
      }
    }
    ctx.beats = makeBeats(data, { bpm: cfg.bpm, duration: cfg.duration });
    film.beats = { beats: ctx.beats.beats, downbeats: ctx.beats.downbeats, sfx: ctx.beats.sfx, bpm: ctx.beats.bpm };
    film.duration = cfg.duration || data?.duration || 3;
    for (const f of cfg.fonts || []) await document.fonts.load(f);
    if (cfg.setup) await cfg.setup(ctx);
    await document.fonts.ready;
  })();

  window.seek = (t) => cfg.render(clamp(t, 0, film.duration || Infinity), ctx);

  if (!RENDER) window.ready.then(() => preview(film, ctx, stage));
  return ctx;
}

// ---------- preview transport (never runs in render mode) ----------
function preview(film, ctx, stage) {
  const fit = () => {
    const s = Math.min(innerWidth / film.width, (innerHeight - 56) / film.height);
    stage.style.transform = `translate(${(innerWidth - film.width * s) / 2}px, 8px) scale(${s})`;
  };
  addEventListener('resize', fit); fit();

  const bar = document.createElement('div');
  bar.id = 'transport';
  bar.innerHTML = `<button id="tp-play">Play</button><input id="tp-scrub" type="range" min="0" max="${film.duration}" step="${1 / film.fps}" value="0"><span id="tp-time"></span>`;
  document.body.appendChild(bar);
  const play = bar.querySelector('#tp-play'), scrub = bar.querySelector('#tp-scrub'), time = bar.querySelector('#tp-time');

  const audio = film.audio ? new Audio(film.audio) : null;
  let t = Number(new URLSearchParams(location.search).get('t')) || 0;
  let playing = false, clock0 = 0, t0 = 0;

  const show = () => {
    window.seek(t);
    scrub.value = t;
    time.textContent = `${t.toFixed(2)}s · f${ctx.frame(t)} · beat ${ctx.beats.index(t).toFixed(2)}`;
  };
  const setPlaying = (on) => {
    playing = on;
    play.textContent = on ? 'Pause' : 'Play';
    if (on) {
      if (t >= film.duration) t = 0;
      clock0 = performance.now(); t0 = t;
      if (audio) { audio.currentTime = t; audio.play().catch(() => {}); }
      requestAnimationFrame(tick);
    } else if (audio) audio.pause();
  };
  const tick = () => {
    if (!playing) return;
    t = audio && !audio.paused ? audio.currentTime : t0 + (performance.now() - clock0) / 1000;
    if (t >= film.duration) { t = film.duration; setPlaying(false); }
    show();
    if (playing) requestAnimationFrame(tick);
  };
  const jump = (to) => { t = clamp(to, 0, film.duration); if (playing) setPlaying(true); else show(); };

  play.onclick = () => setPlaying(!playing);
  scrub.oninput = () => jump(Number(scrub.value));
  addEventListener('keydown', (e) => {
    if (e.code === 'Space') { e.preventDefault(); setPlaying(!playing); }
    if (e.code === 'ArrowRight') jump(t + (e.shiftKey ? 1 : 1 / film.fps));
    if (e.code === 'ArrowLeft') jump(t - (e.shiftKey ? 1 : 1 / film.fps));
    if (e.code === 'Home') jump(0);
  });
  show();
}
