"""Build the dialogue track from script.json.

Each line is synthesized on its own (edge-tts), trimmed, loudness-matched and placed on the
timeline with the pause from the script, so speakers never overlap and every line has an exact
start/end time (used for subtitles and for placing shots).
With engine "eleven" the lines are read from <out>/lines/NN_who.mp3 (built by make_lines.py).

  py -3.14 films/fil-mudari/tools/voice_build.py films/fil-mudari/script.json films/fil-mudari/voice/eleven
"""
import asyncio
import json
import sys
import warnings
from pathlib import Path

warnings.filterwarnings("ignore")
import edge_tts
import librosa
import numpy as np
import pyloudnorm as pyln
import soundfile as sf

SR = 48000
LINE_LUFS = -20.0   # every line matched to the same loudness before mixing
LEAD_IN = 0.35      # silence before the first word


ROOT = Path(__file__).resolve().parents[1]
_cb = None


def chatterbox(text, ch, path):
    """Chatterbox Multilingual (open model, runs locally on the CPU, no account needed).
    The character's timbre comes from a short reference clip (ch["ref"], relative to the film folder)."""
    global _cb
    import torch
    if _cb is None:
        from chatterbox.mtl_tts import ChatterboxMultilingualTTS
        _cb = ChatterboxMultilingualTTS.from_pretrained(device="cpu")
    torch.manual_seed(ch.get("seed", 7))
    wav = _cb.generate(text, language_id="ar", audio_prompt_path=str(ROOT / ch["ref"]),
                       exaggeration=ch.get("exaggeration", 0.4), cfg_weight=ch.get("cfg", 0.4),
                       temperature=ch.get("temperature", 0.6))
    sf.write(path, wav.squeeze(0).numpy(), _cb.sr)


def spoken(line, ch):
    """Text sent to the engine. "tts_<engine>" holds a pronunciation spelling for one engine
    (e.g. tts_edge: يَرْضا for يَرْضَى, which the edge voices read short); "text" stays the display form."""
    return line.get("tts_" + ch.get("engine", "edge"), line["text"])


async def synth(text, ch, path):
    if ch.get("engine") == "eleven":
        # ElevenLabs lines are generated in the web app and built by make_lines.py, never here
        sys.exit(f"missing {path}: add the take to voice/eleven/choices.json and run tools/make_lines.py")
    if ch.get("engine") == "chatterbox":
        return chatterbox(text, ch, path)
    c = edge_tts.Communicate(text, ch["voice"], rate=ch["rate"], pitch=ch["pitch"])
    await c.save(str(path))


def load_line(path):
    y, _ = librosa.load(str(path), sr=SR, mono=True)
    y, _ = librosa.effects.trim(y, top_db=42, frame_length=1024, hop_length=128)
    pad = np.zeros(int(0.03 * SR))
    y = np.concatenate([pad, y, pad])
    meter = pyln.Meter(SR)
    y = pyln.normalize.loudness(y, meter.integrated_loudness(y), LINE_LUFS)
    fade = int(0.01 * SR)
    y[:fade] *= np.linspace(0, 1, fade)
    y[-fade:] *= np.linspace(1, 0, fade)
    return y


async def main(script_path, out_dir):
    script = json.loads(Path(script_path).read_text(encoding="utf-8"))
    out = Path(out_dir)
    (out / "lines").mkdir(parents=True, exist_ok=True)
    chars = script["characters"]
    timeline, chunks, t = [], [np.zeros(int(LEAD_IN * SR))], LEAD_IN
    n = 0
    for scene in script["scenes"]:
        for line in scene["lines"]:
            n += 1
            if line.get("skip"):   # left out of this cut: no audio, no timeline row, numbering unchanged
                continue
            ext =".wav" if chars[line["who"]].get("engine") == "chatterbox" else ".mp3"
            mp3 = out / "lines" / f"{n:02d}_{line['who']}{ext}"
            if not mp3.exists():
                await synth(spoken(line, chars[line["who"]]), chars[line["who"]], mp3)
            y = load_line(mp3)
            dur = len(y) / SR
            timeline.append({"n": n, "scene": scene["id"], "who": line["who"],
                             "name": chars[line["who"]]["name"], "text": line["text"],
                             "start": round(t, 3), "end": round(t + dur, 3),
                             "think": line.get("think", False)})
            chunks += [y, np.zeros(int(line["gap"] * SR))]
            t += dur + line["gap"]
    voice = np.concatenate(chunks)
    sf.write(out / "voice.wav", voice, SR, subtype="PCM_24")
    (out / "timeline.json").write_text(json.dumps(timeline, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"lines={n} total={len(voice) / SR:.2f}s")
    for s in script["scenes"]:
        rows = [r for r in timeline if r["scene"] == s["id"]]
        if not rows:
            continue
        print(f"scene {s['id']}: {rows[0]['start']:6.2f} -> {rows[-1]['end']:6.2f}  {s['title']}")


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1], sys.argv[2]))
