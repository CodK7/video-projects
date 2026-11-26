"""Check the ElevenLabs lines against script.json.

For every line file voice/eleven/lines/NN_who.mp3:
  1. words: Whisper transcript vs the script text, both normalised (no tashkeel or punctuation,
     أ/إ/آ → ا, ى → ي, ة → ه). Any missing, extra or different word fails the line.
  2. age:   mean F0 (librosa.pyin). Boys 200–280 Hz, narrator 90–150 Hz.
  3. length: the final vowel of «أَنْسى» (lines 3, 17) must be clearly longer than in «أَنْسَ» (line 18).
Whisper words are cached in voice/eleven/stt/NN_who.json (used later for words.json).
Results go to voice/eleven/stt_report.md.

  py -3.14 films/fil-mudari/tools/stt_check.py films/fil-mudari/script.json films/fil-mudari/voice/eleven [3 5 18 ...]

After voice_build.py, `words` writes voice/eleven/words.json: every script word (with its tashkeel) and its
start/end on the full timeline (timeline.json start + the Whisper time inside the line, minus the trimmed silence).

  py -3.14 films/fil-mudari/tools/stt_check.py words films/fil-mudari/script.json films/fil-mudari/voice/eleven
"""
import difflib
import json
import re
import sys
import warnings
from pathlib import Path

warnings.filterwarnings("ignore")
import librosa
import numpy as np

SR = 16000
F0_RANGE = {"salem": (200, 280), "khalid": (200, 280), "narrator": (90, 150)}
TASHKEEL = re.compile(r"[ً-ٰٟـ]")
PUNCT = re.compile(r"[^\w\s]|_")
_model = None


def norm_word(w):
    w = TASHKEEL.sub("", w)
    w = PUNCT.sub("", w)
    w = re.sub("[أإآٱ]", "ا", w)
    return w.replace("ى", "ي").replace("ة", "ه")


def norm_words(text):
    return [n for n in (norm_word(w) for w in text.split()) if n]


def model():
    global _model
    if _model is None:
        from faster_whisper import WhisperModel
        _model = WhisperModel("large-v3-turbo", device="cpu", compute_type="int8")
    return _model


def transcribe(path, prompt):
    # Decode with librosa: the installed PyAV is too new for faster_whisper.decode_audio.
    y, _ = librosa.load(str(path), sr=SR, mono=True)
    segs, _ = model().transcribe(y.astype(np.float32), language="ar", word_timestamps=True, beam_size=5,
                                 vad_filter=False, condition_on_previous_text=False)
    words = []
    for s in segs:
        for w in s.words:
            words.append({"word": w.word.strip(), "start": round(w.start, 3), "end": round(w.end, 3),
                          "p": round(w.probability, 3)})
    return words


def compare(ref_text, words):
    ref = norm_words(ref_text)
    hyp = [n for n in (norm_word(w["word"]) for w in words) if n]
    issues = []
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, ref, hyp, autojunk=False).get_opcodes():
        if op == "equal":
            continue
        r, h = ref[i1:i2], hyp[j1:j2]
        # Whisper spells words the dictionary way (لم يرضى for a spoken لم يرضَ), so a difference in a
        # final long-vowel letter only is a "vowel" note for the ear check, not a failed word.
        if op == "replace" and len(r) == len(h) and all(soft_equal(a, b) for a, b in zip(r, h)):
            op = "vowel"
        issues.append({"op": op, "ref": " ".join(r), "heard": " ".join(h)})
    return ref, hyp, issues


def soft_equal(a, b):
    if {a, b} == {"اذن", "اذا"}:  # «إِذًا» and «إِذَنْ» sound the same; Whisper writes either
        return True
    strip = lambda w: re.sub("[اويه]+$", "", w)
    return strip(a) == strip(b)


def hard(issues):
    return [i for i in issues if i["op"] != "vowel"]


def f0_stats(y):
    f0, voiced, _ = librosa.pyin(y, fmin=60, fmax=500, sr=SR, frame_length=1024, hop_length=160)
    f = f0[voiced & np.isfinite(f0)]
    if len(f) == 0:
        return None, None
    return float(np.mean(f)), float(np.median(f))


def final_vowel(y, word):
    span = vowel_span(y, word)
    return round(span[1] - span[0], 3) if span else None


def vowel_span(y, word):
    """(start, end) in seconds of the vowel after the س of «أنسى/أنس»: from the end of the س hiss to the
    closure of the following «الدّرس» (energy drop), in 5 ms steps."""
    a, b = int(max(0, word["start"] - 0.05) * SR), int(min(len(y) / SR, word["end"] + 0.35) * SR)
    seg = y[a:b]
    hop = 80
    S = np.abs(librosa.stft(seg, n_fft=512, hop_length=hop)) ** 2
    freqs = librosa.fft_frequencies(sr=SR, n_fft=512)
    rms = np.sqrt(S.sum(0))
    hiss = (S[freqs >= 3500].sum(0) / (S.sum(0) + 1e-12) > 0.5) & (rms > 0.05 * rms.max())
    # the س is the last hiss inside the word (Whisper's word end can be early, so allow 50 ms more)
    idx = np.where(hiss[:int((word["end"] - word["start"] + 0.1) * SR / hop)])[0]
    if not len(idx):
        return None
    s_end = idx[-1] + 1
    peak = rms[s_end:s_end + 60].max()
    k = s_end
    while k < min(len(rms), s_end + 6) and rms[k] <= 0.25 * peak:  # weak onset right after the hiss
        k += 1
    while k < len(rms) and rms[k] > 0.25 * peak and not hiss[k]:
        k += 1
    return a / SR + s_end * hop / SR, a / SR + k * hop / SR


def main(script_path, voice_dir, only):
    script = json.loads(Path(script_path).read_text(encoding="utf-8"))
    vdir = Path(voice_dir)
    (vdir / "stt").mkdir(parents=True, exist_ok=True)
    lines, n = [], 0
    for scene in script["scenes"]:
        for line in scene["lines"]:
            n += 1
            lines.append((n, line))
    rows, vowel = [], {}
    for n, line in lines:
        if only and n not in only:
            continue
        path = vdir / "lines" / f"{n:02d}_{line['who']}.mp3"
        if not path.exists():
            continue
        words = transcribe(path, line["text"])
        (vdir / "stt" / f"{n:02d}_{line['who']}.json").write_text(
            json.dumps(words, ensure_ascii=False, indent=1), encoding="utf-8")
        ref, hyp, issues = compare(line["text"], words)
        y, _ = librosa.load(str(path), sr=SR, mono=True)
        y_trim, _ = librosa.effects.trim(y, top_db=42)
        mean_f0, med_f0 = f0_stats(y_trim)
        lo, hi = F0_RANGE[line["who"]]
        age_ok = mean_f0 is not None and lo <= mean_f0 <= hi
        for w in words:
            if norm_word(w["word"]) in ("انسي", "انس") and n in (3, 17, 18):
                vowel[n] = {"word": w["word"], "word_dur": round(w["end"] - w["start"], 3),
                            "vowel": final_vowel(y, w)}
        rows.append({"n": n, "who": line["who"], "dur": round(len(y_trim) / SR, 2), "issues": issues,
                     "heard": " ".join(w["word"] for w in words), "f0": mean_f0, "f0_med": med_f0,
                     "age_ok": age_ok})
        flag = "OK " if not hard(issues) else "BAD"
        print(f"{flag} {n:02d} {line['who']:8s} f0={mean_f0 or 0:5.0f}Hz {'' if age_ok else '(age?)'} "
              f"{len(y_trim) / SR:5.2f}s  {issues if issues else ''}")
    write_report(vdir, rows, vowel)


def write_report(vdir, rows, vowel):
    path = vdir / "stt_report.md"
    old = {}
    if path.exists():
        # keep earlier results for lines not checked this run
        for m in re.finditer(r"<!--row (\d+) (.*?)-->", path.read_text(encoding="utf-8")):
            old[int(m.group(1))] = json.loads(m.group(2))
        for m in re.finditer(r"<!--vowel (\d+) (.*?)-->", path.read_text(encoding="utf-8")):
            vowel.setdefault(int(m.group(1)), json.loads(m.group(2)))
    for r in rows:
        old[r["n"]] = r
    out = ["# تقرير التحقق من النطق (Whisper large-v3-turbo + librosa.pyin)", "",
           "| # | المتحدث | المدة | F0 متوسط | العمر | الكلمات | ما سمعه Whisper |", "|---|---|---|---|---|---|---|"]
    for n in sorted(old):
        r = old[n]
        words = ("✔" if not hard(r["issues"]) else "✘") + " " + "؛ ".join(
            f"{'حركة' if i['op'] == 'vowel' else i['op']}: «{i['ref']}» ← «{i['heard']}»" for i in r["issues"])
        out.append(f"| {n} | {r['who']} | {r['dur']} ث | {r['f0'] or 0:.0f} هرتز | {'✔' if r['age_ok'] else '؟'} "
                   f"| {words} | {r['heard']} |")
    by_who = {}
    for r in old.values():
        if r["f0"]:
            by_who.setdefault(r["who"], []).append(r["f0"])
    out += ["", "## متوسط طبقة الصوت لكل شخصية", ""]
    for who, fs in sorted(by_who.items()):
        out.append(f"- {who}: {np.mean(fs):.0f} هرتز (من {len(fs)} جمل)")
    if "salem" in by_who and "khalid" in by_who:
        d = abs(np.mean(by_who["salem"]) - np.mean(by_who["khalid"]))
        out.append(f"- الفرق بين سالم وخالد: {d:.0f} هرتز {'✔' if d >= 15 else '(أقل من 15)'}")
    if vowel:
        out += ["", "## طول الحركة الأخيرة: «أَنْسى» (3، 17) مقابل «أَنْسَ» (18)", ""]
        for n in sorted(vowel):
            v = vowel[n]
            out.append(f"- الجملة {n}: «{v['word']}» مدة الكلمة {v['word_dur']} ث، الحركة بعد السين {v['vowel']} ث")
    out += [""] + [f"<!--row {n} {json.dumps(old[n], ensure_ascii=False)}-->" for n in sorted(old)]
    out += [f"<!--vowel {n} {json.dumps(vowel[n], ensure_ascii=False)}-->" for n in sorted(vowel)]
    path.write_text("\n".join(out) + "\n", encoding="utf-8")
    print(f"report: {path}")


def line_words(text, words):
    """Pair every script word of a line (with tashkeel and punctuation) with Whisper times: [(word, start, end)]."""
    raw = [w for w in text.split() if norm_word(w)]
    ref = [norm_word(w) for w in raw]
    heard = [w for w in words if norm_word(w["word"])]
    hyp = [norm_word(w["word"]) for w in heard]
    times = [None] * len(raw)
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, ref, hyp, autojunk=False).get_opcodes():
        if op == "equal" or (op == "replace" and i2 - i1 == j2 - j1):
            for k in range(i2 - i1):
                times[i1 + k] = (heard[j1 + k]["start"], heard[j1 + k]["end"])
        elif op == "replace":
            # Whisper split or merged words: share the heard span between the script words by length
            spread(times, ref, i1, i2, heard[j1]["start"], heard[j2 - 1]["end"])
    i = 0
    while i < len(raw):  # script words Whisper missed share the gap between their neighbours
        if times[i] is None:
            j = i
            while j < len(raw) and times[j] is None:
                j += 1
            a = times[i - 1][1] if i else None
            b = times[j][0] if j < len(raw) else None
            if a is None:
                a = max(0.0, b - 0.3 * (j - i)) if b is not None else 0.0
            if b is None:
                b = a + 0.3 * (j - i)
            spread(times, ref, i, j, a, b)
            i = j
        i += 1
    return [(w, a, b) for w, (a, b) in zip(raw, times)]


def spread(times, ref, i1, i2, a, b):
    total = sum(len(ref[i]) for i in range(i1, i2))
    for i in range(i1, i2):
        d = (b - a) * len(ref[i]) / total
        times[i] = (a, a + d)
        a += d


def write_words(script_path, voice_dir):
    vdir = Path(voice_dir)
    timeline = json.loads((vdir / "timeline.json").read_text(encoding="utf-8"))
    out = []
    for row in timeline:
        name = f"{row['n']:02d}_{row['who']}"
        words = json.loads((vdir / "stt" / f"{name}.json").read_text(encoding="utf-8"))
        # voice_build.py trims the leading silence (top_db 42 at 48 kHz) and pads 30 ms
        y, sr = librosa.load(str(vdir / "lines" / f"{name}.mp3"), sr=48000, mono=True)
        _, (i0, _) = librosa.effects.trim(y, top_db=42, frame_length=1024, hop_length=128)
        shift = row["start"] + 0.03 - i0 / sr
        for i, (w, a, b) in enumerate(line_words(row["text"], words)):
            out.append({"n": row["n"], "i": i, "text": w, "start": round(max(row["start"], a + shift), 3),
                        "end": round(min(row["end"], b + shift), 3)})
    (vdir / "words.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"words.json: {len(out)} words in {len(timeline)} lines")


if __name__ == "__main__":
    if sys.argv[1] == "words":
        write_words(sys.argv[2], sys.argv[3])
    else:
        main(sys.argv[1], sys.argv[2], {int(a) for a in sys.argv[3:]})
