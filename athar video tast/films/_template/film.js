// Template film. Copy the folder, then replace the words, layout and timeline.
// Rules that keep it renderable (see CLAUDE.md):
//   - setup() builds DOM once; render(t) sets EVERY animated property EVERY frame.
//   - Times come from the beat grid (B.beat(n)), so visuals land on the music.
//   - Randomness comes from rand()/noise1() with a fixed SEED, never Math.random.
import { createFilm, progress, ease, lerp, rand, noise1, mulberry32 } from './runtime.js';

const SEED = 7;
const WORD_A = 'MOTION';
const WORD_B = 'STUDIO';
const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/#+';
const BARS = 24;

const $ = (s) => document.querySelector(s);
let slab, count, headline, sub, letters = [], bars = [], grain, debug;

createFilm({
  title: 'Template',
  width: 1920,
  height: 1080,
  fps: 30,
  audio: 'audio.wav',            // made by: py tools/audio.py films/<name>/score.json
  // duration: 3,                // defaults to the audio length in beats.json
  fonts: ['700 300px Bahnschrift', '400 52px "Segoe UI"', '600 52px "Segoe UI"'],

  setup(ctx) {
    slab = $('.slab'); count = $('.count'); headline = $('.headline'); sub = $('.sub'); debug = $('#debug');
    headline.innerHTML = [...WORD_A].map(() => '<span class="m"><span class="l"></span></span>').join('');
    letters = [...headline.querySelectorAll('.l')];
    const box = $('.bars');
    for (let i = 0; i < BARS; i++) {
      const el = document.createElement('i');
      el.style.left = `${(i * 500) / BARS}px`;
      box.appendChild(el);
      bars.push(el);
    }
    grain = makeGrain($('#grain'), ctx.film.width, ctx.film.height, SEED);
    if (new URLSearchParams(location.search).has('debug')) document.documentElement.classList.add('debug');
  },

  render(t, ctx) {
    const B = ctx.beats;
    const f = ctx.frame(t);
    const b0 = B.beat(0), b1 = B.beat(1), b2 = B.beat(2), b4 = B.beat(4);

    // Beat 4: the layout shifts — slab opens, headline steps right and shrinks.
    // Start hits one frame early with an ease-out: the beat frame already shows
    // the move at full speed, so it reads as ON the beat (and on the click).
    const lead = 1 / ctx.film.fps;
    const shift = progress(t, b4 - lead, 0.55, ease.outExpo);

    // Slab: hard cut-in on beat 0 with a short overshoot, then opens on beat 4.
    const slam = t >= b0 ? 1 + 0.6 * Math.exp(-(t - b0) / 0.08) : 0;
    slab.style.width = `${lerp(96 * slam, 640, shift)}px`;

    // Counter inside the slab: current beat number, kicks on every beat.
    const beatNo = Math.max(0, Math.floor(B.index(t) + 1e-6)) + 1;
    count.textContent = String(beatNo).padStart(2, '0');
    count.style.transform = `translateX(${lerp(-720, 0, shift)}px) scale(${1 + 0.07 * B.pulse(t, 0.12)})`;

    // Headline: letters rise through a mask from beat 0, scramble into WORD_B on beat 2.
    const x = lerp(180, 720, shift);
    headline.style.transform = `translateX(${x}px) scale(${lerp(1, 0.62, shift)})`;
    letters.forEach((el, i) => {
      const rise = progress(t, b0 - 0.04 + i * 0.045, 0.5, ease.outExpo);
      const resolve = b2 + 0.12 + i * 0.06;
      const scrambling = t >= b2 && t < resolve;
      el.textContent = scrambling
        ? GLYPHS[Math.floor(rand(SEED, i, Math.floor(t * 24)) * GLYPHS.length)]
        : t >= resolve ? WORD_B[i] : WORD_A[i];
      el.style.color = scrambling ? 'var(--accent)' : '';
      el.style.transform = `translateY(${(1 - rise) * 105}%)`;
    });

    // Sub line: wipes on with beat 1, follows the headline.
    const wipe = progress(t, b1, 0.45, ease.outQuart);
    sub.style.transform = `translateX(${x}px)`;
    sub.style.clipPath = `inset(0 ${(1 - wipe) * 100}% 0 0)`;

    // Meter bars: grow in on beat 2, driven by seeded noise + the measured envelope.
    const env = B.env(t);
    const pulse = B.pulse(t, 0.15);
    const lit = Math.floor(B.index(t) * 4) % BARS;
    bars.forEach((el, i) => {
      const grow = progress(t, b2 + i * 0.012, 0.35, ease.outQuart);
      const n = 0.5 + 0.5 * noise1(t * 1.7 + i * 0.37, SEED);
      el.style.height = `${grow * (90 + 380 * n * (0.55 + 0.45 * env) + 120 * pulse)}px`;
      el.classList.toggle('on', i === lit && grow > 0.5);
    });

    grain(f);
    debug.textContent = `t=${t.toFixed(3)}  f=${f}  beat=${B.index(t).toFixed(2)}`;
  },
});

// Film grain: a few seeded noise tiles, picked and offset per frame index.
function makeGrain(canvas, w, h, seed) {
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d');
  const tiles = Array.from({ length: 4 }, (_, k) => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const cx = c.getContext('2d');
    const img = cx.createImageData(256, 256);
    const r = mulberry32(seed * 101 + k);
    for (let p = 0; p < img.data.length; p += 4) {
      const v = Math.floor(r() * 255);
      img.data[p] = img.data[p + 1] = img.data[p + 2] = v;
      img.data[p + 3] = 255;
    }
    cx.putImageData(img, 0, 0);
    return g.createPattern(c, 'repeat');
  });
  return (frame) => {
    const ox = Math.floor(rand(seed, 'gx', frame) * 256), oy = Math.floor(rand(seed, 'gy', frame) * 256);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, w, h);
    g.setTransform(1, 0, 0, 1, -ox, -oy);
    g.fillStyle = tiles[frame % tiles.length];
    g.fillRect(ox, oy, w, h);
  };
}
