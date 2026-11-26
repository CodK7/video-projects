// Shared helpers for the studio tools: arg parsing, static server, film loading,
// render-contract guard, frame capture and the ffmpeg encoder.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FFMPEG = process.env.FFMPEG || 'ffmpeg';
export const FFPROBE = process.env.FFPROBE || 'ffprobe';

// ---------------------------------------------------------------- args
// parseArgs(argv, { boolean: ['strict'], alias: { o: 'out' } })
export function parseArgs(argv, spec = {}) {
  const bools = new Set(spec.boolean || []);
  const alias = spec.alias || {};
  const positional = [];
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--') || (a.startsWith('-') && a.length === 2 && isNaN(Number(a)))) {
      let key = a.replace(/^--?/, '');
      let val;
      const eq = key.indexOf('=');
      if (eq >= 0) { val = key.slice(eq + 1); key = key.slice(0, eq); }
      key = alias[key] || key;
      if (val === undefined) {
        if (bools.has(key)) val = true;
        else val = argv[++i];
      }
      opts[key] = val;
    } else positional.push(a);
  }
  return { positional, opts };
}

export function num(v, def) {
  if (v === undefined || v === null || v === '') return def;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`Expected a number, got "${v}"`);
  return n;
}

export function sha1(buf) {
  return crypto.createHash('sha1').update(buf).digest('hex');
}

export function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
  return p;
}

// ---------------------------------------------------------------- static server
export const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.txt': 'text/plain; charset=utf-8',
};

// Serves `root` on 127.0.0.1 with Range support (needed for <video>/<audio> seeking).
export function serve(root, port = 0) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const u = new URL(req.url, 'http://x');
        let p = path.normalize(path.join(root, decodeURIComponent(u.pathname)));
        if (!p.startsWith(path.normalize(root))) { res.writeHead(403); return res.end(); }
        if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
        if (!fs.existsSync(p)) { res.writeHead(404); return res.end('not found'); }
        const stat = fs.statSync(p);
        const type = MIME[path.extname(p).toLowerCase()] || 'application/octet-stream';
        const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
        const range = req.headers.range && /bytes=(\d*)-(\d*)/.exec(req.headers.range);
        if (range) {
          const start = range[1] ? parseInt(range[1], 10) : 0;
          const end = range[2] ? Math.min(parseInt(range[2], 10), stat.size - 1) : stat.size - 1;
          res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1 });
          if (req.method === 'HEAD') return res.end();
          fs.createReadStream(p, { start, end }).pipe(res);
        } else {
          res.writeHead(200, { ...headers, 'Content-Length': stat.size });
          if (req.method === 'HEAD') return res.end();
          fs.createReadStream(p).pipe(res);
        }
      } catch (e) { res.writeHead(500); res.end(String(e)); }
    });
    server.on('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const { port: p } = server.address();
      resolve({ base: `http://127.0.0.1:${p}`, port: p, close: () => new Promise(r => server.close(r)) });
    });
  });
}

// ---------------------------------------------------------------- film resolution
// Accepts a film folder or an .html file. Returns disk paths + the URL path to serve.
export function resolveFilm(arg) {
  if (!arg) throw new Error('Missing film path (a film folder or its index.html)');
  let file = path.resolve(arg);
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) throw new Error(`Film not found: ${file}`);
  const inside = !path.relative(ROOT, file).startsWith('..');
  const serveRoot = inside ? ROOT : path.dirname(file);
  const rel = path.relative(serveRoot, file).split(path.sep).map(encodeURIComponent).join('/');
  return { file, dir: path.dirname(file), serveRoot, urlPath: '/' + rel };
}

// ---------------------------------------------------------------- browser
export function launchBrowser() {
  return chromium.launch({
    args: [
      '--force-color-profile=srgb',
      '--hide-scrollbars',
      '--disable-lcd-text',
      '--mute-audio',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
}

// Injected before any film script. Marks render mode and counts contract violations.
const GUARD = `(() => {
  window.__RENDER__ = true;
  const v = window.__CONTRACT__ = { armed: false, random: 0, raf: 0, timeout: 0, interval: 0, clock: 0 };
  const R = Math.random; Math.random = function () { v.random++; return R(); };
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => { if (v.armed) v.raf++; return raf(cb); };
  const st = window.setTimeout.bind(window);
  window.setTimeout = (...a) => { if (v.armed) v.timeout++; return st(...a); };
  const si = window.setInterval.bind(window);
  window.setInterval = (...a) => { if (v.armed) v.interval++; return si(...a); };
  const pn = performance.now.bind(performance);
  performance.now = () => { if (v.armed) v.clock++; return pn(); };
  const dn = Date.now; Date.now = () => { if (v.armed) v.clock++; return dn(); };
})();`;

// Opens a film page in render mode and waits until it is ready to seek.
// Returns { page, context, info, base, server } — info = window.FILM (+ defaults).
export async function openFilm(browser, film, { width, height, scale = 1, server } = {}) {
  const ownServer = !server;
  server = server || await serve(film.serveRoot);
  const context = await browser.newContext({
    viewport: { width: width || 1920, height: height || 1080 },
    deviceScaleFactor: scale,
  });
  await context.addInitScript(GUARD);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const load = async () => {
    await page.goto(server.base + film.urlPath + '?render=1', { waitUntil: 'load' });
    try {
      await page.waitForFunction(() => typeof window.seek === 'function', null, { timeout: 15000 });
    } catch {
      throw new Error(`Film never defined window.seek(t). Page errors:\n${errors.join('\n') || '(none)'}`);
    }
    await page.evaluate(async () => {
      if (window.filmReady) await window.filmReady;
      await document.fonts.ready;
    });
    return page.evaluate(() => {
      const F = window.FILM || {};
      return {
        duration: F.duration, fps: F.fps, width: F.width, height: F.height,
        audio: F.audio || null, beats: Array.isArray(F.beats) ? F.beats : null,
      };
    });
  };
  let info = await load();
  // Size the viewport to the film's own size unless the caller forced one,
  // then reload so the film's setup sees the final size.
  const w = width || info.width || 1920;
  const h = height || info.height || 1080;
  if (w !== (width || 1920) || h !== (height || 1080)) {
    await page.setViewportSize({ width: w, height: h });
    info = await load();
  }
  if (errors.length) console.error('[film] page errors:\n  ' + errors.join('\n  '));
  await page.evaluate(() => { window.__CONTRACT__.armed = true; });
  return {
    page, context, info: { ...info, width: w, height: h }, errors, server,
    close: async () => { await context.close(); if (ownServer) await server.close(); },
  };
}

// Seeks the page to time t and returns { buf, animations }.
export async function shootFrame(page, t, { format = 'png', quality = 92 } = {}) {
  const animations = await page.evaluate(async (time) => {
    await window.seek(time);
    return document.getAnimations().length;
  }, t);
  const opts = { type: format, caret: 'hide' };
  if (format === 'jpeg') opts.quality = quality;
  const buf = await page.screenshot(opts);
  return { buf, animations };
}

export async function contractReport(page) {
  return page.evaluate(() => window.__CONTRACT__);
}

export function describeViolations(v, maxAnimations) {
  const out = [];
  if (v.random) out.push(`Math.random called ${v.random}x (use mulberry32)`);
  if (v.raf) out.push(`requestAnimationFrame called ${v.raf}x during render`);
  if (v.timeout) out.push(`setTimeout called ${v.timeout}x during render`);
  if (v.interval) out.push(`setInterval called ${v.interval}x during render`);
  if (v.clock) out.push(`performance.now/Date.now read ${v.clock}x during render (time must come from seek(t))`);
  if (maxAnimations) out.push(`${maxAnimations} running CSS animations/transitions (Web Animations) seen after seek`);
  return out;
}

// Frame times for a film.
export function frameTimes({ duration, fps, start = 0 }) {
  const total = Math.max(1, Math.round(duration * fps));
  return Array.from({ length: total }, (_, i) => +(start + i / fps).toFixed(6));
}

// ---------------------------------------------------------------- ffmpeg
export function startEncoder({ out, fps, duration, audio, audioStart = 0, crf = 16, preset = 'slow', format = 'png' }) {
  const args = ['-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'image2pipe', '-framerate', String(fps), '-c:v', format === 'jpeg' ? 'mjpeg' : 'png', '-i', '-'];
  if (audio) args.push('-ss', String(audioStart), '-t', String(duration), '-i', audio);
  args.push('-map', '0:v');
  if (audio) args.push('-map', '1:a', '-c:a', 'aac', '-b:a', '320k', '-af', 'apad');
  args.push(
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv',
    '-c:v', 'libx264', '-preset', preset, '-crf', String(crf), '-pix_fmt', 'yuv420p',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-r', String(fps), '-t', String(duration),
    '-map_metadata', '-1', '-movflags', '+faststart', out,
  );
  const proc = spawn(FFMPEG, args, { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((resolve, reject) => {
    proc.on('error', reject);
    proc.on('close', code => code === 0 ? resolve() : reject(new Error(`ffmpeg exited with ${code}`)));
  });
  let stdinErr = null;
  proc.stdin.on('error', e => { stdinErr = e; });
  const closedEarly = done.then(() => { throw new Error('ffmpeg closed its input early'); });
  closedEarly.catch(() => {});
  return {
    write(buf) {
      if (stdinErr) return Promise.reject(stdinErr);
      if (proc.stdin.write(buf)) return Promise.resolve();
      return Promise.race([new Promise(r => proc.stdin.once('drain', r)), closedEarly]);
    },
    async end() { proc.stdin.end(); await done; },
    kill() { try { proc.kill('SIGKILL'); } catch {} },
  };
}

export function ffprobeJSON(file) {
  const r = spawnSync(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file], { encoding: 'utf8' });
  if (r.status !== 0) return null;
  try { return JSON.parse(r.stdout); } catch { return null; }
}

// ---------------------------------------------------------------- worker pool
// Renders frames 0..total-1 across several pages, hands them to onFrame() in order.
export async function renderPool({ pages, total, render, onFrame }) {
  let next = 0, written = 0, failed = null;
  const done = new Map();
  const ahead = pages.length * 3;
  let wakeWriter = null;
  const waiters = [];
  const poke = () => { if (wakeWriter) { const w = wakeWriter; wakeWriter = null; w(); } };

  async function worker(page) {
    while (!failed) {
      while (next - written >= ahead && !failed) await new Promise(r => waiters.push(r));
      if (next >= total || failed) return;
      const i = next++;
      try { done.set(i, await render(page, i)); }
      catch (e) { failed = e; poke(); while (waiters.length) waiters.shift()(); throw e; }
      poke();
    }
  }
  async function writer() {
    while (written < total) {
      if (failed) throw failed;
      if (!done.has(written)) { await new Promise(r => { wakeWriter = r; }); continue; }
      const item = done.get(written); done.delete(written);
      await onFrame(written, item);
      written++;
      while (waiters.length) waiters.shift()();
    }
  }
  await Promise.all([writer(), ...pages.map(worker)]);
}

export function progress(label, i, total, startMs) {
  const s = (Date.now() - startMs) / 1000;
  const rate = i / Math.max(s, 0.001);
  process.stderr.write(`\r${label} ${i}/${total}  ${rate.toFixed(1)} fps  ${s.toFixed(1)}s   `);
  if (i === total) process.stderr.write('\n');
}
