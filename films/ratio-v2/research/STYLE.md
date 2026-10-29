# Ratio: style analysis of their own videos

Measured with `research/analyze.py` (ffmpeg scdet cuts, ORB camera motion, RapidOCR text, librosa music) and rebuilt with `research/aggregate.py`. Contact sheets: `research/sheets/<id>.jpg` (first 2 s strip + the middle frame of every shot).

Groups: **reel-own** = reels posted by @ratio_om (the style reference); **reel-collab** = collab reels that show up on their profile but were cut by someone else (creators, events); **story** = highlight stories; **post** = videos inside photo posts; **maps** = customer videos on Google Maps (not their style, listed only as footage).

Definitions: a *shot* ends at a hard cut (scdet ≥ 10, cuts < 0.2 s apart merged) or a detected dissolve/fade. *Overlay text* = an OCR box that survives a cut or stays put while the camera moves (edit text, not signs or cups); the logo wordmark is counted apart. *Text size* = box height in px on a 1920-tall frame. *Beat-sync* = share of cuts within ±80 ms of a tracked beat, against the chance rate for that tempo; only videos whose tempo two methods agree on.

## By group

Word rows are filled only for a group counted by eye (reel-own, the style reference): for the others the OCR cannot read the Arabic words and also boxes signs, so their numbers would mislead ("-").

| measure | reel-own | reel-collab | story | post | maps |
|---|---|---|---|---|---|
| videos | 55 | 19 | 22 | 2 | 5 |
| total minutes | 16.4 | 7.8 | 3.5 | 0.1 | 1.2 |
| duration, median (p25–p75) s | 17.1 (12.91–21.13) | 19.4 (15.84–25.16) | 6.0 (5.0–10.18) | 4.4 (3.47–5.35) | 12.0 (8.99–18.44) |
| shots per video, median | 13 | 19 | 1 | 2 | 2 |
| average shot length per video, median s | 1.2 | 1.03 | 5.04 | 3.56 | 6.0 |
| all shots pooled: median (p10–p90) s | 0.84 (0.33–2.23) | 0.9 (0.3–1.92) | 1.27 (0.31–9.9) | 1.12 (0.51–4.77) | 4.24 (1.51–8.51) |
| shortest / longest shot, median of videos s | 0.37 / 3.7 | 0.57 / 1.8 | 5.0 / 5.04 | 3.29 / 3.75 | 5.41 / 6.6 |
| cuts per 10 s | 8.0 | 8.7 | 1.7 | 2.3 | 1.1 |
| time with overlay words | 9% | - | - | - | - |
| videos with no overlay words | 64% | - | - | - | - |
| words in a video that has words, median (range) | 6 (2–11) | - | - | - | - |
| overlay text height px@1920, median (p10–p90) | 111.0 (59.23–227.91) | - | - | - | - |
| overlay text position top / middle / bottom | 14% / 55% / 32% | - | - | - | - |
| words only in the last third of the video | 10 of 20 | - | - | - | - |
| ends on the logo (stamp or logo card), videos | 78% | 21% | 9% | 50% | 0% |
| logo held at the end, median (p10–p90) s | 1.8 (0.92–2.9) | 1.1 (0.32–1.71) | 1.5 (1.33–1.57) | 1.1 (1.1–1.1) | - |
| camera: static (share of shot time) | 23% | 31% | 34% | 0% | 19% |
| camera: drift (share of shot time) | 16% | 21% | 10% | 12% | 38% |
| camera: handheld (share of shot time) | 22% | 21% | 29% | 0% | 24% |
| camera: move (share of shot time) | 10% | 9% | 13% | 85% | 16% |
| camera: push-in (share of shot time) | 10% | 10% | 6% | 0% | 0% |
| camera: pull-out (share of shot time) | 14% | 3% | 6% | 0% | 3% |
| camera: n/a (share of shot time) | 5% | 5% | 2% | 3% | 0% |
| transition: cut | 69% | 79% | 64% | 0% | 75% |
| transition: whip | 4% | 2% | 6% | 50% | 0% |
| transition: zoom | 26% | 16% | 28% | 50% | 25% |
| transition: match | 2% | 3% | 3% | 0% | 0% |
| transition: dissolve | 0% | 0% | 0% | 0% | 0% |
| transition: fade | 0% | 0% | 0% | 0% | 0% |
| brightness / contrast (0–255), median | 115.0 / 63.0 | 109.0 / 60.0 | 113.0 / 60.0 | 132.0 / 50.0 | 117.0 / 57.0 |
| saturation % / warmth (R−B), median | 40.0 / 40.0 | 36.0 / 34.0 | 33.0 / 30.0 | 51.0 / 81.0 | 32.0 / 31.0 |
| music with a clear tempo | 71% | 42% | 23% | 0% | 0% |
| tempo of those, median (range) BPM | 118.0 (82–161) | 104.5 (83–167) | 89.2 (82–138) | - | - |
| percussive share / brightness Hz, median | 0.2 / 1674.0 | 0.29 / 1862.0 | 0.32 / 1302.0 | None / None | 0.12 / 1113.0 |
| clear-tempo music in a minor key | 54% | 50% | 80% | - | - |
| audio credited as original (reel page) | 93% | 89% | - | - | - |
| cuts on the beat (±80 ms) vs chance | 37% vs 31% | 35% vs 29% | 32% vs 28% | - | - |
| first 2 s: videos with a cut | 85% | 84% | 18% | 50% | 20% |
| first 2 s: cuts, median (max) | 2 (6) | 1 (5) | 0 (3) | 1 (2) | 0 (1) |
| first 2 s: overlay words | 11% | - | - | - | - |
| first shot camera: moving (not static) | 78% | 37% | 59% | 50% | 80% |

## Own reels: most-liked third vs least-liked third

Likes from the reel pages (logged out). Top third: 380–5453 likes; bottom third: 56–162.

| measure | top third | bottom third |
|---|---|---|
| duration s, median | 18.8 | 16.1 |
| average shot length s, median | 1.2 | 1.29 |
| cuts per 10 s | 8.1 | 6.7 |
| time with overlay words | 7% | 9% |
| cut in first 2 s | 83% | 89% |
| clear-tempo music | 78% | 61% |
| 1080-wide or more | 56% | 72% |

## What the contact sheets show (looked at one by one)

Every own reel was looked at as a contact sheet (`research/sheets/<id>.jpg`); collab reels and stories were sampled. What the numbers above cannot say:

**Subjects.** Five families, often in one reel:
- *Coffee and food in macro*: espresso and milk pours, latte art, cold brew and nitro pours, a mango cake, waffles, fruit cut open. Very shallow focus, often shot through a blurred foreground object (a cup, a chair back, a plant). Examples: DLAqtfNojx3, DUabB7piAXt, DTKS0BACGd3, DS4Mz1biOT9, DVLq5srCLmb.
- *People at work*: baristas and chefs (gloved hands), a host talking to camera in Omani dress (DU-WJqmCOKq, DVLq5srCLmb, DNlCuXtIxY_), barista competitions and cupping sessions (C9sSwl6qJKZ, DCgaPkDqS9g, DNlCuXtIxY_, CukC8thKQy_).
- *Friends and crowds*: groups round a table (DQUEdU3iKBb #21–23, DPRH7Z0CMP5 #7), crowds cheering and hugging at events (C9sSwl6qJKZ, DNlCuXtIxY_ #18–20).
- *Art is the identity*: Modigliani-like painted faces on cups, thermoses and cans (DS4Mz1biOT9, DFrs5oPqztF, DVjIz1BCGX4, DL601U_KQkR), the painted kiosk and cart (C_-kikaqs4h, DVWIo7eiMz5), murals and a painter at work (DQUEdU3iKBb, DQMXAj0jHBk, DSjxT_QiE1v #6).
- *Place*: the heritage room (carpets, piano, candles), bright rooms hung with paintings, a rooftop terrace at sunset (DVWIo7eiMz5), the storefront with the lit "ratio" sign (DVLq5srCLmb #7–8), the SQU arches (DPRH7Z0CMP5).

**Light and colour.** Always warm. Two families: dark low-key interiors lit by tungsten practicals (black shadows, amber highlights: DQUEdU3iKBb, DQMXAj0jHBk, DNlCuXtIxY_), and bright warm daylight with hard window shadows or golden-hour sun (DUabB7piAXt, DPRH7Z0CMP5, DFAfMFSKWSi). No cold or neutral grade anywhere; the only cool frames are a dusk sky (DVWIo7eiMz5) and a nitro tap on green tiles.

**Camera.** Slow gimbal or slider push-ins and pull-outs, short handheld close-ups, focus pulls. Locked-off shots are rare and mostly the final logo shot.

**Transitions.** Hard cuts almost everywhere (69 % measured; no dissolves or fades at all). The "zoom" class in the table (26 %) is a cut taken inside a fast push-in or pull-out, so the move carries through the cut; "whip" is 4 %, "match" 2 %. Effects seen by eye, each in only a few reels: a vertical split that slides the next shot in (DNlCuXtIxY_ 0.5–1.0 s and 27.8 s), one-frame colour flashes / light leaks (DNlCuXtIxY_ #19), flash-to-black (CcswgzJjH5i), footage inside a rounded card or a framed window over a blurred copy of itself (DNlCuXtIxY_ #14–16, CukC8thKQy_ 4–8 s, DdTH-grNFRP 0–0.5 s), and match cuts that keep one object in the same place while the world changes (DPoOXrDCGB9: the same cup on a café table, a car dashboard, a classroom desk; DVjIz1BCGX4 thermos to thermos).

**Words.** Checked by eye on every text box the OCR found and on the last 2.5 s of every own reel (`text-words.json`): 35 of 55 reels have no words at all, and words are on screen 9 % of the time. A reel with words has a median of 6 (2–11), one short line at a time, Arabic except "hello winter" and "Ratio Bakery". Half of those reels (10 of 20) keep their words for the last third, as the message before the logo: "عيدكم مبارك" (DHyrPOkqh9o, DWElOtQiJfA), "عيدنا هالمرة معكم" on a gold card (CfwixtzKfIC), "من أول يوم لين التخرج / نحن معك !" (DPRH7Z0CMP5), "صباحات ريشيو" small over the last shot (DUabB7piAXt), a hand-lettered "hello winter" (DTKS0BACGd3, DS4Mz1biOT9, DSjxT_QiE1v). Only 6 put words in the first 2 s, and then it is one or two big words per shot (C8RW9iNq537: صيف / وعيد / مشروب العيد; DHyrPOkqh9o: قهوة العيد علينا). Styles: bold white or yellow in the middle (C8RW9iNq537, DHyrPOkqh9o), thin semi-transparent white (DWElOtQiJfA), small two-line subtitles at the bottom (Cgw48vYKWP0).

**Ending signature.** 43 of 55 own reels end on the logo, held for a median 1.8 s (p10–p90 0.9–2.9 s): mostly the gold outline "ratio" stamped over the last shot, centred at mid-height, the word itself a median 37 % of the frame width (p10–p90 21–54 %, OCR boxes of 33 stamps), cut in with no animation (DQUEdU3iKBb, DQMXAj0jHBk, DVWIo7eiMz5, DNlCuXtIxY_, DbPyVUmttB5); sometimes a plain card, white (DFAfMFSKWSi 7.3 s, DFrs5oPqztF 7.2 s, DVLq5srCLmb), black with the square logo and one line (DWElOtQiJfA, Cgw48vYKWP0) or with a partner's logo (Cs3po6zK-Iv HORECA, CwP-aiKqlee AZURA, C5jBgyTKSzM JERM); once the lit sign itself (De8t1C_I6Cm). Logo held times are from the OCR, which reads the logo from the first sample it is sharp on, so the stamp may already be there up to 0.5 s earlier.

**Hook (first 2 s).** Either one strong moving image (a sky pull-out, a push-in on a product) or two to four fast cuts that each show a different thing (DLAqtfNojx3: neon sign, gauge, plate, pineapple; DQUEdU3iKBb: carpet, carpet, brush, painter). Never a title.

## Every video

Text = seconds with overlay words (word count, counted by eye); "≈ s (OCR)" = OCR seconds not checked by eye, which include signs and cups. Logo = seconds the logo is held at the end. Cam = main camera class by shot time. Trans = transitions other than plain cuts. BPM in brackets = no clear tempo (speech, ambience or rubato). Audio: song or "original" from the reel page.

### reel-own (55)

| video | size@fps | dur s | shots | ASL s | min–max s | text s (words) | logo s | cam | trans | BPM | beat-sync | first 2 s | likes | audio |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| [De8t1C_I6Cm](https://www.instagram.com/reel/De8t1C_I6Cm/) | 1080×1920@25 | 18.4 | 15 | 1.22 | 0.28–4.6 | 0.0 (0) | 2.5 | pull-out 70% | whip×3, zoom×3 | (62.3) | - | 4 cuts, move | 91 | original (ratio_om) |
| [DdTH-grNFRP](https://www.instagram.com/reel/DdTH-grNFRP/) | 1080×1920@25 | 12.7 | 13 | 0.98 | 0.2–2.6 | 0.0 (0) | 1.1 | handheld 56% | zoom×7, whip×1 | 106.9 | 17%/28% | 3 cuts, handheld | 56 | original (ratio_om) |
| [DdN-cmCNS9M](https://www.instagram.com/reel/DdN-cmCNS9M/) | 1080×1920@25 | 16.7 | 15 | 1.11 | 0.24–5.12 | 0.0 (0) | 2.3 | pull-out 38% | zoom×7, whip×1 | 136.6 | 64%/36% | 4 cuts, push-in | 82 | original (ratio_om) |
| [DdCDXBtovOO](https://www.instagram.com/reel/DdCDXBtovOO/) | 1080×1920@25 | 6.5 | 1 | 6.52 | 6.52–6.52 | 6.7 (2) | - | move 100% | - | 84.6 | - | 0 cuts, move, text | 131 | original (ratio_om) |
| [DbPyVUmttB5](https://www.instagram.com/reel/DbPyVUmttB5/) | 1916×1078@25 | 26.1 | 26 | 1.0 | 0.24–2.48 | 0.0 (0) | 1.6 | move 36% | zoom×3, whip×1 | 90.0 | 20%/24% | 3 cuts, move | 230 | original (ratio_om) |
| [DbGJhqpoWIg](https://www.instagram.com/reel/DbGJhqpoWIg/) | 1080×1920@30 | 19.4 | 21 | 0.92 | 0.23–4.33 | 0.0 (0) | 1.4 | handheld 54% | zoom×4 | 97.0 | 35%/26% | 3 cuts, push-in | 905 | original (ratio_om) |
| [DazbPdPNA4k](https://www.instagram.com/reel/DazbPdPNA4k/) | 1080×1920@25 | 17.3 | 25 | 0.69 | 0.28–1.84 | 0.0 (0) | 1.4 | handheld 29% | zoom×3, whip×2, match×1 | 82.1 | 29%/22% | 4 cuts, push-in | 582 | original (ratio_om) |
| [DYzsq38oKWm](https://www.instagram.com/reel/DYzsq38oKWm/) | 1080×1920@25 | 20.8 | 22 | 0.95 | 0.24–2.84 | 0.0 (0) | 1.6 | handheld 45% | zoom×3, whip×3 | 104.7 | 43%/28% | 2 cuts, pull-out | 317 | original (ratio_om) |
| [DYWwUg1oHgs](https://www.instagram.com/reel/DYWwUg1oHgs/) | 1080×1920@25 | 10.9 | 10 | 1.09 | 0.24–2.64 | 0.0 (0) | 1.3 | handheld 46% | zoom×2 | (105.7) | - | 1 cut, n/a | 72 | original (ratio_om) |
| [DX4ec0HNi6b](https://www.instagram.com/reel/DX4ec0HNi6b/) | 1080×1920@25 | 14.0 | 21 | 0.67 | 0.2–1.4 | 0.0 (0) | 1.5 | push-in 29% | zoom×5, whip×2 | (105.5) | - | 4 cuts, pull-out | 198 | original |
| [DWElOtQiJfA](https://www.instagram.com/reel/DWElOtQiJfA/) | 1080×1920@25 | 16.8 | 19 | 0.88 | 0.2–1.52 | 7.2 (7) | 1.4 | handheld 32% | zoom×1, match×1 | 161.2 | 50%/43% | 1 cut, pull-out | 494 | original (ratio_om) |
| [DVjIz1BCGX4](https://www.instagram.com/reel/DVjIz1BCGX4/) | 1080×1920@25 | 9.9 | 8 | 1.24 | 0.6–2.4 | 0.0 (0) | 0.8 | pull-out 55% | zoom×3 | 154.0 | 43%/41% | 1 cut, pull-out | 380 | original (ratio_om) |
| [DVWIo7eiMz5](https://www.instagram.com/reel/DVWIo7eiMz5/) | 1080×1920@25 | 18.5 | 16 | 1.16 | 0.24–3.64 | 0.0 (0) | 1.7 | handheld 36% | whip×1, zoom×3 | (113.6) | - | 1 cut, pull-out | 99 | original (ratio_om) |
| [DVLq5srCLmb](https://www.instagram.com/reel/DVLq5srCLmb/) | 1080×1920@25 | 21.8 | 8 | 2.72 | 0.32–12.08 | 0.0 (0) | 1.9 | drift 69% | zoom×3 | (132.2) | - | 3 cuts, move | 104 | original (ratio_om) |
| [DU-WJqmCOKq](https://www.instagram.com/reel/DU-WJqmCOKq/) | 1080×1920@25 | 15.8 | 1 | 15.76 | 15.76–15.76 | 0.0 (0) | 1.4 | drift 100% | - | (87.0) | - | 0 cuts, drift | 325 | original (ratio_om) |
| [DUabB7piAXt](https://www.instagram.com/reel/DUabB7piAXt/) | 1080×1920@25 | 19.5 | 15 | 1.3 | 0.24–3.0 | 2.7 (2) | - | push-in 36% | whip×1, zoom×1 | 128.0 | 64%/34% | 1 cut, drift | 141 | original (ratio_om) |
| [DTKS0BACGd3](https://www.instagram.com/reel/DTKS0BACGd3/) | 1080×1920@25 | 16.8 | 12 | 1.4 | 0.28–2.8 | 1.9 (2) | - | pull-out 60% | zoom×2 | 130.4 | 64%/35% | 2 cuts, handheld | 111 | original (ratio_om) |
| [DS4Mz1biOT9](https://www.instagram.com/reel/DS4Mz1biOT9/) | 1080×1920@25 | 15.6 | 11 | 1.42 | 0.32–2.64 | 2.8 (2) | - | pull-out 26% | zoom×4 | (118.9) | - | 4 cuts, push-in | 147 | original (ratio_om) |
| [DSjxT_QiE1v](https://www.instagram.com/reel/DSjxT_QiE1v/) | 1080×1920@25 | 19.1 | 9 | 2.12 | 0.2–4.84 | 2.8 (2) | - | pull-out 64% | zoom×2 | 90.0 | 38%/24% | 1 cut, pull-out | 152 | original (ratio_om) |
| [DQUEdU3iKBb](https://www.instagram.com/reel/DQUEdU3iKBb/) | 1080×1920@60 | 17.4 | 24 | 0.72 | 0.43–3.7 | 0.0 (0) | 2.9 | static 51% | zoom×4 | 136.2 | 26%/36% | 3 cuts, move | 404 | original (ratio_om) |
| [DQMXAj0jHBk](https://www.instagram.com/reel/DQMXAj0jHBk/) | 1080×1920@30 | 11.3 | 14 | 0.81 | 0.5–2.08 | 0.0 (0) | 1.8 | drift 47% | zoom×1 | 124.9 | 46%/33% | 3 cuts, static | 524 | original (ratio_om) |
| [DPoOXrDCGB9](https://www.instagram.com/reel/DPoOXrDCGB9/) | 1916×1080@30 | 4.3 | 12 | 0.36 | 0.14–0.63 | 0.0 (0) | - | n/a 85% | zoom×4 | 104.3 | 45%/28% | 5 cuts, n/a | 210 | original (ratio_om) |
| [DPRH7Z0CMP5](https://www.instagram.com/reel/DPRH7Z0CMP5/) | 1080×1920@30 | 19.0 | 7 | 2.72 | 1.53–6.97 | 4.0 (6) | - | static 37% | - | (173.0) | - | 0 cuts, drift | 324 | original (ratio_om) |
| [DNlCuXtIxY_](https://www.instagram.com/reel/DNlCuXtIxY_/) | 1080×1920@25 | 43.9 | 52 | 0.84 | 0.4–2.72 | 0.0 (0) | 1.2 | pull-out 35% | zoom×23, whip×1, match×1 | (93.7) | - | 2 cuts, handheld | 783 | original (ratio_om) |
| [DL601U_KQkR](https://www.instagram.com/reel/DL601U_KQkR/) | 1080×1920@25 | 15.0 | 6 | 2.51 | 2.08–4.04 | 2.4 (8) | 2.1 | handheld 58% | whip×1 | 110.2 | 100%/29% | 0 cuts, handheld | 268 | original (ratio_om) |
| [DLAqtfNojx3](https://www.instagram.com/reel/DLAqtfNojx3/) | 1080×1920@24 | 11.0 | 16 | 0.68 | 0.29–2.42 | 0.0 (0) | 0.5 | push-in 66% | zoom×12, whip×1 | 117.8 | 60%/32% | 3 cuts, push-in | 119 | original (ratio_om) |
| [DHyrPOkqh9o](https://www.instagram.com/reel/DHyrPOkqh9o/) | 720×1280@30 | 21.4 | 11 | 1.95 | 0.9–5.91 | 6.0 (11) | 1.9 | static 28% | zoom×1 | 97.1 | 30%/26% | 1 cut, push-in, text | 257 | original (ratio_om) |
| [DHqwdi9qppN](https://www.instagram.com/reel/DHqwdi9qppN/) | 1278×720@30 | 15.8 | 15 | 1.06 | 0.57–3.23 | 4.0 (6) | 1.3 | static 72% | - | 152.2 | 64%/41% | 1 cut, static, text | 843 | original (ratio_om) |
| [DHBULzPIvtu](https://www.instagram.com/reel/DHBULzPIvtu/) | 720×1280@30 | 15.4 | 13 | 1.19 | 0.37–3.11 | 0.0 (0) | 1.9 | handheld 44% | zoom×4, match×1 | (93.8) | - | 3 cuts, push-in | 81 | Baeed Annak Instrumental - بعيد عنك عزف  |
| [DFrs5oPqztF](https://www.instagram.com/reel/DFrs5oPqztF/) | 1080×1920@24 | 22.4 | 13 | 1.73 | 0.14–7.25 | 3.0 (8) | 7.2 | pull-out 44% | match×1, zoom×2 | 121.4 | 33%/32% | 1 cut, pull-out | 497 | original (ratio_om) |
| [DFNDvxrKW78](https://www.instagram.com/reel/DFNDvxrKW78/) | 720×1280@30 | 14.1 | 14 | 1.0 | 0.2–4.6 | 0.0 (0) | 2.6 | static 49% | match×1 | (71.2) | - | 4 cuts, static | 118 | original (ratio_om) |
| [DFAfMFSKWSi](https://www.instagram.com/reel/DFAfMFSKWSi/) | 1080×1920@30 | 21.4 | 13 | 1.64 | 0.9–7.28 | 3.0 (9) | 7.3 | static 49% | zoom×2 | 122.3 | 58%/32% | 1 cut, drift | 132 | original (ratio_om) |
| [DEPCiMsKXor](https://www.instagram.com/reel/DEPCiMsKXor/) | 720×1280@30 | 13.1 | 18 | 0.73 | 0.27–1.3 | 0.0 (0) | 1.6 | static 33% | zoom×1, whip×2, match×2 | 118.6 | 35%/32% | 2 cuts, pull-out | 285 | original (ratio_om) |
| [DCgaPkDqS9g](https://www.instagram.com/reel/DCgaPkDqS9g/) | 1080×1920@30 | 31.1 | 56 | 0.56 | 0.2–7.3 | 7.1 (11) | 3.1 | static 35% | zoom×25, whip×1 | 100.3 | 25%/27% | 6 cuts, pull-out | 167 | original (ratio_om) |
| [C_-kikaqs4h](https://www.instagram.com/reel/C_-kikaqs4h/) | 1080×1920@24 | 19.2 | 16 | 1.2 | 0.62–5.51 | 0.0 (0) | 2.2 | handheld 46% | zoom×2 | 91.4 | 27%/24% | 2 cuts, pull-out | 472 | original (ratio_om) |
| [C9sSwl6qJKZ](https://www.instagram.com/reel/C9sSwl6qJKZ/) | 1080×1920@25 | 39.7 | 37 | 1.07 | 0.24–5.57 | 0.0 (0) | 2.3 | static 48% | zoom×2 | 124.2 | 47%/33% | 4 cuts, static | 309 | Feel Good – MBB |
| [C8RW9iNq537](https://www.instagram.com/reel/C8RW9iNq537/) | 720×1280@30 | 17.1 | 11 | 1.55 | 0.93–3.59 | 3.9 (4) | 2.1 | static 81% | match×1 | 124.9 | 40%/33% | 1 cut, pull-out, text | 136 | original (ratio_om) |
| [C7JHG5kqsGG](https://www.instagram.com/reel/C7JHG5kqsGG/) | 1080×1920@30 | 23.2 | 19 | 1.22 | 0.53–3.98 | 0.0 (0) | 2.2 | static 60% | zoom×2, whip×1 | 123.1 | 17%/33% | 1 cut, static | 283 | original (ratio_om) |
| [C5jBgyTKSzM](https://www.instagram.com/reel/C5jBgyTKSzM/) | 720×1280@30 | 14.9 | 9 | 1.65 | 0.43–4.23 | 7.0 (8) | 1.4 | static 45% | zoom×2 | 125.9 | 50%/34% | 2 cuts, move | 395 | original (ratio_om) |
| [C2WoFOBJO5S](https://www.instagram.com/reel/C2WoFOBJO5S/) | 720×1280@23.977 | 25.8 | 13 | 1.99 | 0.96–4.0 | 0.0 (0) | 1.8 | drift 47% | match×1, zoom×1 | 118.0 | 8%/31% | 0 cuts, move | 3360 | original (ratio_om) |
| [C0McpECqDbz](https://www.instagram.com/reel/C0McpECqDbz/) | 720×1280@23.975 | 17.9 | 11 | 1.63 | 0.92–2.88 | 0.0 (0) | 0.9 | drift 36% | - | (114.0) | - | 0 cuts, static | 422 | original (ratio_om) |
| [CwP-aiKqlee](https://www.instagram.com/reel/CwP-aiKqlee/) | 720×1280@25 | 31.3 | 26 | 1.2 | 0.56–4.28 | 0.0 (0) | 1.0 | handheld 67% | zoom×21, whip×1 | (79.2) | - | 1 cut, handheld | 679 | original (ratio_om) |
| [CvuZxWmqyJH](https://www.instagram.com/reel/CvuZxWmqyJH/) | 720×1280@30 | 8.4 | 8 | 1.05 | 0.73–1.67 | 0.0 (0) | 0.9 | push-in 52% | zoom×4, whip×2 | (61.9) | - | 2 cuts, push-in | 199 | original (ratio_om) |
| [CvNSMBmqC9_](https://www.instagram.com/reel/CvNSMBmqC9_/) | 720×1280@30 | 11.1 | 17 | 0.65 | 0.4–1.73 | 0.0 (0) | 0.6 | push-in 63% | zoom×15, whip×1 | (85.8) | - | 4 cuts, push-in | 169 | original (ratio_om) |
| [CukC8thKQy_](https://www.instagram.com/reel/CukC8thKQy_/) | 720×1280@30 | 39.0 | 37 | 1.05 | 0.63–2.8 | 0.0 (0) | - | handheld 57% | zoom×5, match×3, whip×2 | 124.2 | 22%/33% | 2 cuts, handheld | 5453 | original (ratio_om) |
| [CuAN9FGKmQi](https://www.instagram.com/reel/CuAN9FGKmQi/) | 720×1280@30 | 7.3 | 13 | 0.56 | 0.23–2.47 | 0.0 (0) | 2.3 | static 62% | whip×1 | 102.6 | 58%/27% | 4 cuts, static | 307 | original (ratio_om) |
| [CtRQQnFqqXn](https://www.instagram.com/reel/CtRQQnFqqXn/) | 720×960@30 | 13.6 | 6 | 2.27 | 0.93–5.47 | 4.5 (7) | 2.6 | handheld 77% | match×1, zoom×1 | 140.1 | 40%/37% | 1 cut, handheld, text | 167 | original (ratio_om) |
| [Cs3po6zK-Iv](https://www.instagram.com/reel/Cs3po6zK-Iv/) | 648×1080@30 | 21.8 | 3 | 7.28 | 6.23–8.03 | 0.0 (0) | 2.3 | static 100% | zoom×2 | (103.9) | - | 0 cuts, static | 704 | original (ratio_om) |
| [CrQ-q_vqNEa](https://www.instagram.com/reel/CrQ-q_vqNEa/) | 720×1280@30 | 18.5 | 7 | 2.64 | 0.23–11.03 | 2.5 (3) | 2.0 | static 81% | zoom×3 | 142.9 | 17%/38% | 3 cuts, n/a | 1953 | Min Aleidayn – Humza Ali |
| [Cn6far2KK8Y](https://www.instagram.com/reel/Cn6far2KK8Y/) | 720×720@30 | 7.8 | 1 | 7.84 | 7.84–7.84 | 0.0 (0) | - | static 100% | - | 85.1 | - | 0 cuts, static | 162 | original (ratio_om) |
| [Cn3-AIFKSGf](https://www.instagram.com/reel/Cn3-AIFKSGf/) | 720×1280@30 | 11.5 | 9 | 1.27 | 0.37–5.2 | 0.0 (0) | 3.0 | static 45% | zoom×1 | 90.0 | 62%/24% | 1 cut, drift | 120 | original (ratio_om) |
| [ClGzjvIKePP](https://www.instagram.com/reel/ClGzjvIKePP/) | 720×1280@30 | 21.0 | 8 | 2.62 | 1.73–4.53 | 2.0 (4) | - | handheld 46% | zoom×1 | 103.2 | 14%/27% | 1 cut, push-in | 289 | Only Oman – Ahmed Almusawi |
| [Cgw48vYKWP0](https://www.instagram.com/reel/Cgw48vYKWP0/) | 720×1280@30 | 9.9 | 11 | 0.9 | 0.23–2.97 | 9.5 (10) | 2.9 | static 30% | - | 122.5 | 50%/32% | 5 cuts, pull-out, text | 229 | original (ratio_om) |
| [CfwixtzKfIC](https://www.instagram.com/reel/CfwixtzKfIC/) | 480×854@30 | 21.3 | 15 | 1.42 | 0.53–4.83 | 1.8 (3) | - | move 62% | zoom×3 | 116.8 | 21%/31% | 1 cut, move | 816 | original (ratio_om) |
| [CcswgzJjH5i](https://www.instagram.com/reel/CcswgzJjH5i/) | 720×1280@30 | 11.0 | 15 | 0.74 | 0.1–2.53 | 0.0 (0) | - | drift 50% | zoom×4 | 93.4 | 36%/25% | 3 cuts, drift | 192 | original (ratio_om) |

### reel-collab (19)

| video | size@fps | dur s | shots | ASL s | min–max s | text s (words) | logo s | cam | trans | BPM | beat-sync | first 2 s | likes | audio |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| [Dd8UtZ9uykX](https://www.instagram.com/reel/Dd8UtZ9uykX/) | 1080×1920@30 | 16.0 | 17 | 0.94 | 0.43–1.8 | ≈2.0 (OCR) | - | static 66% | match×1, zoom×1 | (101.6) | - | 2 cuts, static, text | 1532 | original (ayman_albimani) |
| [DYT-7ZeudAY](https://www.instagram.com/reel/DYT-7ZeudAY/) | 1080×1920@60 | 14.3 | 18 | 0.8 | 0.3–1.35 | ≈13.0 (OCR) | - | static 56% | match×1 | (156.5) | - | 1 cut, static, text | 203 | original (flowery_rh) |
| [DYJi7hINBf7](https://www.instagram.com/reel/DYJi7hINBf7/) | 1080×1920@30 | 21.6 | 21 | 1.03 | 0.9–1.8 | ≈21.0 (OCR) | 0.6 | static 96% | zoom×1 | (73.6) | - | 2 cuts, drift, text | 402 | Abta Alay – Angham |
| [DXTeMp2COJz](https://www.instagram.com/reel/DXTeMp2COJz/) | 720×1280@30 | 37.1 | 11 | 3.38 | 0.73–11.47 | ≈1.0 (OCR) | - | handheld 75% | whip×6 | (80.2) | - | 2 cuts, handheld | 868 | original (alyaqdan_ag) |
| [DVBEX6kggvy](https://www.instagram.com/reel/DVBEX6kggvy/) | 1080×1920@30 | 64.8 | 40 | 1.62 | 0.63–8.5 | - | 1.8 | drift 31% | zoom×19 | 121.5 | 38%/32% | 0 cuts, handheld | 3931 | original (m31ath) |
| [DTe9iTlDbaN](https://www.instagram.com/reel/DTe9iTlDbaN/) | 720×1280@30 | 17.3 | 11 | 1.58 | 0.97–4.6 | ≈5.0 (OCR) | - | drift 59% | zoom×1 | (81.4) | - | 1 cut, static | 96 | original (eating_channel_) |
| [DTIG18tjEgZ](https://www.instagram.com/reel/DTIG18tjEgZ/) | 1080×1920@60 | 26.2 | 24 | 1.09 | 0.88–1.92 | ≈26.5 (OCR) | - | static 75% | zoom×1, match×5 | (229.0) | - | 1 cut, static, text | 290 | original (foodies_om) |
| [DSkYPfFkphy](https://www.instagram.com/reel/DSkYPfFkphy/) | 1080×1920@24 | 24.1 | 14 | 1.72 | 0.58–6.5 | ≈4.5 (OCR) | - | static 40% | zoom×4 | (74.5) | - | 1 cut, push-in, text | 743 | original (azzameats) |
| [DSHyZwzDTw3](https://www.instagram.com/reel/DSHyZwzDTw3/) | 1080×1920@24 | 69.0 | 46 | 1.5 | 0.58–4.55 | ≈2.5 (OCR) | - | handheld 52% | zoom×17, whip×2, match×2 | (92.1) | - | 1 cut, static | 1923 | original (azzameats) |
| [DQmbLqxDL4l](https://www.instagram.com/reel/DQmbLqxDL4l/) | 1080×1920@30 | 10.5 | 23 | 0.46 | 0.2–1.6 | - | - | n/a 44% | zoom×14 | 87.5 | 41%/24% | 5 cuts, n/a | 150 | original (buphotos__) |
| [DQhUrePDZCh](https://www.instagram.com/reel/DQhUrePDZCh/) | 1080×1920@30 | 20.5 | 19 | 1.08 | 0.8–1.97 | ≈19.5 (OCR) | 1.5 | static 75% | zoom×1 | 83.0 | 22%/22% | 2 cuts, static, text | 590 | original (_315za) |
| [DQd-zDviFOJ](https://www.instagram.com/reel/DQd-zDviFOJ/) | 1080×1920@30 | 18.6 | 19 | 0.98 | 0.57–1.0 | ≈17.0 (OCR) | - | drift 48% | - | 82.6 | 22%/22% | 1 cut, static, text | 211 | original (muscat.trend) |
| [DQb8MkRDExR](https://www.instagram.com/reel/DQb8MkRDExR/) | 1080×1920@60 | 10.1 | 20 | 0.51 | 0.3–1.0 | - | - | static 25% | - | (85.8) | - | 1 cut, static | 669 | original (snds.199) |
| [DQOMtvfiLh7](https://www.instagram.com/reel/DQOMtvfiLh7/) | 1080×1920@60 | 13.2 | 18 | 0.73 | 0.52–1.02 | ≈9.5 (OCR) | - | static 55% | zoom×1 | (83.9) | - | 2 cuts, static, text | 2598 | original (everythingnew.om) |
| [DQON2RhDSwm](https://www.instagram.com/reel/DQON2RhDSwm/) | 1080×1920@30 | 18.4 | 27 | 0.68 | 0.3–0.97 | ≈8.0 (OCR) | - | drift 29% | zoom×1 | (104.1) | - | 2 cuts, push-in, text | 2214 | original |
| [DQPPkJSgrUu](https://www.instagram.com/reel/DQPPkJSgrUu/) | 720×1280@30 | 22.7 | 32 | 0.71 | 0.45–1.0 | ≈2.5 (OCR) | 0.2 | static 68% | zoom×2, match×2 | 166.8 | 48%/45% | 3 cuts, static | 424 | original (jawlatna_om) |
| [DQPQpeSiFGM](https://www.instagram.com/reel/DQPQpeSiFGM/) | 1080×1920@30 | 15.7 | 44 | 0.36 | 0.3–0.77 | ≈7.5 (OCR) | - | n/a 73% | match×1, zoom×2 | 84.1 | 19%/22% | 4 cuts, n/a, text | 349 | original |
| [DO8r2wTDJcV](https://www.instagram.com/reel/DO8r2wTDJcV/) | 720×1280@30 | 19.4 | 9 | 2.15 | 0.09–7.5 | ≈11.0 (OCR) | - | drift 47% | - | 124.0 | 25%/33% | 0 cuts, handheld, text | 151 | Funky Fusion – KATworkshop |
| [C3NmiKtKAzA](https://www.instagram.com/reel/C3NmiKtKAzA/) | 720×1280@30 | 30.0 | 15 | 2.0 | 0.9–4.13 | ≈1.0 (OCR) | - | move 24% | - | 129.3 | 79%/34% | 0 cuts, drift | 924 | original (sugarlicious.om) |

### story (22)

| video | size@fps | dur s | shots | ASL s | min–max s | text s (words) | logo s | cam | trans | BPM | beat-sync | first 2 s | likes | audio |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| [hl-3677846058561627477](https://www.instagram.com/stories/highlights/18039867928637200/) | 720×1280@30 | 13.1 | 19 | 0.69 | 0.07–1.3 | - | 1.6 | drift 33% | zoom×3, whip×1, match×1 | 118.6 | 39%/32% | 3 cuts, n/a |  |  |
| [hl-3599262918346883941](https://www.instagram.com/stories/highlights/18036316100281418/) | 720×1280@30 | 60.0 | 5 | 12.01 | 5.13–20.43 | ≈20.0 (OCR) | - | handheld 44% | zoom×1 | 81.6 | 50%/22% | 0 cuts, handheld, text |  |  |
| [hl-3599262629510469359](https://www.instagram.com/stories/highlights/18036316100281418/) | 720×1280@30 | 10.8 | 2 | 5.42 | 1.1–9.73 | - | - | handheld 90% | - | (74.2) | - | 1 cut, drift |  |  |
| [hl-3598480851490505709](https://www.instagram.com/stories/highlights/18036316100281418/) | 720×1280@30 | 5.0 | 1 | 5.0 | 5.0–5.0 | - | - | static 100% | - | - | - | 0 cuts, static |  |  |
| [hl-3598480573424775145](https://www.instagram.com/stories/highlights/18036316100281418/) | 720×1280@30 | 9.8 | 10 | 0.98 | 0.13–3.9 | - | 1.3 | handheld 50% | whip×1, zoom×3 | 89.2 | 11%/24% | 1 cut, handheld |  |  |
| [hl-3597795038058484380](https://www.instagram.com/stories/highlights/18036316100281418/) | 720×1280@30 | 2.9 | 1 | 2.87 | 2.87–2.87 | - | - | move 100% | - | (86.2) | - | 0 cuts, move |  |  |
| [hl-3597760263671229174](https://www.instagram.com/stories/highlights/18036316100281418/) | 720×1280@22.075 | 14.2 | 2 | 7.09 | 0.18–14.0 | - | - | static 99% | - | 88.6 | - | 0 cuts, static |  |  |
| [hl-3597758629016602318](https://www.instagram.com/stories/highlights/18036316100281418/) | 720×1280@30 | 8.9 | 1 | 8.87 | 8.87–8.87 | - | - | pull-out 100% | - | - | - | 0 cuts, pull-out |  |  |
| [hl-3597684082191974239](https://www.instagram.com/stories/highlights/18036316100281418/) | 720×1280@30 | 2.8 | 1 | 2.83 | 2.83–2.83 | - | - | move 100% | - | 137.7 | - | 0 cuts, move |  |  |
| [hl-3597683574538701695](https://www.instagram.com/stories/highlights/18036316100281418/) | 720×1280@30 | 4.9 | 1 | 4.93 | 4.93–4.93 | - | - | static 100% | - | - | - | 0 cuts, static |  |  |
| [hl-3597632794569936618](https://www.instagram.com/stories/highlights/18036316100281418/) | 720×1280@29.931 | 5.1 | 1 | 5.08 | 5.08–5.08 | ≈2.5 (OCR) | - | move 100% | - | - | - | 0 cuts, move |  |  |
| [hl-2895788506467730174](https://www.instagram.com/stories/highlights/17875065035386958/) | 720×1280@30 | 5.0 | 1 | 5.0 | 5.0–5.0 | - | - | static 100% | - | - | - | 0 cuts, static |  |  |
| [hl-2759846136982170420](https://www.instagram.com/stories/highlights/18015618949366184/) | 720×1280@30 | 5.0 | 1 | 4.97 | 4.97–4.97 | - | - | static 100% | - | - | - | 0 cuts, static |  |  |
| [hl-2759844600784621818](https://www.instagram.com/stories/highlights/18015618949366184/) | 720×1280@30 | 10.3 | 1 | 10.3 | 10.3–10.3 | ≈10.5 (OCR) | - | move 100% | - | (147.2) | - | 0 cuts, move, text |  |  |
| [hl-2759751307098899847](https://www.instagram.com/stories/highlights/18015618949366184/) | 720×1280@30 | 5.9 | 1 | 5.93 | 5.93–5.93 | ≈6.0 (OCR) | - | move 100% | - | - | - | 0 cuts, move, text |  |  |
| [hl-2759750785612834815](https://www.instagram.com/stories/highlights/18015618949366184/) | 720×1280@30 | 5.6 | 1 | 5.6 | 5.6–5.6 | ≈6.0 (OCR) | - | handheld 100% | - | - | - | 0 cuts, handheld, text |  |  |
| [hl-2759748090025886571](https://www.instagram.com/stories/highlights/18015618949366184/) | 720×1280@30 | 6.6 | 1 | 6.57 | 6.57–6.57 | ≈7.0 (OCR) | - | drift 100% | - | (147.7) | - | 0 cuts, drift, text |  |  |
| [hl-2759612560017500608](https://www.instagram.com/stories/highlights/18015618949366184/) | 720×1280@30 | 5.0 | 1 | 5.0 | 5.0–5.0 | - | - | static 100% | - | - | - | 0 cuts, static |  |  |
| [hl-2759566943027200078](https://www.instagram.com/stories/highlights/18015618949366184/) | 720×1280@30 | 13.4 | 1 | 13.43 | 13.43–13.43 | ≈13.5 (OCR) | - | handheld 100% | - | - | - | 0 cuts, handheld, text |  |  |
| [hl-2759514176912911177](https://www.instagram.com/stories/highlights/18015618949366184/) | 720×1280@30 | 6.0 | 4 | 1.5 | 0.67–2.0 | - | - | push-in 89% | zoom×3 | - | - | 1 cut, pull-out |  |  |
| [hl-2759494160201209402](https://www.instagram.com/stories/highlights/18015618949366184/) | 720×1280@30 | 6.0 | 1 | 6.0 | 6.0–6.0 | - | - | static 100% | - | - | - | 0 cuts, static |  |  |
| [hl-2606862863566767030](https://www.instagram.com/stories/highlights/17875065035386958/) | 720×1280@30 | 3.0 | 1 | 3.0 | 3.0–3.0 | ≈3.0 (OCR) | - | static 100% | - | - | - | 0 cuts, static, text |  |  |

### post (2)

| video | size@fps | dur s | shots | ASL s | min–max s | text s (words) | logo s | cam | trans | BPM | beat-sync | first 2 s | likes | audio |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| [post-Dd6wCk3iBDK-01](https://www.instagram.com/p/Dd6wCk3iBDK/) | 720×900@25 | 2.5 | 3 | 0.84 | 0.28–1.21 | ≈1.9 (OCR) | 1.1 | move 48% | whip×1, zoom×1 | - | - | 2 cuts, n/a, text |  |  |
| [post-Dd6wCk3iBDK-03](https://www.instagram.com/p/Dd6wCk3iBDK/) | 720×900@25 | 6.3 | 1 | 6.29 | 6.29–6.29 | - | - | move 100% | - | - | - | 0 cuts, move |  |  |

### maps (5)

| video | size@fps | dur s | shots | ASL s | min–max s | text s (words) | logo s | cam | trans | BPM | beat-sync | first 2 s | likes | audio |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| [maps-alhail-1f6e7c7f60](https://maps.google.com/?cid=2439834191391026521) | 720×1280@29.512 | 9.0 | 1 | 8.99 | 8.99–8.99 | - | - | handheld 100% | - | - | - | 0 cuts, handheld |  |  |
| [maps-alhail-3cb1fa031b](https://maps.google.com/?cid=2439834191391026521) | 1080×1920@27.341 | 18.4 | 4 | 4.61 | 1.98–6.47 | ≈4.1 (OCR) | - | handheld 35% | zoom×2 | (75.9) | - | 0 cuts, drift |  |  |
| [maps-qurum-b60f16437b](https://maps.google.com/?cid=11048878507598797683) | 1080×1920@30 | 12.0 | 2 | 6.0 | 5.41–6.6 | ≈1.0 (OCR) | - | static 100% | - | (219.1) | - | 0 cuts, static, text |  |  |
| [maps-qurum-ff29f26216](https://maps.google.com/?cid=11048878507598797683) | 1080×1920@29.97 | 22.5 | 1 | 22.5 | 22.5–22.5 | - | - | drift 100% | - | - | - | 0 cuts, drift |  |  |
| [maps-squ-5774120ecf](https://maps.google.com/?cid=17933610915923159320) | 1080×1920@30 | 8.6 | 5 | 1.71 | 1.5–2.5 | - | - | move 65% | - | (130.7) | - | 1 cut, move |  |  |

## قواعد الأسلوب

مقاسة من ريلز @ratio_om نفسها (55 ريل، 16.4 دقيقة، الجداول أعلاه). كل قاعدة: الرقم عندهم ← ما يلتزم به فيلم v2، ويُقاس على الفيلم بنفس الأدوات.

1. **المدة والإيقاع.** وسيط ريلزهم 17.1 ث (12.9–21.1)، وأطولها 39–44 ث (ملخصات فعاليات)، والموجز يطلب 45–60 ث ← الفيلم نحو 48 ث (أدنى المدى) وبإيقاعهم: 7–9 قطعات كل 10 ث (عندهم 8.0).
2. **طول اللقطة.** وسيط متوسط اللقطة 1.2 ث لكل فيديو، ووسيط كل اللقطات 0.84 ث (10–90 %: 0.33–2.2 ث) ← متوسط اللقطة 1.0–1.4 ث، ولا لقطة أطول من 3.7 ث (وسيط أطول لقطة عندهم) إلا الختام.
3. **أول ثانيتين.** 85 % فيها قطع (الوسيط 2، الأقصى 6)، و78 % أول لقطة فيها الكاميرا تتحرك، و11 % فقط فيها كلمات ← قطعتان على الأقل في أول 2 ث، أول لقطة متحركة، بلا عنوان.
4. **الكلمات قليلة.** 64 % من ريلزهم (35 من 55) بلا أي كلمة، والكلمات على الشاشة 9 % من الوقت. التي فيها كلمات وسيطها 6 كلمات (2–11)، سطر قصير في كل مرة، ونصفها (10 من 20) في الثلث الأخير ← خارج بطاقة الختام المطلوبة: الكلمات ≤ 15 % من المدة، ≤ 4 كلمات في السطر، سطر واحد في كل مرة.
5. **حجم النص ومكانه.** ارتفاع وسيط 111 px على إطار 1920 (10–90 %: 59–228)؛ 55 % في الثلث الأوسط، 32 % في السفلي، 14 % في العلوي ← النص 100–230 px في الثلث الأوسط، وفوق y = 1520 (المنطقة الآمنة للريلز).
6. **الكاميرا تتحرك.** اللقطات الثابتة 23 % فقط من زمن اللقطات؛ الباقي محمول 22 %، انجراف 16 %، تبعيد 14 %، تقريب 10 %، حركة 10 % ← ≤ 25 % من زمن الفيلم لقطات ثابتة، واللقطة الثابتة تأخذ تقريباً أو تبعيداً بطيئاً.
7. **الانتقالات.** 69 % قطع مباشر، 26 % قطع داخل حركة تقريب/تبعيد سريعة، 4 % سحب (whip)، 2 % مطابقة (match)، 0 % مزج أو تلاشٍ ← ≥ 65 % قطع مباشر، بلا مزج ولا تلاشٍ، ولا يتكرر المؤثر نفسه (split، card، flash، whip، zoom) مرتين متتاليتين.
8. **اللون دافئ.** وسيط الدفء (R−B) 40، التشبع 40 %، السطوع 115 من 255، التباين 63؛ لا لقطة باردة إلا سماء الغروب ← وسيط الفيلم: دفء 30–50، تشبع 35–45 %، سطوع 100–130.
9. **الموسيقى.** 71 % لها إيقاع واضح، وسيطه 118 BPM (أغلبها 116–128)، نسبة الإيقاع (percussive) 0.2، و54 % مقام صغير (minor)، و93 % صوت «أصلي» ← موسيقى مركّبة 116–124 BPM، مقام صغير، percussive ≤ 0.3 (بقياس librosa نفسه).
10. **الختام بالشعار.** 78 % (43 من 55) تنتهي بالشعار، يبقى وسيطاً 1.8 ث (0.9–2.9)، في منتصف الإطار، وكلمة «ratio» بعرض 37 % منه ← ختم الشعار فوق آخر لقطة 1.5–3 ث بعرض 30–45 %، ثم بطاقة الختام المطلوبة (الفروع السبعة، Follow us on Instagram، ‎@ratio_om).

ملاحظة: قطعاتهم ليست على النبضة إلا قليلاً فوق الصدفة (37 % ضمن ±80 ms مقابل 31 % بالصدفة). قواعد الاستوديو تطلب القطع على النبضة المقاسة، فيلتزم بها الفيلم.
