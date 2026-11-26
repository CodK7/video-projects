#!/usr/bin/env node
// tools/check-determinism.mjs <film.html|film-dir> [options]
//
// Proves the film is a pure function of time: renders every frame in order,
// then again in a seeded shuffled order on a fresh page, and compares frame hashes.
// A mismatch means state is carried between frames, or something is random/clock-driven.
//
// Options
//   --fps <n>        (default: FILM.fps or 30)
//   --frames <n>     check only n evenly spaced frames (default: all)
//   --against <file> also compare with a hashes file written by `render.mjs --hashes`
import fs from 'node:fs';
import { parseArgs, num, resolveFilm, launchBrowser, openFilm, shootFrame, frameTimes, sha1, serve } from './lib/studio.mjs';

const { positional, opts } = parseArgs(process.argv.slice(2), { boolean: ['help'] });
if (opts.help || !positional[0]) {
  console.log('usage: node tools/check-determinism.mjs <film.html|film-dir> [--fps 30] [--frames n] [--against hashes.txt]');
  process.exit(opts.help ? 0 : 1);
}

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const film = resolveFilm(positional[0]);
const browser = await launchBrowser();
const server = await serve(film.serveRoot);
try {
  const a = await openFilm(browser, film, { server });
  const fps = num(opts.fps, a.info.fps || 30);
  let idx = frameTimes({ duration: a.info.duration, fps }).map((t, i) => ({ i, t }));
  if (opts.frames) {
    const n = Math.min(idx.length, num(opts.frames));
    idx = Array.from({ length: n }, (_, k) => idx[Math.floor(k * idx.length / n)]);
  }
  const seq = new Map();
  for (const f of idx) seq.set(f.i, sha1((await shootFrame(a.page, f.t)).buf));
  await a.close();

  const b = await openFilm(browser, film, { server });
  const rnd = mulberry32(1234);
  const shuffled = [...idx];
  for (let k = shuffled.length - 1; k > 0; k--) {
    const j = Math.floor(rnd() * (k + 1));
    [shuffled[k], shuffled[j]] = [shuffled[j], shuffled[k]];
  }
  const shuf = new Map();
  for (const f of shuffled) shuf.set(f.i, sha1((await shootFrame(b.page, f.t)).buf));
  await b.close();

  const bad = idx.filter(f => seq.get(f.i) !== shuf.get(f.i));
  let againstBad = [];
  if (opts.against) {
    const ref = new Map(fs.readFileSync(opts.against, 'utf8').trim().split(/\r?\n/).map(l => {
      const [i, , h] = l.split(' '); return [Number(i), h];
    }));
    againstBad = idx.filter(f => ref.has(f.i) && ref.get(f.i) !== seq.get(f.i));
  }
  console.log(`[determinism] ${idx.length} frames: sequential vs shuffled -> ${bad.length ? bad.length + ' MISMATCHED' : 'identical'}`);
  if (bad.length) console.log('  mismatched frames: ' + bad.slice(0, 20).map(f => `${f.i}@${f.t.toFixed(3)}s`).join(', '));
  if (opts.against) {
    console.log(`[determinism] vs ${opts.against} -> ${againstBad.length ? againstBad.length + ' MISMATCHED' : 'identical'}`);
  }
  process.exitCode = bad.length || againstBad.length ? 2 : 0;
} catch (e) {
  console.error('[determinism] FAILED:', e.message || e);
  process.exitCode = 1;
} finally {
  await server.close();
  await browser.close();
}
