#!/usr/bin/env node
// test/smoke.mjs: end-to-end check of the studio pipeline on films/_template (no brand involved).
//
//   node test/smoke.mjs
//
// 1. tools/audio.py makes a 3 s test track + beats.json for the template
// 2. render.mjs renders the template twice: once on 1 page in frame order, once on 4 pages out of order
// 3. determinism: per-frame PNG hashes, decoded-frame md5s and the MP4 bytes must match across the two runs
//    (run 2 never shows a page two consecutive frames, so a match also proves no state carries over)
// 4. ffprobe: H.264 High, yuv420p, 1920x1080, 30 fps, 90 frames, BT.709, AAC 48 kHz
// 5. loudness of the WAV and of the MP4's audio via ffmpeg ebur128 (independent of audio.py's meter)
// 6. supersampled master: 2x frames (3840x2160) at 60 fps + --also 1920x1080 from the same pass; the 1x file
//    must match the 2x frames Lanczos-downscaled (PSNR), i.e. the capture really is 2x, not upscaled 1x
// 7. contact sheet + AGENTS.md == CLAUDE.md
// Outputs land in test/ (smoke.mp4, smoke-run2.mp4, smoke-contact.png, smoke-report.md, ...).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT, PY, run, ffprobe } from '../tools/lib/proc.mjs';

const T = path.join(ROOT, 'test');
const FILM = path.join(ROOT, 'films', '_template');
const out = (f) => path.join(T, f);
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };
const step = async (label, cmd, args) => {
  console.log(`\n== ${label}\n$ ${cmd} ${args.map((a) => (/[\s]/.test(a) ? `"${a}"` : a)).join(' ')}`);
  const t0 = Date.now();
  const r = await run(cmd, args, { cwd: ROOT, echo: true });
  if (r.code !== 0) { check(label, false, `exit ${r.code}`); finish(); }
  return { ...r, secs: (Date.now() - t0) / 1000 };
};
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const ebur = async (f) => {
  const r = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', f, '-filter_complex', 'ebur128=peak=true', '-f', 'null', '-']);
  const last = (re) => { const m = [...r.stderr.matchAll(re)]; return m.length ? parseFloat(m[m.length - 1][1]) : NaN; };
  return { I: last(/I:\s+(-?[\d.]+) LUFS/g), TP: last(/Peak:\s+(-?[\d.]+) dBFS/g) };
};

for (const f of ['smoke.mp4', 'smoke.mp4.frames.json', 'smoke-run2.mp4', 'smoke-run2.mp4.frames.json', 'smoke-2x.mp4', 'smoke-2x-1080.mp4', 'smoke-contact.png', 'smoke-report.md', 'smoke-audio.wav', 'smoke-beats.json']) fs.rmSync(out(f), { force: true });

// 1. audio
const a = await step('audio.py: 3 s test track', PY, ['tools/audio.py', 'films/_template/score.json', '--duration', '3']);
const beats = JSON.parse(fs.readFileSync(path.join(FILM, 'beats.json'), 'utf8'));
fs.copyFileSync(path.join(FILM, 'audio.wav'), out('smoke-audio.wav'));
fs.copyFileSync(path.join(FILM, 'beats.json'), out('smoke-beats.json'));
const wav = await ebur(path.join(FILM, 'audio.wav'));
check('track is 3 s with 6 measured beats at 120 bpm', beats.duration === 3 && beats.beats.length === 6 && Math.abs(beats.bpm - 120) < 0.5, `${beats.beats.length} beats @ ${beats.bpm} bpm, max drift ${beats.measured.maxDriftMs} ms`);
check('track loudness -14 LUFS (ffmpeg ebur128)', Math.abs(wav.I + 14) <= 0.2, `I ${wav.I} LUFS, true peak ${wav.TP} dBTP; audio.py says ${beats.loudness.integratedLUFS}`);

// 2. two renders
const r1 = await step('render 1: 1 page, frames in order', 'node', ['render.mjs', 'films/_template', 'test/smoke.mp4', '--workers', '1', '--hash', '--strict']);
const r2 = await step('render 2: 4 pages, frames out of order', 'node', ['render.mjs', 'films/_template', 'test/smoke-run2.mp4', '--workers', '4', '--hash', '--strict']);
check('renders finished without contract warnings', !/! contract|! page error/.test(r1.stdout + r1.stderr + r2.stdout + r2.stderr), `${r1.secs.toFixed(1)} s and ${r2.secs.toFixed(1)} s`);

// 3. determinism
const h1 = JSON.parse(fs.readFileSync(out('smoke.mp4.frames.json'), 'utf8'));
const h2 = JSON.parse(fs.readFileSync(out('smoke-run2.mp4.frames.json'), 'utf8'));
const diff = h1.hashes.map((h, i) => (h !== h2.hashes[i] ? i : -1)).filter((i) => i >= 0);
check('captured frames identical across runs', h1.frames === h2.frames && diff.length === 0, `${h1.frames} frames, ${diff.length} differ${diff.length ? `: ${diff.slice(0, 10).join(',')}` : ''}`);
const md5 = async (f) => (await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', f, '-map', '0:v', '-f', 'framemd5', '-'])).stdout.split('\n').filter((l) => l && !l.startsWith('#'));
const [m1, m2] = [await md5(out('smoke.mp4')), await md5(out('smoke-run2.mp4'))];
check('decoded video frames identical (framemd5)', m1.length === 90 && m1.join() === m2.join(), `${m1.length} vs ${m2.length} frames`);
check('MP4 files byte-identical', sha(out('smoke.mp4')) === sha(out('smoke-run2.mp4')), sha(out('smoke.mp4')).slice(0, 16));
const distinct = new Set(h1.hashes).size;
check('frames actually change over time', distinct > 60, `${distinct} distinct of ${h1.frames}`);

// 4. ffprobe
const p = await ffprobe(out('smoke.mp4'));
const v = p.streams.find((s) => s.codec_type === 'video');
const au = p.streams.find((s) => s.codec_type === 'audio');
const nb = (await run('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', out('smoke.mp4')])).stdout.trim();
check('H.264 (High) yuv420p', v.codec_name === 'h264' && v.pix_fmt === 'yuv420p' && v.profile === 'High', `${v.codec_name} ${v.profile} ${v.pix_fmt}`);
check('1920x1080 @ 30 fps, 90 frames, 3.0 s', v.width === 1920 && v.height === 1080 && v.r_frame_rate === '30/1' && nb === '90', `${v.width}x${v.height} ${v.r_frame_rate} ${nb} frames ${(+p.format.duration).toFixed(3)} s`);
check('BT.709 tagged, limited range', v.color_space === 'bt709' && v.color_primaries === 'bt709' && v.color_transfer === 'bt709' && v.color_range === 'tv', `${v.color_space}/${v.color_primaries}/${v.color_transfer} ${v.color_range}`);
check('AAC audio 48 kHz stereo muxed', au && au.codec_name === 'aac' && au.sample_rate === '48000' && au.channels === 2, au ? `${au.codec_name} ${au.sample_rate} Hz ${au.channels} ch` : 'no audio');
const mp4 = await ebur(out('smoke.mp4'));
check('MP4 audio loudness -14 LUFS', Math.abs(mp4.I + 14) <= 0.3, `I ${mp4.I} LUFS, true peak ${mp4.TP} dBTP`);

// 5. supersampled dual output
await step('render 3: 2x frames at 60 fps + --also 1x, same pass', 'node', ['render.mjs', 'films/_template', 'test/smoke-2x.mp4',
  '--width', '3840', '--height', '2160', '--fps', '60', '--end', '1', '--also', 'test/smoke-2x-1080.mp4',
  '--preset', 'veryfast', '--crf', '12', '--x264-params', 'aq-mode=3:deblock=-1,-1:keyint=120:min-keyint=60', '--strict']);
const vid = async (f) => (await ffprobe(out(f))).streams.find((s) => s.codec_type === 'video');
const [m2x, m1x] = [await vid('smoke-2x.mp4'), await vid('smoke-2x-1080.mp4')];
const tagged = (s) => s.pix_fmt === 'yuv420p' && s.color_space === 'bt709' && s.color_primaries === 'bt709' && s.color_transfer === 'bt709' && s.r_frame_rate === '60/1';
check('2x master 3840x2160 + --also 1920x1080, both 60 fps yuv420p BT.709', m2x.width === 3840 && m2x.height === 2160 && m1x.width === 1920 && m1x.height === 1080 && tagged(m2x) && tagged(m1x),
  `${m2x.width}x${m2x.height} ${m2x.r_frame_rate} / ${m1x.width}x${m1x.height} ${m1x.r_frame_rate}`);
const ps = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', out('smoke-2x.mp4'), '-i', out('smoke-2x-1080.mp4'), '-lavfi',
  '[0:v]scale=1920:1080:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p[a];[1:v]format=yuv420p[b];[a][b]psnr', '-f', 'null', '-']);
const psnr = parseFloat((ps.stderr.match(/average:([\d.]+|inf)/) || [])[1]);
check('--also file = the 2x frames downscaled (PSNR >= 40 dB)', psnr >= 40 || ps.stderr.includes('average:inf'), `PSNR ${psnr} dB`);

// 6. contact sheet + docs
await step('contact sheet', 'node', ['tools/contact-sheet.mjs', 'films/_template', '--out', 'test/smoke-contact.png']);
check('contact sheet written', fs.existsSync(out('smoke-contact.png')) && fs.statSync(out('smoke-contact.png')).size > 10000);
check('AGENTS.md matches CLAUDE.md', fs.readFileSync(path.join(ROOT, 'AGENTS.md'), 'utf8') === fs.readFileSync(path.join(ROOT, 'CLAUDE.md'), 'utf8'));

finish();

function finish() {
  const failed = results.filter((r) => !r.ok);
  const md = [
    '# Smoke test report', '',
    `Run: ${new Date().toISOString()}  ·  film: films/_template  ·  command: \`node test/smoke.mjs\``, '',
    '| Check | Result | Detail |', '|---|---|---|',
    ...results.map((r) => `| ${r.name} | ${r.ok ? 'PASS' : '**FAIL**'} | ${r.detail} |`), '',
    `**${failed.length ? `${failed.length} FAILED` : `All ${results.length} checks passed`}**`, '',
    'Files: `smoke.mp4` (render 1), `smoke-run2.mp4` (render 2), `*.frames.json` (per-frame sha256), `smoke-contact.png`, `smoke-audio.wav`, `smoke-beats.json`.', '',
  ].join('\n');
  fs.writeFileSync(out('smoke-report.md'), md);
  console.log(`\n${failed.length ? `${failed.length} check(s) FAILED` : `all ${results.length} checks passed`}  ->  test/smoke-report.md`);
  process.exit(failed.length ? 1 : 0);
}
