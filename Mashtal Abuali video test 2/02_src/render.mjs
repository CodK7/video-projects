// Renders 02_src/index.html frame by frame with Playwright (window.seek(t) is a pure function of t).
//   node render.mjs sheet [tag]   -> one frame per beat: 03_output/qc/<tag>/beat_XX.png + contact sheets
//   node render.mjs qc            -> runs every frame with QC logging, writes 03_output/qc/qc_render.json
//   node render.mjs video         -> every frame piped to ffmpeg: 03_output/qc/video_only.mp4 (H.264 yuv420p CRF 16)
//   node render.mjs frames t1 t2 ..-> single frames at given seconds into 03_output/qc/frames/
//   node render.mjs final [name]   -> video + 03_output/qc/mix_final.wav muxed to 03_output/<name>.mp4 (AAC 256k, +faststart)
import { chromium } from 'playwright';
import http from 'http'; import fs from 'fs'; import path from 'path'; import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const SRC = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(SRC);
const OUT = path.join(ROOT, '03_output');
const QCDIR = path.join(OUT, 'qc');
const FPS = 30;
const DUR = JSON.parse(fs.readFileSync(path.join(SRC, 'beats.json'), 'utf8')).section_length_s;   // seconds, from the measured music section
const NFR = Math.round(DUR * FPS);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.ttf': 'font/ttf' };

function serve() {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      const p = path.normalize(path.join(ROOT, decodeURIComponent(req.url.split('?')[0])));
      if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { rsp.writeHead(404); rsp.end(); return; }
      rsp.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(p).pipe(rsp);
    });
    srv.listen(0, '127.0.0.1', () => res(srv));
  });
}

async function open() {
  const srv = await serve();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  page.on('pageerror', e => console.error('PAGE ERROR', e.message));
  page.on('console', m => { if (m.type() === 'error') console.error('console:', m.text()); });
  await page.goto(`http://127.0.0.1:${srv.address().port}/02_src/index.html`);
  await page.evaluate(() => window.ready);
  return { srv, browser, page };
}
const shot = (page, t) => page.evaluate(tt => window.seek(tt), t).then(() => page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: 1080, height: 1920 } }));
const run = (cmd, args, opts = {}) => new Promise((res, rej) => { const p = spawn(cmd, args, { stdio: ['pipe', 'inherit', 'inherit'], ...opts }); p.on('close', c => c === 0 ? res() : rej(new Error(cmd + ' ' + c))); });

async function main() {
  const [mode = 'video', ...rest] = process.argv.slice(2);
  fs.mkdirSync(QCDIR, { recursive: true });
  const { srv, browser, page } = await open();
  const beats = JSON.parse(fs.readFileSync(path.join(SRC, 'beats.json'), 'utf8')).beats;
  try {
    if (mode === 'sheet') {
      const tag = rest[0] || 'sheet';
      const dir = path.join(QCDIR, tag); fs.mkdirSync(dir, { recursive: true });
      // one frame per beat, taken 4 frames after the beat (the pop has settled)
      const list = beats.filter(b => b.t < DUR - 0.01).map(b => ({ i: b.beat, f: Math.min(NFR - 1, b.frame + 4) }));
      for (const { i, f } of list) fs.writeFileSync(path.join(dir, `beat_${String(i).padStart(2, '0')}.png`), await shot(page, f / FPS));
      // full-size sheet (8 x 6 at 270x480) and phone-size column views (360 px wide)
      await run('ffmpeg', ['-v', 'error', '-y', '-framerate', '1', '-i', path.join(dir, 'beat_%02d.png'), '-vf', `scale=270:480,tile=8x${Math.ceil(list.length / 8)}:padding=6:color=0x808080`, '-frames:v', '1', path.join(OUT, `contact-sheet-${tag}.png`)]);
      await run('ffmpeg', ['-v', 'error', '-y', '-framerate', '1', '-i', path.join(dir, 'beat_%02d.png'), '-vf', 'scale=360:640:flags=area,tile=6x2:padding=8:color=0x808080', path.join(dir, 'phone_%d.png')]);
      console.log('sheet', tag, list.length, 'frames');
    } else if (mode === 'frames') {
      const dir = path.join(QCDIR, 'frames'); fs.mkdirSync(dir, { recursive: true });
      for (const s of rest) fs.writeFileSync(path.join(dir, `t_${Number(s).toFixed(3)}.png`), await shot(page, Number(s)));
    } else if (mode === 'qc') {
      const res = await page.evaluate(async ({ NFR, FPS }) => {
        const QC = window.QC; QC.on = true; QC.scale = {};
        const frames = [];
        for (let f = 0; f < NFR; f++) {
          window.seek(f / FPS);
          frames.push({ f, text: QC.text.map(x => ({ n: x.name, b: x.box.map(v => Math.round(v)), s: x.size })), prod: QC.prod.map(x => ({ n: x.name, b: x.box.map(v => Math.round(v)) })) });
        }
        return { scale: QC.scale, frames, events: window.EVENTS, B: window.BEATS.B, HB: window.BEATS.HB };
      }, { NFR, FPS });
      fs.writeFileSync(path.join(QCDIR, 'qc_render.json'), JSON.stringify(res));
      console.log('qc frames', res.frames.length, 'max scales', JSON.stringify(res.scale));
    } else if (mode === 'video' || mode === 'final') {
      const out = path.join(QCDIR, 'video_only.mp4');
      const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
        '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '16',
        '-pix_fmt', 'yuv420p', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-movflags', '+faststart', out],
        { stdio: ['pipe', 'inherit', 'inherit'] });
      const done = new Promise((res, rej) => ff.on('close', c => c === 0 ? res() : rej(new Error('ffmpeg ' + c))));
      const t0 = Date.now();
      for (let f = 0; f < NFR; f++) {
        const buf = await shot(page, f / FPS);
        if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
        if (f % 60 === 0) console.log(`frame ${f}/${NFR} ${((Date.now() - t0) / 1000).toFixed(0)}s`);
      }
      ff.stdin.end(); await done;
      console.log('wrote', out);
      if (mode === 'final') {
        const fin = path.join(OUT, (rest[0] || 'mashtal-abuali-reel') + '.mp4');
        await run('ffmpeg', ['-v', 'error', '-y', '-i', out, '-i', path.join(QCDIR, 'mix_final.wav'), '-map', '0:v', '-map', '1:a',
          '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-movflags', '+faststart', '-shortest', fin]);
        console.log('wrote', fin);
      }
    }
  } finally { await browser.close(); srv.close(); }
}
main().catch(e => { console.error(e); process.exit(1); });
