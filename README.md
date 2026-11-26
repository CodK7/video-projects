# Video Projects

Motion design and video work by **Almouyad Alsarmi** (المؤيد الصارمي).

Every film here is built in code: a film is an HTML page that paints any frame from a time `t`, and a small Node.js script renders it frame by frame with Playwright and encodes the MP4 with ffmpeg. Music and sound effects are mostly synthesized in code too.

## Projects

| Folder | What it is | Final video |
|---|---|---|
| [`athar video tast`](athar%20video%20tast) | Motion studio starter: the film template, tools and render smoke tests | `test/` |
| [`Grade 7`](Grade%207) | Grade 7 Arabic lesson video: الفعل المضارع (the present tense), landscape and portrait versions with subtitles | `out/` |
| [`Mashtal Abuali video test 2`](Mashtal%20Abuali%20video%20test%202) | Social media reel for Mashtal Abuali | `03_output/` |
| [`ratio video tast`](ratio%20video%20tast) | 49.5 s promo film for Ratio café, cut from the café's own footage | `out/` |

Each folder has its own `CLAUDE.md` / `AGENTS.md` with the studio rules and the workflow used for that film.

## Run a project

Requirements: [Node.js](https://nodejs.org) 20 or newer and [ffmpeg](https://ffmpeg.org) on your `PATH`.

```bash
cd "Grade 7"          # or any other project folder
npm ci                # installs Playwright
npx playwright install chromium
node render.mjs       # renders the film to out/
```

`Grade 7` also uses Python (Manim) for some scenes: create a virtual environment in `.venv-manim` and install Manim there.

## Media files (Git LFS)

Videos and audio (`.mp4`, `.wav`, `.mp3`, ...) are stored with [Git LFS](https://git-lfs.com). Install it once before cloning, otherwise you get small pointer files instead of the media:

```bash
git lfs install
git clone https://github.com/CodK7/video-projects.git
```

You can also watch or download any video straight from the GitHub page of the file.

## Contact

**Almouyad Alsarmi** · Programmer · Izki, Ad Dakhiliyah, Sultanate of Oman  
+968 9595 1205 · oman2012e@gmail.com

## Rights

© 2026 Almouyad Alsarmi. All rights reserved.  
The code, films and designs are shared to view as a portfolio. Do not reuse or republish them without written permission. Brand names, logos and footage belong to their owners (Athar, Mashtal Abuali, Ratio).
