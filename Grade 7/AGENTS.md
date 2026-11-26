# Motion studio

This folder is a reusable motion design studio. A **film** is an HTML page in `films/<name>/` that paints any
frame from a time `t`; `render.mjs` screenshots every frame with Playwright and encodes an MP4 with ffmpeg.
No brand or video has been chosen yet. The brief arrives in a later chat: start from "New film workflow" below.
`AGENTS.md` mirrors this file. Keep them identical: after editing one, copy it over the other.

# Motion studio rules

## Render contract
- Every film is a pure function of time: `window.seek(t)` paints frame t.
- No CSS transitions, no setTimeout, no requestAnimationFrame in render mode, no state carried between frames. Seeded noise only (mulberry32), never Math.random.
- Render with `node render.mjs`, encode H.264 yuv420p, CRF 16.

## Look
- Banned defaults: centered title on gradient, everything fading in, corner labels and frame borders, glow on UI chrome, generic particle bursts.
- One display face, one UI face. One accent color unless the brief says otherwise.
- Every 2 to 4 seconds something new must happen on screen.

## Sound
- Score and SFX are synthesized in code unless a track is supplied.
- Place hits on the measured beat grid (`beats.json`). Loudness -14 LUFS.

## Assets
1. Websites → Playwright
   - Open the site in a headless browser and scroll to the bottom so lazy-loaded images appear.
   - Collect every image, CSS background image, video and social share image (og:image, twitter:image).
   - Strip resize parameters from image URLs (e.g. `_800x`, `-300x200`, `?w=`) to download full-size originals, not thumbnails.
   - Logo priority: SVG first, then the app icon, then the largest PNG.
   - Also capture real screenshots of key sections at 2x device scale.
   - Use the brand's real logo, colors, fonts and screenshots. Never redraw the UI.
2. Instagram, Facebook, TikTok, YouTube → command-line tools
   - `yt-dlp` for videos and reels.
   - `gallery-dl` for photo posts and profile pictures.

## Loop before you show me anything
1. Render one frame per beat as a contact sheet and LOOK at it.
2. Score it 1–10 on: hook in first 2s, readability at phone size, motion quality, variety, brand accuracy, sound sync.
3. Fix the 3 worst problems. Repeat until every score is 8+.
4. Only then do the full render.

# Studio tools

Run everything from the project root. Paths may be a film folder or its `index.html`.

| Command | Purpose |
|---|---|
| `node tools/capture.mjs <url> <name>` | Collect brand assets into `assets/<name>/` (`images/ videos/ logos/ screenshots/ fonts/ social/`) and write `manifest.json` (source URL, type, dimensions, plus `logo`, `colors`, `fonts`). Social URLs (Instagram/Facebook/TikTok/YouTube) go to yt-dlp + gallery-dl. Options: `--out dir`, `--max 400`, `--limit 30`, `--cookies-from-browser chrome`, `--no-screens`, `--keep-banners`, `--viewport 1440x900`. |
| `node render.mjs <film.html> <out.mp4>` | Render the film: `window.seek(t)` per frame → ffmpeg → H.264 yuv420p CRF 16 + AAC, with the film's audio muxed. Options: `--fps 30 --width 1920 --height 1080 --duration s --start s --audio file\|none --crf 16 --preset slow --workers 2 --format png\|jpeg --hashes file --strict`. Reports render-contract violations (Math.random, rAF/timers/clock reads during render, running CSS animations). |
| `node tools/contact-sheet.mjs <film.html>` | One frame per measured beat in a labelled grid → `<film>/contact-sheet.png`. Options: `--out file --offset s --every n --max 48 --cols n --tile 400`. |
| `python tools/audio.py synth --duration S --out films/<name>/audio.wav [--sfx sfx.json]` | Synthesize score + SFX, normalize to -14 LUFS (peak ≤ -1 dBFS), write `beats.json` measured with librosa. Options: `--bpm 120 --key A --mode minor\|major --style pulse\|minimal\|ambient --seed 1 --lufs -14 --beats path`. |
| `python tools/audio.py track <file> --out films/<name>/audio.wav [--start s --duration s --sfx sfx.json]` | Supplied track: trim, add SFX, normalize to -14 LUFS, measure `beats.json`. |
| `python tools/audio.py analyze <file>` | Measure only: write `beats.json` for an existing audio file. |
| `node tools/check-determinism.mjs <film.html>` | Render every frame in order and again in shuffled order and compare hashes (catches state carried between frames). `--against hashes.txt` also compares with a `render.mjs --hashes` file. |
| `node tools/serve.mjs [port]` | Serve the project root (default port 8787) for previewing films at `http://127.0.0.1:8787/films/<name>/`. Space play/pause, ←/→ step one frame, Shift+←/→ one second, Home restart, `?t=1.5` opens paused at 1.5 s. Films need http, not `file://`. |
| `films/_template/` | Starter film that already follows the contract. Copy it for every new film. |

npm shortcuts: `npm run render -- <film> <out>`, `npm run sheet -- <film>`, `npm run capture -- <url> <name>`,
`npm run determinism -- <film>`, `npm run serve`.

# How a film works (the contract in code)

A film folder holds `index.html` (DOM + CSS tokens), `film.js` (scenes and `paint`), `lib.js` (runtime, don't edit
per film), `audio.wav` + `beats.json` (from `tools/audio.py`) and optionally `sfx.json`.

```js
import { createFilm, rand, noise1, prog, ease, pulse, beatInfo, stepAt } from './lib.js';
createFilm({
  fps: 30, width: 1920, height: 1080,
  audio: 'audio.wav', beats: 'beats.json',  // duration defaults to beats.json duration
  async setup(ctx) { /* build DOM, preload/decode images, read ctx.beats/downbeats/onsets */ },
  paint(t, ctx) { /* set EVERY animated style from t alone */ },
});
```

- `createFilm` defines `window.FILM` (`fps, width, height, duration, audio, beats`), `window.filmReady` (beats loaded,
  `setup` done, fonts ready) and `window.seek(t)`. `render.mjs` loads the page with `?render=1`, waits for
  `filmReady`, then calls `seek(t)` for each frame, in parallel pages and out of order.
- `paint(t)` must not depend on the previous frame. Compute any "history" from the beat list (see the template's
  tile flips). If `paint` changes an image source, await `img.decode()` (return a promise). Preload images in `setup`
  with `loadImages()`.
- Randomness: `rand(seed, i, …)` (stateless), `mulberry32(seed)` (only in `setup`), `noise1/noise2(seed, x)`.
- Timing helpers: `prog(t, start, dur, ease.outExpo)`, `pulse(beats, t, decay)`, `beatInfo(beats, t)`,
  `stepAt(beats, t)`, `nearestBeat(beats, x)`. Every cut, hit and reveal should land on `ctx.beats`/`ctx.downbeats`.
- The template CSS forces `transition: none; animation: none; will-change: auto` on everything. Keep it.
  `will-change: transform` makes Chrome cache a layer's raster at the first scale it painted, so pixels depend on
  frame order. The smoke test caught this.
- Hide inactive scenes with `display: none`, never `visibility: hidden` on a container. A child that `paint` set to
  `visibility: visible` on an earlier frame shows through a hidden parent. The smoke test caught this too.
  In general, any style `paint` sets in one branch must be reset (or its container removed) in the others.
- Size with `vmin` units so the film works at any `--width/--height` (e.g. 1080×1920 vertical).
- Fonts: put brand font files in `assets/<brand>/fonts/` and declare `@font-face` in the film's `<style>` with
  `url("../../assets/<brand>/fonts/...")`. Set `--display` and `--ui`. `document.fonts.ready` is awaited before render.
- Video inside a film: Playwright's Chromium cannot decode H.264, and `<video>` seeking is not frame-exact. Convert
  clips to an image sequence and pick the frame from `t`:
  `ffmpeg -i assets/<brand>/videos/x.mp4 -vf fps=30,scale=1920:-2 -q:v 3 films/<name>/clips/x/%04d.jpg`

# New film workflow

1. `Copy-Item -Recurse films/_template films/<name>` (PowerShell). Delete the copied `audio.wav`, `beats.json` and `contact-sheet.png`.
2. Assets: `node tools/capture.mjs <brand url> <brand>`. Read `assets/<brand>/manifest.json` (logo, colors, fonts),
   look at `screenshots/`, and use real files only. Never redraw UI.
3. Sound: `python tools/audio.py synth --duration <s> --bpm <n> --style <s> --out films/<name>/audio.wav`.
   Read `beats.json`, write `films/<name>/sfx.json` with hits on measured `beat`/`downbeat` indices, and run synth again
   with `--sfx` (same seed gives the same music and the same grid).
4. Build scenes in `film.js`: a new event every 2–4 s, cuts on beats, one accent colour, no banned defaults.
5. Loop: `node tools/contact-sheet.mjs films/<name>`, open the PNG and score it (hook in first 2 s, readability at
   phone size, motion quality, variety, brand accuracy, sound sync). Fix the 3 worst. Repeat until all are 8+.
   Use `--offset 0.15` to see post-hit poses and `node tools/serve.mjs` to watch motion.
6. `node tools/check-determinism.mjs films/<name> --frames 60` must say identical.
7. `node render.mjs films/<name> out/<name>.mp4 --strict`, then verify:
   `ffprobe -v error -show_entries stream=codec_name,pix_fmt,width,height,r_frame_rate -of compact out/<name>.mp4`

# Layout

```
render.mjs                  frame renderer (root, per the spec)
tools/capture.mjs           brand asset capture
tools/contact-sheet.mjs     beat contact sheet
tools/audio.py              score + SFX synth, -14 LUFS, beats.json
tools/check-determinism.mjs determinism check
tools/serve.mjs             preview server
tools/lib/studio.mjs        shared Node helpers (server, film loader, contract guard, encoder, worker pool)
films/_template/            starter film (index.html, film.js, lib.js, sfx.json, placeholder 3 s audio.wav/beats.json)
assets/<brand>/             captured brand assets + manifest.json
out/                        final renders (create as needed)
test/                       smoke test outputs + capture fixture (see test/SMOKE.md)
```

# Environment (Windows 10, PowerShell)

Node 26 (+ Playwright 1.64 Chromium), ffmpeg 9.0 (`Gyan.FFmpeg` via winget), Python 3.12 with numpy, librosa 1.0,
soundfile, pyloudnorm, scipy, and yt-dlp and gallery-dl (pip, on PATH). A shell that was open before installation
needs its PATH refreshed:
`$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')`.
Rendering runs at roughly 12 fps at 1080p with 2 workers on this 4-core machine (a 30 s film takes about 75 s plus encode).
Use `--format jpeg` for quick drafts and PNG (the default) for finals. Beat times have about 12 ms resolution. With the `ambient`
style (no drums), librosa may lock to half tempo: check `tempo` in `beats.json`.
