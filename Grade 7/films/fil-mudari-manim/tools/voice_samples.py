"""Per-character voice samples (10-15 s) for approval, in a main and an alternative voice.

  py -3.14 films/fil-mudari/tools/voice_samples.py films/fil-mudari/script.json <out_dir>
"""
import asyncio
import json
import subprocess
import sys
import warnings
from pathlib import Path

warnings.filterwarnings("ignore")
import numpy as np
import pyloudnorm as pyln
import soundfile as sf

sys.path.insert(0, str(Path(__file__).parent))
from voice_build import SR, load_line, spoken, synth

PICKS = {"maryam": [1, 3, 13, 24], "salem": [2, 11, 20], "jad": [10, 23, 28]}
ALT = {who: {"engine": "chatterbox", "ref": f"voice/refs/{who}_b.wav"} for who in ("maryam", "salem", "jad")}
FILE = {"maryam": "مريم", "salem": "سالم", "jad": "الجد"}


async def main(script_path, out_dir):
    script = json.loads(Path(script_path).read_text(encoding="utf-8"))
    lines = [ln for sc in script["scenes"] for ln in sc["lines"]]
    out = Path(out_dir)
    work = out / "_work"
    work.mkdir(parents=True, exist_ok=True)
    for who, nums in PICKS.items():
        for tag, ch in (("أ", script["characters"][who]), ("ب", ALT[who])):
            parts = []
            for n in nums:
                ext = ".wav" if ch.get("engine") == "chatterbox" else ".mp3"
                mp3 = work / f"{who}_{tag}_{n:02d}{ext}"
                if not mp3.exists():
                    await synth(spoken(lines[n - 1], ch), ch, mp3)
                parts += [load_line(mp3), np.zeros(int(0.6 * SR))]
            y = np.concatenate([np.zeros(int(0.3 * SR))] + parts)
            meter = pyln.Meter(SR)
            y = pyln.normalize.loudness(y, meter.integrated_loudness(y), -16.0)
            wav = work / f"{who}_{tag}.wav"
            sf.write(wav, y, SR, subtype="PCM_24")
            dst = out / f"عينة-{FILE[who]}-صوت-{tag}.mp3"
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav), "-c:a", "libmp3lame",
                            "-b:a", "192k", str(dst)], check=True)
            print(f"{dst.name}: {len(y) / SR:.1f}s  ({ch.get('voice') or ch['ref']})")


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1], sys.argv[2]))
