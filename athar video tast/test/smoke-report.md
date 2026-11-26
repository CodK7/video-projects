# Smoke test

2026-10-28T15:22:00.431Z · **all 16 checks passed**

| | Check | Result |
|---|---|---|
| PASS | test track is 3 s | 3.000 s, 48000 Hz, 2 ch |
| PASS | track at -14 LUFS (audio.py measure) | -14 LUFS, -1.14 dBTP |
| PASS | beats measured with librosa | 5 beats @ 120 bpm · librosa.beat_track + attack refinement · median err 1.5 ms |
| PASS | 90 frames rendered per run | 90 / 90 |
| PASS | frames identical across runs (PNG sha256) | all 90 match, 1 worker vs 6 workers |
| PASS | frames not all the same (film actually moves) | 90 unique frames |
| PASS | decoded MP4 frames identical across runs | 90 decoded frames compared |
| PASS | video codec H.264 | h264 (High) |
| PASS | pixel format yuv420p | yuv420p |
| PASS | 1920x1080 @ 30 fps | 1920x1080 @ 30/1 |
| PASS | BT.709 color tags | bt709/bt709/bt709, tv |
| PASS | audio muxed (AAC 48 kHz) | aac 48000 Hz 2 ch |
| PASS | duration 3 s | 3.000 s |
| PASS | encoded at CRF 16 | x264 crf=16.0 |
| PASS | muxed audio ≈ -14 LUFS (ffmpeg ebur128) | -14 LUFS |
| PASS | contact sheet written | test/smoke-contact.png |

## Outputs
- `test/smoke.mp4` (30834 KB): render #1, 1 worker
- `test/smoke-run2.mp4` (30834 KB): render #2, 6 workers
- `test/smoke-hashes-1.json`, `test/smoke-hashes-2.json`: sha256 of every frame PNG
- `test/smoke-contact.png`: one frame per beat
- test track: `films/_template/audio.wav` + `beats.json` (from `films/_template/score.json`)

## Timings
- audio: 3 s test track: 4.0 s
- ffprobe audio.wav: 0.0 s
- render #1 (1 worker): 15.8 s
- render #2 (6 workers): 13.7 s
- contact sheet: 1.6 s
- framemd5 smoke.mp4: 0.7 s
- framemd5 smoke-run2.mp4: 0.7 s
- ffprobe smoke.mp4: 0.1 s
- loudness of muxed audio: 0.1 s
