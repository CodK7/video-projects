# QC note: `mashtal-abuali-reel-A.mp4` (concept A "طعّم.. ازرع.. اقطف", 2026-10-21)

## Final scores (CLAUDE.md loop: every score 8 or higher before the full render)

| Criterion | Score | Why |
|---|---|---|
| Hook in the first 2 s | **8** | Frame 0 shows the 440A grafting knife across the frame plus "طعّم". At 0.5 s the blade slices to the lemon seedling and "ازرع"; at 1.0 s it slices to real guava fruit in the leaf and "اقطف" in the accent colour. By 1.5 s all three verbs and three products are on screen. |
| Readability at phone size | **8** | Titles 150–200 px Reem Kufi, pills 54–62 px Cairo, smallest end-card line 50 px. Every text sits on a solid palette colour, never on a photo. Checked on the 360 px-wide sheet (`contact-sheet-phone-360px.png`). |
| Motion quality | **8** | Pops (0.6 → 1.08 → 1.0, peak on the beat), cards slam in and land on the beat, blade slices split on the beat, the leaf grows to cover the frame exactly on beat 24, a one-second held breath morphs the leaf into the badge, and the end card keeps a slow push-in to the last frame. Judged from frame sequences and filmstrips, not real-time playback. |
| Variety | **9** | Slices, knife slide-ins, a card stack that scatters, a ½-beat collage, flower drops, leaf growth, word-by-word subtitle, picking cards, branch pins, leaf → badge, then the end-card build. The background changes 8 times (cream / olive / deep green). |
| Brand accuracy | **8** | Palette only (measured below). Reem Kufi 700 + Cairo 700. Pointed leaf with cream outline. White cards with a 14 px frame, 38 px radius, 2–6° tilt and soft shadow. Fully rounded pills, vector pin and phone icons. One accent word per title (اقطف, فعلاً). Approved logo rebuild in a white disc with clear space at least the small-leaf width. |
| Sound sync | **8** | Every cut, pop and SFX sits on the measured grid (numbers below); section changes fall on the track's phrase lifts and the end card on its final hit. Measured only: I can't listen. |

### Loop history (contact sheets in `qc/history/`)
1. **r1:** hook 6, readability 7, motion 5, variety 8, brand 6, sound not built.
   - Fixed: slices and scatter started slowly, so their impact landed about 0.2 s after the beat (now fast-start). Cut-outs showed a pale halo on cream (now multiply on cream, as the brief allows). A dot from the wordmark sat inside the badge (tighter mark crop). The soundtrack was built.
2. **r2–r3:** hook 7, readability 7, motion 7, variety 8, brand 8, sound 7.
   - Fixed: AAC true peak was −0.8 dBTP (now −1.7) and one whoosh sat 38 ms off its beat.
   - Fixed: big cards and the Colombia knife peaked 4–6 frames before their beat, and the leaf covered the frame 3 frames early.
   - Fixed: four photos reached 1.32–1.34× during the pop overshoot, and two cards crossed the bottom safe line.
   - Also fixed: the بالنج card didn't scatter.
3. **r4:** hook 7, readability 7, motion 7, variety 8, brand 8, sound 8.
   - Fixed: in the hook, "اقطف" and its swash touched the guava leaf (the leaf placement was then solved numerically).
   - Fixed: dropping cards showed a two-frame translucent ghost (they now slam in from above the frame).
4. **final:** 8 / 8 / 8 / 9 / 8 / 8.
   - Last pass: every pill name checked against its card; "شتلة المورنجا" was corrected to match the card.

## Automatic checks (on the final file)

**Format (ffprobe):**
- Video: H.264 High, 1080×1920, 30 fps, yuv420p, CRF 16, BT.709 tags.
- Audio: AAC-LC 48 kHz stereo, 256 kb/s, +faststart.
- 24.000 s, 6.5 MB.

**Beat grid:**
- 120.01 BPM; 45 of 49 beats have a clear measured hit, within ±18 ms of a strict grid.
- Every visual event's impact time is a measured beat (or a measured half-beat inside the one burst), max 0.53 frame from the grid.

**Picture-change check:** for each of the 51 events, the frame of largest picture change (video frame difference) sits at:

| Offset from the beat frame | Events | What they are |
|---|---|---|
| −1 to +1 | 44 | |
| −2 | 6 | Pops designed to start 2.5 frames early and peak on the beat; the knife slide; the leaf's last sweep |
| +4 | 1 | The leaf's motion start, not a hit |

**SFX** (each measured solo, as placed in the mix):
- 14 of 14 within ±16 ms of their beat.
- Attacks: −0.3 to +3.7 ms.
- Air-swoosh pass-by: −15 ms, which is half a frame.

**Loudness (ffmpeg ebur128 on the MP4):** −14.0 LUFS integrated, −1.7 dBTP true peak, LRA 4.2 LU.

**Photo scale:** none above 1.3× native, including the overshoot and push-ins. The largest are:

| Photo | Max scale |
|---|---|
| tillers_shop | 1.296× |
| corn_seed | 1.296× |
| guava_worker | 1.276× |
| guava_fruit | 1.29× |
| lambaj_fruit | 1.28× |
| rose | 1.27× |
| adenium | 1.25× |

Full list in `qc/qc_checks.json`.

**Safe zones:**
- Text: 0 boxes in the top 250 px, the bottom 250 px, or the right 140 px of the lower half on any settled frame.
- Pixels: rows 0–249 and 1671–1919 of every settled beat frame hold only background or soft shadow. The box-based log still flags two knife cut-outs, but only through transparent or off-screen parts of their image boxes; the pixel check is the binding one.
- Text sizes: titles ≥ 110 px and small text ≥ 44 px, all pass.

**Palette:** on every settled beat frame, pixels outside photos were checked against palette colours, anti-aliased blends of two palette colours, and palette colours under soft shadow. At most 0.05% fall outside. Logo colours appear only inside the logo.

Check scripts: `02_src/tools/qc_check.py` and `qc_media.py`. Data: `qc/qc_checks.json` and `qc/qc_media.json`.

## Media and owner decisions applied
- **Faces (now approved):**
  - Picking pole cd678d26, guava seedlings with worker 44668778, lemon rows 92ac6720, زام rows b68ea021.
  - Not cropped awkwardly, and all at 1.3× or less.
  - The picking pole carries "أداة قطف الثمار" under the headline "اقطف".
- **Logo:** the approved `logo-rebuild-1200.png`, leaf-heart mark only, in the white badge. The name "مشتل أبو علي" is set in Reem Kufi.
- **Phones:** "99811008 · 91222978" as a pair, not assigned to branches. Neither 91222928 nor 76655998 appears.
- **Soil bag:** shown for ½ beat in the burst (pill "تربة").
- **Crops:** every price, title pill, phone strip, handle and logo overlay is cropped out.
  - The faint repeating watermark on white product cards is removed by segmentation. Product pixels are untouched; only the background becomes transparent.
  - Products shot on white sit on cream with multiply, as the brief allows.
  - Proof sheet: `node 02_src/tools/crops_sheet.mjs`.
- **Photos left out:**

| Photo | Reason |
|---|---|
| 286debc6 (knife) | Drawn over the card's green text panel |
| 2648cd47 and 274a7bf4 (tillers) | The shop's sticker is printed on the machine |
| d0424c14 (drip stake) | Watermark over the photo |
| 3f429abc (trays) | Too small, under text |
| 1c77d26f, 22577fb1, ecdf72ab, f3928b8f | As noted at the checkpoint |
| 150 px icons | Never used |
| 84a02c1d, bf97c319, 0f928815, c52fd720, 95ca9f8c, 753ed558, e98d3f17, f3ece01e, 773f7eac, bfc6e35c, 49a1f0fc, 46312d65 | The second photo of a near-identical pair (one of each pair is used, or none) |
| 19146dd6, e304efd6, e84a3b0a, 63b97d4c | Other worker shots; one per product was enough |
| Oleander, canna, acacia, indoor plants, quince, torian, Omani guava, ixora (86307d2f/26d0f8d1) | Left out to keep each scene tight |

- **Names:** every pill matches the text on its card, except two that come from the brief because their cards have no title: أدينيوم and the category labels (ري, أصص, حراثات, تربة, مبيدات, بذور, سكاكين, وأكثر).

## Not verified
- **Audio by ear.** I can't listen. The music and SFX were chosen from descriptions and tags, and checked by measurement. The "wow" reaction on "فعلاً" is the most subjective choice; removing it is one line.
- **Real-time playback feel.** Motion was judged from frames and filmstrips.
- **The Reels and TikTok UI overlay itself.** It wasn't simulated; the safe zones above are respected.

## Rebuild
```
py 02_src/tools/measure_beats.py
py 02_src/tools/prep_media.py
py 02_src/tools/mix_audio.py
py 02_src/tools/loudness.py
node 02_src/render.mjs final mashtal-abuali-reel-A
node 02_src/render.mjs qc
py 02_src/tools/qc_check.py
py 02_src/tools/qc_media.py 03_output/mashtal-abuali-reel-A.mp4
node 02_src/render.mjs sheet final
py 02_src/tools/cue_sheet.py
```
