#!/usr/bin/env node
// tools/capture.mjs: collect brand assets into assets/<name>/ with a manifest.json.
//
//   node tools/capture.mjs <url> <name> [options]
//
// Websites (Playwright): scrolls to the bottom so lazy images load, then collects every <img>/<picture>,
// CSS background image, <video> (+poster), og:image / twitter:image, icons, inline SVGs and web fonts.
// Image URLs are stripped of resize params (_800x, -300x200, ?w=, /_next/image, Cloudinary...) so the
// full-size originals download. Picks the logo (SVG > app icon > largest PNG), records the colour palette
// and font families, and screenshots viewport folds + key sections at 2x.
//   --out dir         default assets/<name>
//   --scale 2         device scale for screenshots
//   --folds 6         viewport screenshots from the top    --sections 12   max section screenshots
//   --mobile          also phone-width folds (390x844)      --full          also one full-page screenshot
//   --max-scroll 80   scroll-step cap (infinite scroll)     --keep-banners  leave cookie banners alone
//
// Instagram / Facebook / TikTok / YouTube / X: yt-dlp for videos and reels, gallery-dl for photo posts
// and profile pictures (called as `py -m yt_dlp` / `py -m gallery_dl`).
//   --max 5           posts/videos per profile or channel   --dry-run       print the commands only
//   --cookies f.txt | --cookies-from-browser chrome         for content that needs a login (your own session)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { chromium } from 'playwright';
import { parseArgs, num, die } from './lib/args.mjs';
import { originalCandidates, largestFromSrcset, sniff, imageSize, slug } from './lib/assets.mjs';
import { ROOT, PY, run, ffprobe } from './lib/proc.mjs';

const args = parseArgs(process.argv.slice(2), { flags: ['mobile', 'full', 'keep-banners', 'dry-run'] });
const [url, name] = args._;
if (!url || !name) die('usage: node tools/capture.mjs <url> <name> [--mobile] [--full] [--folds 6] [--sections 12] [--max 5]');
if (!/^https?:\/\//.test(url)) die(`not an http(s) URL: ${url}`);
// assets/<name>/ keeps the name as given (any script, any case); only characters Windows forbids are replaced.
const dirName = String(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').replace(/[. ]+$/, '').trim() || 'brand';
const OUT = path.resolve(args.out || path.join(ROOT, 'assets', dirName));
const SCALE = num(args.scale, 2);
const rel = (f) => path.relative(OUT, f).split(path.sep).join('/');
const log = (...m) => console.log(...m);

const SOCIAL = [
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube'], [/(^|\.)instagram\.com$/, 'instagram'],
  [/(^|\.)(facebook\.com|fb\.watch|fb\.com)$/, 'facebook'], [/(^|\.)tiktok\.com$/, 'tiktok'],
  [/(^|\.)(x\.com|twitter\.com)$/, 'x'],
];
const host = new URL(url).hostname.replace(/^www\.|^m\./, '');
const platform = SOCIAL.find(([re]) => re.test(host))?.[1];

fs.mkdirSync(OUT, { recursive: true });
if (platform) await captureSocial(platform);
else await captureWebsite();

// =============================================================================================== social

async function captureSocial(platform) {
  const u = new URL(url);
  const p = u.pathname;
  const max = num(args.max, 5);
  const dir = path.join(OUT, 'social');
  const auth = [];
  if (typeof args.cookies === 'string') auth.push('--cookies', path.resolve(args.cookies));
  if (typeof args.cookiesFromBrowser === 'string') auth.push('--cookies-from-browser', args.cookiesFromBrowser);
  const ytdlp = (extra, target = url) => ['yt-dlp', [
    '-m', 'yt_dlp', '-P', dir, '-o', '%(extractor_key)s/%(uploader_id,channel_id,uploader|unknown)s/%(id)s.%(ext)s',
    '-f', 'bv*+ba/b', '-S', 'res:2160,vcodec:h264,acodec:m4a', '--merge-output-format', 'mp4',
    '--write-info-json', '--write-thumbnail', '--convert-thumbnails', 'jpg', '--no-overwrites', ...auth, ...extra, target]];
  const gdl = (extra, target = url) => ['gallery-dl', ['-m', 'gallery_dl', '-d', dir, '--write-metadata', ...auth, ...extra, target]];
  const range = max > 0 ? ['--range', `1-${max}`] : [];
  const steps = [];
  const isVideo = {
    youtube: /\/watch|\/shorts\/|\/live\/|^\/[\w-]{11}$/.test(p) || host === 'youtu.be',
    instagram: /^\/(reel|reels|tv)\//.test(p),
    facebook: /\/videos?\/|\/watch|\/reel\/|\/share\/[vr]\//.test(p) || host === 'fb.watch',
    tiktok: /\/video\//.test(p),
    x: false,
  }[platform];
  if (platform === 'youtube') {
    if (isVideo) steps.push(ytdlp(['--no-playlist']));
    else {
      const channel = u.href.replace(/\/(videos|shorts|streams|featured|playlists)\/?$/, '');
      steps.push(ytdlp(['--skip-download', '--write-all-thumbnails', '--playlist-items', '0',
        '-o', 'pl_thumbnail:%(extractor_key)s/%(channel_id,id)s/channel-%(id)s.%(ext)s'], channel));
      if (max > 0) steps.push(ytdlp(['--playlist-end', String(max)], /\/(videos|shorts|streams)\/?$/.test(p) ? url : `${channel}/videos`));
    }
  } else if (isVideo) {
    steps.push(ytdlp(['--no-playlist']));
  } else if (platform === 'tiktok' && /^\/@[^/]+\/?$/.test(p)) {
    steps.push(gdl(['-o', 'include=avatar,posts', ...range]));
    if (max > 0) steps.push(ytdlp(['--playlist-end', String(max)]));
  } else if (platform === 'instagram' && /^\/[\w.]+\/?$/.test(p)) {
    steps.push(gdl(['-o', 'include=avatar,posts', ...range]));
  } else {
    steps.push(gdl(/\/(p|photo|posts|status)\//.test(p) ? [] : range));
  }

  log(`social  ${platform}  ->  ${path.relative(process.cwd(), dir)}`);
  for (const [tool, a] of steps) {
    log(`$ ${PY} ${a.map((x) => (/\s/.test(x) ? `"${x}"` : x)).join(' ')}`);
    if (args.dryRun) continue;
    const r = await run(PY, a, { echo: true });
    if (r.code !== 0) console.warn(`! ${tool} exited ${r.code} (login-only content needs --cookies / --cookies-from-browser)`);
  }
  if (args.dryRun) return;

  const assets = [];
  for (const f of walk(dir)) {
    const ext = path.extname(f).slice(1).toLowerCase();
    if (['json', 'part', 'ytdl', 'txt'].includes(ext)) continue;
    const buf = fs.readFileSync(f);
    const t = sniff(buf, '', f);
    if (!t) continue;
    const entry = { file: rel(f), type: t.kind === 'video' ? 'video' : /avatar|channel-|profile/i.test(f) ? 'avatar' : 'image', bytes: buf.length, format: t.ext };
    Object.assign(entry, t.kind === 'video' ? await videoInfo(f) : imageSize(buf, t.ext));
    const meta = readSidecar(f);
    if (meta) Object.assign(entry, meta);
    assets.push(entry);
  }
  writeManifest({ source: url, platform, assets });
  log(`done    ${assets.length} files  ->  ${path.relative(process.cwd(), path.join(OUT, 'manifest.json'))}`);
}

function readSidecar(f) {
  for (const j of [f.replace(/\.[^.]+$/, '.info.json'), `${f}.json`]) {
    try {
      const m = JSON.parse(fs.readFileSync(j, 'utf8'));
      return { sourceUrl: m.webpage_url || m.post_url || m.url || undefined, title: m.title || m.description?.slice(0, 120) || undefined };
    } catch { /* no sidecar */ }
  }
  return null;
}

// =============================================================================================== website

async function captureWebsite() {
  const browser = await chromium.launch({ args: ['--force-color-profile=srgb', '--hide-scrollbars'] });
  const ver = browser.version();
  const desktopUA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${ver} Safari/537.36`;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SCALE, userAgent: desktopUA, locale: 'en-US' });
  const page = await ctx.newPage();

  // Everything the page actually loads, including lazy images, media and font files.
  const net = new Map();
  const cssTexts = [];
  page.on('response', (r) => {
    const t = r.request().resourceType();
    const u = r.url();
    if (['image', 'media', 'font'].includes(t) && !u.startsWith('data:')) net.set(u, t);
    else if (t === 'stylesheet' && r.ok()) cssTexts.push(r.text().then((text) => ({ url: u, text })).catch(() => null));
    if (/\.(m3u8|mpd)(\?|$)/i.test(u)) net.set(u, 'stream');
  });

  log(`open    ${url}`);
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  } catch (e) {
    await browser.close();
    die(`could not open ${url}: ${e.message.split('\n')[0]}`);
  }
  await page.waitForLoadState('load', { timeout: 30000 }).catch(() => {});
  await settle(page);
  if (!args.keepBanners) await declineCookies(page);

  const steps = await scrollThrough(page, num(args.maxScroll, 80));
  log(`scroll  ${steps} steps, page height ${await page.evaluate(() => document.documentElement.scrollHeight)}px`);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(800);

  const scan = await page.evaluate(scanPage);
  const sheets = (await Promise.all(cssTexts)).filter(Boolean);

  // ------------------------------------------------------------------ assemble download list
  const items = new Map(); // key: first original candidate
  const add = (u, type, hints = {}) => {
    if (!u || u.startsWith('blob:') || u.startsWith('about:')) return;
    let abs;
    try { abs = new URL(u, scan.base).href; } catch { return; }
    const key = abs.startsWith('data:') ? abs : originalCandidates(abs)[0];
    const it = items.get(key);
    if (it) { it.roles.add(type); it.hints = mergeHints(it.hints, hints); return; }
    items.set(key, { url: abs, type, roles: new Set([type]), hints });
  };
  for (const img of scan.images) {
    const best = [largestFromSrcset(img.srcset, scan.base), largestFromSrcset(img.dataSrcset, scan.base), img.data, img.current, img.src].find(Boolean);
    add(best, img.svg ? 'svg' : 'image', img.info);
    for (const s of img.sources) add(largestFromSrcset(s, scan.base), 'image', img.info);
  }
  for (const b of scan.backgrounds) add(b.url, 'background', b.info);
  for (const v of scan.videos) { for (const s of v.srcs) add(s, 'video', v.info); add(v.poster, 'poster', v.info); }
  for (const m of scan.meta.og) add(m, 'og-image');
  for (const m of scan.meta.twitter) add(m, 'twitter-image');
  for (const i of scan.icons) add(i.url, /apple-touch/.test(i.rel) ? 'app-icon' : 'icon', { sizes: i.sizes, rel: i.rel });
  if (scan.manifestUrl) {
    try {
      const r = await ctx.request.get(scan.manifestUrl, { timeout: 15000 });
      const man = await r.json();
      for (const ic of man.icons || []) add(new URL(ic.src, scan.manifestUrl).href, 'app-icon', { sizes: ic.sizes, rel: 'manifest' });
    } catch { /* no web app manifest */ }
  }
  for (const [u, t] of net) {
    if (t === 'image') add(u, 'network'); // loaded but not found in the DOM scan (JS-inserted, CSS-in-JS...)
    else if (t === 'media') add(u, 'video');
    else if (t === 'font') add(u, 'font');
  }
  const fontFaces = [...scan.fontFaces, ...sheets.flatMap((s) => parseFontFaces(s.text, s.url))];
  const usedFamilies = new Set(scan.typography.map((t) => t.family.toLowerCase()));
  for (const ff of fontFaces) if (usedFamilies.has(ff.family.toLowerCase())) for (const s of ff.src) add(s, 'font', { family: ff.family, weight: ff.weight, style: ff.style });

  // ------------------------------------------------------------------ download
  log(`fetch   ${items.size} candidates`);
  const assets = [];
  const byHash = new Map();
  let done = 0;
  await pool([...items.values()], 6, async (it) => {
    const got = await download(ctx.request, it.url, scan.base);
    done++;
    if (done % 10 === 0) process.stdout.write(`\rfetch   ${done}/${items.size}`);
    if (!got) return;
    const { body, kind, ext, finalUrl } = got;
    const type = classify(it, kind, ext);
    if (!type) return;
    const hash = crypto.createHash('sha1').update(body).digest('hex');
    if (byHash.has(hash)) { const e = byHash.get(hash); e.roles = [...new Set([...e.roles, ...it.roles])]; return; }
    const dims = kind === 'image' ? imageSize(body, ext) : {};
    if (kind === 'image' && ext !== 'svg' && dims.width && dims.width * dims.height < 24 * 24 && !['icon', 'app-icon'].includes(type)) return;
    const dir = { 'og-image': 'share', 'twitter-image': 'share', icon: 'icons', 'app-icon': 'icons', video: 'video', font: 'fonts', svg: 'svg' }[type] || 'images';
    const base = slug(decodeURIComponent(path.basename(new URL(finalUrl.startsWith('data:') ? 'http://x/inline' : finalUrl).pathname)).replace(/\.\w+$/, '')) || type;
    const file = path.join(OUT, dir, `${base}-${hash.slice(0, 8)}.${ext}`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
    const entry = {
      file: rel(file), type, roles: [...it.roles], url: finalUrl.startsWith('data:') ? 'data:' : finalUrl,
      ...(finalUrl !== it.url && !it.url.startsWith('data:') ? { seenAs: it.url } : {}),
      ...dims, bytes: body.length, format: ext,
      ...(Object.keys(it.hints).length ? { hints: it.hints } : {}),
    };
    if (kind === 'video') Object.assign(entry, await videoInfo(file));
    byHash.set(hash, entry);
    assets.push(entry);
  });
  process.stdout.write('\n');

  // HLS / DASH streams cannot be fetched as files; hand them to yt-dlp.
  for (const [u, t] of net) {
    if (t !== 'stream') continue;
    log(`stream  ${u}`);
    const r = await run(PY, ['-m', 'yt_dlp', '-P', path.join(OUT, 'video'), '-o', `stream-%(id)s.%(ext)s`, '--merge-output-format', 'mp4', '--referer', url, u]);
    if (r.code !== 0) console.warn(`! yt-dlp could not fetch stream ${u}`);
  }
  for (const f of walk(path.join(OUT, 'video')).filter((f) => /stream-/.test(f) && !assets.some((a) => a.file === rel(f)))) {
    assets.push({ file: rel(f), type: 'video', roles: ['video'], url: 'stream', bytes: fs.statSync(f).size, format: path.extname(f).slice(1), ...(await videoInfo(f)) });
  }

  // Inline SVGs (logos, icons drawn in markup)
  for (const [i, s] of scan.svgs.entries()) {
    const body = Buffer.from(s.markup, 'utf8');
    const hash = crypto.createHash('sha1').update(body).digest('hex');
    if (byHash.has(hash)) continue;
    const file = path.join(OUT, 'svg', `inline-${String(i).padStart(2, '0')}-${slug(s.info.hint || 'svg', 24)}-${hash.slice(0, 6)}.svg`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
    const entry = { file: rel(file), type: 'svg-inline', roles: ['svg-inline'], url: scan.base, width: Math.round(s.info.rect.w), height: Math.round(s.info.rect.h), bytes: body.length, format: 'svg', hints: s.info };
    byHash.set(hash, entry);
    assets.push(entry);
  }

  // ------------------------------------------------------------------ logo
  const logo = pickLogo(assets, scan);
  if (logo) {
    const ext = path.extname(logo.entry.file);
    fs.copyFileSync(path.join(OUT, logo.entry.file), path.join(OUT, `logo${ext}`));
    logo.file = `logo${ext}`;
    log(`logo    ${logo.file}  <- ${logo.entry.file}  (${logo.method})`);
  } else console.warn('! no logo candidate found');

  // ------------------------------------------------------------------ screenshots
  const shots = [];
  if (!args.keepBanners) await hideBanners(page);
  const vh = 900;
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  const folds = Math.min(num(args.folds, 6), Math.ceil(height / vh));
  for (let i = 0; i < folds; i++) {
    await page.evaluate((y) => window.scrollTo(0, y), i * vh);
    await page.waitForTimeout(700);
    const file = path.join(OUT, 'screenshots', `desktop-fold-${String(i + 1).padStart(2, '0')}.png`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await page.screenshot({ path: file });
    shots.push({ file: rel(file), type: 'screenshot', view: 'desktop', kind: 'fold', scrollY: i * vh, width: 1440 * SCALE, height: vh * SCALE, scale: SCALE });
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  const sections = scan.sections.slice(0, num(args.sections, 12));
  for (const s of sections) {
    const loc = page.locator(`[data-capture-section="${s.i}"]`);
    try {
      await loc.scrollIntoViewIfNeeded({ timeout: 5000 });
      await page.waitForTimeout(600);
      await page.evaluate(() => {
        for (const el of document.querySelectorAll('body *')) {
          const p = getComputedStyle(el).position;
          if ((p === 'fixed' || p === 'sticky') && !el.hasAttribute('data-capture-section')) { el.dataset.captureHidden = el.style.visibility || '-'; el.style.visibility = 'hidden'; }
        }
      });
      const box = await loc.boundingBox();
      const file = path.join(OUT, 'screenshots', `section-${String(s.i + 1).padStart(2, '0')}-${slug(s.label, 30)}.png`);
      if (box && box.height > vh * 2.5) {
        const y = await page.evaluate(() => window.scrollY);
        await page.screenshot({ path: file, fullPage: true, clip: { x: box.x, y: box.y + y, width: box.width, height: vh * 2.5 } });
      } else await loc.screenshot({ path: file, timeout: 15000 });
      const dims = imageSize(fs.readFileSync(file), 'png');
      shots.push({ file: rel(file), type: 'screenshot', view: 'desktop', kind: 'section', selector: s.label, ...dims, scale: SCALE });
    } catch (e) {
      console.warn(`! section ${s.label}: ${e.message.split('\n')[0]}`);
    } finally {
      await page.evaluate(() => {
        for (const el of document.querySelectorAll('[data-capture-hidden]')) { el.style.visibility = el.dataset.captureHidden === '-' ? '' : el.dataset.captureHidden; delete el.dataset.captureHidden; }
      });
    }
  }
  if (args.full) {
    const file = path.join(OUT, 'screenshots', 'desktop-full.png');
    if (height * SCALE <= 16000) {
      await page.screenshot({ path: file, fullPage: true });
      shots.push({ file: rel(file), type: 'screenshot', view: 'desktop', kind: 'full', ...imageSize(fs.readFileSync(file), 'png'), scale: SCALE });
    } else console.warn(`! page too tall for one --full screenshot at ${SCALE}x (${height}px); folds cover it`);
  }
  if (args.mobile) shots.push(...await mobileShots(browser, ver));
  log(`shots   ${shots.length} screenshots`);

  const families = summarizeFonts(scan.typography, fontFaces, assets);
  writeManifest({
    source: url, finalUrl: page.url(),
    page: { title: scan.meta.title, description: scan.meta.description, siteName: scan.meta.siteName, themeColor: scan.meta.themeColor },
    logo: logo ? { file: logo.file, from: logo.entry.file, method: logo.method, candidates: logo.candidates } : null,
    colors: scan.colors, cssColorVars: scan.cssVars, fonts: families,
    assets: [...assets.sort((a, b) => a.type.localeCompare(b.type) || (b.width * b.height || 0) - (a.width * a.height || 0)), ...shots],
  });
  const count = (t) => assets.filter((a) => a.type === t).length;
  log(`done    ${assets.length} assets (${count('image')} images, ${count('background')} backgrounds, ${count('video')} videos, ` +
    `${count('og-image') + count('twitter-image')} share, ${count('icon') + count('app-icon')} icons, ${count('svg') + count('svg-inline')} svg, ${count('font')} fonts)`);
  log(`        -> ${path.relative(process.cwd(), path.join(OUT, 'manifest.json'))}`);
  await browser.close();
}

// ------------------------------------------------------------------------------------------ page steps

async function settle(page) {
  await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});
}

// Decline non-essential cookies when a consent banner offers it (never accept).
async function declineCookies(page) {
  const re = /^\s*(reject|decline|deny|refuse)(\s+(all|cookies|optional|non-essential|additional))*\s*$|only\s+(necessary|essential|required)|(necessary|essential|required)\s+(cookies\s+)?only|continue without accepting/i;
  for (const role of ['button', 'link']) {
    const b = page.getByRole(role, { name: re }).first();
    if (await b.isVisible().catch(() => false)) {
      await b.click({ timeout: 2000 }).catch(() => {});
      log('cookies declined non-essential');
      await page.waitForTimeout(500);
      return;
    }
  }
}

async function hideBanners(page) {
  await page.addStyleTag({ content: `#onetrust-consent-sdk,#onetrust-banner-sdk,#CybotCookiebotDialog,#CybotCookiebotDialogBodyUnderlay,.cc-window,.cc-banner,#cookie-banner,.cookie-banner,#cookie-notice,.cookie-notice,[class*="cookie-consent" i],[id*="cookie-consent" i],#usercentrics-root,#didomi-host,#qc-cmp2-container,.osano-cm-window,#truste-consent-track,.truste_box_overlay,[id^="sp_message_container"],#hs-eu-cookie-confirmation,.termly-styles-root,[aria-label*="cookie" i][role="dialog"],[aria-label*="consent" i][role="dialog"]{display:none!important}` }).catch(() => {});
}

// Scroll in viewport steps until the page stops growing so lazy content loads.
async function scrollThrough(page, maxSteps) {
  let steps = 0, last = -1, stuck = 0;
  while (steps < maxSteps) {
    await page.mouse.wheel(0, 650);
    await page.waitForTimeout(250);
    const { y, h, ih } = await page.evaluate(() => {
      const se = document.scrollingElement || document.documentElement;
      if (Math.abs(se.scrollTop - (window.__capLast ?? -1)) < 2) se.scrollTop += 650; // custom scrollers ignore wheel
      window.__capLast = se.scrollTop;
      return { y: se.scrollTop, h: se.scrollHeight, ih: innerHeight };
    });
    steps++;
    if (y + ih >= h - 4) { if (++stuck >= 3) break; await page.waitForTimeout(500); } else stuck = 0;
    if (y === last && ++stuck >= 4) break;
    last = y;
  }
  await settle(page);
  return steps;
}

async function mobileShots(browser, ver) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: SCALE, isMobile: true, hasTouch: true, locale: 'en-US',
    userAgent: `Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${ver} Mobile Safari/537.36`,
  });
  const page = await ctx.newPage();
  const out = [];
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForLoadState('load', { timeout: 30000 }).catch(() => {});
    await settle(page);
    if (!args.keepBanners) { await declineCookies(page); await hideBanners(page); }
    await scrollThrough(page, 30);
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let i = 0; i < Math.min(4, Math.ceil(h / 844)); i++) {
      await page.evaluate((y) => window.scrollTo(0, y), i * 844);
      await page.waitForTimeout(600);
      const file = path.join(OUT, 'screenshots', `mobile-fold-${String(i + 1).padStart(2, '0')}.png`);
      await page.screenshot({ path: file });
      out.push({ file: rel(file), type: 'screenshot', view: 'mobile', kind: 'fold', scrollY: i * 844, width: 390 * SCALE, height: 844 * SCALE, scale: SCALE });
    }
  } catch (e) {
    console.warn(`! mobile screenshots: ${e.message.split('\n')[0]}`);
  }
  await ctx.close();
  return out;
}

// Runs inside the page. Returns plain data only.
function scanPage() {
  const base = location.href;
  const abs = (u) => { try { return u ? new URL(u, base).href : null; } catch { return null; } };
  const vh = innerHeight, vw = innerWidth;
  const text = (el) => [el.id, el.className && (el.className.baseVal ?? el.className), el.getAttribute?.('alt'), el.getAttribute?.('aria-label'), el.getAttribute?.('title')]
    .filter((x) => typeof x === 'string' && x).join(' ').toLowerCase();
  const homeLink = (el) => {
    const a = el.closest('a[href]');
    if (!a) return false;
    try { const u = new URL(a.href); return u.origin === location.origin && /^\/?(index\.html?)?$/.test(u.pathname) && !u.hash; } catch { return false; }
  };
  const info = (el) => {
    const r = el.getBoundingClientRect();
    let hint = '', n = el;
    for (let i = 0; i < 3 && n; i++, n = n.parentElement) hint += ` ${text(n)}`;
    return {
      hint: hint.trim().slice(0, 140),
      header: !!el.closest('header, nav, [role=banner], [class*="header" i], [class*="navbar" i], [id*="header" i]'),
      home: homeLink(el),
      logo: /logo|brand|wordmark|logotype/.test(hint),
      rect: { x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height) },
    };
  };

  const images = [...document.querySelectorAll('img')].map((img) => ({
    current: abs(img.currentSrc), src: abs(img.getAttribute('src')), srcset: img.getAttribute('srcset'),
    data: abs(img.getAttribute('data-src') || img.getAttribute('data-lazy-src') || img.getAttribute('data-original') || img.getAttribute('data-lazy')),
    dataSrcset: img.getAttribute('data-srcset') || img.getAttribute('data-lazy-srcset'),
    sources: img.parentElement?.tagName === 'PICTURE' ? [...img.parentElement.querySelectorAll('source')].map((s) => s.getAttribute('srcset') || s.getAttribute('data-srcset')).filter(Boolean) : [],
    svg: /\.svg(\?|#|$)/i.test(img.currentSrc || img.src || '') || /^data:image\/svg/.test(img.src || ''),
    info: info(img),
  }));

  const backgrounds = [];
  const urlRe = /url\(\s*(['"]?)(.*?)\1\s*\)/g;
  const all = [...document.querySelectorAll('body *')].slice(0, 8000);
  for (const el of all) {
    for (const pseudo of [null, '::before', '::after']) {
      const cs = getComputedStyle(el, pseudo);
      for (const prop of ['backgroundImage', 'content', 'maskImage', 'webkitMaskImage']) {
        const v = cs[prop];
        if (!v || v === 'none' || !v.includes('url(')) continue;
        for (const m of v.matchAll(urlRe)) backgrounds.push({ url: abs(m[2]), info: info(el) });
      }
    }
  }

  const videos = [...document.querySelectorAll('video')].map((v) => ({
    srcs: [v.currentSrc, v.getAttribute('src'), v.getAttribute('data-src'), ...[...v.querySelectorAll('source')].map((s) => s.getAttribute('src') || s.getAttribute('data-src'))].map(abs).filter(Boolean),
    poster: abs(v.getAttribute('poster') || v.getAttribute('data-poster')),
    info: info(v),
  }));

  const metas = (sel) => [...document.querySelectorAll(sel)].map((m) => abs(m.getAttribute('content'))).filter(Boolean);
  const meta = {
    og: metas('meta[property="og:image"], meta[property="og:image:url"], meta[property="og:image:secure_url"], meta[name="og:image"]'),
    twitter: metas('meta[name="twitter:image"], meta[name="twitter:image:src"], meta[property="twitter:image"]'),
    title: document.title,
    description: document.querySelector('meta[name="description"], meta[property="og:description"]')?.getAttribute('content') || null,
    siteName: document.querySelector('meta[property="og:site_name"]')?.getAttribute('content') || null,
    themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute('content') || null,
  };
  const icons = [...document.querySelectorAll('link[rel]')].filter((l) => /icon/i.test(l.rel)).map((l) => ({ url: abs(l.getAttribute('href')), rel: l.rel.toLowerCase(), sizes: l.getAttribute('sizes') }));
  const manifestUrl = abs(document.querySelector('link[rel="manifest"]')?.getAttribute('href'));

  // Inline SVGs worth keeping: anything in the header/nav, in a home link, or hinting "logo".
  const svgProps = ['fill', 'stroke', 'stroke-width', 'opacity', 'fill-opacity', 'stroke-opacity', 'fill-rule', 'clip-rule', 'stroke-linecap', 'stroke-linejoin', 'stop-color', 'stop-opacity'];
  const svgs = [];
  for (const svg of document.querySelectorAll('svg')) {
    if (svg.parentElement?.closest('svg') || svgs.length >= 40) continue;
    const i = info(svg);
    if (i.rect.w < 12 || i.rect.h < 12) continue;
    if (!(i.header || i.home || i.logo)) continue;
    const clone = svg.cloneNode(true);
    const src = [svg, ...svg.querySelectorAll('*')], dst = [clone, ...clone.querySelectorAll('*')];
    src.forEach((el, k) => {
      const cs = getComputedStyle(el);
      for (const p of svgProps) { const v = cs.getPropertyValue(p); if (v && v !== 'normal') dst[k].setAttribute(p, v); }
      dst[k].removeAttribute('class');
      dst[k].removeAttribute('style');
    });
    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    for (const use of clone.querySelectorAll('use')) {
      const ref = use.getAttribute('href') || use.getAttribute('xlink:href');
      if (ref?.startsWith('#') && !clone.querySelector(ref)) { const t = document.querySelector(ref); if (t) defs.appendChild(t.cloneNode(true)); }
    }
    if (defs.childNodes.length) clone.prepend(defs);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
    if (!clone.getAttribute('viewBox')) { try { const b = svg.getBBox(); clone.setAttribute('viewBox', `${b.x} ${b.y} ${b.width} ${b.height}`); } catch { /* not rendered */ } }
    clone.setAttribute('width', i.rect.w); clone.setAttribute('height', i.rect.h);
    svgs.push({ markup: new XMLSerializer().serializeToString(clone), info: i });
  }

  // @font-face rules from readable stylesheets (cross-origin ones are parsed from network text instead).
  const fontFaces = [];
  const walkRules = (rules, href) => {
    for (const r of rules) {
      if (r instanceof CSSFontFaceRule) {
        const src = [...(r.style.getPropertyValue('src') || '').matchAll(urlRe)].map((m) => { try { return new URL(m[2], href).href; } catch { return null; } }).filter(Boolean);
        fontFaces.push({ family: r.style.getPropertyValue('font-family').replace(/['"]/g, '').trim(), weight: r.style.getPropertyValue('font-weight') || '400', style: r.style.getPropertyValue('font-style') || 'normal', src });
      } else if (r.cssRules) walkRules(r.cssRules, href);
      else if (r.styleSheet) { try { walkRules(r.styleSheet.cssRules, r.styleSheet.href || href); } catch { /* cross-origin import */ } }
    }
  };
  const cssVars = {};
  for (const sh of document.styleSheets) {
    try {
      walkRules(sh.cssRules, sh.href || base);
      for (const r of sh.cssRules) {
        if (r.selectorText && /(^|,)\s*(:root|html|body)\s*(,|$)/.test(r.selectorText)) {
          for (const p of r.style) if (p.startsWith('--')) { const v = r.style.getPropertyValue(p).trim(); if (/^(#[\da-f]{3,8}|rgba?\(|hsla?\(|oklch\(|oklab\(|lab\(|lch\(|color\()/i.test(v)) cssVars[p] = v; }
        }
      }
    } catch { /* cross-origin sheet */ }
  }

  // Typography actually in use.
  const typography = [];
  for (const sel of ['h1', 'h2', 'h3', 'p', 'a', 'button', 'nav a', 'li', 'body']) {
    const el = [...document.querySelectorAll(sel)].find((e) => e.offsetParent !== null && e.textContent.trim()) || (sel === 'body' ? document.body : null);
    if (!el) continue;
    const cs = getComputedStyle(el);
    typography.push({ selector: sel, family: cs.fontFamily.split(',')[0].replace(/['"]/g, '').trim(), stack: cs.fontFamily, weight: cs.fontWeight, size: cs.fontSize, sample: el.textContent.trim().slice(0, 60) });
  }

  // Colour palette weighted by painted area (backgrounds) and text volume (text colour).
  const toHex = (c) => {
    const m = c.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?/);
    if (!m) return null;
    const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    if (a < 0.5) return null;
    return '#' + [m[1], m[2], m[3]].map((x) => Math.round(+x).toString(16).padStart(2, '0')).join('');
  };
  const pal = {};
  const bump = (hex, w, role) => { if (!hex) return; const p = (pal[hex] ||= { hex, weight: 0, roles: {} }); p.weight += w; p.roles[role] = (p.roles[role] || 0) + w; };
  const pageArea = document.documentElement.scrollWidth * document.documentElement.scrollHeight;
  bump(toHex(getComputedStyle(document.body).backgroundColor) || toHex(getComputedStyle(document.documentElement).backgroundColor) || '#ffffff', pageArea * 0.5, 'background');
  for (const el of all) {
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) continue;
    const r = el.getBoundingClientRect();
    const area = Math.min(r.width, vw) * Math.min(r.height, vh * 3);
    if (area <= 0) continue;
    bump(toHex(cs.backgroundColor), area, 'background');
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('');
    if (own) bump(toHex(cs.color), own.length * parseFloat(cs.fontSize) ** 2, 'text');
    if (parseFloat(cs.borderTopWidth) > 0) bump(toHex(cs.borderTopColor), r.width * parseFloat(cs.borderTopWidth) * 4, 'border');
    if (el instanceof SVGElement && cs.fill && el.closest('svg')) bump(toHex(cs.fill), area * 0.3, 'fill');
  }
  const total = Object.values(pal).reduce((s, p) => s + p.weight, 0) || 1;
  const colors = Object.values(pal).sort((a, b) => b.weight - a.weight).slice(0, 16)
    .map((p) => ({ hex: p.hex, share: +(p.weight / total).toFixed(4), roles: Object.entries(p.roles).sort((a, b) => b[1] - a[1]).map(([k]) => k) }));

  // Key sections for screenshots: full-width blocks, skipping wrappers that only contain other sections.
  const cands = [...new Set([...document.querySelectorAll('header, main > *, section, footer, [class*="hero" i], [id*="hero" i], body > div > div > section, article')])]
    .filter((el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width >= vw * 0.6 && r.height >= 160 && cs.display !== 'none' && cs.visibility !== 'hidden'; });
  const keep = cands.filter((a) => {
    const ah = a.getBoundingClientRect().height;
    if (cands.some((b) => b !== a && a.contains(b)) && ah > vh * 1.6) return false;
    return !cands.some((b) => b !== a && b.contains(a) && b.getBoundingClientRect().height <= vh * 1.6);
  }).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
  const sections = keep.map((el, i) => {
    el.setAttribute('data-capture-section', i);
    const label = [el.tagName.toLowerCase(), el.id || (typeof el.className === 'string' ? el.className.split(/\s+/)[0] : '')].filter(Boolean).join('-');
    const r = el.getBoundingClientRect();
    return { i, label, y: Math.round(r.top + scrollY), h: Math.round(r.height) };
  });

  return { base, images, backgrounds, videos, meta, icons, manifestUrl, svgs, fontFaces, cssVars, typography, colors, sections };
}

// ------------------------------------------------------------------------------------------ helpers

async function download(request, u, referer) {
  if (u.startsWith('data:')) {
    const m = u.match(/^data:([^;,]*)(;base64)?,(.*)$/s);
    if (!m) return null;
    const body = m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]), 'utf8');
    if (body.length < 120) return null;
    const t = sniff(body, m[1]);
    return t ? { body, kind: t.kind, ext: t.ext, finalUrl: u } : null;
  }
  for (const cand of originalCandidates(u)) {
    try {
      const r = await request.get(cand, { headers: { Referer: referer }, timeout: 60000, failOnStatusCode: false, maxRedirects: 10 });
      if (!r.ok()) continue;
      const body = await r.body();
      const t = sniff(body, r.headers()['content-type'] || '', cand);
      if (t) return { body, kind: t.kind, ext: t.ext, finalUrl: cand };
    } catch { /* try the next candidate */ }
  }
  return null;
}

function classify(it, kind, ext) {
  const r = it.roles;
  if (kind === 'font') return 'font';
  if (kind === 'video') return 'video';
  if (kind === 'audio') return null;
  if (kind !== 'image') return null;
  for (const t of ['og-image', 'twitter-image', 'app-icon', 'icon', 'poster']) if (r.has(t)) return t;
  if (ext === 'svg') return 'svg';
  if (r.has('image')) return 'image';
  return r.has('background') ? 'background' : 'image'; // network-only finds count as images
}

function mergeHints(a = {}, b = {}) {
  return { ...b, ...a, header: a.header || b.header, home: a.home || b.home, logo: a.logo || b.logo };
}

// Logo priority: SVG first, then the app icon, then the largest PNG.
function pickLogo(assets, scan) {
  const brand = (scan.meta.siteName || host.split('.')[0]).toLowerCase().replace(/[^a-z0-9]/g, '');
  const score = (a) => {
    const h = a.hints || {};
    const s = `${h.hint || ''} ${a.url || ''} ${a.file}`.toLowerCase().replace(/[^a-z0-9]/g, ' ');
    return (h.logo ? 4 : 0) + (/logo/.test(a.file) ? 2 : 0) + (h.home ? 3 : 0) + (h.header ? 2 : 0) +
      (brand && s.replace(/\s/g, '').includes(brand) ? 1 : 0) + (h.rect && h.rect.y < 200 ? 1 : 0);
  };
  const ranked = (list) => list.map((a) => ({ a, s: score(a) })).sort((x, y) => y.s - x.s || (y.a.width * y.a.height || 0) - (x.a.width * x.a.height || 0));
  const svg = ranked(assets.filter((a) => a.format === 'svg' && ['svg', 'svg-inline', 'image', 'background'].includes(a.type))).filter((x) => x.s >= 4);
  const appIcons = assets.filter((a) => a.type === 'app-icon' || (a.type === 'icon' && a.format !== 'ico'))
    .sort((a, b) => (b.width * b.height || 0) - (a.width * a.height || 0));
  const pngs = ranked(assets.filter((a) => a.format === 'png' && !['screenshot'].includes(a.type)));
  const candidates = [...svg.slice(0, 4).map((x) => ({ file: x.a.file, score: x.s, kind: 'svg' })),
    ...appIcons.slice(0, 2).map((a) => ({ file: a.file, kind: 'app-icon', size: `${a.width}x${a.height}` })),
    ...pngs.filter((x) => x.s >= 4).slice(0, 2).map((x) => ({ file: x.a.file, score: x.s, kind: 'png' }))];
  if (svg.length) return { entry: svg[0].a, method: 'svg (header/home-link/logo hints)', candidates };
  if (appIcons.length) return { entry: appIcons[0], method: 'app icon (largest)', candidates };
  const hinted = pngs.filter((x) => x.s >= 4);
  const png = (hinted.length ? hinted : pngs).sort((x, y) => (y.a.width * y.a.height) - (x.a.width * x.a.height))[0];
  if (png) return { entry: png.a, method: hinted.length ? 'largest PNG with logo hints' : 'largest PNG (no logo hints: check it)', candidates };
  return null;
}

function parseFontFaces(css, sheetUrl) {
  const out = [];
  for (const m of css.matchAll(/@font-face\s*{([^}]*)}/gi)) {
    const body = m[1];
    const family = (body.match(/font-family\s*:\s*([^;]+)/i)?.[1] || '').replace(/['"]/g, '').trim();
    if (!family) continue;
    const src = [...body.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)].map((x) => { try { return new URL(x[2], sheetUrl).href; } catch { return null; } }).filter(Boolean);
    out.push({ family, weight: body.match(/font-weight\s*:\s*([^;]+)/i)?.[1].trim() || '400', style: body.match(/font-style\s*:\s*([^;]+)/i)?.[1].trim() || 'normal', src });
  }
  return out;
}

function summarizeFonts(typography, faces, assets) {
  const fams = new Map();
  for (const t of typography) {
    const f = fams.get(t.family) || { family: t.family, usedBy: [], weights: new Set(), files: [] };
    f.usedBy.push(`${t.selector} (${t.weight} ${t.size})`);
    f.weights.add(t.weight);
    fams.set(t.family, f);
  }
  for (const a of assets.filter((x) => x.type === 'font')) {
    const fam = a.hints?.family || faces.find((ff) => ff.src.includes(a.url) || ff.src.includes(a.seenAs))?.family;
    if (!fam) continue;
    const f = fams.get(fam) || { family: fam, usedBy: [], weights: new Set(), files: [] };
    const face = faces.find((ff) => ff.family === fam && (ff.src.includes(a.url) || ff.src.includes(a.seenAs)));
    f.files.push({ file: a.file, weight: face?.weight || a.hints?.weight, style: face?.style || a.hints?.style });
    fams.set(fam, f);
  }
  return [...fams.values()].map((f) => ({ ...f, weights: [...f.weights] }));
}

async function videoInfo(file) {
  try {
    const p = await ffprobe(file);
    const v = p.streams.find((s) => s.codec_type === 'video');
    return v ? { width: v.width, height: v.height, duration: +(+p.format.duration).toFixed(3), codec: v.codec_name, fps: v.r_frame_rate } : {};
  } catch { return {}; }
}

function writeManifest(data) {
  const manifest = { name, capturedAt: new Date().toISOString(), tool: 'tools/capture.mjs', ...data };
  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1));
}

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
}

async function pool(list, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) await fn(list[i++]); }));
}
