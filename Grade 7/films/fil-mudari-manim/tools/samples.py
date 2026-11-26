"""Join chosen lines of one character into a listening sample (0.6 s gaps, -16 LUFS, MP3 192k).

  py -3.14 films/fil-mudari/tools/samples.py films/fil-mudari/voice/eleven/lines "الفعل-المضارع/عينات-الصوت/عينة-سالم.mp3" 03_salem 05_salem 18_salem
"""
import subprocess
import sys
import tempfile
import warnings
from pathlib import Path

warnings.filterwarnings("ignore")
import librosa
import numpy as np
import pyloudnorm as pyln
import soundfile as sf

SR = 44100
GAP = 0.6
LUFS = -16.0


def main(lines_dir, out, names):
    parts = []
    for name in names:
        y, _ = librosa.load(str(Path(lines_dir) / f"{name}.mp3"), sr=SR, mono=True)
        y, _ = librosa.effects.trim(y, top_db=42, frame_length=1024, hop_length=128)
        parts += [y, np.zeros(int(GAP * SR))]
    y = np.concatenate(parts[:-1])
    meter = pyln.Meter(SR)
    y = pyln.normalize.loudness(y, meter.integrated_loudness(y), LUFS)
    peak = np.max(np.abs(y))
    if peak > 0.89:  # keep true peak under about -1 dBFS
        y *= 0.89 / peak
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / "s.wav"
        sf.write(wav, y, SR, subtype="PCM_24")
        Path(out).parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(wav), "-c:a", "libmp3lame", "-b:a", "192k", str(out)],
                       check=True)
    print(f"{out}: {len(y) / SR:.1f}s")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3:])
