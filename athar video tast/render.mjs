#!/usr/bin/env node
// node render.mjs <film.html|film-dir> <out.mp4> [options]
//
// Opens the film in headless Chromium, calls window.seek(t) for every frame,
// pipes PNG frames to ffmpeg, muxes the film's audio and writes
// H.264 / yuv420p / CRF 16 (BT.709).
//
// Options (CLI > window.film > defaults):
//   --fps 30            frames per second
//   --width 1920        stage width in CSS px
//   --height 1080       stage height in CSS px
//   --scale 1           device scale factor (2 = render a 1920x1080 film at 3840x2160)
//   --duration <s>      override film length (default window.film.duration, else audio length)
//   --from <s> --to <s> render only part of the film (audio is trimmed to match)
//   --audio <file>      mux this audio instead of window.film.audio;  --no-audio to skip
//   --workers <n>       parallel browser processes (default min(6, cores/2); frames are independent)
//   --hashes <file>     write sha256 of every frame PNG (determinism checks)
//   --frames-dir <dir>  also write every frame as PNG
//   --crf 16 --preset slow   encoder settings (keep the defaults for finals)
//   --strict            fail if the film breaks the render contract
//   --verbose           forward all film console output
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { parseArgs, num, fail } from './tools/lib/args.mjs';
import { openFilm, resolveAudio } from './tools/lib/film.mjs';

const args = parseArgs(process.argv.slice(2), { booleans: ['strict', 'verbose'] });
const [filmArg, outArg] = args._;
if (!filmArg || !outArg) fail('usage: node render.mjs <film.html> <out.mp4> [--fps 30 --width 1920 --height 1080 ...]');

const t0 = Date.now();
const workers = Math.max(1, Math.min(num(args.workers, Math.min(6, Math.floor(os.cpus().length / 2))), 16));
const film = await openFilm(filmArg, {
  fps: args.fps !== undefined ? num(args.fps) : undefined,
  width: args.width !== undefined ? num(args.width) : undefined,
  height: args.height !== undefined ? num(args.height) : undefined,
  scale: num(args.scale, 1),
  pages: workers,
  verbose: args.verbose,
}).catch((e) => fail(e.message));
const { meta } = film;

const audio = resolveAudio(meta, args.audio === false ? false : args.audio);
if (args.audio !== false && meta.audio && !audio) console.warn(`warning: film audio "${meta.audio}" not found — rendering silent`);

let duration = num(args.duration, meta.duration);
if (!duration && audio) duration = probeDuration(audio);
if (!duration) { await film.close(); fail('No duration: set window.film.duration, pass --duration, or give the film audio'); }

const fps = meta.fps;
const from = num(args.from, 0);
const to = Math.min(num(args.to, duration), duration);
const firstFrame = Math.round(from * fps);
const total = Math.round(to * fps) - firstFrame;
if (total <= 0) { await film.close(); fail(`Nothing to render (from ${from}s to ${to}s)`); }

const outW = Math.round(meta.width * meta.scale);
const outH = Math.round(meta.height * meta.scale);
if (outW % 2 || outH % 2) { await film.close(); fail(`yuv420p needs even dimensions, got ${outW}x${outH}`); }

const out = path.resolve(outArg);
fs.mkdirSync(path.dirname(out), { recursive: true });
const framesDir = typeof args.framesDir === 'string' ? path.resolve(args.framesDir) : null;
if (framesDir) fs.mkdirSync(framesDir, { recursive: true });

const crf = num(args.crf, 16);
const preset = typeof args.preset === 'string' ? args.preset : 'slow';
const ff = [
  '-y', '-hide_banner', '-loglevel', 'error',
  '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', 'pipe:0',
];
if (audio) ff.push('-ss', String(from), '-t', String(total / fps), '-i', audio);
ff.push(
  '-map', '0:v:0',
  // setparams tags the frames themselves: newer ffmpeg takes primaries/transfer from the frames, not only the flags below
  '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv',
  '-c:v', 'libx264', '-preset', preset, '-crf', String(crf), '-profile:v', 'high', '-pix_fmt', 'yuv420p',
  '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv',
  '-r', String(fps),
);
if (audio) ff.push('-map', '1:a:0', '-c:a', 'aac', '-b:a', '320k', '-ar', '48000');
ff.push('-t', String(total / fps), '-movflags', '+faststart', out);

console.log(`render ${path.relative(process.cwd(), meta.file)} → ${path.relative(process.cwd(), out)}`);
console.log(`  ${outW}x${outH} @ ${fps}fps · frames ${firstFrame}–${firstFrame + total - 1} (${(total / fps).toFixed(2)}s) · ${workers} worker(s) · audio: ${audio ? path.relative(process.cwd(), audio) : 'none'}`);

const enc = spawn('ffmpeg', ff, { stdio: ['pipe', 'inherit', 'pipe'] });
let encErr = '';
enc.stderr.on('data', (d) => { encErr += d; });
const encDone = new Promise((resolve) => enc.on('close', resolve));
enc.stdin.on('error', () => {});

const abort = async (e) => {
  console.error(`\nerror: ${e?.message || e}`);
  enc.kill();
  await film.close();
  process.exit(1);
};

// Workers render frames in any order; the writer feeds ffmpeg strictly in order.
const slots = new Map();
const slot = (i) => {
  if (!slots.has(i)) { let resolve; const promise = new Promise((r) => { resolve = r; }); slots.set(i, { promise, resolve }); }
  return slots.get(i);
};
const AHEAD = workers * 3;
let next = 0;
let written = 0;
let wakers = [];

async function worker(page) {
  for (;;) {
    while (next - written >= AHEAD) await new Promise((r) => wakers.push(r));
    if (next >= total) return;
    const i = next++;
    const buf = await film.capture(page, (firstFrame + i) / fps);
    slot(i).resolve(buf);
  }
}

const hashes = [];
let tFirst = 0;
async function writer() {
  for (let i = 0; i < total; i++) {
    const buf = await slot(i).promise;
    if (i === 0) tFirst = Date.now();
    slots.delete(i);
    if (args.hashes) hashes.push(crypto.createHash('sha256').update(buf).digest('hex'));
    if (framesDir) fs.writeFileSync(path.join(framesDir, `frame_${String(firstFrame + i).padStart(6, '0')}.png`), buf);
    if (!enc.stdin.write(buf)) await new Promise((r) => enc.stdin.once('drain', r));
    written++;
    wakers.splice(0).forEach((r) => r());
    if ((written % fps === 0 || written === total) && written > 1) {
      const rate = (written - 1) / Math.max(0.001, (Date.now() - tFirst) / 1000);
      const eta = (total - written) / rate;
      process.stdout.write(`\r  ${written}/${total} frames · ${rate.toFixed(1)} fps · eta ${eta.toFixed(0)}s   `);
    }
  }
  enc.stdin.end();
}

await Promise.all([writer(), ...film.pages.map(worker)]).catch(abort);
const code = await encDone;
process.stdout.write('\n');
if (code !== 0) await abort(`ffmpeg exited with ${code}\n${encErr}`);

const violations = await film.violations();
await film.close();

if (args.hashes) {
  const hp = path.resolve(args.hashes);
  fs.mkdirSync(path.dirname(hp), { recursive: true });
  fs.writeFileSync(hp, JSON.stringify({ film: meta.file, fps, width: outW, height: outH, firstFrame, frames: hashes }, null, 2));
}

const secs = ((Date.now() - t0) / 1000).toFixed(1);
console.log(`done in ${secs}s → ${out}`);
if (Object.keys(violations).length) {
  const list = Object.entries(violations).map(([k, n]) => `${k}×${n}`).join(', ');
  console.warn(`warning: render-contract violations: ${list}`);
  if (args.strict) process.exit(2);
}

function probeDuration(file) {
  try {
    return Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim()) || 0;
  } catch { return 0; }
}
