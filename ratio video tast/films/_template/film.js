// film.js: the timeline. paint(t) sets every animated property from t alone (render contract).
// Structure to keep when you copy this template:
//   1. load the beat grid (beats.json written by tools/audio.py) and build static DOM once
//   2. paint(t): pure function of t; times come from grid.beat(n) / grid.hit(n), never hard-coded seconds
//   3. boot({...}) exposes window.seek + window.film for render.mjs and the preview player
import { boot, loadGrid, makeGrid, rand, shuffle, noise1, hash, mulberry32, ease, prog, kf, clamp } from './studio.js';

const W = 1920, H = 1080, FPS = 30, SEED = 7;
const grid = makeGrid(await loadGrid('beats.json'), { bpm: 120 });
const DURATION = grid.duration ?? 3;
const B = grid.beat, hit = grid.hit;
const $ = (s) => document.querySelector(s);

// ---- static DOM (built once; paint only changes styles)
const stage = $('#stage'), word = $('#word'), rule = $('#rule'), ui = $('#ui'), tilesEl = $('#tiles');
const wipe = $('#wipe'), giant = $('#giant'), grain = $('#grain');
word.innerHTML = [...'SEEK(T)'].map((c) => `<span>${c}</span>`).join('');
const letters = [...word.children];
const TYPED = 'window.seek(t) paints frame t';
const COLS = 6, ROWS = 2, SIZE = 72, GAP = 16;
const tiles = Array.from({ length: COLS * ROWS }, (_, k) => {
  const el = document.createElement('i');
  el.style.left = `${(k % COLS) * (SIZE + GAP)}px`;
  el.style.top = `${Math.floor(k / COLS) * (SIZE + GAP)}px`;
  tilesEl.appendChild(el);
  return { el, k, accent: rand(SEED, 'tile', k) < 0.25 };
});
const popOrder = shuffle(tiles.map((t) => t.k), SEED);
const g2d = grain.getContext('2d');
const grainImg = g2d.createImageData(grain.width, grain.height);

function paintGrain(t) {
  const r = mulberry32(hash(SEED, 'grain', Math.floor(t * 24)));   // 24 fps grain, seeded per step
  const d = grainImg.data;
  for (let i = 0; i < d.length; i += 4) { const v = r() * 255; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
  g2d.putImageData(grainImg, 0, 0);
}

function paint(t) {
  const inverted = t >= B(4);                      // hard cut on beat 4
  const paper = 'var(--paper)', ink = 'var(--ink)', accent = 'var(--accent)';
  stage.style.background = inverted ? ink : paper;

  // Beat 0 -> 1: accent field wipes up (whoosh peaks at its max velocity, B(1) - 0.21), giant word drifting from frame 0.
  const wipeP = prog(t, B(1) - 0.36, B(1) - 0.06, ease.inOutCubic);
  wipe.style.transform = `translateY(${-wipeP * H}px)`;
  wipe.style.visibility = wipeP >= 1 ? 'hidden' : 'visible';
  giant.style.transform = `translateX(${80 - 620 * prog(t, 0, B(1), ease.linear)}px)`;

  // Beat 1: letters rise out of the baseline mask, staggered, landing on the beat.
  letters.forEach((el, i) => {
    const s = hit(1) - 0.2 + i * 0.02;
    const p = prog(t, s, s + 0.34, ease.outExpo);
    const track = prog(t, hit(4), hit(4) + 0.4, ease.outExpo) * 0.045;   // beat 4: tracking opens up
    el.style.transform = `translateY(${(1 - p) * 105}%)`;
    el.style.marginRight = `${track}em`;
  });
  word.style.color = inverted ? paper : ink;

  // Beat 2: rule draws, UI line types in with a caret.
  rule.style.transform = `scaleX(${prog(t, hit(2), hit(2) + 0.5, ease.outExpo)})`;
  rule.style.background = inverted ? accent : ink;
  const typedT = t - B(2) - 0.06;
  const n = clamp(Math.floor(typedT * 38), 0, TYPED.length);
  const caretOn = typedT > 0 && (n < TYPED.length || Math.floor(t * 2.5) % 2 === 0);
  ui.innerHTML = `${TYPED.slice(0, n)}${caretOn ? '<b></b>' : ''}`;
  ui.style.color = inverted ? paper : ink;

  // Beat 3: tiles pop in a seeded order. Beat 5: they turn a quarter. Seeded noise keeps them alive.
  for (const tile of tiles) {
    const rank = popOrder.indexOf(tile.k);
    const s = hit(3) + rank * 0.025;
    const sc = prog(t, s, s + 0.3, ease.outBack);
    const rot = 90 * prog(t, hit(5) + rank * 0.015, hit(5) + rank * 0.015 + 0.4, ease.outBack);
    const jx = noise1(hash(SEED, tile.k, 'x'), t * 1.6) * 3, jy = noise1(hash(SEED, tile.k, 'y'), t * 1.6) * 3;
    tile.el.style.transform = `translate(${jx}px, ${jy}px) rotate(${rot}deg) scale(${sc})`;
    tile.el.style.background = tile.accent ? accent : inverted ? paper : ink;
  }

  paintGrain(t);
}

boot({ paint, duration: DURATION, width: W, height: H, fps: FPS, audio: 'audio.wav', grid, fonts: ['700 100px Bahnschrift', '500 56px "Segoe UI"'] });
