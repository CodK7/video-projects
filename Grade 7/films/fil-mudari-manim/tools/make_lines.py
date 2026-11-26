"""Build voice/eleven/lines/NN_who.mp3 from the chosen raw ElevenLabs takes in voice/eleven/choices.json.

Salem and Khalid get the young.py pitch/formant shift; lines marked long_vowel get long_vowel.py first, on the
raw take (the vowel is more periodic before the shift). The narrator is copied as is.

  py -3.14 films/fil-mudari/tools/make_lines.py films/fil-mudari/voice/eleven [03_salem 05_salem ...]
"""
import json
import shutil
import sys
import tempfile
from pathlib import Path

import long_vowel
import young


def build(vdir, name, choice):
    src = vdir / "takes" / f"{choice['take']}.mp3"
    out = vdir / "lines" / f"{name}.mp3"
    who = name.split("_", 1)[1]
    with tempfile.TemporaryDirectory() as tmp:
        if choice.get("long_vowel"):
            lv = Path(tmp) / "long.mp3"
            long_vowel.main(str(src), str(lv))
            src = lv
        if who in young.SHIFT:
            young.young(who, src, out)
        else:
            shutil.copyfile(src, out)
    print(f"{name} <- {choice['take']}{' + long vowel' if choice.get('long_vowel') else ''}")


def main(vdir, only):
    vdir = Path(vdir)
    choices = json.loads((vdir / "choices.json").read_text(encoding="utf-8"))
    (vdir / "lines").mkdir(exist_ok=True)
    for name, choice in choices.items():
        if name != "_" and (not only or name in only):
            build(vdir, name, choice)


if __name__ == "__main__":
    main(sys.argv[1], set(sys.argv[2:]))
