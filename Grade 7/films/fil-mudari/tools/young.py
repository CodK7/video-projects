"""Make a library voice sound like a 12-year-old boy: raise the pitch and, less, the formants (rubberband).

ElevenLabs Voice Design refuses child voices, so Salem and Khalid are young adult library voices
(Hamid, Abdusamad) shifted here. Pass 1 moves pitch and formants together (a smaller vocal tract);
pass 2 raises the pitch alone. Same settings for every line of a character.

  py -3.14 films/fil-mudari/tools/young.py salem takes/03_salem-hamid_t1.mp3 lines/03_salem.mp3
"""
import subprocess
import sys

# semitones: (formant + pitch together, pitch only). Salem lively and higher, Khalid calmer and deeper.
SHIFT = {"salem": (3.5, 2.5), "khalid": (2.5, 1.0)}


def young(who, src, out):
    both, pitch = SHIFT[who]
    af = (f"rubberband=pitch={2 ** (both / 12):.5f}:formant=shifted:pitchq=quality,"
          f"rubberband=pitch={2 ** (pitch / 12):.5f}:formant=preserved:pitchq=quality")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(src), "-af", af, "-c:a", "libmp3lame", "-b:a", "256k",
                    str(out)], check=True)


if __name__ == "__main__":
    young(sys.argv[1], sys.argv[2], sys.argv[3])
