# Smoke test: 2026-11-05: PASS

Re-run any time: `powershell -ExecutionPolicy Bypass -File test/smoke.ps1`

| Check | Result |
|---|---|
| `tools/audio.py synth --duration 3` | `test/smoke.wav`, 3.000 s, -14.01 LUFS, peak -1.0 dBFS, measured tempo 120.19 BPM, 7 beats, 6 SFX on measured beats (`test/beats.json`) |
| Render `films/_template` → `test/smoke.mp4` | 90 frames, 1920×1080 @ 30 fps, ~10 s, render contract clean (`--strict`) |
| Contact sheet | `test/contact-sheet.png`, one frame per measured beat (7) |
| Determinism: render twice | frame hashes 90/90 identical; MP4 files byte-identical (sha256); decoded framemd5 identical |
| Determinism: shuffled order | `tools/check-determinism.mjs`: sequential vs shuffled identical, and identical to run 1 |
| ffprobe | video `h264` High, `yuv420p`, bt709, 30/1, 3.000 s · audio `aac` LC 48 kHz stereo, 3.000 s |
| Loudness in the MP4 (ffmpeg ebur128) | I: -14.0 LUFS |

## Bugs the determinism check caught (fixed in the template, documented in CLAUDE.md)
1. `will-change: transform` on the headline letters: Chrome cached the layer raster at the first scale it saw, so
   the headline's pixels depended on frame order. The template CSS now forces `will-change: auto`.
2. Scenes were hidden with `visibility: hidden`. The typing caret had been set to `visibility: visible` and leaked
   into scene B. Scenes are now hidden with `display: none`.

## Capture shakedown (brand-free local fixture)
`test/fixtures/site/` served locally → `test/capture-fixture/`:
- Resize parameters stripped: `photo-300x200.png` → `photo.png` (1600×1000), `hero_800x.png` → `hero.png` (2400×1200), `thumb.png?w=200&h=100` → `thumb.png` (1200×600)
- Lazy image below a 2400 px spacer collected after scrolling; CSS background, video + poster, og:image, apple-touch-icon and favicon collected; 1×1 tracking pixel dropped
- Logo: inline SVG chosen first (`logos/logo.svg`, CSS fills baked in)
- Colors (`#2b59ff` from CSS vars and buttons), fonts and 5 screenshots at 2x recorded in `manifest.json`

## Files
- `smoke.mp4`, `smoke-run2.mp4`: the two renders
- `hashes-run1.txt`, `hashes-run2.txt`: per-frame sha1 of the PNG frames
- `smoke.wav`, `beats.json`: the test track and its measured grid
- `contact-sheet.png`
- `smoke.ps1`: the test script
