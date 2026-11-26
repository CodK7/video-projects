// Starter film. Copy the whole folder to films/<name>/ and replace COPY, the scenes and paint().
// Everything visible is a function of t: paint(t) sets every style from scratch, every frame.
import {
  createFilm, rand, noise1, clamp, lerp, ease, prog, stepAt, beatInfo, pulse, nearestBeat, $, el, splitChars,
} from './lib.js';

const SEED = 7;
const COPY = {
  head: 'SEEK(T)',
  sub: 'every frame is a function of time',
  words: ['PAINT', 'EVERY', 'FRAME'],
};

const R = {}; // DOM refs, built once in setup (structure only, no animation state)

createFilm({
  fps: 30,
  width: 1920,
  height: 1080,
  audio: 'audio.wav',  // made by tools/audio.py; render.mjs muxes it
  beats: 'beats.json', // measured beat grid; FILM.duration defaults to its duration

  setup(ctx) {
    R.canvas = $('#field');
    R.canvas.width = innerWidth;
    R.canvas.height = innerHeight;
    R.g = R.canvas.getContext('2d');
    R.a = $('#a'); R.b = $('#b'); R.wipe = $('#wipe');

    const head = $('#a .head');
    head.textContent = COPY.head;
    R.chars = splitChars(head);
    R.chars.slice(4).forEach(c => c.classList.add('accent')); // "(T)" in accent
    R.subText = $('#a .sub .text');
    R.caret = $('#a .sub .caret');

    // Scene change on the beat nearest the middle of the film.
    ctx.tB = nearestBeat(ctx.beats, ctx.duration * 0.5);
    ctx.beatB = Math.max(0, stepAt(ctx.beats, ctx.tB));

    const ruler = $('#a .ruler');
    R.cells = ctx.beats.filter(b => b < ctx.tB).map(() => el('div', 'cell', ruler));

    R.word = $('#b .word');
    R.count = $('#b .count');
    const grid = $('#b .grid');
    R.tiles = Array.from({ length: 24 }, () => el('div', 'tile', grid));
  },

  paint(t, ctx) {
    const { beats, tB, beatB } = ctx;
    const W = R.canvas.width, H = R.canvas.height;
    const hit = pulse(beats, t, 0.14);

    // ---- background field: seeded hairlines drifting on value noise
    const g = R.g;
    g.fillStyle = '#0f0f0d';
    g.fillRect(0, 0, W, H);
    const N = 48;
    const lead = stepAt(beats, t);
    for (let i = 0; i < N; i++) {
      const x = (i + 0.5) / N * W + noise1(SEED + i, t * 0.35) * W * 0.012;
      const len = H * (0.25 + 0.5 * (noise1(SEED + 500 + i, t * 0.2) * 0.5 + 0.5));
      const y0 = (H - len) * rand(SEED, i);
      const isLead = lead >= 0 && i === (hashLine(lead) % N);
      g.strokeStyle = isLead ? `rgba(255,79,26,${0.35 + 0.65 * hit})` : 'rgba(241,238,230,0.07)';
      g.lineWidth = isLead ? 3 : 1;
      g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y0 + len); g.stroke();
    }

    // ---- wipe between scenes: accent panel enters from the right, exits to the left
    const w = prog(t, tB - 0.22, 0.44, ease.inOutCubic);
    R.wipe.style.clipPath = w <= 0 || w >= 1 ? 'inset(0 0 0 100%)'
      : w < 0.5 ? `inset(0 0 0 ${(1 - w * 2) * 100}%)` : `inset(0 ${(w * 2 - 1) * 100}% 0 0)`;
    // Hide inactive scenes with display:none. visibility:hidden on a container is unsafe:
    // a child that paint() set to visibility:visible on an earlier frame would show through.
    R.a.style.display = t < tB ? '' : 'none';
    R.b.style.display = t < tB ? 'none' : '';

    // ---- scene A: masked character rise, typed subline, beat ruler
    if (t < tB) {
      const push = 1 + t * 0.012;
      R.a.style.transform = `scale(${push})`;
      R.a.style.transformOrigin = '0 50%';
      R.chars.forEach((c, i) => {
        const k = prog(t, 0.04 + i * 0.045, 0.6, ease.outExpo);
        c.style.transform = `translateY(${(1 - k) * 105}%)`;
      });
      const n = Math.floor(prog(t, 0.4, 0.75) * COPY.sub.length);
      R.subText.textContent = COPY.sub.slice(0, n);
      R.caret.style.visibility = n < COPY.sub.length || Math.floor(t * 4) % 2 === 0 ? 'visible' : 'hidden';
      R.cells.forEach((c, j) => {
        const k = t >= beats[j] ? prog(t, beats[j], 0.24, ease.outBack) : 0;
        c.style.transform = `scaleY(${clamp(k, 0, 1.2)})`;
      });
    }

    // ---- scene B: one word per beat (hard cut + settle), tiles flip on the beat
    if (t >= tB) {
      const b = beatInfo(beats, t);
      const local = Math.max(0, b.index - beatB);
      R.word.textContent = COPY.words[local % COPY.words.length];
      const k = prog(t, Math.max(b.time, tB), 0.32, ease.outExpo);
      R.word.style.transform = `translateY(calc(-50% + ${(1 - k) * 6}vmin)) skewX(${(1 - k) * -10}deg)`;
      R.count.textContent = `FRAME ${String(Math.round(t * ctx.fps)).padStart(3, '0')}`;

      R.tiles.forEach((tile, i) => {
        // State is recomputed from the beat history every frame (no carried state).
        let on = false, lastFlip = -Infinity;
        for (let j = beatB; j <= b.index; j++) {
          if (rand(SEED, j, i) < 0.3) { on = !on; lastFlip = beats[j]; }
        }
        const f = prog(t, lastFlip, 0.26, ease.outCubic);
        const showOn = f < 0.5 ? !on : on;
        tile.classList.toggle('on', showOn);
        tile.style.transform = `scaleY(${Math.abs(Math.cos(f * Math.PI))})`;
      });
    }
  },
});

function hashLine(i) { return Math.floor(rand(SEED + 99, i) * 1e6); }
