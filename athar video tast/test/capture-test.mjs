#!/usr/bin/env node
// node test/capture-test.mjs
// Runs tools/capture.mjs against the local fixture site (test/fixtures/site, no
// real brand) and checks the manifest: thumbnail stripping + fallback, srcset,
// lazy loading on scroll, CSS/::before backgrounds, video + poster, og/twitter
// images, app icons, SVG-first logo, 2x screenshots, colors, social links.
// Output: test/capture-fixture/ (the same layout as assets/<name>/).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { startServer, PROJECT_ROOT } from '../tools/lib/server.mjs';

const site = path.join(PROJECT_ROOT, 'test', 'fixtures', 'site');
const media = path.join(site, 'media');
const out = path.join(PROJECT_ROOT, 'test', 'capture-fixture');

// ---- fixture media (generated once; thumbnails are scaled copies of their originals)
const ff = (...a) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...a], { stdio: 'inherit' });
const still = (file, src, extra = []) => ff('-f', 'lavfi', '-i', src, '-frames:v', '1', ...extra, path.join(media, file));
const thumb = (from, file, size) => ff('-i', path.join(media, from), '-vf', `scale=${size}`, '-frames:v', '1', path.join(media, file));
const MEDIA = [
  ['photo.jpg', () => still('photo.jpg', 'testsrc2=s=2400x1600', ['-q:v', '3'])],
  ['photo-300x200.jpg', () => thumb('photo.jpg', 'photo-300x200.jpg', '300:200')],
  ['product.jpg', () => still('product.jpg', 'smptehdbars=s=2000x2000', ['-q:v', '3'])],
  ['product_400x.jpg', () => thumb('product.jpg', 'product_400x.jpg', '400:400')],
  ['wide.jpg', () => still('wide.jpg', 'mandelbrot=s=3000x1200', ['-q:v', '3'])],
  ['s-1600.jpg', () => still('s-1600.jpg', 'rgbtestsrc=s=1600x1000', ['-q:v', '3'])],
  ['s-400.jpg', () => thumb('s-1600.jpg', 's-400.jpg', '400:250')],
  ['missing-300x200.png', () => still('missing-300x200.png', 'testsrc=s=300x200')],
  ['pixel.gif', () => still('pixel.gif', 'color=c=white:s=1x1')],
  ['lazy.jpg', () => still('lazy.jpg', 'testsrc=s=1800x1200', ['-q:v', '3'])],
  ['lazy-bg.jpg', () => still('lazy-bg.jpg', 'smptebars=s=1600x800', ['-q:v', '3'])],
  ['hero-bg.jpg', () => still('hero-bg.jpg', 'gradients=s=2560x1440:seed=3', ['-q:v', '3'])],
  ['badge.png', () => still('badge.png', 'color=c=0xe4572e:s=256x256')],
  ['poster.jpg', () => still('poster.jpg', 'testsrc2=s=1280x720', ['-vf', 'hue=h=120', '-q:v', '3'])],
  ['clip.mp4', () => ff('-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(media, 'clip.mp4'))],
  ['og.png', () => still('og.png', 'smptebars=s=1200x630')],
  ['tw.jpg', () => still('tw.jpg', 'rgbtestsrc=s=1200x600', ['-q:v', '3'])],
  ['favicon.png', () => still('favicon.png', 'color=c=0xe4572e:s=32x32')],
  ['apple-touch-icon.png', () => still('apple-touch-icon.png', 'color=c=0xe4572e:s=180x180')],
  ['icon-192.png', () => still('icon-192.png', 'color=c=0xe4572e:s=192x192')],
  ['icon-512.png', () => still('icon-512.png', 'color=c=0xe4572e:s=512x512')],
  ['logo.png', () => still('logo.png', 'color=c=0x1b1b1b:s=600x200')],
];
fs.mkdirSync(media, { recursive: true });
for (const [file, make] of MEDIA) if (!fs.existsSync(path.join(media, file))) make();

// ---- capture
fs.rmSync(out, { recursive: true, force: true });
const srv = await startServer();
const url = srv.urlFor(path.join(site, 'index.html')).replace(/index\.html$/, '');
// async spawn: the server lives in this process, so the event loop must stay free
const status = await new Promise((resolve) => {
  spawn(process.execPath, [path.join(PROJECT_ROOT, 'tools', 'capture.mjs'), url, 'fixture', '--out', out], { stdio: 'inherit' }).on('close', resolve);
});
await srv.close();
if (status !== 0) { console.error(`capture exited ${status}`); process.exit(1); }

// ---- checks
const m = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
const by = (name) => m.assets.find((a) => a.source.endsWith(`/media/${name}`));
const results = [];
const check = (label, ok, detail = '') => { results.push({ label, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`); };
const dims = (a) => (a ? `${a.width}x${a.height}` : 'missing');

console.log('');
check('WordPress -300x200 → original', by('photo.jpg')?.width === 2400 && /photo-300x200/.test(by('photo.jpg')?.foundAs), dims(by('photo.jpg')));
check('Shopify _400x → original', by('product.jpg')?.width === 2000, dims(by('product.jpg')));
check('?w=&q= stripped', m.assets.some((a) => /\/media\/wide\.jpg$/.test(a.source) && a.width === 3000), dims(by('wide.jpg')));
check('srcset → largest candidate', by('s-1600.jpg')?.width === 1600 && !by('s-400.jpg'), dims(by('s-1600.jpg')));
check('no original → falls back to URL as found', by('missing-300x200.png')?.width === 300);
check('tracking pixel skipped', !by('pixel.gif') && m.skipped.some((s) => /pixel\.gif/.test(s.url)), m.skipped.find((s) => /pixel\.gif/.test(s.url))?.reason);
check('lazy <img> loaded by scrolling', by('lazy.jpg')?.width === 1800, dims(by('lazy.jpg')));
check('lazy background loaded by scrolling', by('lazy-bg.jpg')?.width === 1600, dims(by('lazy-bg.jpg')));
check('CSS background image', by('hero-bg.jpg')?.width === 2560, by('hero-bg.jpg')?.context);
check('::before background image', by('badge.png')?.width === 256, by('badge.png')?.context);
check('video', by('clip.mp4')?.type === 'video' && by('clip.mp4')?.width === 1280, `${dims(by('clip.mp4'))} ${by('clip.mp4')?.duration}s`);
check('video poster', by('poster.jpg')?.type === 'poster');
check('og:image', by('og.png')?.type === 'og-image', dims(by('og.png')));
check('twitter:image', by('tw.jpg')?.type === 'twitter-image', dims(by('tw.jpg')));
check('web-manifest + apple-touch icons', ['icon-192.png', 'icon-512.png', 'apple-touch-icon.png'].every((f) => by(f)?.type === 'app-icon'));
check('logo: SVG first (beats app icon + PNG logo)', m.logo?.type === 'svg' && fs.readFileSync(path.join(out, m.logo.file), 'utf8').includes('<path'), m.logo && `${m.logo.file}, ${m.logo.reason}`);
check('icon.png = largest app icon', m.icon?.width === 512, m.icon?.from);
const shot = (f) => m.assets.find((a) => a.type === 'screenshot' && a.file === `screenshots/${f}`);
check('desktop screenshot at 2x', shot('desktop-viewport.png')?.width === 2880, dims(shot('desktop-viewport.png')));
check('full-page screenshot', shot('desktop-full.jpg')?.height > 6000, dims(shot('desktop-full.jpg')));
check('section screenshots', m.assets.filter((a) => /screenshots\/section-/.test(a.file)).length >= 4, `${m.assets.filter((a) => /screenshots\/section-/.test(a.file)).length} sections`);
check('mobile screenshot at 2x', shot('mobile-viewport.png')?.width >= 780, dims(shot('mobile-viewport.png')));
check('brand colors (bg / text / accent)', m.brand.colors.background === '#f6f1e7' && m.brand.colors.text === '#1b1b1b' && m.brand.colors.accent === '#e4572e' && m.brand.colors.themeColor === '#e4572e',`accent ${m.brand.colors.accent}, bg ${m.brand.colors.background}, text ${m.brand.colors.text}`);
check('CSS variables read', m.brand.colors.cssVariables['--brand-accent'] === '#e4572e');
check('fonts in use', /Georgia/.test(m.brand.fonts.display) && /Segoe UI/.test(m.brand.fonts.ui), `display ${m.brand.fonts.display}, ui ${m.brand.fonts.ui}`);
check('social links', m.social.some((u) => /instagram/.test(u)) && m.social.some((u) => /tiktok/.test(u)));
check('video embeds noted for yt-dlp', m.embeds.some((e) => /youtube/.test(e.url)));
check('every image/video has dimensions', m.assets.filter((a) => a.type !== 'font').every((a) => a.width > 0 && a.height > 0));

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed → ${path.relative(process.cwd(), out)}`);
process.exit(failed ? 1 : 0);
