#!/usr/bin/env node
// tools/contact-sheet.mjs <film.html|film-dir> [options]
//
// Renders one frame per beat (from FILM.beats, else beats.json next to the film,
// else every --interval seconds) and lays them out in one labelled grid image.
//
// Options
//   --out <file.png>    output image             (default: <film-dir>/contact-sheet.png)
//   --offset <s>        add to every beat time   (default: 0; e.g. 0.1 to see the hit pose)
//   --interval <s>      fallback spacing if there are no beats (default: 1)
//   --every <n>         use every n-th beat      (default: auto so at most --max tiles)
//   --max <n>           max tiles                (default: 48)
//   --cols <n>          grid columns             (default: auto)
//   --tile <px>         tile width               (default: 400, roughly phone width)
//   --width/--height    film frame size          (default: FILM size or 1920x1080)
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, num, resolveFilm, launchBrowser, openFilm, shootFrame, ensureDir } from './lib/studio.mjs';

const { positional, opts } = parseArgs(process.argv.slice(2), { boolean: ['help'] });
if (opts.help || !positional[0]) {
  console.log('usage: node tools/contact-sheet.mjs <film.html|film-dir> [--out file.png] [--offset s] [--every n] [--max 48] [--cols n] [--tile 400]');
  process.exit(opts.help ? 0 : 1);
}

const film = resolveFilm(positional[0]);
const out = path.resolve(opts.out || path.join(film.dir, 'contact-sheet.png'));
ensureDir(path.dirname(out));

const browser = await launchBrowser();
try {
  const f = await openFilm(browser, film, {
    width: opts.width ? num(opts.width) : undefined,
    height: opts.height ? num(opts.height) : undefined,
  });
  const duration = f.info.duration;
  let beats = f.info.beats;
  let source = 'FILM.beats';
  if (!beats || !beats.length) {
    const bj = path.join(film.dir, 'beats.json');
    if (fs.existsSync(bj)) { beats = JSON.parse(fs.readFileSync(bj, 'utf8')).beats; source = 'beats.json'; }
  }
  if (!beats || !beats.length) {
    const step = num(opts.interval, 1);
    beats = [];
    for (let t = 0; t < duration; t += step) beats.push(t);
    source = `every ${step}s (no beats found)`;
  }
  const offset = num(opts.offset, 0);
  const max = num(opts.max, 48);
  const every = Math.max(1, Math.floor(num(opts.every, Math.ceil(beats.length / max))));
  const picks = beats
    .map((t, i) => ({ i, t: t + offset }))
    .filter((b, k) => k % every === 0 && b.t >= 0 && b.t < duration);

  const tiles = [];
  for (const b of picks) {
    const { buf } = await shootFrame(f.page, b.t, { format: 'jpeg', quality: 88 });
    tiles.push({ ...b, src: 'data:image/jpeg;base64,' + buf.toString('base64') });
  }
  const { width: W, height: H } = f.info;
  await f.close();

  const tileW = num(opts.tile, 400);
  const cols = Math.floor(num(opts.cols, Math.min(6, Math.max(2, Math.ceil(Math.sqrt(tiles.length))))));
  const title = `${path.basename(film.dir)} · ${tiles.length} frames · beats from ${source}${every > 1 ? ` (every ${every})` : ''}${offset ? ` · offset ${offset}s` : ''} · ${W}x${H}`;
  const html = `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;background:#141414;color:#ddd;font:14px/1.3 "Segoe UI",system-ui,sans-serif;padding:20px;width:max-content}
    h1{font-size:15px;font-weight:600;margin:0 0 14px;color:#fff}
    .g{display:grid;grid-template-columns:repeat(${cols},${tileW}px);gap:14px}
    figure{margin:0} img{display:block;width:${tileW}px;height:${Math.round(tileW * H / W)}px;object-fit:cover;background:#000}
    figcaption{margin-top:5px;color:#aaa;font-variant-numeric:tabular-nums} b{color:#fff}
  </style><h1>${title}</h1><div class="g">${tiles.map(t =>
    `<figure><img src="${t.src}"><figcaption><b>beat ${t.i}</b> · ${t.t.toFixed(2)}s</figcaption></figure>`).join('')}</div>`;
  const ctx = await browser.newContext({ viewport: { width: 400, height: 300 } });
  const page = await ctx.newPage();
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: out, fullPage: true });
  await ctx.close();
  console.log(`[contact-sheet] ${tiles.length} frames (${source}) -> ${out}`);
} catch (e) {
  console.error('[contact-sheet] FAILED:', e.message || e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
