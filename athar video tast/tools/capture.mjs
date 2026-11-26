#!/usr/bin/env node
// node tools/capture.mjs <url> <name> [options]
//
// Collects a brand's real assets into assets/<name>/ with a manifest.json
// (source URL, type, dimensions for every file).
//
// Websites (Playwright):
//   - scrolls to the bottom so lazy images load, then collects every <img>/srcset,
//     CSS background (incl. ::before/::after and url()s in stylesheets), <video> +
//     poster, og:image / twitter:image, icons and the web-app manifest icons
//   - strips resize parameters (_800x, -300x200, ?w=, Cloudinary/Next/Wix
//     transforms…) and downloads the full-size original, falling back to the URL
//     as found
//   - logo: SVG first, then the app icon, then the largest PNG → logo.<ext>
//   - colors (computed + CSS variables) and fonts (families in use + font files)
//   - 2x screenshots: viewport, full page, each key section, mobile viewport
// Instagram / Facebook / TikTok / YouTube URLs: yt-dlp for videos and reels,
// gallery-dl for photo posts and profile pictures.
//
// Options:
//   --out <dir>                    default assets/<name>
//   --limit 400                    max files to download (social: max posts, default 20)
//   --no-screenshots               skip screenshots
//   --no-mobile                    skip the mobile viewport pass
//   --keep-overlays                don't hide cookie/consent banners in screenshots
//   --cookies-from-browser chrome  social only: let yt-dlp/gallery-dl use your browser login
//   --dry-run                      social only: print the commands without running them
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { chromium, devices } from 'playwright';
import { parseArgs, num, fail } from './lib/args.mjs';
import { PROJECT_ROOT } from './lib/server.mjs';
import { fullSizeCandidates, largestFromSrcset, absolute, cssUrls, SOCIAL_HOSTS } from './lib/urls.mjs';
import { sniff, dimensions, probe } from './lib/media.mjs';

const args = parseArgs(process.argv.slice(2), { booleans: ['screenshots', 'mobile', 'keep-overlays', 'dry-run'] });
const [pageUrl, name] = args._;
if (!pageUrl || !name) fail('usage: node tools/capture.mjs <url> <name> [--out dir] [--limit 400] [--no-screenshots] [--no-mobile]');
if (!/^[\w.-]+$/.test(name)) fail('name may only contain letters, digits, - _ .');
let target;
try { target = new URL(pageUrl); } catch { fail(`not a URL: ${pageUrl}`); }
const outDir = path.resolve(typeof args.out === 'string' ? args.out : path.join(PROJECT_ROOT, 'assets', name));
fs.mkdirSync(outDir, { recursive: true });
const rel = (p) => path.relative(outDir, p).split(path.sep).join('/');
const warnings = [];
const warn = (m) => { warnings.push(m); console.warn(`warning: ${m}`); };

if (SOCIAL_HOSTS.test(target.hostname)) await captureSocial();
else await captureSite();

// ============================================================ social
async function captureSocial() {
  const py = process.platform === 'win32' ? 'py' : 'python3';
  const host = target.hostname;
  const limit = Math.round(num(args.limit, 20));
  const cookies = typeof args.cookiesFromBrowser === 'string' ? ['--cookies-from-browser', args.cookiesFromBrowser] : [];
  const youtube = /youtube\.com|youtu\.be/i.test(host);
  const tiktok = /tiktok\.com/i.test(host);
  const videoUrl = youtube || /\/(reels?|tv|videos?|watch|shorts)(\/|$|\?)|fb\.watch/i.test(target.href) || (tiktok && /\/video\//.test(target.pathname));
  const run = (argv) => {
    console.log(`$ ${py} ${argv.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}`);
    if (args.dryRun) return 0;
    return spawnSync(py, argv, { stdio: 'inherit' }).status;
  };
  const used = [];
  let videoStatus = null;
  if (videoUrl || tiktok) {
    used.push('yt-dlp');
    videoStatus = run(['-m', 'yt_dlp', '--no-progress', '--write-info-json', '--write-thumbnail', '--convert-thumbnails', 'jpg',
      '--playlist-end', String(limit), '-f', 'bv*+ba/b', '--merge-output-format', 'mp4',
      '-o', path.join(outDir, 'videos', '%(uploader_id,uploader,channel)s_%(id)s.%(ext)s'), ...cookies, target.href]);
  }
  if (!videoUrl || (tiktok && videoStatus !== 0)) {
    used.push('gallery-dl');
    const include = /instagram\.com/i.test(host) ? ['-o', 'include=avatar,posts'] : [];
    const st = run(['-m', 'gallery_dl', '--write-metadata', '-D', path.join(outDir, 'images'), '--range', `1-${limit}`, ...include, ...cookies, target.href]);
    if (st !== 0) warn('gallery-dl failed. Instagram/Facebook usually need a login: re-run with --cookies-from-browser chrome');
  }
  if (videoStatus && videoStatus !== 0 && !tiktok) warn('yt-dlp failed. Private or login-walled posts need --cookies-from-browser chrome');
  if (args.dryRun) return;

  const assets = [];
  const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : []);
  for (const file of walk(outDir)) {
    if (/\.(json|part|ytdl|txt)$/i.test(file) || path.basename(file) === 'manifest.json') continue;
    const buf = fs.readFileSync(file);
    const kind = sniff(buf, '', file);
    if (kind.kind !== 'image' && kind.kind !== 'video') continue;
    let source = target.href;
    for (const side of [file.replace(/\.[^.]+$/, '.info.json'), file + '.json']) {
      try { const j = JSON.parse(fs.readFileSync(side, 'utf8')); source = j.webpage_url || j.post_url || j.url || source; break; } catch { /* no sidecar */ }
    }
    const isThumb = kind.kind === 'image' && fs.existsSync(file.replace(/\.[^.]+$/, '.info.json'));
    const type = kind.kind === 'video' ? 'video' : /avatar|profile/i.test(file) ? 'profile-picture' : isThumb ? 'thumbnail' : 'image';
    assets.push({ file: rel(file), type, source, format: kind.ext, bytes: buf.length, ...dimensions(buf, kind.ext, file) });
  }
  const avatar = assets.find((a) => a.type === 'profile-picture');
  const manifest = {
    name, source: target.href, capturedAt: new Date().toISOString(), kind: 'social', tools: used,
    logo: avatar ? { file: avatar.file, type: 'profile-picture', reason: 'profile picture (gallery-dl)' } : null,
    counts: countBy(assets), assets, warnings,
  };
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`\n${assets.length} files → ${path.relative(process.cwd(), outDir)}  (${Object.entries(manifest.counts).map(([k, n]) => `${n} ${k}`).join(', ') || 'nothing downloaded'})`);
}

// ============================================================ website
async function captureSite() {
  const limit = Math.round(num(args.limit, 400));
  const browser = await chromium.launch({ args: ['--force-color-profile=srgb', '--hide-scrollbars'] });
  const ua = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${browser.version()} Safari/537.36`;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, userAgent: ua, locale: 'en-US' });
  const page = await context.newPage();

  // network: every image/media/font the page asked for, plus stylesheet text
  const net = new Map();
  const cssTexts = [];
  page.on('response', async (r) => {
    const type = r.request().resourceType();
    const u = r.url();
    if (!/^https?:/.test(u) || r.status() >= 300) return;
    if (type === 'stylesheet') { try { cssTexts.push({ url: u, text: await r.text() }); } catch { /* gone */ } return; }
    if (type === 'image' || type === 'media' || type === 'font') net.set(u, { type, contentType: r.headers()['content-type'] || '' });
  });

  console.log(`capture ${target.href} → ${path.relative(process.cwd(), outDir)}`);
  try {
    await page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: num(args.timeout, 45000) });
  } catch (e) {
    await browser.close();
    fail(`could not open ${target.href}: ${e.message.split('\n')[0]}`);
  }
  await page.waitForLoadState('load', { timeout: 15000 }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  const title = await page.title();
  if (/just a moment|attention required|access denied|verify you are human|captcha/i.test(title)) {
    warn(`the site answered with a bot check ("${title}") — assets will be incomplete. Open it yourself, or save the page and capture it from disk.`);
  }
  if (!args.keepOverlays) await hideOverlays(page);

  await autoScroll(page);
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});

  const dom = await page.evaluate(extractDom).catch((e) => { warn(`DOM extraction failed: ${e.message}`); return null; });
  if (!dom) { await browser.close(); fail('nothing extracted'); }

  // CSS variables + @font-face from every stylesheet (cross-origin ones too, via network text)
  const inlineCss = await page.evaluate(() => [...document.querySelectorAll('style')].map((s) => s.textContent));
  const allCss = [...cssTexts, ...inlineCss.map((text) => ({ url: page.url(), text }))];
  const varNames = new Set(dom.cssVarNames);
  for (const { text } of allCss) {
    for (const block of text.matchAll(/(?:^|[}\s,])(?::root|html|body)[^{]*\{([^}]*)\}/g)) {
      for (const m of block[1].matchAll(/(--[\w-]+)\s*:/g)) varNames.add(m[1]);
    }
  }
  const cssVars = await page.evaluate(resolveVars, [...varNames].slice(0, 600));
  const fontFaces = [];
  for (const { url, text } of allCss) {
    for (const m of text.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
      const body = m[1];
      const fam = /font-family\s*:\s*([^;]+)/i.exec(body)?.[1].trim().replace(/^['"]|['"]$/g, '');
      const srcs = cssUrls(/src\s*:\s*([^;]+)/i.exec(body)?.[1] || '').map((u) => absolute(u, url)).filter(Boolean);
      fontFaces.push({ family: fam, weight: /font-weight\s*:\s*([^;]+)/i.exec(body)?.[1].trim() || '400', style: /font-style\s*:\s*([^;]+)/i.exec(body)?.[1].trim() || 'normal', srcs });
    }
  }

  // ---------------------------------------------------------- collect candidates
  const cands = [];
  const skipped = [];
  const seen = new Set();
  const push = (url, info) => {
    if (!url || seen.has(url) || /^blob:/.test(url)) return;
    seen.add(url);
    if (/facebook\.com\/tr|google-analytics|googletagmanager|doubleclick|\/pixel[/?.]|bat\.bing|analytics\./i.test(url)) {
      skipped.push({ url, reason: 'tracker' });
      return;
    }
    cands.push({ url, ...info });
  };
  const metaImg = (k, type) => (dom.metas[k] || []).forEach((u) => push(absolute(u, page.url()), { type, context: `meta ${k}` }));
  metaImg('og:image', 'og-image'); metaImg('og:image:secure_url', 'og-image'); metaImg('og:image:url', 'og-image');
  metaImg('twitter:image', 'twitter-image'); metaImg('twitter:image:src', 'twitter-image');
  metaImg('msapplication-tileimage', 'app-icon');
  for (const i of dom.icons) push(i.url, { type: /apple-touch/i.test(i.rel) ? 'app-icon' : 'icon', context: `link ${i.rel}`, sizes: i.sizes });
  let webManifest = null;
  if (dom.manifestUrl) {
    try {
      const r = await context.request.get(dom.manifestUrl, { timeout: 15000 });
      webManifest = await r.json();
      for (const ic of webManifest.icons || []) push(absolute(ic.src, dom.manifestUrl), { type: 'app-icon', context: 'web manifest', sizes: ic.sizes || '' });
    } catch { warn('web app manifest could not be read'); }
  }
  for (const img of dom.images.sort((a, b) => b.rendered[0] * b.rendered[1] - a.rendered[0] * a.rendered[1])) {
    const best = img.srcsets.map((s) => largestFromSrcset(s, page.url())).filter(Boolean);
    const url = best[0] || img.urls[0];
    push(url, { type: 'image', context: best.length ? 'img srcset' : 'img', alt: img.alt, logo: img.logo, header: img.header, rendered: img.rendered });
    for (const u of [...best.slice(1), ...img.urls.slice(1)]) if (u && !u.startsWith('data:')) seen.add(u); // same picture
  }
  for (const v of dom.videos) {
    for (const u of v.urls) push(u, { type: 'video', context: 'video' });
    if (v.poster) push(v.poster, { type: 'poster', context: 'video poster' });
    if (v.blob) warn(`a <video> plays from a blob: stream — try: py -m yt_dlp "${page.url()}"`);
  }
  for (const b of dom.backgrounds) push(b.url, { type: 'background', context: b.pseudo ? 'css ::before/::after' : b.lazy ? 'data-bg attribute' : 'css background', logo: b.logo, header: b.header });
  for (const { url, text } of cssTexts) {
    for (const u of cssUrls(text)) {
      const abs = absolute(u, url);
      if (abs && /\.(png|jpe?g|gif|webp|avif|svg)(\?|#|$)/i.test(abs)) push(abs, { type: 'background', context: 'stylesheet url()' });
    }
  }
  for (const [u, info] of net) {
    if (info.type === 'image') push(u, { type: 'image', context: 'network' });
    if (info.type === 'media') push(u, { type: 'video', context: 'network' });
  }
  const fontUrls = [...net].filter(([, i]) => i.type === 'font').map(([u]) => u);

  // ---------------------------------------------------------- download
  const assets = [];
  const byHash = new Map();
  const folders = { image: 'images', background: 'images', 'og-image': 'images', 'twitter-image': 'images', poster: 'images', icon: 'icons', 'app-icon': 'icons', video: 'videos', font: 'fonts', svg: 'svg' };
  const referer = page.url();

  async function fetchFirst(urls) {
    for (const u of urls) {
      if (u.startsWith('data:')) {
        const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(u);
        if (!m) return null;
        const buf = m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]));
        return { url: u, buf, contentType: m[1] || '' };
      }
      try {
        const r = await context.request.get(u, { headers: { referer }, timeout: 45000, failOnStatusCode: false });
        if (!r.ok()) continue;
        const buf = await r.body();
        if (!buf.length) continue;
        const contentType = r.headers()['content-type'] || '';
        if (sniff(buf, contentType, u).kind === 'html') continue;  // soft 404
        return { url: u, buf, contentType };
      } catch { /* try next */ }
    }
    return null;
  }

  async function store(c, got, typeOverride) {
    const kind = sniff(got.buf, got.contentType, got.url);
    if (!['image', 'video', 'font'].includes(kind.kind)) { skipped.push({ url: c.url, reason: `not media (${kind.ext})` }); return null; }
    if (got.url.startsWith('data:') && got.buf.length < 200) { skipped.push({ url: c.url.slice(0, 60), reason: 'tiny data: URI' }); return null; }
    const hash = crypto.createHash('sha1').update(got.buf).digest('hex');
    const type = typeOverride || c.type;
    if (byHash.has(hash)) {
      const a = byHash.get(hash);
      if (a.type !== type && !a.also.includes(type)) a.also.push(type);
      if (c.logo) a.logo = a.logo || c.logo;
      return a;
    }
    const folder = kind.kind === 'video' ? 'videos' : kind.ext === 'svg' && type !== 'icon' && type !== 'app-icon' ? 'svg' : folders[type] || 'images';
    let base = 'asset';
    if (!got.url.startsWith('data:')) {
      try { base = decodeURIComponent(new URL(got.url).pathname.split('/').filter(Boolean).pop() || 'asset'); } catch { /* keep */ }
    }
    base = base.replace(/\.[a-z0-9]{2,5}$/i, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'asset';
    const file = path.join(outDir, folder, `${base}-${hash.slice(0, 8)}.${kind.ext}`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, got.buf);
    const dims = dimensions(got.buf, kind.ext, file);
    if (kind.kind === 'image' && dims.width && dims.height && dims.width <= 2 && dims.height <= 2) {
      fs.rmSync(file);
      skipped.push({ url: c.url, reason: 'tracking pixel' });
      return null;
    }
    const a = {
      file: rel(file), type, also: [], source: got.url.startsWith('data:') ? 'data: URI' : got.url,
      ...(got.url !== c.url ? { foundAs: c.url } : {}),
      context: c.context, format: kind.ext, bytes: got.buf.length, ...dims,
      ...(c.alt ? { alt: c.alt } : {}), ...(c.logo ? { logo: c.logo } : {}), ...(c.header ? { header: true } : {}),
      ...(c.sizes ? { sizes: c.sizes } : {}), ...(c.rendered ? { rendered: c.rendered } : {}),
    };
    byHash.set(hash, a);
    assets.push(a);
    return a;
  }

  const queue = cands.slice(0, limit);
  if (cands.length > limit) warn(`${cands.length - limit} more candidates skipped (raise --limit)`);
  let done = 0;
  await pool(queue, 8, async (c) => {
    let urls = c.url.startsWith('data:') ? [c.url] : fullSizeCandidates(c.url);
    if (/\.(m3u8|mpd)(\?|$)/i.test(c.url)) {
      warn(`streaming video ${c.url} — fetch it with: py -m yt_dlp "${c.url}"`);
      return;
    }
    const got = await fetchFirst(urls);
    if (!got) skipped.push({ url: c.url, reason: 'download failed' });
    else await store(c, got);
    if (++done % 25 === 0) process.stdout.write(`\r  ${done}/${queue.length} downloaded…`);
  });
  process.stdout.write(`\r  ${queue.length} candidates processed            \n`);

  // fonts actually loaded by the page, labelled from @font-face
  for (const u of fontUrls.slice(0, 60)) {
    const face = fontFaces.find((f) => f.srcs.includes(u));
    const got = await fetchFirst([u]);
    if (!got) { skipped.push({ url: u, reason: 'font download failed' }); continue; }
    const a = await store({ url: u, type: 'font', context: 'network font' }, got, 'font');
    if (a && face) Object.assign(a, { family: face.family, weight: face.weight, style: face.style });
  }

  // inline SVGs (logos, illustrations)
  for (const [k, s] of dom.svgs.entries()) {
    const buf = Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n${s.markup}`);
    const hash = crypto.createHash('sha1').update(buf).digest('hex');
    if (byHash.has(hash)) continue;
    const base = (s.label || (s.logo ? 'logo' : 'inline')).toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 32) || 'inline';
    const file = path.join(outDir, 'svg', `${base}-${k}-${hash.slice(0, 8)}.svg`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, buf);
    const a = { file: rel(file), type: 'svg-inline', also: [], source: page.url(), context: 'inline <svg>', format: 'svg', bytes: buf.length, ...dimensions(buf, 'svg'), rendered: [Math.round(s.w), Math.round(s.h)], ...(s.logo ? { logo: s.logo } : {}), ...(s.header ? { header: true } : {}) };
    byHash.set(hash, a);
    assets.push(a);
  }

  // ---------------------------------------------------------- logo
  const iconSize = (a) => Math.max(a.width || 0, ...String(a.sizes || '').split(/\s+/).map((s) => Number(s.split('x')[0]) || 0));
  const scored = [];
  for (const a of assets) {
    const isIcon = a.type === 'icon' || a.type === 'app-icon' || a.also.includes('app-icon');
    const logoish = !!a.logo || /logo/i.test(a.source + ' ' + (a.alt || '') + ' ' + a.file);
    if (a.format === 'svg' && logoish) scored.push({ a, score: 1000 + (a.header ? 50 : 0) + (a.logo === 'home' ? 20 : 0), reason: 'SVG logo' });
    else if (a.format === 'svg' && isIcon) scored.push({ a, score: 800, reason: 'SVG icon' });
    else if (isIcon && a.format !== 'svg') scored.push({ a, score: 500 + iconSize(a) / 10 + (a.type === 'app-icon' ? 40 : 0), reason: 'app icon' });
    else if (logoish && a.format === 'png') scored.push({ a, score: 200 + ((a.width || 0) * (a.height || 0)) / 1e5, reason: 'largest PNG logo' });
    else if (logoish && a.format !== 'svg') scored.push({ a, score: 100 + ((a.width || 0) * (a.height || 0)) / 1e5, reason: `raster logo (${a.format})` });
  }
  scored.sort((x, y) => y.score - x.score);
  let logo = null;
  if (scored.length) {
    const { a, reason } = scored[0];
    const dest = path.join(outDir, `logo.${a.format}`);
    fs.copyFileSync(path.join(outDir, a.file), dest);
    logo = { file: rel(dest), from: a.file, type: a.format, reason, width: a.width, height: a.height, source: a.source };
  } else warn('no logo candidate found — check svg/ and images/ by hand');
  const appIcon = assets.filter((a) => (a.type === 'app-icon' || a.type === 'icon') && a.format !== 'svg').sort((x, y) => iconSize(y) - iconSize(x))[0];
  let icon = null;
  if (appIcon) {
    const dest = path.join(outDir, `icon.${appIcon.format}`);
    fs.copyFileSync(path.join(outDir, appIcon.file), dest);
    icon = { file: rel(dest), from: appIcon.file, width: appIcon.width, height: appIcon.height };
  }

  // ---------------------------------------------------------- screenshots (2x)
  const shots = [];
  if (args.screenshots !== false) {
    const dir = path.join(outDir, 'screenshots');
    fs.mkdirSync(dir, { recursive: true });
    const snap = async (label, fn) => {
      try { const f = await fn(); shots.push({ file: rel(f), type: 'screenshot', label, source: referer, scale: 2, ...dimensions(fs.readFileSync(f), f.endsWith('.png') ? 'png' : 'jpg') }); }
      catch (e) { warn(`screenshot ${label} failed: ${e.message.split('\n')[0]}`); }
    };
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(800);
    await snap('desktop viewport (hero)', async () => { const f = path.join(dir, 'desktop-viewport.png'); await page.screenshot({ path: f, animations: 'disabled' }); return f; });
    await snap('desktop full page', async () => {
      const f = path.join(dir, 'desktop-full.jpg');
      const h = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.screenshot({ path: f, fullPage: true, type: 'jpeg', quality: 90, animations: 'disabled', ...(h > 9000 ? { clip: { x: 0, y: 0, width: 1440, height: 9000 } } : {}) });
      if (h > 9000) warn(`full-page screenshot cut at 9000px of ${h}px — sections below are still captured`);
      return f;
    });
    const sections = await page.evaluate(tagSections);
    for (const s of sections) {
      const slug = (s.label || s.id || s.tag).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || s.tag;
      await snap(`section ${s.i + 1}: ${s.label || s.tag}`, async () => {
        const f = path.join(dir, `section-${String(s.i + 1).padStart(2, '0')}-${slug}.png`);
        const loc = page.locator(`[data-capture-section="${s.i}"]`);
        await loc.scrollIntoViewIfNeeded({ timeout: 5000 });
        await page.waitForTimeout(600); // let scroll-triggered reveals finish
        await loc.screenshot({ path: f, animations: 'disabled', timeout: 20000 });
        return f;
      });
    }
    if (args.mobile !== false) {
      const mctx = await browser.newContext({ ...devices['Pixel 7'], deviceScaleFactor: 2 });
      const mp = await mctx.newPage();
      try {
        await mp.goto(target.href, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await mp.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
        if (!args.keepOverlays) await hideOverlays(mp);
        await autoScroll(mp);
        await mp.evaluate(() => window.scrollTo(0, 0));
        await mp.waitForTimeout(800);
        await snap('mobile viewport', async () => { const f = path.join(dir, 'mobile-viewport.png'); await mp.screenshot({ path: f, animations: 'disabled' }); return f; });
        await snap('mobile full page', async () => {
          const f = path.join(dir, 'mobile-full.jpg');
          const h = await mp.evaluate(() => document.documentElement.scrollHeight);
          await mp.screenshot({ path: f, fullPage: true, type: 'jpeg', quality: 90, animations: 'disabled', ...(h > 9000 ? { clip: { x: 0, y: 0, width: 412, height: 9000 } } : {}) });
          return f;
        });
      } catch (e) { warn(`mobile pass failed: ${e.message.split('\n')[0]}`); }
      await mctx.close();
    }
  }
  await browser.close();

  // ---------------------------------------------------------- brand summary
  const palette = clusterColors(mergeWeights(dom.colors.bg, dom.colors.text, dom.colors.accent));
  const bg = clusterColors(dom.colors.bg)[0]?.hex;
  // body text = the most-used text color that is actually readable on the page background
  const text = clusterColors(dom.colors.text).find((c) => !bg || contrast(c.hex, bg) >= 3)?.hex;
  const accent = clusterColors(dom.colors.accent).concat(clusterColors(dom.colors.bg))
    .find((c) => saturation(c.hex) > 0.25 && !near(c.hex, bg) && !near(c.hex, text))?.hex || null;
  const familyOf = (f) => f?.family?.split(',')[0].trim().replace(/^['"]|['"]$/g, '') || null;
  const brand = {
    colors: {
      background: bg || null, text: text || null, accent,
      themeColor: dom.metas['theme-color']?.[0] || webManifest?.theme_color || null,
      palette: palette.slice(0, 12),
      cssVariables: cssVars,
    },
    fonts: {
      display: familyOf(dom.fonts.h1) || familyOf(dom.fonts.h2),
      ui: familyOf(dom.fonts.p) || familyOf(dom.fonts.body),
      inUse: dom.fonts,
      loaded: dom.fonts.loaded,
      files: assets.filter((a) => a.type === 'font').map((a) => ({ file: a.file, family: a.family || null, weight: a.weight || null, style: a.style || null })),
    },
  };

  const manifest = {
    name, source: target.href, finalUrl: referer, capturedAt: new Date().toISOString(), kind: 'website',
    title, description: dom.metas.description?.[0] || dom.metas['og:description']?.[0] || null,
    siteName: dom.metas['og:site_name']?.[0] || webManifest?.name || null,
    logo, icon,
    logoCandidates: scored.slice(0, 8).map(({ a, score, reason }) => ({ file: a.file, reason, score: Math.round(score), format: a.format, width: a.width, height: a.height })),
    brand,
    social: dom.social,
    embeds: dom.embeds.map((u) => ({ url: u, fetch: `py -m yt_dlp "${u}"` })),
    counts: countBy([...assets, ...shots]),
    assets: [...assets.map(({ also, ...a }) => (also.length ? { ...a, also } : a)), ...shots],
    skipped,
    warnings,
  };
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

  console.log(`\n${assets.length + shots.length} files → ${path.relative(process.cwd(), outDir)}`);
  console.log(`  ${Object.entries(manifest.counts).map(([k, n]) => `${n} ${k}`).join(' · ')}`);
  console.log(`  logo: ${logo ? `${logo.file} (${logo.reason}, from ${logo.from})` : 'none'}${icon ? ` · icon: ${icon.file}` : ''}`);
  console.log(`  colors: bg ${bg || '?'} · text ${text || '?'} · accent ${accent || '?'}${brand.colors.themeColor ? ` · theme ${brand.colors.themeColor}` : ''}`);
  console.log(`  fonts: display ${brand.fonts.display || '?'} · ui ${brand.fonts.ui || '?'} · ${brand.fonts.files.length} font file(s)`);
  if (skipped.length) console.log(`  skipped ${skipped.length} (see manifest.skipped)`);
}

// ============================================================ in-page helpers
async function hideOverlays(p) {
  await p.addStyleTag({ content: `
    #onetrust-banner-sdk, #onetrust-consent-sdk, .onetrust-pc-dark-filter, #CybotCookiebotDialog, #CybotCookiebotDialogBodyUnderlay,
    #usercentrics-root, #usercentrics-cmp-ui, .cc-window, .cc-banner, #cookie-law-info-bar, .cky-consent-container, .cky-overlay,
    #truste-consent-track, .truste_box_overlay, #qc-cmp2-container, #didomi-host, .didomi-popup-backdrop, [id^="sp_message_container"],
    .fc-consent-root, #hs-eu-cookie-confirmation, .osano-cm-window, #termly-code-snippet-support, #cmpbox, #cmpbox2, .cmpboxBG,
    [class*="cookie-banner" i], [id*="cookie-banner" i], [class*="cookie-consent" i], [id*="cookie-consent" i], [class*="consent-banner" i],
    [class*="cookie-notice" i], [id*="cookie-notice" i], [aria-label*="cookie" i][role="dialog"] { display: none !important; }` }).catch(() => {});
  await p.evaluate(() => {
    for (const el of [document.documentElement, document.body]) if (el && getComputedStyle(el).overflow === 'hidden') el.style.setProperty('overflow', 'auto', 'important');
  }).catch(() => {});
}

async function autoScroll(p) {
  await p.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    let last = -1, same = 0;
    for (let i = 0; i < 120; i++) {
      window.scrollBy(0, Math.round(innerHeight * 0.8));
      await wait(250);
      const y = scrollY + innerHeight, h = document.documentElement.scrollHeight;
      if (y >= h - 2) { if (h === last && ++same >= 2) break; last = h; await wait(500); }
    }
    window.scrollTo(0, document.documentElement.scrollHeight);
    await wait(800);
  }).catch(() => {});
}

function extractDom() {
  const abs = (u) => { try { return u ? new URL(u.trim(), document.baseURI).href : null; } catch { return null; } };
  const metas = {};
  for (const m of document.querySelectorAll('meta[property], meta[name]')) {
    const k = (m.getAttribute('property') || m.getAttribute('name') || '').toLowerCase();
    if (/^(og:|twitter:|theme-color$|description$|application-name$|msapplication-)/.test(k)) (metas[k] ||= []).push(m.getAttribute('content'));
  }
  const icons = [...document.querySelectorAll('link[rel][href]')]
    .filter((l) => /icon|apple-touch|mask-icon|image_src/i.test(l.getAttribute('rel')))
    .map((l) => ({ url: abs(l.getAttribute('href')), rel: l.getAttribute('rel'), sizes: l.getAttribute('sizes') || '', type: l.getAttribute('type') || '' }));
  const manifestUrl = abs(document.querySelector('link[rel="manifest"]')?.getAttribute('href'));

  const logoish = (el) => {
    let n = el;
    for (let d = 0; n && n.nodeType === 1 && d < 5; d++, n = n.parentElement) {
      const cls = typeof n.className === 'string' ? n.className : n.className?.baseVal || '';
      const s = `${n.id} ${cls} ${n.getAttribute('aria-label') || ''} ${n.getAttribute('alt') || ''} ${n.getAttribute('title') || ''}`.toLowerCase();
      if (/logo|brand/.test(s)) return 'logo';
      if (n.tagName === 'A') {
        const h = n.getAttribute('href') || '';
        if (h === '/' || h === './' || abs(h) === location.origin + '/' || abs(h) === location.href) return 'home';
      }
    }
    return false;
  };
  const inHeader = (el) => !!el.closest('header, [role="banner"], nav, [class*="header" i], [id*="header" i]');

  const images = [];
  for (const img of document.images) {
    const r = img.getBoundingClientRect();
    const urls = [img.currentSrc, img.getAttribute('src'), img.getAttribute('data-src'), img.getAttribute('data-lazy-src'), img.getAttribute('data-original'), img.getAttribute('data-lazy')]
      .map(abs).filter(Boolean);
    const sources = img.parentElement?.tagName === 'PICTURE' ? [...img.parentElement.querySelectorAll('source')] : [];
    const srcsets = [img.getAttribute('srcset'), img.getAttribute('data-srcset'), ...sources.map((s) => s.getAttribute('srcset') || s.getAttribute('data-srcset'))].filter(Boolean);
    if (!urls.length && !srcsets.length) continue;
    images.push({ urls, srcsets, alt: img.alt || '', rendered: [Math.round(r.width), Math.round(r.height)], logo: logoish(img), header: inHeader(img) });
  }

  const all = [...document.querySelectorAll('body *')].slice(0, 8000);
  const backgrounds = [];
  const canvas = document.createElement('canvas').getContext('2d');
  const hex = (c) => {
    if (!c || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c)) return null;
    canvas.fillStyle = '#010203'; canvas.fillStyle = c;
    const v = canvas.fillStyle;
    if (v === '#010203' && c !== 'rgb(1, 2, 3)') return null;
    if (v.startsWith('#')) return v;
    const m = /rgba?\(([^)]+)\)/.exec(v);
    if (!m) return null;
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat);
    if (p.length > 3 && p[3] < 0.6) return null;
    return '#' + p.slice(0, 3).map((x) => Math.round(x).toString(16).padStart(2, '0')).join('');
  };
  const colors = { bg: {}, text: {}, accent: {} };
  const add = (map, c, w) => { if (c && w > 0) map[c] = (map[c] || 0) + w; };
  const vw = innerWidth;
  for (const el of all) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    for (const pseudo of [null, '::before', '::after']) {
      const v = pseudo ? getComputedStyle(el, pseudo).backgroundImage : cs.backgroundImage;
      if (v && v !== 'none' && v.includes('url(')) {
        for (const m of v.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) backgrounds.push({ url: abs(m[1]), pseudo: !!pseudo, logo: logoish(el), header: inHeader(el) });
      }
    }
    for (const a of ['data-bg', 'data-background', 'data-background-image', 'data-bg-src']) {
      const v = el.getAttribute(a);
      if (v) backgrounds.push({ url: abs(v.replace(/^url\(\s*['"]?|['"]?\s*\)$/g, '')), lazy: true });
    }
    if (Number(cs.opacity) === 0) continue;
    const r = el.getBoundingClientRect();
    const area = Math.min(r.width, vw) * Math.min(r.height, 2000);
    add(colors.bg, hex(cs.backgroundColor), area);
    let len = 0;
    for (const n of el.childNodes) if (n.nodeType === 3) len += n.textContent.trim().length;
    add(colors.text, hex(cs.color), len * parseFloat(cs.fontSize));
    if (el.matches('a, button, [role="button"], [class*="btn" i], [class*="button" i], input[type="submit"]')) {
      add(colors.accent, hex(cs.backgroundColor), area * 4);
      add(colors.accent, hex(cs.color), len * parseFloat(cs.fontSize) * 2);
      if (parseFloat(cs.borderTopWidth) > 0) add(colors.accent, hex(cs.borderTopColor), r.width * 4);
    }
    if (el instanceof SVGElement && logoish(el)) add(colors.accent, hex(cs.fill), area);
  }
  const pageBg = hex(getComputedStyle(document.documentElement).backgroundColor) || hex(getComputedStyle(document.body).backgroundColor) || '#ffffff';
  add(colors.bg, pageBg, vw * document.documentElement.scrollHeight);

  const videos = [...document.querySelectorAll('video')].map((v) => ({
    urls: [v.currentSrc, v.getAttribute('src'), v.getAttribute('data-src'), ...[...v.querySelectorAll('source')].map((s) => s.getAttribute('src') || s.getAttribute('data-src'))]
      .filter((u) => u && !u.startsWith('blob:')).map(abs).filter(Boolean),
    poster: abs(v.getAttribute('poster')),
    blob: (v.currentSrc || '').startsWith('blob:'),
  }));
  const embeds = [...new Set([...document.querySelectorAll('iframe[src], iframe[data-src]')]
    .map((f) => abs(f.getAttribute('src') || f.getAttribute('data-src')))
    .filter((u) => u && /youtube|youtu\.be|vimeo|wistia|loom|tiktok|instagram|facebook/i.test(u)))];

  const svgs = [];
  for (const svg of document.querySelectorAll('svg')) {
    if (svg.parentElement?.closest('svg')) continue;
    const r = svg.getBoundingClientRect();
    if (r.width < 16 || r.height < 8) continue;
    const logo = logoish(svg);
    if (!logo && r.width < 120 && r.height < 120) continue;
    if (svgs.length >= 40) break;
    const clone = svg.cloneNode(true);
    // bake computed paint so CSS-styled shapes render the same standalone
    const src = [svg, ...svg.querySelectorAll('*')], dst = [clone, ...clone.querySelectorAll('*')];
    src.forEach((el, k) => {
      const cs = getComputedStyle(el);
      for (const p of ['fill', 'stroke', 'stroke-width', 'fill-opacity', 'stroke-opacity', 'opacity', 'fill-rule']) {
        const v = cs.getPropertyValue(p);
        if (v && !(p === 'opacity' && v === '1')) dst[k].setAttribute(p, v);
      }
      if (cs.display === 'none') dst[k].setAttribute('display', 'none');
    });
    for (const use of clone.querySelectorAll('use')) {
      const href = use.getAttribute('href') || use.getAttribute('xlink:href') || '';
      const ref = href.startsWith('#') && document.getElementById(href.slice(1));
      if (!ref) continue;
      let defs = clone.querySelector(':scope > defs');
      if (!defs) defs = clone.insertBefore(document.createElementNS('http://www.w3.org/2000/svg', 'defs'), clone.firstChild);
      if (!defs.querySelector(`#${CSS.escape(href.slice(1))}`)) defs.appendChild(ref.cloneNode(true));
    }
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    if (!clone.getAttribute('width')) clone.setAttribute('width', String(Math.round(r.width)));
    if (!clone.getAttribute('height')) clone.setAttribute('height', String(Math.round(r.height)));
    clone.style.color = getComputedStyle(svg).color;
    svgs.push({ markup: new XMLSerializer().serializeToString(clone), logo, header: inHeader(svg), w: r.width, h: r.height, label: svg.getAttribute('aria-label') || svg.querySelector('title')?.textContent?.trim() || '' });
  }

  const social = [...new Set([...document.querySelectorAll('a[href]')].map((a) => abs(a.getAttribute('href')))
    .filter((u) => u && /(instagram|facebook|tiktok|youtube|youtu\.be|twitter|x\.com|linkedin|threads|snapchat|pinterest)\./i.test(new URL(u).hostname + '.')))].slice(0, 30);

  const fam = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const cs = getComputedStyle(el);
    return { family: cs.fontFamily, weight: cs.fontWeight, size: cs.fontSize, sample: (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60) };
  };
  const fonts = {
    h1: fam('h1'), h2: fam('h2'), h3: fam('h3'), body: fam('body'), p: fam('main p, p'),
    nav: fam('nav a, header a'), button: fam('button, .btn, [class*="button" i]'),
    loaded: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => ({ family: f.family.replace(/^["']|["']$/g, ''), weight: f.weight, style: f.style })),
  };

  const cssVarNames = [];
  for (const sheet of document.styleSheets) {
    let rules;
    try { rules = sheet.cssRules; } catch { continue; }
    for (const rule of rules || []) {
      if (!rule.style || !/^(:root|html|body)\b/.test(rule.selectorText || '')) continue;
      for (const p of rule.style) if (p.startsWith('--')) cssVarNames.push(p);
    }
  }
  return { metas, icons, manifestUrl, images, backgrounds, videos, embeds, svgs, social, fonts, colors, cssVarNames };
}

function resolveVars(names) {
  const cs = getComputedStyle(document.documentElement);
  const canvas = document.createElement('canvas').getContext('2d');
  const out = {};
  for (const n of names) {
    const v = cs.getPropertyValue(n).trim();
    if (!v || v.length > 80) continue;
    canvas.fillStyle = '#010203'; canvas.fillStyle = v;
    const isColor = canvas.fillStyle !== '#010203' || v === '#010203';
    if (isColor || /^(\d|#|rgb|hsl|oklch|color\()/.test(v) || /font|family|radius|space|gap/i.test(n)) out[n] = isColor ? canvas.fillStyle : v;
  }
  return out;
}

function tagSections() {
  const vw = innerWidth;
  const sel = 'header, nav, main > section, main > div, section, footer, article, [class*="hero" i], [id*="hero" i], [class*="section" i], body > div > div, body > main > *';
  const seen = new Set();
  const cands = [];
  for (const el of document.querySelectorAll(sel)) {
    if (seen.has(el)) continue;
    seen.add(el);
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed') continue;
    const r = el.getBoundingClientRect();
    if (r.width < vw * 0.6 || r.height < 160 || r.height > 2400) continue;
    cands.push({ el, top: r.top + scrollY, h: r.height });
  }
  cands.sort((a, b) => a.top - b.top || b.h - a.h);
  const picked = [];
  for (const c of cands) {
    const overlaps = picked.some((p) => Math.max(0, Math.min(p.top + p.h, c.top + c.h) - Math.max(p.top, c.top)) > 0.5 * Math.min(p.h, c.h));
    if (!overlaps) picked.push(c);
    if (picked.length >= 14) break;
  }
  return picked.map((c, i) => {
    c.el.setAttribute('data-capture-section', String(i));
    const heading = c.el.querySelector('h1, h2, h3')?.textContent || '';
    return { i, tag: c.el.tagName.toLowerCase(), id: c.el.id || '', top: Math.round(c.top), height: Math.round(c.h), label: heading.trim().replace(/\s+/g, ' ').slice(0, 50) };
  });
}

// ============================================================ node helpers
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const item = items[i++]; await fn(item); }
  }));
}

function countBy(list) {
  const out = {};
  for (const a of list) out[a.type] = (out[a.type] || 0) + 1;
  return out;
}

function mergeWeights(...maps) {
  const out = {};
  for (const m of maps) for (const [k, v] of Object.entries(m)) out[k] = (out[k] || 0) + v;
  return out;
}

function rgb(h) { return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); }
function near(a, b, d = 24) {
  if (!a || !b) return false;
  const x = rgb(a), y = rgb(b);
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < d;
}
function contrast(a, b) {
  const lum = (h) => {
    const [r, g, bl] = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
function saturation(h) {
  const [r, g, b] = rgb(h).map((v) => v / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  return mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1));
}
function clusterColors(map) {
  const total = Object.values(map).reduce((s, v) => s + v, 0) || 1;
  const clusters = [];
  for (const [h, w] of Object.entries(map).sort((a, b) => b[1] - a[1])) {
    const c = clusters.find((k) => near(k.hex, h, 18));
    if (c) c.w += w; else clusters.push({ hex: h, w });
  }
  return clusters.sort((a, b) => b.w - a.w).map((c) => ({ hex: c.hex, share: Math.round((c.w / total) * 1000) / 10 }));
}
