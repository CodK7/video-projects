# Music and SFX log: brand Reel A (v1 2026-10-21, v3 2026-10-25)

## v3 (`mashtal-abuali-reel-A-v3.mp4`)
- **Music:** same track (Arabian Lounge, CairoMusic, human-made, Pixabay Content License).
  - Section: track 56.043–84.041 s (bars 29–42). One continuous piece with no edit and no repeated bar.
  - The track's own final hit lands at 26.0 s; its natural decay runs to 28.0 s.
- **SFX:** the same files, minus **Positive Tone Man Says Wow** (removed at the owner's request). 12 events.
- **Final mix:** −14.1 LUFS integrated, −1.7 dBTP true peak, LRA 4.2 LU (measured on the MP4).
- No new downloads, so no new licences to log.

## v1 (below)

Every licence was checked on the file's own Pixabay page on 2026-10-21. Every page shows: **"Free for use under the Pixabay Content License"**. No file carries an "AI generated" label or tag, and none showed the Content ID shield in the search results. Mixkit (the fallback) was not needed.

## Music

| Name | Author | Page | Licence | Human / AI | Content ID | File |
|---|---|---|---|---|---|---|
| Arabian Lounge | CairoMusic | https://pixabay.com/music/world-arabian-lounge-353872/ | Pixabay Content License | **human-made** (no AI label) | not registered (no shield) | `01_assets/audio/music/CairoMusic - Arabian Lounge (120 BPM) - pixabay-353872.mp3` (86.2 s) |

**Section used:** track 60.043–84.041 s (bars 31–42), one continuous piece with no edit. It ends on the track's own final hit (82.06 s = video 22.0 s) and its natural decay. A 0.25 s fade on the last of the tail only removes a possible click; the track is already about 55 dB down by then.

### How it was chosen
- **Search.** I ran 18 Pixabay searches (arabic, oud, oriental, middle eastern, arabian, khaleeji, darbuka, desert, souk, moroccan, egyptian and others), 3 pages each, and got 701 unique tracks. 289 were labelled AI and 293 were Content ID registered. That left **142 clean tracks**.
- **Mood screen** (from description, genre and mood tags). I dropped Ramadan, nasheed and other religious tracks, trap, drill, phonk and metal, Far-East and Indian tracks, and slow ballads. 18 candidates were downloaded for measurement only; they stay outside the project.
- **Measured with librosa:**
  - tempogram
  - strict-grid fit at 117–123 BPM
  - beat spacing stability
  - per-bar harmonic and percussive energy
  - the ending

| Candidate | Grid fit | Notes |
|---|---|---|
| **Arabian Lounge** (CairoMusic) | **120.00 BPM, score 4.00 (best)**, beat spacing SD 9 ms | Oud, flute and hand percussion. "Relaxing Middle Eastern" in the description, tags Bright / Hopeful / Restless. Clear 4-bar phrases with lifts at bars 33 and 37 and dips at 36 and 41. A real final hit, then natural decay. |
| Middle Eastern Moon (Abydos_Music) | 120.00, 3.63 | Triplet feel (tempogram peak 180), mood "mysterious", lighter percussion |
| Oriental World (_Music_for_Creators_) | 120.00, 3.19 | "Energetic oriental trap". Flat energy across the section, less natural; it was the v1 track. |
| Stomps Arabic, Darbuka Heartline, Chicha Fest | 122.8 / 119.7 / 121.4, weak fit (1.3–1.4) | Unstable against a 120 grid |

**Why this section:** the video's section changes land on the track's own phrase lifts (beat 8 = bar 33, beat 24 = bar 37, the strongest lift). The end card lands on the track's final hit.

## SFX (each one tied to an action, all on the measured beat grid)

| Use | Name | Author | Page | File (`01_assets/audio/sfx/`) |
|---|---|---|---|---|
| Hook slices 1 and 2 | Steel Blade Slice 2 | floraphonic | https://pixabay.com/sound-effects/film-special-effects-steel-blade-slice-2-188214/ | `blade-steel-slice-2-floraphonic-188214.mp3` |
| Slice wipe, knives → ازرع | Sword Slice 2 | DRAGON-STUDIO | https://pixabay.com/sound-effects/film-special-effects-sword-slice-2-393845/ | `blade-sword-slice-2-dragon-studio-393845.mp3` |
| Pill pops (فرع إزكي, phone) | Bubble Pop 06 | Universfield | https://pixabay.com/sound-effects/film-special-effects-bubble-pop-06-351337/ | `pop-bubble-06-universfield-351337.mp3` |
| Leaf grows to fill the frame | Air Swoosh | Universfield | https://pixabay.com/sound-effects/film-special-effects-air-swoosh-352049/ | `whoosh-air-swoosh-universfield-352049.mp3` |
| Leaf closes into the badge | Thin Swoosh | Universfield | https://pixabay.com/sound-effects/film-special-effects-thin-swoosh-352756/ | `whoosh-thin-swoosh-universfield-352756.mp3` |
| Section downbeats (5) | Low Thumpy Kick Reverb Hit | Black_Kumizhi | https://pixabay.com/sound-effects/technology-low-thumpy-kick-reverb-hit-494833/ | `thump-low-kick-reverb-black-kumizhi-494833.mp3` |
| Reaction on "فعلاً" (fruit proof) | Positive Tone Man Says Wow | floraphonic | https://pixabay.com/sound-effects/people-positive-tone-man-says-wow-214614/ | `reaction-man-says-wow-floraphonic-214614.mp3` |
| Reaction on the badge | Sound Effect: Twinkle/Sparkle | ShidenBeatsMusic | https://pixabay.com/sound-effects/film-special-effects-sound-effect-twinklesparkle-115095/ | `reaction-twinkle-sparkle-shidenbeatsmusic-115095.mp3` |

All 8 are human-made (no AI label) under the Pixabay Content License. The sparkle's pitch classes (F, C, G) sit in the music's tonal centre (C, G, E, E♭).

## Mix
- 14 SFX events in 24 s, mixed −8 to −14 dB under the music.
- Each is placed by its own attack, or by its pass-by (energy centre of the loudest 6 dB) for the two whooshes.
- The music dips 3 dB under the slice (beat 8) and the reaction (beat 27), and 2.5 dB under the badge (beat 38).
- Final: **−14.0 LUFS integrated, −1.7 dBTP true peak, LRA 4.2 LU**, measured on the AAC audio inside the final MP4.
- Method: linear gain, then a limiter run at 4× oversampling with a −2 dBFS ceiling. It only trims the mastered track's own drum transients; the SFX alone peak at −7.5 dBFS.
- Scripts: `02_src/tools/mix_audio.py`, `02_src/tools/loudness.py`.

**Not verified by ear:** I can't listen to audio. The track and SFX were chosen from their descriptions and tags and checked by measurement only. The "wow" reaction is the riskiest choice. Removing it is one line in `mix_audio.py` (the beat-27 cue).
