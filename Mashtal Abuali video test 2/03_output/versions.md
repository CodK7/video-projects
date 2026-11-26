# Versions: brand Reel, concept A (v1/v2 "طعّم.. ازرع.. اقطف", v3 "ازرع.. اعتنِ.. اقطف")

**Latest: v3** (`mashtal-abuali-reel-A-v3.mp4`, 2026-10-25). `02_src/` renders v3.

| Version | File | Made | Length | Source code |
|---|---|---|---|---|
| v1 | `mashtal-abuali-reel-A.mp4` | 2026-10-21, on this PC (desktop), from `02_src/` | 24.0 s | `02_src/` here (unchanged since 2026-10-21) |
| v2 | `mashtal-abuali-reel-A-v2.mp4` | 2026-10-23 07:51 UTC, on the laptop, in a separate Claude conversation that started from a copy of the v1 MP4 | 26.0 s | **Not in this folder.** If that session changed any code, the files are on the laptop. |
| v3 | `mashtal-abuali-reel-A-v3.mp4` | 2026-10-25, on this PC, from `02_src/` (plan: `v3-plan.md`) | 28.0 s | `02_src/` here (v1 code kept in `qc/history/scene_v1.js`) |

Files per version:
- **v1:** `contact-sheet.png`, `contact-sheet-phone-360px.png`, `cue-sheet.md`, `qc-note.md`
- **v3:** `contact-sheet-v3.png`, `contact-sheet-v3-phone-360px.png`, `cue-sheet-v3.md`, `qc-note-v3.md`
- `music-log.md` covers both.

## What changed in v2 (found by comparing the two files on 2026-10-24)
The owner's own list of the v2 changes was not available, so everything below was read from the files themselves.

- **Length:** 24.0 → 26.0 s (780 frames).
- **Music:** same track and the same start (track 60.04 s). One bar, track 74.04–76.04 s, now plays twice (v2 14.0–18.0 s), and the rest follows from 76.04 s. The repeat is bar-aligned, so the 120 BPM grid continues without a jump. It is an edit inside the music; v1 had none.
- **Text:**
  - "طعّم" became **"طعِّم"** (kasra added) in the hook and in the knives headline.
  - The act 3 pill "لمبج عماني" became **"حدال عماني"**.
- **Timing of the sections** (approximate, read from frames every 0.5 s):

| Section | v1 | v2 |
|---|---|---|
| Hook | 0–2 s | 0–2 s |
| Knives | 2–4 s (one knife per beat) | 2–7 s (about 1 s per knife, "سكاكين" about 1.5 s) |
| ازرع cards | 4–8 s | about 7–10 s (faster) |
| Burst | 8–10 s, 6 cards | about 10–11.5 s, apparently 3 cards (tiller, Scatto, soil bag) + "وأكثر" |
| Flowers | 10–12 s | about 11.5–13 s |
| اقطف | 12–16 s | about 13–18.5 s (cards hold about 1 s) |
| Branches | 16–18 s | about 18.5–20.5 s |
| Leaf → badge | 18–19 s | about 20.5–21.5 s |
| End card | 19–24 s; contact lines on the track's final hit at 22.0 s, then a 2 s hold | 21.5–26 s; contact lines on the track's final hit at 24.0 s, then a 2 s hold |

- **Motion:**
  - The first slice opens about 3–4 frames after the beat, with no blade line.
  - "ازرع" fades in, and the lemon card rises from below.
  - Several other big picture changes sit 2–6 frames off the beat grid. v1 hits were within ±1 frame, apart from the designed 2.5-frame lead on pops.
- **Audio:** −14.1 LUFS, true peak −1.7 dBTP. Both pass.
- **Encode:**
  - v2: H.264 High yuv420p, about 6.6 Mb/s, no BT.709 colour tags, AAC 196 kb/s.
  - v1: CRF 16 (about 1.9 Mb/s) with BT.709 tags, AAC 256 kb/s.

Half-second contact sheet of v2: `qc/history/v2-contact-sheet-every-half-second.png`.

## Before the next edits (v2 era, now done in v3)
`02_src/` still renders v1. To edit v2 at full quality (not by re-encoding the v2 MP4), either:
- (a) copy the laptop session's changed project files into `02_src/`, or
- (b) port the v2 changes listed above into `02_src/`, check them against v2 frame by frame, then apply the new edits.
