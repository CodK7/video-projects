// Shared driver for films that follow the render contract:
//   window.seek(t)  paints frame t (may return a Promise, e.g. while <video> elements seek)
//   window.film     { duration, fps?, width?, height?, audio?, grid?, ready? }
//                   grid = parsed beats.json; ready = Promise resolved once fonts/images/beats are loaded
// Films are opened over http (tools/lib/server.mjs) with ?render=1 so they skip their preview player.
import { chromium } from 'playwright';
import path from 'node:path';
import { startServer } from './server.mjs';
import { ROOT } from './proc.mjs';

// --disable-lcd-text: grayscale text anti-aliasing. LCD (ClearType) AA paints red/blue sub-pixel fringes
// that yuv420p chroma subsampling smears into coloured halos. --font-render-hinting=none: unhinted
// outlines, so glyph shapes stay true at any device scale.
export const CHROME_ARGS = [
  '--disable-lcd-text',
  '--font-render-hinting=none',
  '--force-color-profile=srgb',
  '--run-all-compositor-stages-before-draw',
  '--disable-checker-imaging',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
  '--hide-scrollbars',
  '--mute-audio',
];

// Injected before any film script in render mode. Counts contract violations after the film is
// armed (ready + first seek) and swaps Math.random for a seeded generator so a stray call cannot
// make two renders differ silently. CSS transitions are switched off.
const GUARD = `(() => {
  const v = { random: 0, raf: 0, timeout: 0, interval: 0, animations: 0 };
  let armed = false;
  window.__studioGuard = { v, arm() { armed = true; } };
  let s = 0x2545F491;
  Math.random = function () {
    if (armed) v.random++;
    s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const wrap = (name, key) => { const f = window[name]; window[name] = function (...a) { if (armed) v[key]++; return f.apply(this, a); }; };
  wrap('requestAnimationFrame', 'raf'); wrap('setTimeout', 'timeout'); wrap('setInterval', 'interval');
  const css = () => { const st = document.createElement('style'); st.textContent = '*,*::before,*::after{transition:none!important;will-change:auto!important}'; (document.head || document.documentElement).appendChild(st); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', css); else css();
})();`;

export async function launchBrowser() {
  return chromium.launch({ args: CHROME_ARGS });
}

export async function startFilmServer() {
  return startServer(ROOT);
}

export function resolveFilm(arg) {
  let file = path.resolve(arg);
  if (!path.extname(file)) file = path.join(file, 'index.html');
  return file;
}

async function waitReady(page) {
  await page.waitForLoadState('load');
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  // Films may boot after a top-level await (e.g. fetching beats.json), so poll for the contract.
  await page.waitForFunction(() => typeof window.seek === 'function', null, { timeout: 20000, polling: 50 })
    .catch(() => { throw new Error('film does not define window.seek(t) (did a script error stop it?)'); });
  const meta = await page.evaluate(async () => {
    const f = window.film || {};
    if (f.ready) await f.ready;
    await window.seek(0);
    await document.fonts.ready;
    await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
    const abs = (u) => (u ? new URL(u, location.href).href : null);
    return {
      duration: Number(f.duration) || null,
      fps: Number(f.fps) || null,
      width: Number(f.width) || null,
      height: Number(f.height) || null,
      audio: abs(f.audio),
      grid: f.grid || null,
      title: f.title || document.title || null,
    };
  });
  return meta;
}

// Load a film once at default size to read its metadata (duration, design size, audio, beat grid).
export async function probeFilm(browser, url) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  try {
    return await waitReady(page);
  } catch (e) {
    throw new Error(`${e.message}${errors.length ? `\npage errors:\n  ${errors.join('\n  ')}` : ''}`);
  } finally {
    await ctx.close();
  }
}

// Work out viewport + device scale: the page is laid out at its design size and scaled to the output.
export function frameGeometry(meta, opts) {
  const designW = meta.width || opts.width || 1920;
  const designH = meta.height || opts.height || 1080;
  const outW = opts.width || Math.round(designW * (opts.height ? opts.height / designH : 1));
  const outH = opts.height || Math.round(designH * (outW / designW));
  const scale = outW / designW;
  if (Math.abs(designH * scale - outH) > 1) {
    throw new Error(`output ${outW}x${outH} does not match the film's ${designW}x${designH} aspect ratio`);
  }
  if (outW % 2 || outH % 2) throw new Error(`output size must be even for yuv420p (got ${outW}x${outH})`);
  return { viewport: { width: designW, height: designH }, scale, outW, outH };
}

export async function openFilmContext(browser, geo) {
  const ctx = await browser.newContext({ viewport: geo.viewport, deviceScaleFactor: geo.scale });
  await ctx.addInitScript(GUARD);
  return ctx;
}

// Open a page, wait for ready, arm the guard. Returns a handle with seek/shoot helpers.
export async function openFilmPage(ctx, url) {
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await waitReady(page);
  await page.evaluate(() => window.__studioGuard.arm());
  const cdp = await ctx.newCDPSession(page);
  // A bare Page.captureScreenshot returns CSS pixels even when the context has deviceScaleFactor > 1 (checked
  // on Chromium 156): the 2x layout would be thrown away. A full-viewport clip with scale = DPR returns the real
  // device pixels (identical to Playwright's page.screenshot). DPR 1 keeps the original call.
  const vp = page.viewportSize();
  const dpr = await page.evaluate(() => window.devicePixelRatio);
  const shot = { format: 'png', optimizeForSpeed: true, ...(dpr !== 1 ? { clip: { x: 0, y: 0, width: vp.width, height: vp.height, scale: dpr } } : {}) };
  return {
    page,
    errors,
    async frame(t) {
      const running = await page.evaluate(async (t) => {
        await window.seek(t);
        const n = document.getAnimations().filter((a) => a.playState === 'running').length;
        if (n) window.__studioGuard.v.animations++;
        return n;
      }, t);
      const { data } = await cdp.send('Page.captureScreenshot', shot);
      return { png: Buffer.from(data, 'base64'), running };
    },
    // Elements Chrome gives their own GPU layer (translate3d, 3D transforms, backface-visibility...).
    // Their edge anti-aliasing depends on the frames drawn before, so they break bit-exact output
    // across render orders / --workers. Call right after frame(t).
    async layers() {
      let tree = null;
      const got = new Promise((r) => cdp.once('LayerTree.layerTreeDidChange', (e) => r(e.layers || [])));
      await cdp.send('LayerTree.enable');
      await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true, clip: { x: 0, y: 0, width: 1, height: 1, scale: 1 } });
      tree = await Promise.race([got, new Promise((r) => setTimeout(() => r([]), 3000))]);
      const reasons = new Set();
      for (const l of tree) {
        // A layer that fills the viewport at 0,0 untransformed (the DOM above a <canvas>, squashed into one "Overlap"
        // layer) has no edge inside the frame, so it composites the same in any order (ratio-v2: 2970 frames, 4 vs 3 workers).
        if (l.offsetX === 0 && l.offsetY === 0 && l.width === vp.width && l.height === vp.height && !l.transform) continue;
        try {
          const { compositingReasonIds: ids = [] } = await cdp.send('LayerTree.compositingReasons', { layerId: l.layerId });
          for (const id of ids) if (!BENIGN_LAYER_REASONS.has(id)) reasons.add(id);
        } catch { /* layer gone */ }
      }
      await cdp.send('LayerTree.disable');
      const elements = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((el) => {
        const cs = getComputedStyle(el);
        return cs.transform.startsWith('matrix3d') || /3d\(|translateZ|rotate[XY]\(/.test(el.style.transform) || cs.backfaceVisibility === 'hidden' || (cs.perspective && cs.perspective !== 'none') || cs.transformStyle === 'preserve-3d';
      }).slice(0, 12).map((el) => el.tagName.toLowerCase() + (el.id ? `#${el.id}` : '') + (typeof el.className === 'string' && el.className ? `.${el.className.split(/\s+/)[0]}` : '')));
      return { reasons: [...reasons], elements };
    },
    violations: () => page.evaluate(() => window.__studioGuard.v),
  };
}

// Layers that are always there or that do not move between frames.
const BENIGN_LAYER_REASONS = new Set(['Root', 'Viewport', 'OverflowScrolling', 'RootScroller', 'Canvas', 'Scrollbar', 'ScrollDependentPosition']);

export function summarizeLayers(list) {
  const reasons = [...new Set(list.flatMap((l) => l.reasons))];
  const elements = [...new Set(list.flatMap((l) => l.elements))];
  if (!reasons.length && !elements.length) return [];
  return [`GPU layers (${reasons.join(', ') || '3D CSS'})${elements.length ? ` on ${elements.join(', ')}` : ''}: their edge anti-aliasing depends on ` +
    'render order, so frames are not bit-exact across runs/--workers. Use 2D transforms: translate(x,y), not translate3d()/translateZ().'];
}

export function summarizeViolations(list) {
  const total = { random: 0, raf: 0, timeout: 0, interval: 0, animations: 0 };
  for (const v of list) for (const k in total) total[k] += v[k] || 0;
  const msgs = [];
  if (total.random) msgs.push(`Math.random() called ${total.random}x while rendering (use mulberry32)`);
  if (total.raf) msgs.push(`requestAnimationFrame called ${total.raf}x while rendering`);
  if (total.timeout) msgs.push(`setTimeout called ${total.timeout}x while rendering`);
  if (total.interval) msgs.push(`setInterval called ${total.interval}x while rendering`);
  if (total.animations) msgs.push(`${total.animations} frame(s) had running CSS/Web animations`);
  return msgs;
}

// First frame at or after time t (so a contact sheet shows the frame where a beat has landed).
export const frameAtOrAfter = (t, fps) => Math.ceil(t * fps - 1e-6);
