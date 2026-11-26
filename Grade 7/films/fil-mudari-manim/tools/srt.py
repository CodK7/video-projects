"""Build the subtitle file for the fil-mudari film (UTF-8 BOM, CRLF).

Usage (from the project root):
    py -3.14 films/fil-mudari/tools/srt.py [out.srt]      # default out/fil-mudari.srt

Inputs: films/fil-mudari/script.json (text, section), voice/eleven/timeline.json (line times),
voice/eleven/words.json (word times). One cue per line. A line longer than 80 letters (tashkeel not
counted) is split into two cues at the word ending in "،" or ":" nearest the middle. The speaker name is
written only for salem/khalid lines in the dialogue and recall sections.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
FILM = ROOT / "films" / "fil-mudari"
VOICE = FILM / "voice" / "eleven"
MAX_LETTERS = 80
NAMED_SECTIONS = {"dialogue", "recall"}
TASHKEEL = re.compile(r"[ً-ْٰ]")
CLOSERS = "»\"')]"


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def stamp(sec):
    ms = round(sec * 1000)
    h, ms = divmod(ms, 3600000)
    m, ms = divmod(ms, 60000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def letters(text):
    return len(TASHKEEL.sub("", text))


def split_point(words):
    """Index i so that cue 1 = words[:i+1]; the word i ends in a comma or colon, nearest the middle."""
    total = letters(" ".join(words))
    best, best_d, run = None, None, 0
    for i, w in enumerate(words[:-1]):
        run += letters(w) + (1 if i else 0)
        if w.rstrip(CLOSERS)[-1:] in ("،", ":"):
            d = abs(run - total / 2)
            if best_d is None or d < best_d:
                best, best_d = i, d
    return best


def build():
    script = load(FILM / "script.json")
    timeline = load(VOICE / "timeline.json")
    words = load(VOICE / "words.json")
    lines = [(sc["section"], ln) for sc in script["scenes"] for ln in sc["lines"]]
    assert len(lines) == len(timeline), "script.json and timeline.json differ in line count"
    cues = []
    for (section, ln), tl in zip(lines, timeline):
        assert ln["text"] == tl["text"], f"line {tl['n']}: script text differs from timeline"
        tokens = ln["text"].split()
        wt = sorted((w for w in words if w["n"] == tl["n"]), key=lambda w: w["i"])
        assert len(wt) == len(tokens), f"line {tl['n']}: words.json has {len(wt)} words, script has {len(tokens)}"
        name = tl["name"] if section in NAMED_SECTIONS and ln["who"] in ("salem", "khalid") else ""
        prefix = f"{name}: " if name else ""
        i = split_point(tokens) if letters(ln["text"]) > MAX_LETTERS else None
        if i is None:
            cues.append((tl["start"], tl["end"], prefix + ln["text"]))
        else:
            cues.append((tl["start"], wt[i]["end"], prefix + " ".join(tokens[: i + 1])))
            cues.append((wt[i + 1]["start"], tl["end"], " ".join(tokens[i + 1:])))
    return cues


def main():
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "out" / "fil-mudari.srt"
    cues = build()
    for a, b in zip(cues, cues[1:]):
        assert a[1] <= b[0], f"overlap at {a[1]} > {b[0]}"
    blocks = [f"{k}\n{stamp(s)} --> {stamp(e)}\n{text}\n" for k, (s, e, text) in enumerate(cues, 1)]
    out.parent.mkdir(parents=True, exist_ok=True)
    data = "\n".join(blocks).replace("\n", "\r\n")
    with open(out, "w", encoding="utf-8-sig", newline="") as f:
        f.write(data)
    print(f"{out}: {len(cues)} cues")


if __name__ == "__main__":
    main()
