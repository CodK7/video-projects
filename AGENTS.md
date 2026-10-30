# Motion studio rules

## Render contract
- Every film is a pure function of time: `window.seek(t)` paints frame t.
- No CSS transitions, no setTimeout, no requestAnimationFrame in render mode, no state carried between frames. Seeded noise only (mulberry32), never Math.random.
- Render with `node render.mjs`, encode H.264 yuv420p: CRF 16 for drafts, CRF 12 for delivery.
- Delivery quality: render frames at 2x the design size and downscale in the same pass (see "Delivery render" below).

## Look
- Banned defaults: centered title on gradient, everything fading in, corner labels and frame borders, glow on UI chrome, generic particle bursts.
- One display face, one UI face. One accent color unless the brief says otherwise.
- Fonts must be licensed for the film: the brand's own files, or an open licence (OFL). Never extract a proprietary face from an app or site (e.g. Anthropic Serif); pick the closest open face and say so. Keep the licence next to the file.
- Every 2 to 4 seconds something new must happen on screen.

## Sound
- Score and SFX are synthesized in code unless a track is supplied.
- Place hits on the measured beat grid (`beats.json`). Loudness -14 LUFS.
- Set `"truePeak": -1.5` in score.json: AAC encoding lifts the peak by about 0.3 dB, so -1.0 in the WAV comes out at -0.8 dBTP in the MP4.

## Assets
1. Websites → Playwright
   - Open the site in a headless browser and scroll to the bottom so lazy-loaded images appear.
   - Collect every image, CSS background image, video and social share image (og:image, twitter:image).
   - Strip resize parameters from image URLs (e.g. `_800x`, `-300x200`, `?w=`) to download full-size originals, not thumbnails.
   - Logo priority: SVG first, then the app icon, then the largest PNG. If the brand only has a raster logo, trace it to SVG (see "Logos" below); never show an upscaled raster.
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

| Command | Purpose |
|---|---|
| `node tools/capture.mjs <url> <name>` | Brand assets from a website (Playwright) or Instagram/Facebook/TikTok/YouTube/X (yt-dlp, gallery-dl) into `assets/<name>/` + `manifest.json` (source URL, type, dimensions per file). Also picks `logo.*` and records palette, CSS colour vars, fonts. Options: `--mobile`, `--full`, `--folds 6`, `--sections 12`, `--scale 2`; social: `--max 5`, `--cookies f.txt`, `--dry-run`. |
| `py tools/audio.py films/<film>/score.json` | Synthesizes music + SFX from the spec, normalizes to -14 LUFS / -1.5 dBTP (`truePeak`), writes `audio.wav` + `beats.json` (beats measured with librosa) next to the spec. `--duration`, `--bpm`, `--seed`, `--stems`; `--track song.mp3` (or `"track"` in the spec) to use a supplied track instead. |
| `node tools/contact-sheet.mjs films/<film>` | One frame per beat (first frame at/after each measured beat) in one grid → `films/<film>/review/contact.png`. `--range a:b [--every k]` for the frames between beats (pans, slams), `--times`, `--thumb 360` ≈ phone size, `--keep-frames` for full-res PNGs, `--out`. |
| `node render.mjs films/<film> out/<film>.mp4` | Final render: Playwright calls `window.seek(t)` for every frame, pipes PNGs to ffmpeg, muxes the film's audio. H.264 yuv420p BT.709 CRF 16, AAC 320k. `--fps 30 --width 1920 --height 1080` (defaults; a size above the design size renders at that device scale), `--start/--end`, `--workers N`, `--hash`, `--strict`; x264: `--preset slow --crf 16 --profile high --x264-params k=v:k=v`; `--also out-1080.mp4 [--also-width/--also-height]` = second file from the same frames (ffmpeg split, default size = design size), `--scale-flags lanczos+accurate_rnd+full_chroma_int`. Fails if a captured frame is not the output size. Encodes to `<name>.partial.mp4` and renames only after a clean finish, so a failed run never truncates the previous file (if the destination is open in a player, the new file is kept at `.partial.mp4`). Warns about contract breaks (Math.random, timers, rAF, running CSS animations). |
| `node tools/serve.mjs` | Preview server (http://127.0.0.1:5173/films/<film>/): plays with audio; Space, arrows = frame, Shift+arrows = beat, L = loop. |
| `node test/smoke.mjs` | Pipeline self-test (audio → render twice → determinism, ffprobe, loudness, 2x + `--also` at 60 fps, contact sheet) → `test/`. Run after changing any tool. |
| `node test/capture-fixture.mjs` | `capture.mjs` self-test against the local fixture site in `test/fixtures/site/`. |

`films/_template/` is the starter film. Copy it for every new film; never edit it for a brief.

## Working on a film

1. `Copy-Item -Recurse films/_template films/<film>`
2. Assets: `node tools/capture.mjs <site> <brand>` (and once per social URL). Read `assets/<brand>/manifest.json`, then LOOK at `logo.*` and `screenshots/`. Reference files from the film as `../../assets/<brand>/...`.
3. Sound: edit `films/<film>/score.json`, run `py tools/audio.py films/<film>/score.json`. Spec keys are documented at the top of `tools/audio.py` (bpm, key/scale, chords, 16-step patterns per section, sfx by `beat` index).
4. Picture: `index.html` holds the stage, fonts (`@font-face` with `url()` to files in `assets/<brand>/fonts/`, never `local()`, which falls back silently on another machine) and colour tokens; `film.js` holds `paint(t)`. Every time comes from the grid: `grid.beat(n)`, `grid.bar(n)`, `grid.hit(n)` (entrance start, 0.075 s ≈ 2 frames early so it lands on the beat), `grid.land(n, dur)` (move that ends on beat n).
5. Run the loop (rules above) with `contact-sheet.mjs`, then `render.mjs` to `out/<film>.mp4`.

## Film contract (what render.mjs expects)

- Films are opened over http from the project root with `?render=1`. `studio.js` exports `RENDER`; the preview player and its rAF only run when it is false.
- `boot({ paint, duration, width, height, fps, audio, grid, fonts })` sets `window.seek = paint` and `window.film = { duration, width, height, fps, audio, grid, ready }`. Render waits for `film.ready` (fonts listed in `fonts`, images decoded, beats.json loaded); `film.ready` rejects, and the render fails, if any `@font-face` did not load.
- `paint(t)` sets every animated property from `t` alone and may return a Promise. `<video preload="auto" muted playsinline>` is driven with `seekVideo(el, t)` (return its promise); never `.play()`. Animated GIF/WebP play on wall-clock time: convert to MP4 and seek it, or use a still.
- Use 2D transforms only: `translate(x,y)`, `rotate()`, `scale()`; never `translate3d`/`translateZ`/3D rotations, `backface-visibility` or `will-change` (render mode switches `will-change` off). Chrome gives those elements GPU layers whose edge anti-aliasing depends on the frames drawn before, so output stops being bit-exact; render.mjs names them in a `! contract: GPU layers` warning. A `<canvas>` is fine if the element itself stays put (move what you draw inside it); the DOM above it is squashed into one full-frame layer, which render.mjs accepts. Paint every canvas pixel on every frame (start with a fill): a pixel left unpainted keeps the previous frame, which differs with `--workers`.
- Randomness: `rand(...keys)`, `randRange`, `shuffle(arr, seed)`, `noise1(seed, x)`, `mulberry32(hash(...))` from `studio.js`. Easing: `ease.*`, `prog(t, t0, t1, ease)`, `kf(t, [[t, v], [t, v, ease]])`.
- Design size is the film's `width/height` (default 1920×1080). Vertical/other formats: change W/H in `film.js` and `#stage` in `index.html`, render with matching `--width/--height`. Output size must be even.
- Frame rate: set `FPS` in `film.js` and pass it to `boot({ fps })` (60 for delivery). Every move is a function of seconds, never of a frame count; hard cuts use `cut(n) = grid.beat(n) - 0.5 / FPS` so they fall on the frame nearest the beat at any fps.
- `beats.json`: `beats[]`, `downbeats[]`, `bpm`, `beatsPerBar`, `duration`, `sfx[]` (resolved times), `loudness`, `measured` (method, librosa tracker cross-check, drift). On a synthesized track a beat whose measured onset is more than 15 ms off the nominal grid keeps the nominal time and is listed in `measured.estimated` (a sound starting under the beat would otherwise pull it early).

## Delivery render (text and logo quality)

- Chrome runs with `--disable-lcd-text --font-render-hinting=none` (`tools/lib/film-page.mjs` CHROME_ARGS): grayscale text anti-aliasing. LCD/ClearType AA leaves red/blue sub-pixel fringes round every glyph, and yuv420p smears them into coloured halos.
- A bare CDP `Page.captureScreenshot` returns CSS pixels even when the context has `deviceScaleFactor` > 1, so a 2x render silently came out at 1x. `film-page.mjs` now captures with a full-viewport `clip.scale = devicePixelRatio`, and render.mjs fails if a frame is not the output size.
- Supersampled delivery for a 1080×1920 film at 60 fps: frames at 2160×3840, the 1080 file from the same frames in the same pass:
  `node render.mjs films/<film> out/<film>-4k60.mp4 --width 2160 --height 3840 --fps 60 --also out/<film>-1080p60.mp4 --preset veryslow --crf 12 --profile high --x264-params aq-mode=3:deblock=-1,-1:keyint=120:min-keyint=60:ref=4 --strict`
  (`ref=4` keeps the 4K file at H.264 level 5.2 and the 1080 file at 4.2; veryslow's default 16 reference frames push them to 6.0 and 5.1, above what many phone decoders accept. Downscale flags `lanczos+accurate_rnd+full_chroma_int`). Acceptance: ffprobe 60/1, both sizes, yuv420p, bt709. The 1080 file vs the raw 2x frames run through the same downscale must give PSNR ≥ 45 dB and SSIM ≥ 0.99 (≥ 12 frames, motion included). Zoomed 300% on the smallest text and the logo: no colour fringes, no blocks, smooth edges.
- The 4K file is only the supersampling source: the user keeps the 1080 file alone. After the acceptance checks pass, send the 4K file to the Recycle Bin; never deliver it or copy it to `out/old/`.
- UI text is Bold and never under 52 px at a 1080-wide design (Reels on a phone shows it at about a third of that).
- Reels safe area (1080×1920 design): keep text above y ≈ 1520 (caption, username and audio line sit below it), and in the y 1080–1720 band keep x ≈ 940 and beyond clear (the action buttons).

## Logos

- Vector first. When the only source is a raster avatar (social-only brands), trace it instead of scaling the raster: take the largest copy (X serves the 400×400 original at `pbs.twimg.com/profile_images/.../<name>.jpg`; Instagram logged out only serves 150×150), 4x Lanczos upscale, measure the real colours (k-means), quantise to them, `vtracer` (`colormode=color`, `hierarchical=cutout`, white keyed out to transparency), then crop the `viewBox` to the logo. This is tracing the real logo, not redrawing it.
- Quantise anti-aliased edges as a mix of their two neighbouring colours (project onto the palette pair, snap to the nearer end). Nearest-colour sends a brown/white edge to gold and draws a false ring round small shapes.
- Check before use: render the SVG at the source size over the original; mask IoU (all logo colours, and per colour) ≥ 0.97, then look at it zoomed 300%. Place it at the same visible box as before; no `mix-blend-mode` needed with a transparent ground.

## Review notes that worked before

- Contact sheets miss in-between problems: also check `--range` strips over every pan/slam/cut.
- Whooshes peak at the move's max velocity (`"type": "whoosh", "beat": n, "offset": -x`), not on the landing beat. Risers end on the beat.
- UI sounds (click, tick, pop, type, chime, glitch) duck the music 4 dB automatically; a click on top of a clap gets masked, so move one of them.
- Look at full-res frames (`--keep-frames`) when scoring readability; judge phone size with `--thumb 360`.
- Product demos on live sites often run on real time and cannot be stepped. Screen-record them (Playwright `recordVideo` or ffmpeg) and place the recording as a seeked `<video>`.
- A word rising out of a mask must travel further than its line box (140%, not 112%): serif ascenders and Arabic dots reach above the box and otherwise show as stray tips at the mask edge before the word arrives.
- A photo scaled up about its centre (Ken Burns) and slid in from beside a window must slide further than the window width, or a sliver of it waits inside the window.
- A slow push (scale 1.06 to 1) that runs on into a transition overlap extrapolates below cover scale (0.98) and leaves the frame edge unpainted: clamp the scale at cover. Check determinism over the whole film (`--hash`, two worker counts); a 96-frame sample missed this.

## Environment (Windows)

- Python is the `py` launcher (`python` is the Microsoft Store stub). yt-dlp and gallery-dl are pip modules and not on PATH: `py -m yt_dlp`, `py -m gallery_dl` (capture.mjs already does this).
- ffmpeg/ffprobe 9 on PATH. Node 24. Playwright Chromium plays H.264, VP9 and AV1.
- PowerShell 5.1 `Set-Content -Encoding utf8` writes a BOM; edit JSON with the Edit tool or Python.
- vtracer 0.6.15 segfaults on Python 3.14 (even on a 40 px image). Use a 3.12 venv: `uv venv --python 3.12 <dir>` then `uv pip install --python <dir>/Scripts/python.exe vtracer pillow numpy`.
- AGENTS.md is a copy of this file (symlinks need admin, and OneDrive does not sync them). After editing CLAUDE.md: `Copy-Item CLAUDE.md AGENTS.md`. `test/smoke.mjs` fails if they differ.

## Layout

```
render.mjs                 final render
tools/capture.mjs          brand assets         tools/audio.py      score + SFX + beats.json
tools/contact-sheet.mjs    review grid          tools/serve.mjs     browser preview
tools/lib/                 shared: film-page (render driver), server, assets (URL/size/sniff), args, proc
films/_template/           index.html, film.js, studio.js, score.json (+ audio.wav, beats.json)
films/<film>/              one folder per film; review/ holds contact sheets (regenerable; delete *-frames/ after a review)
assets/<brand>/            captured assets + manifest.json; fonts/ holds the font files and their licences
out/                       final renders (superseded versions go to out/old/)
test/                      smoke test + capture fixture and their outputs
```

The project is a git repository. `.gitignore` keeps renders, review output, test output and captured media out; logos, fonts and manifests are tracked. Commit after each finished change.
