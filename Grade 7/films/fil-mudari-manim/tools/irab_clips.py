"""Cut the critical i'rab phrases out of voice.wav into one file for the ear check (Whisper does not hear endings).

Each phrase is found in words.json on its line, cut with 0.15 s before and after, joined with 0.6 s gaps,
normalised to -16 LUFS and written as MP3 192k.

  py -3.14 films/fil-mudari/tools/irab_clips.py films/fil-mudari/voice/eleven "الفعل-المضارع/عينات-الصوت/مقاطع-الإعراب.mp3"
"""
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf

PAD, GAP, LUFS = 0.15, 0.6, -16.0
CLIPS = [  # (script line, phrase)
    (12, "يَكْتُبُ"), (12, "يَرْضَى"), (12, "يَدْعُو"), (12, "يَقْضِي"),
    (14, "لَنْ يَكْتُبَ"), (14, "لَنْ يَدْعُوَ"), (14, "لَنْ يَقْضِيَ"), (14, "لَنْ يَرْضَى"),
    (13, "إِذَنْ"),
    (16, "لَمْ يَكْتُبْ"), (16, "لَمْ يَرْضَ"), (16, "لَمْ يَدْعُ"), (16, "لَمْ يَقْضِ"),
    (3, "لَمْ أَنْسى"), (17, "لَمْ أَنْسى"), (18, "لَمْ أَنْسَ"),
]
PUNCT = re.compile(r"[«»،:؟!.؛,\"'()]")


def find(words, n, phrase):
    line = [w for w in words if w["n"] == n]
    want = phrase.split()
    for k in range(len(line) - len(want) + 1):
        if [PUNCT.sub("", w["text"]) for w in line[k:k + len(want)]] == want:
            return line[k]["start"], line[k + len(want) - 1]["end"]
    sys.exit(f"line {n}: «{phrase}» not found in words.json")


def main(vdir, out):
    vdir = Path(vdir)
    words = json.loads((vdir / "words.json").read_text(encoding="utf-8"))
    y, sr = sf.read(vdir / "voice.wav")
    parts = []
    for n, phrase in CLIPS:
        a, b = find(words, n, phrase)
        i0, i1 = int(max(0, a - PAD) * sr), int(min(len(y) / sr, b + PAD) * sr)
        clip = y[i0:i1].copy()
        fade = int(0.01 * sr)
        clip[:fade] *= np.linspace(0, 1, fade)
        clip[-fade:] *= np.linspace(1, 0, fade)
        parts += [clip, np.zeros(int(GAP * sr))]
        print(f"{n:2d}  {a:7.3f}-{b:7.3f}  {phrase}")
    audio = np.concatenate(parts[:-1])
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / "clips.wav"
        sf.write(wav, audio, sr, subtype="PCM_24")
        # loudnorm limits true peaks; a plain gain to -16 LUFS clips this voice track
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(wav), "-af", f"loudnorm=I={LUFS}:TP=-1.5:LRA=11",
                        "-ar", str(sr), "-c:a", "libmp3lame", "-b:a", "192k", str(out)], check=True)
    print(f"{out}: {len(CLIPS)} clips, {len(audio) / sr:.1f}s")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
