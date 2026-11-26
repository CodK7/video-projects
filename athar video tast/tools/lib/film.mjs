// Shared film loader for render.mjs and tools/contact-sheet.mjs.
// Opens a film in headless Chromium in render mode, enforces the render
// contract, and captures frame t via window.seek(t).
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { startServer, PROJECT_ROOT } from './server.mjs';

export const DEFAULTS = { fps: 30, width: 1920, height: 1080, scale: 1 };

// Runs before any film code. In render mode it counts contract violations:
// Math.random at any time; timers and rAF once frames start (window.__armed).
const CONTRACT_GUARD = `(() => {
  if (!new URLSearchParams(location.search).has('render')) return;
  const v = window.__contract = { 'Math.random': 0, setTimeout: 0, setInterval: 0, requestAnimationFrame: 0, 'css-animations': 0 };
  const wrap = (name, always) => {
    const orig = window[name];
    if (typeof orig !== 'function') return;
    window[name] = function (...a) { if (always || window.__armed) v[name]++; return orig.apply(this, a); };
  };
  const rnd = Math.random;
  Math.random = function () { v['Math.random']++; return rnd(); };
  wrap('setTimeout'); wrap('setInterval'); wrap('requestAnimationFrame');
})();`;

export async function launch() {
  return chromium.launch({
    args: ['--force-color-profile=srgb', '--font-render-hinting=none', '--disable-lcd-text', '--hide-scrollbars', '--mute-audio'],
  });
}

// Opens the film `pages` times, each in its own browser process (tabs of one
// browser share a compositor and barely parallelize). CLI options override
// what the film declares in window.film, which overrides DEFAULTS.
export async function openFilm(filmPath, opts = {}) {
  const abs = path.resolve(filmPath);
  if (!fs.existsSync(abs)) throw new Error(`Film not found: ${filmPath}`);
  const file = fs.statSync(abs).isDirectory() ? path.join(abs, 'index.html') : abs;
  if (!fs.existsSync(file)) throw new Error(`Film not found: ${file}`);

  const server = await startServer({ root: opts.root || PROJECT_ROOT });
  const scale = opts.scale ?? DEFAULTS.scale;
  const count = Math.max(1, opts.pages || 1);
  const browsers = await Promise.all(Array.from({ length: count }, () => launch()));

  const errors = [];
  const url = server.urlFor(file) + '?render=1';
  const cdp = new Map();
  const pages = await Promise.all(browsers.map(async (browser) => {
    const context = await browser.newContext({
      viewport: { width: opts.width ?? DEFAULTS.width, height: opts.height ?? DEFAULTS.height },
      deviceScaleFactor: scale,
      colorScheme: 'light',
      reducedMotion: 'no-preference',
    });
    await context.addInitScript(CONTRACT_GUARD);
    const page = await context.newPage();
    cdp.set(page, await context.newCDPSession(page));
    page.on('pageerror', (e) => errors.push(e));
    page.on('console', (m) => {
      if (m.type() === 'error' || opts.verbose) console.error(`[film:${m.type()}] ${m.text()}`);
    });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.seek === 'function', null, { timeout: 30000 })
      .catch(() => { throw new Error('Film never defined window.seek(t) — see the render contract in CLAUDE.md'); });
    await page.evaluate(async () => { await window.ready; await document.fonts.ready; });
    return page;
  })).catch(async (e) => {
    await Promise.all(browsers.map((b) => b.close().catch(() => {})));
    await server.close();
    throw e;
  });

  const meta = await pages[0].evaluate(() => {
    const f = window.film || {};
    return { title: f.title, width: f.width, height: f.height, fps: f.fps, duration: f.duration, audio: f.audio, beats: f.beats || null };
  });
  meta.width = opts.width ?? meta.width ?? DEFAULTS.width;
  meta.height = opts.height ?? meta.height ?? DEFAULTS.height;
  meta.fps = opts.fps ?? meta.fps ?? DEFAULTS.fps;
  meta.scale = scale;
  meta.file = file;
  meta.dir = path.dirname(file);
  for (const page of pages) {
    await page.setViewportSize({ width: meta.width, height: meta.height });
    await page.evaluate((fps) => { window.__fps = fps; window.__armed = true; }, meta.fps);
  }
  if (errors.length) throw errors[0];

  async function capture(page, t) {
    await page.evaluate(async (t) => {
      const r = window.seek(t);
      if (r && typeof r.then === 'function') await r;
      if (document.fonts.status !== 'loaded') await document.fonts.ready;
      const pending = [...document.images].filter((i) => !i.complete);
      if (pending.length) await Promise.all(pending.map((i) => i.decode().catch(() => {})));
      if (window.__contract && document.getAnimations().length) window.__contract['css-animations']++;
    }, t);
    if (errors.length) throw errors[0];
    // Lossless PNG; optimizeForSpeed only trades compression ratio for ~2x speed.
    const { data } = await cdp.get(page).send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
    return Buffer.from(data, 'base64');
  }

  async function violations() {
    const total = {};
    for (const p of pages) {
      const v = await p.evaluate(() => window.__contract || {});
      for (const [k, n] of Object.entries(v)) total[k] = (total[k] || 0) + n;
    }
    return Object.fromEntries(Object.entries(total).filter(([, n]) => n > 0));
  }

  async function close() {
    await Promise.all(browsers.map((b) => b.close().catch(() => {})));
    await server.close();
  }

  return { meta, pages, capture, violations, close, server };
}

// Resolves the film's audio (window.film.audio, relative to the film file).
export function resolveAudio(meta, override) {
  if (override === false) return null;
  const rel = typeof override === 'string' ? override : meta.audio;
  if (!rel) return null;
  const p = typeof override === 'string' ? path.resolve(rel) : path.resolve(meta.dir, rel);
  return fs.existsSync(p) ? p : null;
}
