# QC note: `mashtal-abuali-reel-A-v3.mp4` (concept A v3, "ازرع.. اعتنِ.. اقطف", 2026-10-25)

Built from the plan in `v3-plan.md`. The v2 changes were ported into `02_src/` from the v2 video, because no laptop source files exist. The v1 code is kept in `qc/history/scene_v1.js`.

## Final scores (CLAUDE.md loop: every score 8 or higher before the full render)

| Criterion | Score | Why |
|---|---|---|
| Hook in the first 2 s | **8** | Frame 0 shows the بالنج seedlings with "ازرع". At 0.5 s a blade slice opens on the 440A grafting knife with "اعتنِ". At 1.0 s a second slice opens on real guava fruit in the leaf with "اقطف" in the accent colour; its swash draws at 1.5 s. Three plain verbs that every viewer understands, in the order of a season. |
| Readability at phone size | **8** | Titles 150–200 px, pills 54–62 px, smallest line 50 px, always on solid palette colour. Checked on `contact-sheet-v3-phone-360px.png`. |
| Motion quality | **8** | Seedlings slam in and stop hard on the beat. A conveyor push carries both seedlings out as the pot arrives, with no overlap. Cards slam down. Blade slices split on the beat. The leaf covers the frame exactly on beat 28. Leaf → badge morph. Slow push-in on the end card. |
| Variety | **9** | Slices, slides, the conveyor push, the ½-beat collage, flower drops, knife cards, the irrigation stack, leaf growth, word-by-word subtitle, picking cards, pins, badge, end card. 9 background changes. |
| Brand accuracy | **8** | Palette only (measured below), Reem Kufi 700 + Cairo 700, pointed leaf, white cards, pills, vector icons, approved logo rebuild. One accent word per title (اقطف, فعلاً). |
| Sound sync | **8** | Picture and sound were placed together on the measured grid (numbers below). Measured only: I can't listen. |

### Loop history (sheets in `qc/history/contact-sheet-v3r1…r4.png`)
1. **r1:** hook 7, readability 8, motion 7, variety 8, brand 7, sound not built.
   - Fixed: the بالنج cut-out had a straight cut edge and a speck of the card's faint watermark (crop widened; pale colourless pieces are now dropped).
   - Fixed: the first seedling stood off to the left with empty space; it now starts near the centre and moves aside for the moringa.
   - Fixed: the burst cards were small; they are now enlarged and laid out in clean rows.
2. **r2:** hook 8, readability 8, motion 7, variety 9, brand 8, sound 7.
   - Built: new SFX cues for v3 and the "wow" removed.
   - Fixed: the slice line only appeared on its last frame; it now sweeps over 4 frames.
   - Fixed: three moves (the pot push, the burst exit, the leaf fill) peaked 3 frames early.
3. **r3:** 8 / 8 / 7 / 9 / 8 / 8.
   - Fixed: the pot slid over the moringa with a see-through overlap (now a conveyor push).
   - Fixed: the conveyor's biggest change was 5 frames early (now it accelerates into a hard stop on the beat).
   - Also: falling cards are no longer logged as settled.
4. **r4 = final:** 8 / 8 / 8 / 9 / 8 / 8.

## Automatic checks on the final file

**Format:**
- Video: H.264 High, 1080×1920, 30 fps, yuv420p, CRF 16, BT.709.
- Audio: AAC-LC 48 kHz stereo, 256 kb/s, +faststart.
- Length: **28.000 s** (840 frames), 7.0 MB.

**Music:** one continuous section, track 56.043–84.041 s (bars 29–42). No repeated bar; v2 had one.

**Beat grid:** 120.01 BPM; 53 of 57 beats have a clear hit, within ±18 ms of the grid. All 45 events are on measured beats or half-beats, at most 0.53 frame from the grid.

**Picture vs beat** (frame of largest picture change, per event):

| Offset | Events | What they are |
|---|---|---|
| −1 to +1 | 40 | |
| −2 | 4 | Designed 2.5-frame lead so the pop or slam peaks on the beat |
| +4 | 1 | The leaf's motion start, not a hit |

v2 had hits 2–6 frames off.

**SFX:**
- 12 of 12 within **+0.3 to +4.2 ms** of their beat.
- The "wow" voice is removed.
- SFX list: 2 blade slices, sword slice, 4 section thumps, air whoosh (leaf), thin whoosh plus sparkle (badge), 2 pops.

**Loudness:** −14.1 LUFS integrated, −1.7 dBTP true peak, LRA 4.2 LU.

**Photo scale:** none above 1.3× native. Highest are guava_fruit 1.29×, tillers_shop 1.29×, lemon_seedling 1.28×, lambaj_fruit 1.28×.

**Safe zones:** 0 text boxes and 0 settled product boxes in the top 250 px, the bottom 250 px, or the right 140 px of the lower half. The pixel bands are clean on every settled beat frame. All text sizes pass.

**Palette:** at most 0.04% of pixels outside photos fall off-palette.

## Owner decisions applied (2026-10-25)
- **Hook:** "ازرع.. اعتنِ.. اقطف", replacing "طعّم".
- **Section order** follows the hook:
  - **ازرع:** seedlings, pot, seeds, soil, tillers, flowers.
  - **اعتنِ:** knives, 3 timers, Scatto, fruit-protection bags.
  - **اقطف:** لمبج, picking pole, guava, lemon, زام.
- **Name:** "لمبج عماني" is back; v2's "حدال" was wrong.
- **From v2:** hero products hold 2 beats (about 1 s); the ½-beat burst is only for the small photos.
- **"wow":** removed.

## Not verified
- The audio by ear. I can't listen.
- Real-time playback feel; motion was judged from frames and filmstrips.

Rebuild: as in `qc-note.md`, with the last steps now `node 02_src/render.mjs final mashtal-abuali-reel-A-v3` and `py 02_src/tools/cue_sheet.py cue-sheet-v3.md`.
