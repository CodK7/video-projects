#!/usr/bin/env node
// tools/capture.mjs <url> <name> [options]
//
// Collects a brand's real assets into assets/<name>/ and writes assets/<name>/manifest.json.
//
// Websites (Playwright, headless Chromium):
//   - scrolls to the bottom so lazy-loaded media appears, then back to the top
//   - collects every <img>/srcset/<picture>, CSS background image (incl. ::before/::after),
//     <video>/<source>/poster, og:image, twitter:image, icons, web-app manifest icons,
//     inline SVG logos, network-loaded images/media/fonts
//   - strips resize parameters (_800x, -300x200, ?w=, Cloudinary/Wix/Next transforms) and downloads
//     the full-size original, falling back to the URL as seen if the original fails
//   - picks the logo: SVG first, then the app icon, then the largest PNG  (manifest.logo)
//   - screenshots the viewport, the full page and key sections at 2x device scale
//   - records the brand's computed colours and fonts (manifest.colors / manifest.fonts)
// Instagram, Facebook, TikTok, YouTube URLs are handed to yt-dlp (videos, reels) and
// gallery-dl (photo posts, profile pictures) instead.
//
// Options
//   --out <dir>                     output folder              (default: assets/<name>)
//   --max <n>                       max media downloads        (default: 400)
//   --limit <n>                     social: max posts/videos   (default: 30)
//   --cookies-from-browser <name>   social: pass browser cookies to yt-dlp/gallery-dl (chrome, edge, firefox)
//   --no-screens                    skip screenshots
//   --keep-banners                  don't hide cookie/consent overlays in screenshots
//   --viewport <WxH>                default 1440x900
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import { parseArgs, num, ROOT, ensureDir, sha1, ffprobeJSON } from './lib/studio.mjs';

const { positional, opts } = parseArgs(process.argv.slice(2), { boolean: ['no-screens', 'keep-banners', 'help'] });
if (opts.help || positional.length < 2) {
  console.log('usage: node tools/capture.mjs <url> <name> [--out dir] [--max 400] [--limit 30] [--cookies-from-browser chrome] [--no-screens] [--keep-banners]');
  process.exit(opts.help ? 0 : 1);
}
const [startUrl, name] = positional;
const OUT = path.resolve(opts.out || path.join(ROOT, 'assets', name));
const DIRS = Object.fromEntries(['images', 'videos', 'logos', 'screenshots', 'fonts', 'social']
  .map(d => [d, path.join(OUT, d)]));
const SOCIAL = /(^|\.)(instagram\.com|facebook\.com|fb\.com|fb\.watch|tiktok\.com|youtube\.com|youtu\.be)$/i;

const manifest = {
  name, source_url: startUrl, captured_at: new Date().toISOString(), tool: 'tools/capture.mjs',
  logo: null, colors: null, fonts: null, assets: [], skipped: [],
};
const log = (...a) => console.log('[capture]', ...a);
const rel = (p) => path.relative(OUT, p).split(path.sep).join('/');

// ------------------------------------------------------------------ url helpers
const RESIZE_PARAMS = new Set(['w', 'h', 'width', 'height', 'resize', 'fit', 'crop', 'dpr', 'q', 'quality',
  'size', 'sz', 'imwidth', 'imheight', 'im', 'scale', 'thumbnail', 'rect', 'tr', 'format', 'fm', 'auto', 'ixlib']);

export function toOriginal(raw) {
  let u;
  try { u = new URL(raw); } catch { return raw; }
  if (u.protocol === 'data:') return raw;
  // Next.js / Nuxt / generic image proxies: ?url=<original>
  if (/\/_next\/image|\/_ipx\/|\/_vercel\/image/.test(u.pathname) && u.searchParams.get('url')) {
    try { return toOriginal(new URL(u.searchParams.get('url'), u.origin).href); } catch {}
  }
  let p = u.pathname;
  // Cloudinary: /image/upload/w_800,c_fill/v123/x.jpg -> /image/upload/v123/x.jpg
  p = p.replace(/\/(image|video)\/upload\/(?:[a-z]{1,3}_[^/]*\/)+/i, '/$1/upload/');
  // Wix: /media/abc.jpg/v1/fill/w_800,h_600/abc.jpg -> /media/abc.jpg
  p = p.replace(/(\/media\/[^/]+\.(?:jpe?g|png|webp|gif|avif))\/v1\/.*$/i, '$1');
  // Shopify-style: name_800x.jpg, name_800x600.jpg, name_x600.jpg, name_grande.jpg, ..._crop_center@2x.jpg
  p = p.replace(/_(?:\d+x\d*|x\d+|pico|icon|thumb|small|compact|medium|large|grande|master)(?:_crop_[a-z]+)?(?:@\dx)?(?=\.[a-z0-9]+$)/i, '');
  // WordPress-style: name-300x200.jpg, name-scaled.jpg
  p = p.replace(/-\d{2,5}x\d{2,5}(?=\.[a-z0-9]+$)/i, '').replace(/-scaled(?=\.[a-z0-9]+$)/i, '');
  // Generic retina/size suffixes: name@2x.png
  p = p.replace(/@[23]x(?=\.[a-z0-9]+$)/i, '');
  u.pathname = p;
  for (const k of [...u.searchParams.keys()]) if (RESIZE_PARAMS.has(k.toLowerCase())) u.searchParams.delete(k);
  // Squarespace: ?format=500w
  return u.href;
}

const EXT = {
  'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
  'image/avif': 'avif', 'image/svg+xml': 'svg', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico',
  'image/bmp': 'bmp', 'image/tiff': 'tif', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov',
  'video/ogg': 'ogv', 'font/woff2': 'woff2', 'font/woff': 'woff', 'font/ttf': 'ttf', 'font/otf': 'otf',
  'application/font-woff2': 'woff2', 'application/font-woff': 'woff', 'application/x-font-woff': 'woff',
  'application/x-font-ttf': 'ttf', 'application/x-font-otf': 'otf', 'application/vnd.ms-fontobject': 'eot',
};
function slug(url) {
  try {
    const b = decodeURIComponent(new URL(url).pathname.split('/').pop() || 'file').replace(/\.[a-z0-9]+$/i, '');
    return b.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 40).toLowerCase() || 'file';
  } catch { return 'file'; }
}
function extFromUrl(url) {
  const m = /\.([a-z0-9]{2,5})(?:$|\?)/i.exec(new URL(url).pathname);
  return m ? m[1].toLowerCase().replace('jpeg', 'jpg') : null;
}
function dims(file) {
  if (file.endsWith('.svg')) {
    const s = fs.readFileSync(file, 'utf8').slice(0, 4000);
    const vb = /viewBox=["']\s*[-\d.]+[ ,]+[-\d.]+[ ,]+([\d.]+)[ ,]+([\d.]+)/i.exec(s);
    const w = /\swidth=["']([\d.]+)/i.exec(s), h = /\sheight=["']([\d.]+)/i.exec(s);
    return { width: w ? +w[1] : vb ? +vb[1] : null, height: h ? +h[1] : vb ? +vb[2] : null, vector: true };
  }
  const j = ffprobeJSON(file);
  const v = j?.streams?.find(s => s.codec_type === 'video');
  if (!v) return { width: null, height: null };
  const out = { width: v.width, height: v.height };
  const d = parseFloat(j.format?.duration);
  if (/\.(mp4|webm|mov|ogv|mkv|m4v)$/i.test(file) && d) out.duration = +d.toFixed(3);
  return out;
}

const seenHashes = new Map();
let counter = 0;
function saveBuffer(buf, { dir, kind, url, ext, entry }) {
  const h = sha1(buf);
  if (seenHashes.has(h)) {
    const prior = seenHashes.get(h);
    prior.also_seen_as = [...new Set([...(prior.also_seen_as || []), entry.from])];
    return prior;
  }
  const file = path.join(dir, `${kind}-${String(++counter).padStart(3, '0')}-${url ? slug(url) : 'inline'}.${ext}`);
  fs.writeFileSync(file, buf);
  const rec = { file: rel(file), type: kind, ...entry, bytes: buf.length, sha1: h, ...dims(file) };
  seenHashes.set(h, rec);
  manifest.assets.push(rec);
  return rec;
}

// ------------------------------------------------------------------ social → CLI tools
function run(cmd, args) {
  log('$', cmd, args.map(a => (/\s/.test(a) ? `"${a}"` : a)).join(' '));
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: false });
  if (r.error) log(`  ${cmd} failed to start: ${r.error.message} (is it on PATH?)`);
  return r.status === 0;
}
function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(d =>
    d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]);
}
async function captureSocial(url) {
  const host = new URL(url).hostname;
  const limit = String(num(opts.limit, 30));
  const cookies = opts['cookies-from-browser'] ? ['--cookies-from-browser', opts['cookies-from-browser']] : [];
  const isVideoSite = /youtube|youtu\.be|tiktok/i.test(host);
  ensureDir(DIRS.videos); ensureDir(DIRS.social);
  const ytOk = run('yt-dlp', [
    ...cookies, '--no-progress', '--ignore-errors', '--playlist-end', limit,
    '-f', 'bv*+ba/b', '--merge-output-format', 'mp4', '--write-thumbnail', '--convert-thumbnails', 'jpg',
    '-o', path.join(DIRS.videos, '%(uploader_id,uploader,channel)s_%(id)s.%(ext)s'), url,
  ]);
  const gdArgs = [...cookies, '--range', `1-${limit}`, '-D', DIRS.social];
  if (/instagram/i.test(host)) gdArgs.push('-o', 'include=avatar,posts');
  const gdOk = run('gallery-dl', [...gdArgs, url]);
  if (!ytOk && !gdOk) manifest.skipped.push({ url, reason: 'yt-dlp and gallery-dl both failed; private profiles usually need --cookies-from-browser' });
  for (const f of [...walk(DIRS.videos), ...walk(DIRS.social)]) {
    if (/\.(json|part|ytdl|txt)$/i.test(f)) continue;
    const isVideo = /\.(mp4|webm|mov|mkv|m4v)$/i.test(f);
    const isAvatar = /avatar|profile/i.test(path.basename(f));
    manifest.assets.push({
      file: rel(f), type: isVideo ? 'video' : isAvatar ? 'profile-picture' : 'image',
      from: isVideo ? 'yt-dlp' : (f.startsWith(DIRS.videos) ? 'yt-dlp thumbnail' : 'gallery-dl'),
      source: url, bytes: fs.statSync(f).size, ...dims(f),
    });
  }
  const avatar = manifest.assets.find(a => a.type === 'profile-picture');
  if (avatar) manifest.logo = { file: avatar.file, reason: 'profile picture (social source)' };
  manifest.note = isVideoSite ? 'video platform: yt-dlp primary' : 'photo platform: gallery-dl primary, yt-dlp for reels/videos';
}

// ------------------------------------------------------------------ website → Playwright
async function scrollToBottom(page) {
  let stable = 0, last = 0;
  for (let i = 0; i < 80 && stable < 3; i++) {
    const { y, h, vh } = await page.evaluate(() => {
      window.scrollBy(0, Math.round(innerHeight * 0.8));
      return { y: scrollY, h: document.documentElement.scrollHeight, vh: innerHeight };
    });
    await page.waitForTimeout(300);
    if (y + vh >= h - 2 && h === last) stable++; else stable = 0;
    last = h;
  }
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
}

// Runs in the page: collects candidate URLs, logo candidates, inline SVG logos, colours, fonts.
function scanPage() {
  const abs = (u) => { try { return new URL(u, location.href).href; } catch { return null; } };
  const out = [];
  const add = (url, kind, from, extra = {}) => {
    const a = url && abs(url.trim());
    if (a && (/^https?:/.test(a) || a.startsWith('data:image/'))) out.push({ url: a, kind, from, ...extra });
  };
  const bestFromSrcset = (ss) => {
    let best = null, bestW = -1;
    for (const part of ss.split(/,\s+(?=\S)/)) {
      const [u, d] = part.trim().split(/\s+/);
      const w = d ? parseFloat(d) * (d.endsWith('x') ? 1000 : 1) : 1;
      if (w > bestW) { bestW = w; best = u; }
    }
    return best;
  };
  const home = new Set([location.origin, location.origin + '/', '/', './', location.href]);
  const logoScore = (node) => {
    let s = 0, n = node, depth = 0;
    while (n && n !== document.body && depth < 5) {
      const bag = `${n.id || ''} ${typeof n.className === 'string' ? n.className : n.className?.baseVal || ''} ${n.getAttribute?.('aria-label') || ''} ${n.getAttribute?.('alt') || ''} ${n.getAttribute?.('title') || ''}`;
      if (/logo|brand|wordmark/i.test(bag)) s += 4;
      if (n.tagName === 'A' && home.has(n.getAttribute('href'))) s += 3;
      if (n.tagName === 'HEADER' || n.tagName === 'NAV') s += 2;
      n = n.parentElement; depth++;
    }
    const r = node.getBoundingClientRect();
    if (r.top + scrollY < 300) s += 1;
    if (r.width > 700) s -= 3;
    return s;
  };

  document.querySelectorAll('img').forEach(img => {
    const extra = { alt: img.alt || undefined, logo_score: logoScore(img), rendered: [img.width, img.height] };
    add(img.currentSrc || img.src, 'image', 'img', extra);
    for (const a of ['srcset', 'data-srcset']) if (img.getAttribute(a)) add(bestFromSrcset(img.getAttribute(a)), 'image', 'img srcset', extra);
    for (const a of ['data-src', 'data-lazy-src', 'data-original', 'data-zoom-image', 'data-full']) if (img.getAttribute(a)) add(img.getAttribute(a), 'image', `img ${a}`, extra);
  });
  document.querySelectorAll('picture source[srcset], source[data-srcset]').forEach(s => {
    if (s.closest('video')) return;
    add(bestFromSrcset(s.getAttribute('srcset') || s.getAttribute('data-srcset')), 'image', 'picture source');
  });
  document.querySelectorAll('video').forEach(v => {
    if (v.poster) add(v.poster, 'image', 'video poster');
    const src = v.currentSrc || v.src;
    if (src && !src.startsWith('blob:')) add(src, 'video', 'video');
    else if (src) out.push({ url: src, kind: 'video', from: 'video (blob: stream)' });
    v.querySelectorAll('source').forEach(s => add(s.src || s.getAttribute('data-src'), 'video', 'video source'));
  });
  const urlRe = /url\((['"]?)(.*?)\1\)/g;
  const els = document.querySelectorAll('*');
  for (let i = 0; i < els.length && i < 12000; i++) {
    for (const pseudo of [null, '::before', '::after']) {
      const bg = getComputedStyle(els[i], pseudo).backgroundImage;
      if (bg && bg !== 'none') for (const m of bg.matchAll(urlRe)) add(m[2], 'image', pseudo ? `css-background ${pseudo}` : 'css-background', { logo_score: logoScore(els[i]) });
    }
  }
  const meta = (sel) => document.querySelector(sel)?.getAttribute('content');
  for (const [sel, from] of [['meta[property="og:image"]', 'og:image'], ['meta[property="og:image:secure_url"]', 'og:image'],
    ['meta[name="twitter:image"]', 'twitter:image'], ['meta[name="twitter:image:src"]', 'twitter:image'],
    ['meta[property="twitter:image"]', 'twitter:image']]) if (meta(sel)) add(meta(sel), 'social-share', from);
  const ogv = meta('meta[property="og:video"]') || meta('meta[property="og:video:url"]');
  if (ogv) add(ogv, 'video', 'og:video');
  document.querySelectorAll('link[rel~="icon"], link[rel="shortcut icon"], link[rel~="apple-touch-icon"], link[rel~="apple-touch-icon-precomposed"], link[rel="mask-icon"], link[rel="image_src"]').forEach(l => {
    const sizes = (l.getAttribute('sizes') || '').split('x').map(Number);
    add(l.href, l.rel.includes('apple') ? 'app-icon' : 'icon', `link rel=${l.rel}`, { declared_size: sizes[0] || null });
  });
  const manifestUrl = document.querySelector('link[rel="manifest"]')?.href || null;

  // inline SVG logos (with computed fills baked in, <use> symbols inlined)
  const svgs = [];
  document.querySelectorAll('svg').forEach(svg => {
    const r = svg.getBoundingClientRect();
    if (r.width < 16 || r.height < 8 || svg.closest('svg') !== svg) return;
    const score = logoScore(svg) + (svg.closest('header, nav') ? 1 : 0);
    if (score < 4) return;
    const clone = svg.cloneNode(true);
    const src = [svg, ...svg.querySelectorAll('*')], dst = [clone, ...clone.querySelectorAll('*')];
    src.forEach((o, i) => {
      const cs = getComputedStyle(o);
      if (/^(path|circle|rect|polygon|polyline|ellipse|line|text|tspan|use|g)$/i.test(o.tagName)) {
        dst[i].setAttribute('style', `fill:${cs.fill};stroke:${cs.stroke};stroke-width:${cs.strokeWidth};opacity:${cs.opacity};fill-rule:${cs.fillRule}`);
      }
    });
    clone.querySelectorAll('use').forEach(u => {
      const ref = u.getAttribute('href') || u.getAttribute('xlink:href');
      const sym = ref && ref.startsWith('#') && document.querySelector(ref);
      if (!sym) return;
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      if (sym.getAttribute('viewBox')) g.setAttribute('viewBox', sym.getAttribute('viewBox'));
      [...sym.childNodes].forEach(c => g.appendChild(c.cloneNode(true)));
      u.replaceWith(g);
    });
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    if (!clone.getAttribute('viewBox')) { try { const b = svg.getBBox(); clone.setAttribute('viewBox', `${b.x} ${b.y} ${b.width} ${b.height}`); } catch {} }
    clone.setAttribute('width', Math.round(r.width)); clone.setAttribute('height', Math.round(r.height));
    clone.style.color = getComputedStyle(svg).color;
    svgs.push({ score, top: r.top + scrollY, markup: clone.outerHTML });
  });
  svgs.sort((a, b) => b.score - a.score || a.top - b.top);

  // colours weighted by visible area (backgrounds) and by text size (text)
  const bgs = {}, texts = {}, accents = {};
  for (let i = 0; i < els.length && i < 6000; i++) {
    const e = els[i], r = e.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const cs = getComputedStyle(e);
    if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) continue;
    const area = Math.min(r.width * r.height, 2e6);
    if (cs.backgroundColor && !/rgba\(.*,\s*0\)$/.test(cs.backgroundColor)) bgs[cs.backgroundColor] = (bgs[cs.backgroundColor] || 0) + area;
    const ownText = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join('');
    if (ownText) texts[cs.color] = (texts[cs.color] || 0) + ownText.length * parseFloat(cs.fontSize) ** 2;
    if (/^(A|BUTTON)$/.test(e.tagName) || e.getAttribute('role') === 'button') {
      for (const c of [cs.backgroundColor, cs.color]) if (c && !/rgba\(.*,\s*0\)$/.test(c)) accents[c] = (accents[c] || 0) + 1;
    }
  }
  const cssVars = {};
  for (const sheet of document.styleSheets) {
    let rules; try { rules = sheet.cssRules; } catch { continue; }
    for (const rule of rules || []) {
      if (!rule.style || !/(^|,)\s*(:root|html)\s*(,|$)/.test(rule.selectorText || '')) continue;
      for (const prop of rule.style) if (prop.startsWith('--')) {
        const v = rule.style.getPropertyValue(prop).trim();
        if (/^(#[0-9a-f]{3,8}|rgba?\(|hsla?\(|oklch\()/i.test(v)) cssVars[prop] = v;
      }
    }
  }
  const fam = (sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).fontFamily : null; };
  const loadedFonts = [...document.fonts].filter(f => f.status === 'loaded').map(f => `${f.family.replace(/"/g, '')} ${f.weight} ${f.style}`);
  return {
    candidates: out, svgs: svgs.slice(0, 5), manifestUrl,
    meta: {
      title: document.title, description: meta('meta[name="description"]') || meta('meta[property="og:description"]'),
      site_name: meta('meta[property="og:site_name"]'), theme_color: meta('meta[name="theme-color"]'),
    },
    colors: { backgrounds: bgs, text: texts, interactive: accents, css_variables: cssVars },
    fonts: { headings: fam('h1') || fam('h2'), body: fam('p') || getComputedStyle(document.body).fontFamily, ui: fam('button') || fam('nav a'), loaded: [...new Set(loadedFonts)] },
  };
}

function toHex(c) {
  const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(c);
  if (!m) return c;
  const h = [m[1], m[2], m[3]].map(v => Math.round(+v).toString(16).padStart(2, '0')).join('');
  return '#' + h + (m[4] !== undefined && +m[4] < 1 ? Math.round(+m[4] * 255).toString(16).padStart(2, '0') : '');
}
function topColors(map, n = 8) {
  const total = Object.values(map).reduce((a, b) => a + b, 0) || 1;
  const merged = {};
  for (const [c, w] of Object.entries(map)) { const h = toHex(c); merged[h] = (merged[h] || 0) + w; }
  return Object.entries(merged).sort((a, b) => b[1] - a[1]).slice(0, n).map(([hex, w]) => ({ hex, share: +(w / total).toFixed(3) }));
}

async function captureSite(url) {
  const [vw, vh] = String(opts.viewport || '1440x900').split('x').map(Number);
  const browser = await chromium.launch({ args: ['--force-color-profile=srgb', '--hide-scrollbars'] });
  const context = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: 2, locale: 'en-US' });
  const page = await context.newPage();
  const network = [];
  page.on('response', r => {
    const t = r.request().resourceType();
    if (['image', 'media', 'font'].includes(t) && r.status() < 400) network.push({ url: r.url(), type: t, ct: r.headers()['content-type'] || '' });
  });
  log('opening', url);
  try { await page.goto(url, { waitUntil: 'networkidle', timeout: 45000 }); }
  catch { await page.goto(url, { waitUntil: 'load', timeout: 60000 }); }
  manifest.final_url = page.url();
  if (!opts['keep-banners']) {
    await page.addStyleTag({ content: '#onetrust-banner-sdk,#onetrust-consent-sdk,#CybotCookiebotDialog,.cc-window,.cookie-banner,#cookie-banner,[id*="cookie-consent" i],[class*="cookie-consent" i],[id*="cookiebanner" i],[class*="cookiebanner" i],[aria-label*="cookie" i][role="dialog"]{display:none!important}' }).catch(() => {});
  }
  log('scrolling to load lazy media');
  await scrollToBottom(page);
  const scan = await page.evaluate(scanPage);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(600);
  Object.assign(manifest, scan.meta);
  manifest.colors = {
    backgrounds: topColors(scan.colors.backgrounds), text: topColors(scan.colors.text, 6),
    interactive: topColors(scan.colors.interactive, 6), css_variables: scan.colors.css_variables,
  };
  manifest.fonts = scan.fonts;

  // web-app manifest icons
  if (scan.manifestUrl) {
    try {
      const r = await context.request.get(scan.manifestUrl, { timeout: 15000 });
      const wm = await r.json();
      for (const ic of wm.icons || []) scan.candidates.push({ url: new URL(ic.src, scan.manifestUrl).href, kind: 'app-icon', from: 'web-app manifest', declared_size: parseInt(ic.sizes) || null });
      manifest.theme_color = manifest.theme_color || wm.theme_color;
    } catch {}
  }
  for (const n of network) {
    scan.candidates.push({ url: n.url, kind: n.type === 'font' ? 'font' : n.type === 'media' ? 'video' : 'image', from: `network ${n.type}` });
  }

  // de-duplicate by original URL, keep the richest record
  const byUrl = new Map();
  for (const c of scan.candidates) {
    if (c.url.startsWith('blob:')) { manifest.skipped.push({ url: c.url, reason: 'blob: stream (MSE). Try: yt-dlp <page url>' }); continue; }
    const key = c.url.startsWith('data:') ? c.url : toOriginal(c.url);
    const prev = byUrl.get(key);
    if (!prev) byUrl.set(key, { ...c, original: key });
    else if (c.from.startsWith('network')) continue; // DOM records carry more context
    else if (prev.from.startsWith('network') || (c.logo_score || 0) > (prev.logo_score || 0)) byUrl.set(key, { ...prev, ...c, original: key });
  }
  const max = num(opts.max, 400);
  const list = [...byUrl.values()].slice(0, max);
  log(`downloading ${list.length} candidates`);
  const results = [];
  for (const c of list) {
    try {
      const rec = await download(context, c, manifest.final_url);
      if (rec) results.push({ rec, c });
    } catch (e) { manifest.skipped.push({ url: c.url, reason: String(e.message || e).slice(0, 200) }); }
  }

  // drop tracking pixels / spacers
  manifest.assets = manifest.assets.filter(a => {
    const tiny = a.width && a.height && a.width * a.height < 900 && !['icon', 'app-icon', 'logo'].includes(a.type);
    if (tiny) { fs.rmSync(path.join(OUT, a.file), { force: true }); manifest.skipped.push({ url: a.source, reason: `tiny ${a.width}x${a.height}` }); }
    return !tiny;
  });

  // inline SVG logos
  ensureDir(DIRS.logos);
  scan.svgs.forEach((s, i) => {
    const file = path.join(DIRS.logos, `logo-inline-${i + 1}.svg`);
    fs.writeFileSync(file, s.markup);
    manifest.assets.push({ file: rel(file), type: 'logo', from: 'inline svg', logo_score: s.score, bytes: Buffer.byteLength(s.markup), ...dims(file) });
  });
  pickLogo();

  if (!opts['no-screens']) await screenshots(page);
  await browser.close();
}

async function download(context, c, referer) {
  if (c.url.startsWith('data:')) {
    const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(c.url);
    if (!m) return null;
    const buf = m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]));
    if (buf.length < 200) return null;
    const ext = EXT[m[1]] || 'bin';
    const kind = kindFor(c, ext);
    return saveBuffer(buf, { dir: dirFor(kind, ext), kind, url: null, ext, entry: { from: c.from, source: 'data-uri', logo_score: c.logo_score } });
  }
  if (/\.m3u8(\?|$)/i.test(c.url)) {
    ensureDir(DIRS.videos);
    const file = path.join(DIRS.videos, `video-${String(++counter).padStart(3, '0')}-${slug(c.url)}.mp4`);
    const ok = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', c.url, '-c', 'copy', file]).status === 0;
    if (!ok) throw new Error('HLS download failed');
    const buf = fs.readFileSync(file);
    const rec = { file: rel(file), type: 'video', from: c.from, source: c.url, bytes: buf.length, sha1: sha1(buf), ...dims(file) };
    manifest.assets.push(rec);
    return rec;
  }
  const tries = c.original && c.original !== c.url ? [c.original, c.url] : [c.url];
  let lastErr;
  for (const u of tries) {
    try {
      const r = await context.request.get(u, { headers: { Referer: referer }, timeout: 60000, maxRedirects: 10, failOnStatusCode: false });
      if (!r.ok()) { lastErr = `HTTP ${r.status()}`; continue; }
      const ct = (r.headers()['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (ct.startsWith('text/html') || ct.startsWith('application/json')) { lastErr = `not media (${ct})`; continue; }
      const buf = await r.body();
      const ext = EXT[ct] || extFromUrl(u) || 'bin';
      if (!/^(jpg|png|webp|gif|avif|svg|ico|bmp|tif|mp4|webm|mov|ogv|woff2?|ttf|otf|eot)$/.test(ext)) { lastErr = `unknown type ${ct || ext}`; continue; }
      const kind = kindFor(c, ext);
      return saveBuffer(buf, {
        dir: dirFor(kind, ext), kind, url: u, ext,
        entry: { from: c.from, source: u, ...(u !== c.url ? { seen_as: c.url } : {}), alt: c.alt, logo_score: c.logo_score, declared_size: c.declared_size },
      });
    } catch (e) { lastErr = e.message; }
  }
  throw new Error(lastErr || 'download failed');
}
function kindFor(c, ext) {
  if (/^(woff2?|ttf|otf|eot)$/.test(ext)) return 'font';
  if (/^(mp4|webm|mov|ogv)$/.test(ext)) return 'video';
  if (c.kind === 'app-icon' || c.kind === 'icon' || c.kind === 'social-share') return c.kind;
  if ((c.logo_score || 0) >= 4) return 'logo';
  return 'image';
}
function dirFor(kind, ext) {
  const d = /^(woff2?|ttf|otf|eot)$/.test(ext) ? DIRS.fonts : /^(mp4|webm|mov|ogv)$/.test(ext) ? DIRS.videos
    : kind === 'icon' || kind === 'app-icon' || kind === 'logo' ? DIRS.logos : DIRS.images;
  return ensureDir(d);
}

// Logo priority: SVG first, then the app icon, then the largest PNG.
function pickLogo() {
  const A = manifest.assets;
  const area = a => (a.width || 0) * (a.height || 0);
  const svg = A.filter(a => a.file.endsWith('.svg') && (a.type === 'logo' || (a.logo_score || 0) >= 4))
    .sort((a, b) => (b.logo_score || 0) - (a.logo_score || 0))[0];
  const appIcon = A.filter(a => a.type === 'app-icon').sort((a, b) => area(b) - area(a))[0];
  const png = A.filter(a => a.file.endsWith('.png') && (a.type === 'logo' || a.type === 'icon' || (a.logo_score || 0) >= 4))
    .sort((a, b) => area(b) - area(a))[0];
  const pick = svg ? [svg, 'SVG logo'] : appIcon ? [appIcon, 'app icon'] : png ? [png, 'largest PNG logo/icon'] : null;
  if (!pick) { manifest.logo = null; log('no confident logo found: check logos/ and images/ by eye'); return; }
  const [a, reason] = pick;
  const ext = path.extname(a.file);
  const dest = path.join(DIRS.logos, 'logo' + ext);
  fs.copyFileSync(path.join(OUT, a.file), dest);
  manifest.logo = { file: rel(dest), from_asset: a.file, reason, width: a.width, height: a.height, source: a.source || a.from };
  log(`logo: ${rel(dest)} (${reason})`);
}

async function screenshots(page) {
  ensureDir(DIRS.screenshots);
  const shots = [];
  const shoot = async (fn, file, label) => {
    try { await fn(path.join(DIRS.screenshots, file)); shots.push({ file: `screenshots/${file}`, label }); }
    catch (e) { manifest.skipped.push({ url: label, reason: 'screenshot failed: ' + e.message.slice(0, 120) }); }
  };
  await shoot(p => page.screenshot({ path: p }), 'viewport-top.png', 'first viewport');
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  const vw = page.viewportSize().width;
  await shoot(p => page.screenshot({ path: p, fullPage: true, clip: { x: 0, y: 0, width: vw, height: Math.min(h, 7000) } }), 'full-page.png', `full page (first ${Math.min(h, 7000)}px)`);
  const sections = await page.evaluate(() => {
    const vw = innerWidth, chosen = [];
    const cands = [...document.querySelectorAll('header, nav, main > *, section, footer, [class*="hero" i], [class*="banner" i]')];
    for (const e of cands) {
      const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
      if (r.height < 180 || r.height > 3200 || r.width < vw * 0.6 || cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (chosen.some(c => c.contains(e) || e.contains(c))) continue;
      chosen.push(e);
    }
    chosen.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
    return chosen.slice(0, 12).map((e, i) => {
      e.setAttribute('data-capture-idx', i);
      const head = e.querySelector('h1, h2, h3')?.textContent.trim().slice(0, 60);
      return { i, label: `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${head ? ' — ' + head : ''}` };
    });
  });
  for (const s of sections) {
    await shoot(p => page.locator(`[data-capture-idx="${s.i}"]`).screenshot({ path: p, timeout: 15000 }),
      `section-${String(s.i + 1).padStart(2, '0')}.png`, s.label);
  }
  manifest.screenshots = shots;
}

// ------------------------------------------------------------------ main
ensureDir(OUT);
try {
  const host = new URL(startUrl).hostname;
  if (SOCIAL.test(host)) await captureSocial(startUrl);
  else await captureSite(startUrl);
} catch (e) {
  console.error('[capture] FAILED:', e.message || e);
  manifest.error = String(e.message || e);
  process.exitCode = 1;
}
const counts = manifest.assets.reduce((m, a) => ((m[a.type] = (m[a.type] || 0) + 1), m), {});
manifest.summary = { ...counts, screenshots: (manifest.screenshots || []).length, skipped: manifest.skipped.length };
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
log('summary', JSON.stringify(manifest.summary));
log('manifest ->', path.join(OUT, 'manifest.json'));
