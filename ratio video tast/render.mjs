#!/usr/bin/env node
// render.mjs: render a film that follows the render contract to an H.264 MP4.
//
//   node render.mjs <film.html|film-dir> <out.mp4> [options]
//
//   --fps 30             frames per second (default: film.fps or 30)
//   --width 1920         output width  (default: film.width or 1920)
//   --height 1080        output height (default: film.height or 1080)
//   --start 0 --end D    render a time range only (seconds)
//   --workers N          parallel pages; frames are pure functions of t, so order does not matter
//   --audio file.wav     override the film's audio  |  --no-audio  to render silent
//   --crf 16 --preset slow --profile high
//   --x264-params k=v:k=v   passed to libx264 (e.g. aq-mode=3:deblock=-1,-1:keyint=120:min-keyint=60)
//   --also out-1080.mp4  second output from the SAME frames in the same pass (ffmpeg split), downscaled to
//                        --also-width/--also-height (default: the film's design size)
//   --scale-flags f      swscale flags for the RGB->YUV conversion and the --also downscale
//                        (default lanczos+accurate_rnd+full_chroma_int)
//   --hash               also write <out>.frames.json with a sha256 per frame (determinism checks)
//   --strict             fail if the film breaks the render contract (Math.random, timers, CSS animations)
//
// Frames are captured from headless Chromium and piped as PNG into ffmpeg:
// libx264, yuv420p, BT.709, CRF 16, +faststart, AAC 320k audio.
// Supersampled master: render at 2x the design size (e.g. --width 2160 --height 3840 for a 1080x1920 film)
// and add --also for the 1080 delivery file; text and SVG edges are drawn at 2x, then Lanczos-downscaled.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { parseArgs, num, die } from './tools/lib/args.mjs';
import {
  launchBrowser, startFilmServer, resolveFilm, probeFilm, frameGeometry,
  openFilmContext, openFilmPage, summarizeViolations, summarizeLayers,
} from './tools/lib/film-page.mjs';

const args = parseArgs(process.argv.slice(2), { flags: ['hash', 'strict'] });
const [filmArg, outArg] = args._;
if (!filmArg || !outArg) die('usage: node render.mjs <film.html> <out.mp4> [--fps 30] [--width 1920] [--height 1080] [--workers N] [--hash]');

const filmFile = resolveFilm(filmArg);
if (!fs.existsSync(filmFile)) die(`film not found: ${filmFile}`);
const outFile = path.resolve(outArg);
fs.mkdirSync(path.dirname(outFile), { recursive: true });
const alsoFile = typeof args.also === 'string' ? path.resolve(args.also) : null;
if (alsoFile) fs.mkdirSync(path.dirname(alsoFile), { recursive: true });
// ffmpeg writes to <name>.partial.mp4 and the files are renamed only after a clean finish, so a failed or
// interrupted render never truncates the previous good file at the destination.
const partial = (f) => f.replace(/(\.\w+)?$/, '.partial$1');
const outTmp = partial(outFile), alsoTmp = alsoFile && partial(alsoFile);

const server = await startFilmServer();
const browser = await launchBrowser();
let ff = null;
const cleanup = async (failed = false) => {
  if (failed) {
    if (ff && ff.exitCode === null) { ff.kill(); await new Promise((r) => ff.once('close', r)); }
    for (const f of [outTmp, alsoTmp]) if (f) fs.rmSync(f, { force: true });
  }
  await browser.close().catch(() => {}); await server.close();
};

try {
  const url = server.urlFor(filmFile, '?render=1');
  const meta = await probeFilm(browser, url);
  const fps = num(args.fps, meta.fps || 30);
  const geo = frameGeometry(meta, { width: num(args.width), height: num(args.height) });
  const start = num(args.start, 0);
  const end = num(args.end, meta.duration);
  if (!end) throw new Error('film.duration is not set; pass --end <seconds>');
  const total = Math.round((end - start) * fps);
  const workers = Math.max(1, Math.min(num(args.workers, Math.min(4, Math.max(1, os.cpus().length >> 1))), total));

  let audio = null;
  if (args.audio !== false) {
    audio = typeof args.audio === 'string' ? path.resolve(args.audio) : meta.audio ? server.fileFor(meta.audio) : null;
    if (audio && !fs.existsSync(audio)) {
      console.warn(`! audio not found: ${audio} (rendering silent)`);
      audio = null;
    }
  }

  console.log(`film   ${path.relative(process.cwd(), filmFile)}`);
  console.log(`frames ${total} @ ${fps} fps  (${start.toFixed(3)}s to ${end.toFixed(3)}s)  ${geo.outW}x${geo.outH}` +
    (geo.scale !== 1 ? ` (layout ${geo.viewport.width}x${geo.viewport.height} @${geo.scale}x)` : '') +
    `  workers ${workers}`);
  console.log(`audio  ${audio ? path.relative(process.cwd(), audio) : '(none)'}`);

  const ctx = await openFilmContext(browser, geo);
  const pages = await Promise.all(Array.from({ length: workers }, () => openFilmPage(ctx, url)));

  const crf = String(num(args.crf, 16));
  const preset = String(args.preset || 'slow');
  const x264 = typeof args.x264Params === 'string' ? ['-x264-params', args.x264Params] : [];
  const flags = String(args.scaleFlags || 'lanczos+accurate_rnd+full_chroma_int');
  const also = alsoFile ? { w: num(args.alsoWidth, geo.viewport.width), h: num(args.alsoHeight, geo.viewport.height) } : null;
  if (also && (also.w % 2 || also.h % 2)) throw new Error(`--also size must be even (got ${also.w}x${also.h})`);
  if (alsoFile) console.log(`also   ${path.relative(process.cwd(), alsoFile)}  ${also.w}x${also.h}  (same frames, scale flags ${flags})`);
  // RGB -> BT.709 limited-range YUV; setparams tags the frames (ffmpeg 7+ takes the VUI from frame properties)
  const tag = 'format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv';
  const graph = also
    ? `[0:v]split=2[m][s];[m]scale=flags=${flags}:out_color_matrix=bt709:out_range=tv,${tag}[vm];` +
      `[s]scale=${also.w}:${also.h}:flags=${flags}:out_color_matrix=bt709:out_range=tv,${tag}[va]`
    : `[0:v]scale=flags=${flags}:out_color_matrix=bt709:out_range=tv,${tag}[vm]`;
  const encode = (label, file) => [
    '-map', label, ...(audio ? ['-map', '1:a:0'] : []),
    '-c:v', 'libx264', '-preset', preset, '-crf', crf, '-profile:v', String(args.profile || 'high'), ...x264,
    '-pix_fmt', 'yuv420p',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    ...(audio ? ['-c:a', 'aac', '-b:a', '320k', '-ar', '48000'] : []),
    '-t', String(total / fps), '-movflags', '+faststart', file,
  ];
  const ffArgs = [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', '-',
  ];
  if (audio) ffArgs.push('-ss', String(start), '-i', audio);
  ffArgs.push('-filter_complex', graph, ...encode('[vm]', outTmp), ...(also ? encode('[va]', alsoTmp) : []));
  ff = spawn('ffmpeg', ffArgs, { stdio: ['pipe', 'inherit', 'pipe'], windowsHide: true });
  let ffErr = '';
  ff.stderr.on('data', (d) => { ffErr += d; });
  const ffDone = new Promise((res) => ff.on('close', res));

  const hashes = [];
  let sizeChecked = false;
  const t0 = Date.now();
  for (let base = 0; base < total; base += workers) {
    const batch = await Promise.all(pages.map((p, k) => (base + k < total ? p.frame(start + (base + k) / fps) : null)));
    for (const shot of batch) {
      if (!shot) continue;
      if (!sizeChecked) {   // PNG IHDR: the capture must really be at the output size (a 2x render stays 2x)
        const pw = shot.png.readUInt32BE(16), ph = shot.png.readUInt32BE(20);
        if (pw !== geo.outW || ph !== geo.outH) throw new Error(`captured frame is ${pw}x${ph}, expected ${geo.outW}x${geo.outH}`);
        sizeChecked = true;
      }
      if (args.hash) hashes.push(crypto.createHash('sha256').update(shot.png).digest('hex'));
      if (!ff.stdin.write(shot.png)) await Promise.race([once(ff.stdin, 'drain'), ffDone]);
      if (ff.exitCode !== null) throw new Error(`ffmpeg exited early:\n${ffErr}`);
    }
    const done = Math.min(base + workers, total);
    const rate = done / ((Date.now() - t0) / 1000);
    const eta = Math.round((total - done) / rate);
    process.stdout.write(`\rrender ${done}/${total}  ${rate.toFixed(1)} fps  eta ${Math.floor(eta / 60)}:${String(eta % 60).padStart(2, '0')}   `);
  }
  ff.stdin.end();
  const code = await ffDone;
  process.stdout.write('\n');
  if (code !== 0) throw new Error(`ffmpeg failed (${code}):\n${ffErr}`);
  for (const [tmp, dst] of [[outTmp, outFile], [alsoTmp, alsoFile]]) {
    if (!tmp) continue;
    try { fs.renameSync(tmp, dst); } catch (e) {
      throw new Error(`could not replace ${dst} (${e.code}): is it open in a player? The new render is kept at ${tmp}`);
    }
  }

  const violations = summarizeViolations(await Promise.all(pages.map((p) => p.violations())));
  // After the frames are written: sample the layer tree for GPU-composited elements (bit-exactness risk).
  const layerInfo = [];
  for (const q of [0.1, 0.3, 0.5, 0.7, 0.9]) { await pages[0].frame(start + Math.floor(q * total) / fps); layerInfo.push(await pages[0].layers()); }
  violations.push(...summarizeLayers(layerInfo));
  const pageErrors = [...new Set(pages.flatMap((p) => p.errors))];
  if (args.hash) {
    const all = crypto.createHash('sha256').update(hashes.join('')).digest('hex');
    fs.writeFileSync(`${outFile}.frames.json`, JSON.stringify({ fps, width: geo.outW, height: geo.outH, start, frames: hashes.length, all, hashes }, null, 1));
  }
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  const mb = (f) => (fs.statSync(f).size / 1e6).toFixed(2);
  const how = `libx264 ${preset} crf ${crf}${x264.length ? ` ${x264[1]}` : ''} yuv420p bt709${audio ? ' + aac' : ''}`;
  console.log(`done   ${path.relative(process.cwd(), outFile)}  ${mb(outFile)} MB  in ${secs}s  (${how})`);
  if (alsoFile) console.log(`done   ${path.relative(process.cwd(), alsoFile)}  ${mb(alsoFile)} MB  (${also.w}x${also.h}, same frames)`);
  for (const e of pageErrors) console.warn(`! page error: ${e}`);
  for (const v of violations) console.warn(`! contract: ${v}`);
  await cleanup();
  if (args.strict && (violations.length || pageErrors.length)) process.exit(2);
} catch (e) {
  await cleanup(!/could not replace/.test(e.message));
  die(`render failed: ${e.message}`);
}
