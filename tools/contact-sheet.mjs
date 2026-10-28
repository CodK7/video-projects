#!/usr/bin/env node
// tools/contact-sheet.mjs: render one frame per beat into a single grid image for review.
//
//   node tools/contact-sheet.mjs <film.html|film-dir> [options]
//
//   --out file.png        default: <film dir>/review/contact.png
//   --range a:b           instead of beats: every frame in [a, b] seconds (motion check for pans/slams)
//   --every k             with --range: every k-th frame (default 1)
//   --times 0,1.5,3       explicit times (seconds)
//   --fps 30              frame grid used to snap times (default film.fps or 30)
//   --cols 4 --thumb 480  grid layout; --thumb 360 approximates phone-size readability
//   --keep-frames         also keep the full-resolution PNGs next to the sheet (<out>-frames/)
//
// Beat frames use the FIRST frame at or after each measured beat (ceil), i.e. the frame where the
// hit has landed. Beats come from window.film.grid (the film's beats.json).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs, num, die } from './lib/args.mjs';
import {
  launchBrowser, startFilmServer, resolveFilm, probeFilm, frameGeometry,
  openFilmContext, openFilmPage, summarizeViolations, summarizeLayers, frameAtOrAfter,
} from './lib/film-page.mjs';

const args = parseArgs(process.argv.slice(2), { flags: ['keep-frames'] });
const filmArg = args._[0];
if (!filmArg) die('usage: node tools/contact-sheet.mjs <film.html> [--out sheet.png] [--range a:b --every k] [--times ...] [--cols 4] [--thumb 480]');
const filmFile = resolveFilm(filmArg);
if (!fs.existsSync(filmFile)) die(`film not found: ${filmFile}`);
const outFile = path.resolve(args.out || path.join(path.dirname(filmFile), 'review', 'contact.png'));
fs.mkdirSync(path.dirname(outFile), { recursive: true });

const server = await startFilmServer();
const browser = await launchBrowser();
try {
  const url = server.urlFor(filmFile, '?render=1');
  const meta = await probeFilm(browser, url);
  const fps = num(args.fps, meta.fps || 30);
  const duration = meta.duration;
  const lastFrame = Math.max(0, Math.round(duration * fps) - 1);
  const grid = meta.grid || readBeatsFile(filmFile);

  // Build the list of cells: { frame, label, accent }
  let cells = [];
  if (args.range) {
    const [a, b] = String(args.range).split(':').map(Number);
    const every = Math.max(1, num(args.every, 1));
    for (let f = frameAtOrAfter(a, fps); f <= Math.min(lastFrame, Math.floor(b * fps + 1e-6)); f += every) {
      cells.push({ frame: f, label: `f${f}`, accent: false });
    }
  } else if (args.times) {
    cells = String(args.times).split(',').map(Number).map((t, i) => ({ frame: frameAtOrAfter(t, fps), label: `#${i + 1}`, accent: false }));
  } else if (grid?.beats?.length) {
    const down = new Set((grid.downbeats || []).map((t) => t.toFixed(4)));
    const perBar = grid.beatsPerBar || 4;
    grid.beats.forEach((t, i) => {
      if (t > duration) return;
      cells.push({ frame: frameAtOrAfter(t, fps), label: `beat ${i}  ·  bar ${Math.floor(i / perBar) + 1}.${(i % perBar) + 1}`, accent: down.has(t.toFixed(4)) });
    });
  } else {
    console.warn('! no beat grid (film.grid / beats.json); sampling every 0.5 s. Run tools/audio.py first.');
    for (let t = 0; t < duration; t += 0.5) cells.push({ frame: frameAtOrAfter(t, fps), label: `${t.toFixed(1)}s`, accent: false });
  }
  cells = cells.map((c) => ({ ...c, frame: Math.min(c.frame, lastFrame) }));
  if (!cells.length) throw new Error('nothing to render');

  const geo = frameGeometry(meta, { width: num(args.width), height: num(args.height) });
  const ctx = await openFilmContext(browser, geo);
  const film = await openFilmPage(ctx, url);

  const keep = !!args.keepFrames;
  const framesDir = keep ? outFile.replace(/\.png$/i, '') + '-frames' : fs.mkdtempSync(path.join(os.tmpdir(), 'sheet-'));
  fs.mkdirSync(framesDir, { recursive: true });
  for (const [i, c] of cells.entries()) {
    const { png } = await film.frame(c.frame / fps);
    c.file = `${String(i).padStart(3, '0')}-f${c.frame}.png`;
    fs.writeFileSync(path.join(framesDir, c.file), png);
    process.stdout.write(`\rframes ${i + 1}/${cells.length}`);
  }
  process.stdout.write('\n');
  const violations = summarizeViolations([await film.violations()]);
  violations.push(...summarizeLayers([await film.layers()]));
  await ctx.close();

  // Compose the sheet in the browser: a plain grid with a label strip under each frame.
  const cols = Math.max(1, num(args.cols, Math.min(4, cells.length)));
  const thumb = num(args.thumb, 480);
  const thumbH = Math.round(thumb * geo.outH / geo.outW);
  const gap = 12, pad = 24;
  const name = path.relative(process.cwd(), filmFile).replace(/\\/g, '/');
  const head = [name, `${duration.toFixed(2)}s @ ${fps}fps`, grid?.bpm ? `${grid.bpm.toFixed(1)} bpm` : null,
    args.range ? `range ${args.range}` : `${cells.length} frames`].filter(Boolean).join('   ·   ');
  const html = `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;background:#151515;color:#ddd;font:13px/1.3 Consolas,ui-monospace,monospace;padding:${pad}px;width:max-content}
    h1{font:600 15px/1 Consolas,ui-monospace,monospace;margin:0 0 ${pad - 6}px;color:#fff}
    .g{display:grid;grid-template-columns:repeat(${cols},${thumb}px);gap:${gap}px}
    .c img{display:block;width:${thumb}px;height:${thumbH}px;background:#000}
    .c div{display:flex;justify-content:space-between;padding:5px 2px 0;color:#999}
    .c.a div b{color:#ff8a3d}.c b{color:#eee;font-weight:600}
  </style><h1>${head}</h1><div class="g">${cells.map((c) => `
    <div class="c${c.accent ? ' a' : ''}"><img src="${c.file}"><div><b>${c.label}</b><span>${(c.frame / fps).toFixed(3)}s · f${c.frame}</span></div></div>`).join('')}
  </div>`;
  const sheetHtml = path.join(framesDir, 'sheet.html');
  fs.writeFileSync(sheetHtml, html);
  const sctx = await browser.newContext({ viewport: { width: pad * 2 + cols * thumb + (cols - 1) * gap, height: 400 } });
  const sp = await sctx.newPage();
  await sp.goto(pathToFileURL(sheetHtml).href);
  await sp.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  await sp.screenshot({ path: outFile, fullPage: true });
  await sctx.close();
  if (!keep) fs.rmSync(framesDir, { recursive: true, force: true });
  else fs.rmSync(sheetHtml);

  console.log(`sheet  ${path.relative(process.cwd(), outFile)}  (${cells.length} frames${keep ? `, full-res in ${path.relative(process.cwd(), framesDir)}` : ''})`);
  for (const v of violations) console.warn(`! contract: ${v}`);
  for (const e of new Set(film.errors)) console.warn(`! page error: ${e}`);
} catch (e) {
  die(`contact sheet failed: ${e.message}`);
} finally {
  await browser.close().catch(() => {});
  await server.close();
}

function readBeatsFile(film) {
  const f = path.join(path.dirname(film), 'beats.json');
  try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; }
}
