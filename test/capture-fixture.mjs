#!/usr/bin/env node
// test/capture-fixture.mjs: run tools/capture.mjs against the local fixture site (no real brand,
// nothing leaves localhost) and check what it collected. Output: test/capture-fixture/.
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from '../tools/lib/server.mjs';
import { ROOT, run } from '../tools/lib/proc.mjs';

const site = path.join(ROOT, 'test', 'fixtures', 'site');
const out = path.join(ROOT, 'test', 'capture-fixture');
fs.rmSync(out, { recursive: true, force: true });
const server = await startServer(site);
const r = await run('node', [path.join(ROOT, 'tools', 'capture.mjs'), `${server.origin}/`, 'fixture', '--out', out, '--mobile'], { echo: true });
await server.close();
if (r.code !== 0) { console.error('capture failed'); process.exit(1); }

const m = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
const find = (re, type) => m.assets.find((a) => re.test(a.url || a.file) && (!type || a.type === type));
const checks = [
  ['logo is the inline SVG from the header', m.logo?.file === 'logo.svg' && fs.existsSync(path.join(out, 'logo.svg'))],
  ['WordPress -300x200 stripped -> 1600px original', find(/\/img\/photo\.jpg$/)?.width === 1600],
  ['Shopify _400x stripped -> 1200px original', find(/\/img\/product\.png$/)?.width === 1200],
  ['?w=&q= stripped', !!find(/\/img\/card\.jpg$/)],
  ['lazy image loaded by scrolling', !!find(/\/img\/lazy\.jpg$/)],
  ['CSS background image', find(/\/img\/hero\.jpg$/)?.type === 'background'],
  ['video with dimensions', find(/\/media\/clip\.mp4$/, 'video')?.width === 640],
  ['video poster', !!find(/\/img\/poster\.jpg$/, 'poster')],
  ['og:image / twitter:image', find(/\/img\/share\.png$/)?.type === 'og-image' && find(/\/img\/share\.png$/).roles.includes('twitter-image')],
  ['app icon', !!find(/icon-180\.png$/, 'app-icon')],
  ['desktop folds at 2x (2880px wide)', m.assets.some((a) => a.kind === 'fold' && a.view === 'desktop' && a.width === 2880)],
  ['section screenshots', m.assets.filter((a) => a.kind === 'section').length >= 3],
  ['mobile folds', m.assets.some((a) => a.view === 'mobile')],
  ['brand red in palette', m.colors.some((c) => c.hex === '#e4002b')],
  ['CSS colour variables', m.cssColorVars['--brand-red'] === '#e4002b'],
  ['typography recorded', m.fonts.some((f) => f.family === 'Arial')],
  ['no thumbnails kept', !m.assets.some((a) => /-300x200|_400x|-768x512/.test(a.url))],
];
let fail = 0;
for (const [name, ok] of checks) { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) fail++; }
console.log(fail ? `\n${fail} check(s) failed` : `\nall ${checks.length} checks passed`);
process.exit(fail ? 1 : 0);
