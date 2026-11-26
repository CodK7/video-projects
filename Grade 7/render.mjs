#!/usr/bin/env node
// render.mjs <film.html|film-dir> <out.mp4> [options]
//
// Opens the film in headless Chromium, calls window.seek(t) for every frame,
// pipes the frames to ffmpeg and muxes the film's audio.
// Output: H.264, yuv420p, CRF 16 (BT.709 tagged), AAC 320k.
//
// Options
//   --fps <n>          frames per second          (default: FILM.fps or 30)
//   --width <px>       frame width                (default: FILM.width or 1920)
//   --height <px>      frame height               (default: FILM.height or 1080)
//   --duration <s>     seconds to render          (default: FILM.duration)
//   --start <s>        start time                 (default: 0)
//   --audio <file>     audio to mux               (default: FILM.audio, relative to the film; "none" to skip)
//   --crf <n>          x264 CRF                   (default: 16)
//   --preset <name>    x264 preset                (default: slow)
//   --workers <n>      parallel browser pages     (default: 2)
//   --format png|jpeg  frame transport            (default: png; jpeg is faster for drafts)
//   --hashes <file>    write "index time sha1" per frame (determinism checks)
//   --strict           fail if the render contract is violated
import fs from 'node:fs';
import path from 'node:path';
import {
  parseArgs, num, resolveFilm, launchBrowser, openFilm, shootFrame, contractReport,
  describeViolations, frameTimes, startEncoder, renderPool, progress, sha1, serve, ensureDir,
} from './tools/lib/studio.mjs';

const { positional, opts } = parseArgs(process.argv.slice(2), { boolean: ['strict', 'help'] });
if (opts.help || positional.length < 2) {
  console.log('usage: node render.mjs <film.html|film-dir> <out.mp4> [--fps 30] [--width 1920] [--height 1080] [--duration s] [--start s] [--audio file|none] [--crf 16] [--workers 2] [--format png|jpeg] [--hashes file] [--strict]');
  process.exit(positional.length < 2 && !opts.help ? 1 : 0);
}

const film = resolveFilm(positional[0]);
const out = path.resolve(positional[1]);
ensureDir(path.dirname(out));

const browser = await launchBrowser();
const server = await serve(film.serveRoot);
let encoder;
try {
  const reqW = opts.width ? num(opts.width) : undefined;
  const reqH = opts.height ? num(opts.height) : undefined;
  const first = await openFilm(browser, film, { width: reqW, height: reqH, server });
  const info = first.info;
  const fps = num(opts.fps, info.fps || 30);
  const start = num(opts.start, 0);
  const duration = num(opts.duration, info.duration);
  if (!duration || duration <= 0) throw new Error('Film has no duration: set FILM.duration or pass --duration');
  const width = info.width, height = info.height;
  if (width % 2 || height % 2) throw new Error(`yuv420p needs even dimensions, got ${width}x${height}`);

  let audio = null;
  if (opts.audio && opts.audio !== 'none') audio = path.resolve(opts.audio);
  else if (!opts.audio && info.audio) audio = path.resolve(film.dir, decodeURIComponent(info.audio));
  if (audio && !fs.existsSync(audio)) { console.warn(`[render] audio not found, rendering silent: ${audio}`); audio = null; }

  const workers = Math.max(1, Math.floor(num(opts.workers, 2)));
  const pages = [first];
  for (let i = 1; i < workers; i++) pages.push(await openFilm(browser, film, { width, height, server }));

  const times = frameTimes({ duration, fps, start });
  const format = opts.format === 'jpeg' ? 'jpeg' : 'png';
  console.log(`[render] ${path.relative(process.cwd(), film.file)} -> ${path.relative(process.cwd(), out)}`);
  console.log(`[render] ${width}x${height} @ ${fps}fps, ${duration}s from ${start}s, ${times.length} frames, ${workers} worker(s), audio: ${audio ? path.relative(process.cwd(), audio) : 'none'}`);

  encoder = startEncoder({ out, fps, duration, audio, audioStart: start, crf: num(opts.crf, 16), preset: opts.preset || 'slow', format });
  const hashes = [];
  let maxAnimations = 0;
  const t0 = Date.now();
  await renderPool({
    pages: pages.map(p => p.page),
    total: times.length,
    render: async (page, i) => shootFrame(page, times[i], { format }),
    onFrame: async (i, { buf, animations }) => {
      maxAnimations = Math.max(maxAnimations, animations);
      if (opts.hashes) hashes.push(`${i} ${times[i].toFixed(4)} ${sha1(buf)}`);
      await encoder.write(buf);
      if (i % 10 === 0 || i === times.length - 1) progress('[render] frame', i + 1, times.length, t0);
    },
  });
  await encoder.end();
  encoder = null;

  const merged = { random: 0, raf: 0, timeout: 0, interval: 0, clock: 0 };
  for (const p of pages) {
    const v = await contractReport(p.page);
    for (const k of Object.keys(merged)) merged[k] += v[k] || 0;
  }
  const problems = describeViolations(merged, maxAnimations);
  if (opts.hashes) {
    ensureDir(path.dirname(path.resolve(opts.hashes)));
    fs.writeFileSync(opts.hashes, hashes.join('\n') + '\n');
    console.log(`[render] frame hashes -> ${opts.hashes}`);
  }
  for (const p of pages) await p.close();
  if (problems.length) {
    console.warn('[render] RENDER CONTRACT VIOLATIONS:\n  - ' + problems.join('\n  - '));
    if (opts.strict) process.exitCode = 2;
  } else console.log('[render] render contract: clean');
  console.log(`[render] done in ${((Date.now() - t0) / 1000).toFixed(1)}s -> ${out}`);
} catch (e) {
  if (encoder) encoder.kill();
  console.error('\n[render] FAILED:', e.message || e);
  process.exitCode = 1;
} finally {
  await server.close();
  await browser.close();
}
