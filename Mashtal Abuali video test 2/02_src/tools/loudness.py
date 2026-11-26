"""Normalise 03_output/qc/mix_raw.wav to -14 LUFS integrated, true peak <= -1 dBTP after AAC.

Linear gain, then a peak limiter run at 4x oversampling (catches inter-sample peaks) that only
touches the mastered music's drum transients. Each pass is encoded to AAC (as in the final MP4)
and measured there; gain and ceiling are adjusted until I = -14 +-0.15 LU and TP <= -1.2 dBTP.
Writes 03_output/qc/mix_final.wav (+ loudness.json).
"""
import json, os, re, subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
QC = os.path.join(ROOT, '03_output', 'qc')
TARGET, TP_OK = -14.0, -1.2


def measure(path):
    r = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'],
                       capture_output=True, text=True)
    s = r.stderr[r.stderr.rfind('Summary:'):]
    return (float(re.search(r'I:\s+(-?[\d.]+) LUFS', s).group(1)), float(re.search(r'Peak:\s+(-?[\d.]+) dBFS', s).group(1)),
            float(re.search(r'LRA:\s+(-?[\d.]+) LU', s).group(1)))


def render(gain, ceil_db, out):
    lim = 10 ** (ceil_db / 20)
    af = (f'volume={gain:.3f}dB,aresample=192000,alimiter=limit={lim:.4f}:attack=3:release=60:level=disabled,'
          f'aresample=48000')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', os.path.join(QC, 'mix_raw.wav'), '-af', af, '-c:a', 'pcm_f32le', out], check=True)
    aac = os.path.join(QC, '_aac_test.m4a')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', out, '-c:a', 'aac', '-b:a', '256k', aac], check=True)
    return aac


def main():
    I0, TP0, _ = measure(os.path.join(QC, 'mix_raw.wav'))
    gain, ceil_db = TARGET - I0, -2.0
    out = os.path.join(QC, 'mix_final.wav')
    for it in range(8):
        aac = render(gain, ceil_db, out)
        Iw, TPw, _ = measure(out)
        I, TP, LRA = measure(aac)
        print(f'pass {it}: gain {gain:+.2f} dB, ceiling {ceil_db:.2f} dBFS -> wav I {Iw:.2f} TP {TPw:.2f} | aac I {I:.2f} TP {TP:.2f} LRA {LRA:.1f}')
        ok_i, ok_tp = abs(I - TARGET) <= 0.15, TP <= TP_OK
        if ok_i and ok_tp:
            break
        if not ok_tp:
            ceil_db -= (TP - TP_OK) + 0.1
        gain += TARGET - I
    os.remove(aac)
    json.dump(dict(raw_I=I0, raw_TP=TP0, gain_db=round(gain, 2), ceiling_dbfs=round(ceil_db, 2), aac_I=I, aac_TP=TP, LRA=LRA),
              open(os.path.join(QC, 'loudness.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
