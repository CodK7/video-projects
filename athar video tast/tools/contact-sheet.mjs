#!/usr/bin/env node
// node tools/contact-sheet.mjs <film.html|film-dir> [options]
//
// Renders one frame per beat (from the film's beats.json, frame-quantized exactly
// like render.mjs) and lays them out in a labelled grid image. Thumbnails default
// to 390 px wide: roughly how big a 16:9 video is on a phone held upright, so
// this doubles as the phone-readability check.
//
// Options:
//   --out <file.png>          default <film-dir>/contact-sheet.png (-2, -3… when it spans sheets)
//   --source beats            beats | downbeats | sfx | half (every half beat)
//   --every <s>               sample every N seconds instead of beats
//   --times 0,1.5,2.25        explicit times
//   --thumb 390               thumbnail width in px
//   --cols <n>                columns (default 4 landscape, 5 portrait)
//   --no-ends                 don't add the first/last frame when they aren't on a beat
//   --fps --width --height --scale   same as render.mjs
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, num, fail } from './lib/args.mjs';
import { openFilm, launch } from './lib/film.mjs';

const args = parseArgs(process.argv.slice(2));
const filmArg = args._[0];
if (!filmArg) fail('usage: node tools/contact-sheet.mjs <film.html> [--out sheet.png] [--source beats|downbeats|sfx|half] [--every s]');

const film = await openFilm(filmArg, {
  fps: args.fps !== undefined ? num(args.fps) : undefined,
  width: args.width !== undefined ? num(args.width) : undefined,
  height: args.height !== undefined ? num(args.height) : undefined,
  scale: num(args.scale, 1),
  pages: 4,
}).catch((e) => fail(e.message));
const { meta } = film;
const fps = meta.fps;
const lastFrame = Math.max(0, Math.round(meta.duration * fps) - 1);
const beats = meta.beats || {};
const B = beats.beats || [];
const downs = new Set((beats.downbeats || []).map((t) => Math.round(t * fps)));
const sfx = beats.sfx || [];

// ---- pick times
let cells;
const source = args.source || 'beats';
if (typeof args.times === 'string') {
  cells = args.times.split(',').map((s) => ({ t: Number(s), label: '' }));
} else if (args.every !== undefined) {
  const step = num(args.every);
  cells = [];
  for (let t = 0; t <= meta.duration + 1e-9; t += step) cells.push({ t, label: '' });
} else if (source === 'sfx') {
  cells = sfx.map((s) => ({ t: s.t, label: s.type }));
} else {
  let list = source === 'downbeats' ? beats.downbeats || [] : B;
  if (source === 'half') list = B.flatMap((t, i) => (i + 1 < B.length ? [t, (t + B[i + 1]) / 2] : [t]));
  cells = list.map((t) => ({ t, label: '' }));
  if (!cells.length) {
    console.warn('warning: film has no beats (run tools/audio.py) — sampling every second');
    for (let t = 0; t < meta.duration; t += 1) cells.push({ t, label: '' });
  }
}
cells = cells
  .map((c) => ({ ...c, frame: Math.min(lastFrame, Math.max(0, Math.round(c.t * fps))) }))
  .filter((c, i, a) => a.findIndex((d) => d.frame === c.frame) === i);
if (args.ends !== false && !args.times && args.every === undefined) {
  if (!cells.length || cells[0].frame > 0) cells.unshift({ t: 0, frame: 0, label: 'start', extra: true });
  if (cells[cells.length - 1].frame < lastFrame - Math.round(fps * 0.25)) cells.push({ t: lastFrame / fps, frame: lastFrame, label: 'end', extra: true });
}

// label each cell: beat number, downbeat, sfx cues landing on that frame
for (const c of cells) {
  const tq = c.frame / fps;
  const bi = B.findIndex((b) => Math.round(b * fps) === c.frame);
  const hits = sfx.filter((s) => Math.round(s.t * fps) === c.frame).map((s) => s.type);
  c.tq = tq;
  c.beat = bi;
  c.down = downs.has(c.frame);
  c.tags = [...new Set([c.label, ...hits].filter(Boolean))];
}

// ---- capture in parallel
console.log(`contact sheet: ${cells.length} frames from ${path.relative(process.cwd(), meta.file)} (${source}${args.every !== undefined ? ` every ${args.every}s` : ''})`);
const shots = new Array(cells.length);
let next = 0;
await Promise.all(film.pages.map(async (page) => {
  while (next < cells.length) {
    const i = next++;
    shots[i] = await film.capture(page, cells[i].tq);
  }
})).catch(async (e) => { await film.close(); fail(e.message); });
const violations = await film.violations();
await film.close();

// ---- compose
const thumb = Math.round(num(args.thumb, 390));
const portrait = meta.height > meta.width;
const cols = Math.max(1, Math.round(num(args.cols, portrait ? 5 : 4)));
const thumbH = Math.round((thumb * meta.height) / meta.width);
const rows = Math.max(1, Math.floor(2000 / (thumbH + 44)));
const perSheet = cols * rows;
const sheets = Math.ceil(cells.length / perSheet);

const outBase = path.resolve(typeof args.out === 'string' ? args.out : path.join(meta.dir, 'contact-sheet.png'));
fs.mkdirSync(path.dirname(outBase), { recursive: true });
const outName = (k) => (sheets === 1 ? outBase : outBase.replace(/(\.png)?$/i, `-${k + 1}.png`));

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 400, height: 300 }, deviceScaleFactor: 1 });
await page.route('http://sheet.local/**', (route) => {
  const u = new URL(route.request().url());
  if (u.pathname === '/') return route.fulfill({ contentType: 'text/html', body: html });
  const i = Number(u.pathname.slice(3));
  return route.fulfill({ contentType: 'image/png', body: shots[i] });
});

let html = '';
const written = [];
for (let k = 0; k < sheets; k++) {
  const part = cells.slice(k * perSheet, (k + 1) * perSheet);
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  html = `<!doctype html><meta charset="utf-8"><style>
    body { margin: 0; padding: 20px; background: #111; color: #ddd; font: 13px/1.3 'Segoe UI', system-ui, sans-serif; width: max-content; }
    h1 { font-size: 15px; font-weight: 600; margin: 0 0 14px; color: #fff; }
    h1 span { color: #888; font-weight: 400; }
    .grid { display: grid; grid-template-columns: repeat(${cols}, ${thumb}px); gap: 14px 12px; }
    figure { margin: 0; }
    img { display: block; width: ${thumb}px; height: ${thumbH}px; background: #000; }
    figcaption { margin-top: 5px; display: flex; gap: 8px; white-space: nowrap; overflow: hidden; }
    .n { color: #fff; font-weight: 600; } .t { color: #9a9a9a; } .d { color: #ffb347; } .x { color: #6fc3ff; }
  </style><h1>${esc(meta.title || path.basename(meta.dir))} <span>· ${meta.width}×${meta.height} @ ${fps}fps · ${meta.duration.toFixed(2)}s · ${beats.bpm ? beats.bpm.toFixed(1) + ' bpm · ' : ''}${source} · sheet ${k + 1}/${sheets}</span></h1>
  <div class="grid">${part.map((c, j) => {
    const i = k * perSheet + j;
    const n = c.beat >= 0 ? `b${c.beat}` : c.extra ? c.label : `#${i}`;
    return `<figure><img src="http://sheet.local/f/${i}"><figcaption><span class="n">${esc(n)}</span><span class="t">${c.tq.toFixed(3)}s · f${c.frame}</span>${c.down ? '<span class="d">bar</span>' : ''}${c.tags.filter((t) => t !== c.label || c.beat >= 0).map((t) => `<span class="x">${esc(t)}</span>`).join('')}</figcaption></figure>`;
  }).join('')}</div>`;
  await page.goto('http://sheet.local/');
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  const size = await page.evaluate(() => ({ w: document.body.scrollWidth, h: document.body.scrollHeight }));
  await page.setViewportSize({ width: size.w, height: size.h });
  await page.screenshot({ path: outName(k), fullPage: true });
  written.push(outName(k));
}
await browser.close();

for (const w of written) console.log(`wrote ${path.relative(process.cwd(), w)}`);
if (Object.keys(violations).length) {
  console.warn(`warning: render-contract violations: ${Object.entries(violations).map(([k, n]) => `${k}×${n}`).join(', ')}`);
}
