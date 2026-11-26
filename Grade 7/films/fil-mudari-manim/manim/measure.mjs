#!/usr/bin/env node
// Measures every label scenes.py plans to put over a drawing, in the film's own font and CSS.
//   node films/fil-mudari-manim/manim/measure.mjs
// reads manim/labels.json (written by `python scenes.py --labels`), writes manim/measured.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, ROOT, launchBrowser } from '../../../tools/lib/studio.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const items = JSON.parse(fs.readFileSync(path.join(here, 'labels.json'), 'utf8'));
const server = await serve(ROOT);
const browser = await launchBrowser();
try {
  const page = await browser.newPage();
  const url = server.base + '/' + path.relative(ROOT, path.join(here, 'measure.html')).split(path.sep).map(encodeURIComponent).join('/');
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => window.ready);
  const out = await page.evaluate(its => window.measure(its), items);
  fs.writeFileSync(path.join(here, 'measured.json'), JSON.stringify(out, null, 1));
  console.log(`measured ${Object.keys(out).length} labels → manim/measured.json`);
} finally {
  await browser.close();
  await server.close();
}
