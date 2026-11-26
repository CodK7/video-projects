#!/usr/bin/env node
// node test/smoke.mjs
// End-to-end studio check, no brand involved:
//   1. 3-second test track with tools/audio.py (films/_template/score.json)
//   2. render films/_template → test/smoke.mp4        (1 worker)
//   3. render again           → test/smoke-run2.mp4   (6 workers, frames rendered out of order)
//   4. determinism: per-frame PNG hashes of both runs identical, decoded MP4 frames identical
//   5. ffprobe: H.264 / yuv420p / 1920x1080 / 30 fps, AAC audio; loudness of the muxed audio
//   6. contact sheet → test/smoke-contact.png
// Writes test/smoke-report.md and test/smoke-report.json. Exit code 1 if any check fails.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PROJECT_ROOT } from '../tools/lib/server.mjs';

const T = (...p) => path.join(PROJECT_ROOT, 'test', ...p);
const film = path.join(PROJECT_ROOT, 'films', '_template');
const py = process.platform === 'win32' ? 'py' : 'python3';
const results = [];
const timings = {};

function run(label, cmd, argv, { capture = false } = {}) {
  console.log(`\n▶ ${label}\n  $ ${[cmd, ...argv].map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}`);
  const t0 = Date.now();
  const r = spawnSync(cmd, argv, { cwd: PROJECT_ROOT, encoding: 'utf8', stdio: capture ? 'pipe' : 'inherit', maxBuffer: 64 << 20 });
  timings[label] = (Date.now() - t0) / 1000;
  if (r.status !== 0) {
    if (capture) process.stderr.write(r.stderr || '');
    throw new Error(`${label} failed (exit ${r.status})`);
  }
  return r;
}
function check(label, ok, detail = '') {
  results.push({ label, ok: !!ok, detail: String(detail) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
}
const rel = (p) => path.relative(PROJECT_ROOT, p).split(path.sep).join('/');

fs.mkdirSync(T(), { recursive: true });
for (const f of ['smoke.mp4', 'smoke-run2.mp4', 'smoke-hashes-1.json', 'smoke-hashes-2.json', 'smoke-contact.png']) fs.rmSync(T(f), { force: true });

// 1 ─ audio
run('audio: 3 s test track', py, ['tools/audio.py', 'films/_template/score.json']);
const beats = JSON.parse(fs.readFileSync(path.join(film, 'beats.json'), 'utf8'));
const wavInfo = JSON.parse(run('ffprobe audio.wav', 'ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,sample_rate,channels:format=duration', '-of', 'json', path.join(film, 'audio.wav')], { capture: true }).stdout);
const wavDur = Number(wavInfo.format.duration);

// 2 + 3 ─ render twice with different worker counts
run('render #1 (1 worker)', process.execPath, ['render.mjs', 'films/_template', 'test/smoke.mp4', '--workers', '1', '--hashes', 'test/smoke-hashes-1.json', '--strict']);
run('render #2 (6 workers)', process.execPath, ['render.mjs', 'films/_template', 'test/smoke-run2.mp4', '--workers', '6', '--hashes', 'test/smoke-hashes-2.json', '--strict']);

// 6 ─ contact sheet
run('contact sheet', process.execPath, ['tools/contact-sheet.mjs', 'films/_template', '--out', 'test/smoke-contact.png']);

console.log('\n── checks');
check('test track is 3 s', Math.abs(wavDur - 3) < 0.01, `${wavDur.toFixed(3)} s, ${wavInfo.streams[0].sample_rate} Hz, ${wavInfo.streams[0].channels} ch`);
check('track at -14 LUFS (audio.py measure)', Math.abs(beats.loudness.integrated_lufs + 14) <= 0.1, `${beats.loudness.integrated_lufs} LUFS, ${beats.loudness.true_peak_dbtp} dBTP`);
check('beats measured with librosa', beats.beats.length >= 5 && /librosa/.test(beats.measure.method), `${beats.beats.length} beats @ ${beats.bpm} bpm · ${beats.measure.method} · median err ${beats.measure.median_error_ms} ms`);

// 4 ─ determinism
const h1 = JSON.parse(fs.readFileSync(T('smoke-hashes-1.json'), 'utf8'));
const h2 = JSON.parse(fs.readFileSync(T('smoke-hashes-2.json'), 'utf8'));
const diff = h1.frames.map((h, i) => (h !== h2.frames[i] ? i : -1)).filter((i) => i >= 0);
check('90 frames rendered per run', h1.frames.length === 90 && h2.frames.length === 90, `${h1.frames.length} / ${h2.frames.length}`);
check('frames identical across runs (PNG sha256)', diff.length === 0 && h1.frames.length === h2.frames.length, diff.length ? `${diff.length} differ, first ${diff[0]}` : 'all 90 match, 1 worker vs 6 workers');
check('frames not all the same (film actually moves)', new Set(h1.frames).size > 60, `${new Set(h1.frames).size} unique frames`);
const fmd5 = (f) => run(`framemd5 ${path.basename(f)}`, 'ffmpeg', ['-v', 'error', '-i', f, '-map', '0:v', '-f', 'framemd5', '-'], { capture: true }).stdout
  .split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(',').pop().trim());
const m1 = fmd5(T('smoke.mp4')), m2 = fmd5(T('smoke-run2.mp4'));
check('decoded MP4 frames identical across runs', m1.length === 90 && m1.every((h, i) => h === m2[i]), `${m1.length} decoded frames compared`);

// 5 ─ format
const probe = JSON.parse(run('ffprobe smoke.mp4', 'ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', T('smoke.mp4')], { capture: true }).stdout);
const v = probe.streams.find((s) => s.codec_type === 'video');
const a = probe.streams.find((s) => s.codec_type === 'audio');
check('video codec H.264', v?.codec_name === 'h264', `${v?.codec_name} (${v?.profile})`);
check('pixel format yuv420p', v?.pix_fmt === 'yuv420p', v?.pix_fmt);
check('1920x1080 @ 30 fps', v?.width === 1920 && v?.height === 1080 && v?.r_frame_rate === '30/1', `${v?.width}x${v?.height} @ ${v?.r_frame_rate}`);
check('BT.709 color tags', v?.color_space === 'bt709' && v?.color_primaries === 'bt709' && v?.color_transfer === 'bt709', `${v?.color_space}/${v?.color_primaries}/${v?.color_transfer}, ${v?.color_range}`);
check('audio muxed (AAC 48 kHz)', a?.codec_name === 'aac' && a?.sample_rate === '48000', a ? `${a.codec_name} ${a.sample_rate} Hz ${a.channels} ch` : 'no audio stream');
check('duration 3 s', Math.abs(Number(probe.format.duration) - 3) < 0.05, `${Number(probe.format.duration).toFixed(3)} s`);
const crf = /x264 - core[^\0]*?crf=([\d.]+)/.exec(fs.readFileSync(T('smoke.mp4')).toString('latin1'))?.[1]; // x264 writes its settings into the stream
check('encoded at CRF 16', Number(crf) === 16, crf ? `x264 crf=${crf}` : 'crf not found in SEI');
const ebur = run('loudness of muxed audio', 'ffmpeg', ['-hide_banner', '-nostats', '-i', T('smoke.mp4'), '-map', '0:a', '-af', 'ebur128=peak=true', '-f', 'null', '-'], { capture: true }).stderr;
const lufs = Number(/I:\s+(-?[\d.]+) LUFS/.exec(ebur.split('Summary:').pop())?.[1]);
check('muxed audio ≈ -14 LUFS (ffmpeg ebur128)', Math.abs(lufs + 14) <= 0.5, `${lufs} LUFS`);
check('contact sheet written', fs.existsSync(T('smoke-contact.png')), 'test/smoke-contact.png');

// report
const failed = results.filter((r) => !r.ok).length;
const size = (f) => `${(fs.statSync(T(f)).size / 1024).toFixed(0)} KB`;
const md = [
  '# Smoke test',
  '',
  `${new Date().toISOString()} · ${failed ? `**${failed} FAILED**` : `**all ${results.length} checks passed**`}`,
  '',
  '| | Check | Result |',
  '|---|---|---|',
  ...results.map((r) => `| ${r.ok ? 'PASS' : 'FAIL'} | ${r.label} | ${r.detail.replace(/\|/g, '\\|')} |`),
  '',
  '## Outputs',
  `- \`test/smoke.mp4\` (${size('smoke.mp4')}): render #1, 1 worker`,
  `- \`test/smoke-run2.mp4\` (${size('smoke-run2.mp4')}): render #2, 6 workers`,
  '- `test/smoke-hashes-1.json`, `test/smoke-hashes-2.json`: sha256 of every frame PNG',
  '- `test/smoke-contact.png`: one frame per beat',
  `- test track: \`${rel(path.join(film, 'audio.wav'))}\` + \`beats.json\` (from \`films/_template/score.json\`)`,
  '',
  '## Timings',
  ...Object.entries(timings).map(([k, s]) => `- ${k}: ${s.toFixed(1)} s`),
  '',
].join('\n');
fs.writeFileSync(T('smoke-report.md'), md);
fs.writeFileSync(T('smoke-report.json'), JSON.stringify({ date: new Date().toISOString(), passed: results.length - failed, failed, results, timings }, null, 2));
console.log(`\n${results.length - failed}/${results.length} checks passed → test/smoke-report.md`);
process.exit(failed ? 1 : 0);
