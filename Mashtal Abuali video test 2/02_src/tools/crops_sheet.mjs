// Proof sheet of every crop in media.json: each shown over cream and over deep green, with its
// native size, so cut-out halos, leftover text or watermarks are easy to spot.
// usage: node tools/crops_sheet.mjs <out.png> [keys...]
import { chromium } from 'playwright';
import fs from 'fs'; import path from 'path'; import { fileURLToPath, pathToFileURL } from 'url';
const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const media = JSON.parse(fs.readFileSync(path.join(SRC, 'media.json'), 'utf8'));
const [out, ...keys] = process.argv.slice(2);
const list = (keys.length ? keys : Object.keys(media)).map(k => [k, media[k]]);
const cell = 300;
const html = `<html><body style="margin:0;background:#888;font:bold 15px monospace;display:flex;flex-wrap:wrap;width:${cell * 2 * 4 + 8 * 4}px">` +
  list.map(([k, m]) => `<div style="margin:4px;background:#222;color:#ff0">
    <div style="display:flex">${['#F5F0E2', '#1B2E1A'].map(bg => `<div style="width:${cell}px;height:${cell}px;background:${bg};display:flex;align-items:center;justify-content:center"><img src="${pathToFileURL(path.join(SRC, m.file)).href}" style="max-width:${cell - 10}px;max-height:${cell - 10}px"></div>`).join('')}</div>
    <div style="padding:3px">${k} ${m.w}x${m.h} ${m.kind}</div></div>`).join('') + `</body></html>`;
const hp = path.join(SRC, '..', '03_output', '_crops_sheet.html');
fs.mkdirSync(path.dirname(hp), { recursive: true });
fs.writeFileSync(hp, html);
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: cell * 8 + 40, height: 400 } });
await p.goto(pathToFileURL(hp).href); await p.waitForLoadState('networkidle');
await p.screenshot({ path: out, fullPage: true }); await b.close(); fs.unlinkSync(hp);
console.log('wrote', out);
