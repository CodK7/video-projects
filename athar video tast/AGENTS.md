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

## Studio tools

Run everything from the project root. Each tool prints its full option list at the top of its source file.

| Command | Purpose |
|---|---|
| `node tools/capture.mjs <url> <name>` | Brand assets → `assets/<name>/` + `manifest.json` (every file's source URL, type, dimensions; chosen `logo`, `brand.colors`, `brand.fonts`). Websites go through Playwright (scroll, full-size originals, backgrounds, video, og/twitter images, icons, 2x screenshots of each section + mobile). Instagram/Facebook/TikTok/YouTube URLs go to yt-dlp (videos, reels) and gallery-dl (photo posts, profile pictures). Options: `--limit N`, `--no-screenshots`, `--no-mobile`, `--out <dir>`; `--cookies-from-browser chrome` for login-walled social posts, only when the user asks for it. |
| `py tools/audio.py films/<name>/score.json` | Synthesized score + SFX → `audio.wav` (48 kHz, -14 LUFS, true peak ≤ -1 dBTP), `beats.json` (beats measured with librosa, downbeats, sections, SFX cue times, loudness envelope) and `stems/`. Use a supplied song with `--track song.mp3`. Spec keys and flags are documented in the file header. |
| `node render.mjs <film.html\|film-dir> <out.mp4>` | Final render: calls `window.seek(t)` per frame in headless Chromium, pipes to ffmpeg, muxes the film's audio, H.264 yuv420p CRF 16 (BT.709). Defaults 30 fps, 1920×1080: `--fps`, `--width`, `--height`, `--scale 2` (4K). Also `--from/--to` (partial), `--strict` (fail on contract violations), `--hashes <file>` (per-frame sha256), `--workers N`. |
| `node tools/contact-sheet.mjs <film.html\|film-dir>` | One frame per beat in a labelled grid → `<film-dir>/contact-sheet.png`. Thumbnails are 390 px wide ≈ a phone screen, so this is the readability check. `--source downbeats\|sfx\|half`, `--every 0.5`, `--times 0,1.2`, `--out <png>`. |
| `films/_template/` | Starter film that follows the render contract. Copy it to `films/<name>/`. `runtime.js` = film runtime (do not edit per film), `film.js` = `setup()` + `render(t)`, `index.html` = stage + CSS tokens, `score.json` = audio spec. |
| `node tools/serve.mjs` | Live preview at `http://127.0.0.1:8080/films/<name>/`: Space play/pause, ←/→ frame step, `?t=1.5` start time, `?debug` shows t / frame / beat. |
| `node test/smoke.mjs` | Studio self-test: 3 s track → render twice → frames identical → ffprobe → contact sheet. Report in `test/smoke-report.md`. |
| `node test/capture-test.mjs` | Capture self-test against the local fixture site `test/fixtures/site/` (no network). |

### Making a film (once the brief arrives)
1. `node tools/capture.mjs <brand url> <brand>` (plus social URLs if given). Read `assets/<brand>/manifest.json` and look at `screenshots/` before designing. Real logo is `assets/<brand>/logo.*`. Fonts: `brand.fonts.files`. If a site shows a bot check, capture reports it; never try to solve it, ask the user instead.
2. Copy `films/_template` → `films/<film>`. Set `duration`, `bpm`, `style` (pulse | minimal | cinematic), `sections` and `sfx` cues in `score.json`, then `py tools/audio.py films/<film>/score.json`.
3. Write `film.js` against the beat grid; load brand fonts with `@font-face` in `index.html` (path `../../assets/<brand>/fonts/...`) and list them in `createFilm({ fonts: [...] })` so they are ready before frame 0.
4. Run the loop above with `node tools/contact-sheet.mjs films/<film>` (and `node tools/serve.mjs` to watch it in motion).
5. Final: `node render.mjs films/<film> out/<film>.mp4 --strict`.

### Film API (`films/_template/runtime.js`)
- `createFilm({ title, width, height, fps, audio, duration, fonts, setup(ctx), render(t, ctx) })` defines `window.film`, `window.ready` and `window.seek(t)`. Duration defaults to the length in `beats.json`.
- `ctx.beats` (`B`): `B.beat(n)`, `B.bar(n)` (time of beat/bar n, fractional ok), `B.index(t)` (beat position at t), `B.pulse(t, decay)` (1 on each beat, decays), `B.cue('impact', k)` (time of the k-th SFX of a type), `B.env(t, 'rms'|'low')` (measured loudness 0..1), `B.bpm`, `B.period`, `B.beats`, `B.downbeats`, `B.sfx`.
- Timing: `progress(t, start, dur, ease.outExpo)` → 0..1; easings in `ease.*`; `lerp`, `clamp`, `remap`, `smoothstep`.
- Randomness: `rand(seed, ...keys)` (stateless, same keys → same value), `noise1(x, seed)`, `noise2(x, y, seed)`, `mulberry32(seed)`.
- `render(t)` must set every animated property on every frame (frames are rendered out of order by parallel workers). Start a hit one frame early (`B.beat(n) - 1/fps`) with an ease-out so the beat frame already shows the move.
- `?render=1` is added by the tools; in that mode a guard counts `Math.random`, timers, rAF and running CSS animations and `render.mjs` warns (or fails with `--strict`).

### Environment (Windows)
- Node 24, ffmpeg 9, Python 3.14 (numpy, scipy, librosa, soundfile), yt-dlp, gallery-dl, Playwright 1.64 + Chromium.
- Run Python as `py`, not `python`. yt-dlp and gallery-dl are called as `py -m yt_dlp` / `py -m gallery_dl` (the Python Scripts folder is not on PATH).
- Arabic / RTL text: set `lang="ar"` and `dir="rtl"`, and never split Arabic words into per-letter spans (it breaks letter joining). Animate whole words or lines, or reveal with clip/mask.
- Layout: `assets/<brand>/` captured assets, `films/<film>/` film sources, `out/` final renders, `test/` self-tests.
- `AGENTS.md` is a copy of this file: after editing one, copy it over the other.
