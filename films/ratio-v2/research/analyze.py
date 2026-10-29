#!/usr/bin/env python
"""analyze.py: measure the style of Ratio's own videos and draw one contact sheet per video.

  py -P films/ratio-v2/research/analyze.py films/ratio-v2/research/videos.json -j 6 [--only id1,id2] [--force]

videos.json: [{"id", "file", "group", "source"}] (group: reel-own | reel-collab | story | post | maps).
Per video it writes research/data/<id>.json and research/sheets/<id>.jpg:
  shots      ffmpeg scdet scores at the native frame rate; a hard cut is score >= 10 (ffmpeg's default),
             cuts closer than 0.2 s merge (flash frames); dissolves/fades from runs of mid scores checked as a blend
  camera     ORB features + RANSAC similarity between frames sampled at 10 fps: speed (% of frame width / s),
             jitter (RMS of the path minus its 0.5 s moving average), zoom (% / s), direction consistency
  text       RapidOCR boxes at 2 fps, tracked over time; a track is an edit overlay when it survives a cut, or
             stays put (< 1% drift) for >= 1 s while the camera moves; other tracks are scene text (signs, cups)
  colour     mean brightness, saturation, warmth (R - B), contrast per shot; 6-colour k-means palette
  music      librosa: tempo, beats, percussive share (HPSS), brightness (spectral centroid), onset rate;
             cut-on-beat share (|cut - beat| <= 80 ms) against the chance rate
Run with -P (safe path; the packages live in user site-packages, which -I would hide): the media folders are data, never on sys.path.
"""
import argparse, json, math, os, subprocess, sys, tempfile
from concurrent.futures import ProcessPoolExecutor, as_completed
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SC_CUT = 10.0          # scdet score for a hard cut
MIN_SHOT = 0.20        # s
SAMPLE_FPS = 10
OCR_FPS = 2
BEAT_WIN = 0.080       # s


def run(cmd, binary=False):
    p = subprocess.run(cmd, capture_output=True)
    if p.returncode != 0:
        raise RuntimeError(f"{cmd[0]} failed: {p.stderr.decode('utf-8', 'replace')[-400:]}")
    return p.stdout if binary else p.stdout.decode('utf-8', 'replace')


def probe(path):
    j = json.loads(run(['ffprobe', '-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', path]))
    v = next(s for s in j['streams'] if s['codec_type'] == 'video')
    num, den = map(int, v['r_frame_rate'].split('/'))
    w, h = v['width'], v['height']
    for sd in v.get('side_data_list', []) or []:
        if abs(int(sd.get('rotation', 0))) in (90, 270):
            w, h = h, w
    return dict(width=w, height=h, fps=round(num / den, 3), fps_str=v['r_frame_rate'], duration=round(float(j['format']['duration']), 3),
                codec=v['codec_name'], audio=any(s['codec_type'] == 'audio' for s in j['streams']))


def scene_scores(path):
    out = run(['ffmpeg', '-hide_banner', '-v', 'error', '-i', path, '-vf',
               f'scale=180:320,scdet=threshold={SC_CUT},metadata=mode=print:file=-', '-an', '-f', 'null', '-'])
    t, s = [], []
    for line in out.splitlines():
        if line.startswith('frame:'):
            t.append(float(line.split('pts_time:')[1]))
        elif line.startswith('lavfi.scd.score='):
            s.append(float(line.split('=')[1]))
    n = min(len(t), len(s))
    return np.array(t[:n]), np.array(s[:n])


def read_frames(path, fps, w, h, long_side):
    if h >= w:
        sh, sw = long_side, max(2, int(round(w * long_side / h / 2)) * 2)
    else:
        sw, sh = long_side, max(2, int(round(h * long_side / w / 2)) * 2)
    raw = run(['ffmpeg', '-hide_banner', '-v', 'error', '-i', path, '-vf', f'fps={fps},scale={sw}:{sh}:flags=area',
               '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], binary=True)
    n = len(raw) // (sw * sh * 3)
    return np.frombuffer(raw[:n * sw * sh * 3], np.uint8).reshape(n, sh, sw, 3)


def read_frames_timed(path, src_fps, step, w, h, long_side):
    """Every Nth source frame (N = step * fps) with its real time from showinfo; the fps filter would shift
    each sample by up to half a step, enough to put a frame on the wrong side of a cut."""
    if h >= w:
        sh, sw = long_side, max(2, int(round(w * long_side / h / 2)) * 2)
    else:
        sw, sh = long_side, max(2, int(round(h * long_side / w / 2)) * 2)
    n = max(1, int(round(src_fps * step)))
    p = subprocess.run(['ffmpeg', '-hide_banner', '-v', 'info', '-i', path, '-vf', f"select='not(mod(n\\,{n}))',showinfo,scale={sw}:{sh}:flags=area",
                        '-fps_mode', 'passthrough', '-an', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], capture_output=True)
    raw = p.stdout
    times = [float(l.split('pts_time:')[1].split()[0]) for l in p.stderr.decode('utf-8', 'replace').splitlines() if 'Parsed_showinfo' in l and 'pts_time:' in l]
    k = min(len(raw) // (sw * sh * 3), len(times))
    return np.frombuffer(raw[:k * sw * sh * 3], np.uint8).reshape(k, sh, sw, 3), times[:k]


def detect_cuts(times, scores, duration):
    cuts = []
    for t, s in zip(times, scores):
        if s < SC_CUT or t < 0.05 or t > duration - 0.05:
            continue
        if cuts and t - cuts[-1]['t'] < MIN_SHOT:
            if s > cuts[-1]['score']:
                cuts[-1] = {'t': float(t), 'score': float(s), 'kind': 'cut'}
            continue
        cuts.append({'t': float(t), 'score': float(s), 'kind': 'cut'})
    return cuts


def frame_at(frames, t):
    return frames[min(len(frames) - 1, max(0, int(round(t * SAMPLE_FPS))))].astype(np.float32)


def detect_soft(times, scores, cuts, frames, duration):
    """Dissolves and fades: >= 5 frames of mid scores (2.5-10) whose middle frame is a blend of both ends."""
    soft, run_ = [], []
    hard = [c['t'] for c in cuts]

    def close(run_):
        if len(run_) < 5 or sum(s for _, s in run_) < 25:
            return
        t0, t1 = run_[0][0], run_[-1][0]
        if any(t0 - 0.15 <= h <= t1 + 0.15 for h in hard) or t0 < 0.1 or t1 > duration - 0.1:
            return
        a, b, m = frame_at(frames, t0 - 0.1), frame_at(frames, t1 + 0.1), frame_at(frames, (t0 + t1) / 2)
        d_ab = np.abs(a - b).mean()
        if d_ab < 18:
            return
        blend = np.abs(m - (a + b) / 2).mean()
        if blend < 0.6 * min(np.abs(m - a).mean(), np.abs(m - b).mean()):
            kind = 'fade' if m.mean() < 25 else 'dissolve'
            soft.append({'t': float((t0 + t1) / 2), 'score': float(max(s for _, s in run_)), 'kind': kind, 'span': [float(t0), float(t1)]})

    for t, s in zip(times, scores):
        if 2.5 <= s < SC_CUT:
            run_.append((t, s))
        else:
            close(run_)
            run_ = []
    close(run_)
    return soft


def motion_track(frames):
    import cv2
    orb = cv2.ORB_create(600, fastThreshold=12)
    bf = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True)
    grays = [cv2.cvtColor(f, cv2.COLOR_RGB2GRAY) for f in frames]
    feats = [orb.detectAndCompute(g, None) for g in grays]
    h, w = grays[0].shape
    cx, cy = w / 2, h / 2
    out = []
    for i in range(len(grays) - 1):
        (k0, d0), (k1, d1) = feats[i], feats[i + 1]
        r = None
        if d0 is not None and d1 is not None and len(k0) >= 12 and len(k1) >= 12:
            m = bf.match(d0, d1)
            if len(m) >= 12:
                p0 = np.float32([k0[x.queryIdx].pt for x in m])
                p1 = np.float32([k1[x.trainIdx].pt for x in m])
                M, inl = cv2.estimateAffinePartial2D(p0, p1, method=cv2.RANSAC, ransacReprojThreshold=2.0)
                if M is not None and inl is not None and inl.sum() >= 10:
                    s = math.hypot(M[0, 0], M[1, 0])
                    tx = M[0, 0] * cx + M[0, 1] * cy + M[0, 2] - cx
                    ty = M[1, 0] * cx + M[1, 1] * cy + M[1, 2] - cy
                    r = (tx / w, ty / w, math.log(max(1e-6, s)), math.degrees(math.atan2(M[1, 0], M[0, 0])))
        out.append(r)
    sharp = [float(cv2.Laplacian(g, cv2.CV_32F).var()) for g in grays]
    return out, sharp


def classify_camera(seg):
    """seg: list of (dx, dy, dlogs, drot) per 0.1 s (None where tracking failed)."""
    good = [s for s in seg if s is not None]
    if len(good) < 3:
        return {'class': 'n/a', 'tracked': round(len(good) / max(1, len(seg)), 2)}
    a = np.array(good)
    v = a[:, :2] * SAMPLE_FPS                      # frame widths per second
    speed = float(np.median(np.hypot(v[:, 0], v[:, 1]))) * 100
    path = np.cumsum(a[:, :2], axis=0)
    k = 5
    if len(path) >= k:
        pad = np.pad(path, ((k // 2, k // 2), (0, 0)), mode='edge')
        smooth = np.stack([np.convolve(pad[:, j], np.ones(k) / k, mode='valid') for j in range(2)], axis=1)
        jitter = float(np.sqrt(((path - smooth) ** 2).sum(axis=1).mean())) * 100
    else:
        jitter = 0.0
    zoom = float(np.median(a[:, 2])) * SAMPLE_FPS * 100
    tot = np.hypot(v[:, 0], v[:, 1]).sum()
    consistency = float(np.hypot(*v.sum(axis=0)) / tot) if tot > 0 else 0.0
    if speed < 1.0 and jitter < 0.12 and abs(zoom) < 1.5:
        cls = 'static'
    elif abs(zoom) >= 3 and abs(zoom) * 0.8 > speed:
        cls = 'push-in' if zoom > 0 else 'pull-out'
    elif jitter >= 0.35:
        cls = 'handheld'
    elif speed >= 3 and consistency >= 0.6:
        cls = 'move'
    else:
        cls = 'drift'
    return {'class': cls, 'speed': round(speed, 2), 'jitter': round(jitter, 3), 'zoom': round(zoom, 2),
            'consistency': round(consistency, 2), 'tracked': round(len(good) / max(1, len(seg)), 2)}


def colour_stats(frames):
    import cv2
    f = frames[:, ::4, ::4].reshape(-1, 3).astype(np.float32)
    hsv = cv2.cvtColor(frames[:, ::4, ::4].reshape(1, -1, 3), cv2.COLOR_RGB2HSV).reshape(-1, 3).astype(np.float32)
    y = 0.2126 * f[:, 0] + 0.7152 * f[:, 1] + 0.0722 * f[:, 2]
    return {'brightness': round(float(y.mean()), 1), 'contrast': round(float(y.std()), 1), 'saturation': round(float(hsv[:, 1].mean() / 2.55), 1),
            'warmth': round(float((f[:, 0] - f[:, 2]).mean()), 1)}


def palette(frames, k=6):
    from sklearn.cluster import MiniBatchKMeans
    px = frames[::3, ::6, ::6].reshape(-1, 3).astype(np.float32)
    if len(px) > 60000:
        px = px[np.random.default_rng(7).choice(len(px), 60000, replace=False)]
    km = MiniBatchKMeans(n_clusters=k, random_state=7, n_init=3).fit(px)
    share = np.bincount(km.labels_, minlength=k) / len(px)
    order = np.argsort(-share)
    return [{'hex': '#%02x%02x%02x' % tuple(int(c) for c in km.cluster_centers_[i]), 'share': round(float(share[i]), 3)} for i in order]


def ocr_tracks(path, w, h, cuts, motion, dur_v, src_fps):
    """Text boxes at OCR_FPS, tracked; classified overlay vs scene text.
    The recogniser only reads Latin, so boxes are kept whatever its confidence (text_score 0): an Arabic caption is
    still a box with a size, a place and a lifetime; its words are counted by eye from research/text/ crops."""
    import cv2
    import onnxruntime as ort
    if not getattr(ort, '_capped', False):          # 6 workers x all cores each thrash; 2 threads per session
        _SO = ort.SessionOptions

        def capped():
            so = _SO(); so.intra_op_num_threads = 2; so.inter_op_num_threads = 1
            return so
        ort.SessionOptions = capped
        ort._capped = True
    cv2.setNumThreads(2)
    from rapidocr_onnxruntime import RapidOCR
    eng = RapidOCR()
    eng.use_angle_cls = False                        # overlay text is upright
    frames, ftimes = read_frames_timed(path, src_fps, 1 / OCR_FPS, w, h, 960)
    step = float(np.median(np.diff(ftimes))) if len(ftimes) > 1 else 1 / OCR_FPS
    fh, fw = frames.shape[1:3]
    dets = []
    for i, f in enumerate(frames):
        res, _ = eng(cv2.cvtColor(f, cv2.COLOR_RGB2BGR), text_score=0.0, box_thresh=0.5, unclip_ratio=1.6)
        boxes = []
        for b in res or []:
            pts = np.array(b[0], dtype=np.float32)
            x0, y0 = pts.min(axis=0)
            x1, y1 = pts.max(axis=0)
            bh, bw = (y1 - y0) / fh, (x1 - x0) / fw
            if bh < 0.012 or bw * bh < 0.0006:
                continue
            boxes.append({'box': [float(x0 / fw), float(y0 / fh), float(x1 / fw), float(y1 / fh)], 'text': b[1], 'conf': float(b[2])})
        dets.append(boxes)

    def iou(a, b):
        ix = max(0, min(a[2], b[2]) - max(a[0], b[0])); iy = max(0, min(a[3], b[3]) - max(a[1], b[1]))
        inter = ix * iy
        u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
        return inter / u if u > 0 else 0

    tracks, active = [], []
    for i, boxes in enumerate(dets):
        nxt = []
        used = set()
        for tr in active:
            best, bj = 0.35, -1
            for j, b in enumerate(boxes):
                if j in used:
                    continue
                v = iou(tr['boxes'][-1], b['box'])
                if v > best:
                    best, bj = v, j
            if bj >= 0:
                used.add(bj)
                tr['boxes'].append(boxes[bj]['box']); tr['texts'].append(boxes[bj]['text']); tr['confs'].append(boxes[bj]['conf'])
                tr['last'] = i
                nxt.append(tr)
            elif i - tr['last'] <= 1:                 # one missed detection does not end a track
                nxt.append(tr)
            else:
                tracks.append(tr)
        for j, b in enumerate(boxes):
            if j not in used:
                nxt.append({'first': i, 'last': i, 'boxes': [b['box']], 'texts': [b['text']], 'confs': [b['conf']]})
        active = nxt
    tracks += active

    cut_t = [c['t'] for c in cuts]
    out = []
    for tr in tracks:
        t0, t1 = ftimes[tr['first']], ftimes[tr['last']] + step
        bx = np.array(tr['boxes'])
        # drift: a caption keeps its line (centre y, height) and one horizontal anchor (left, right or centre) even when
        # its words change; scene text moves with the camera in every way
        cy, hh = (bx[:, 1] + bx[:, 3]) / 2, bx[:, 3] - bx[:, 1]
        horiz = np.minimum.reduce([np.abs(bx[:, 0] - bx[0, 0]), np.abs(bx[:, 2] - bx[0, 2]), np.abs((bx[:, 0] + bx[:, 2]) / 2 - (bx[0, 0] + bx[0, 2]) / 2)])
        vd = float(max(np.abs(cy - cy[0]).max(), np.abs(hh - hh[0]).max())) if len(bx) > 1 else 0.0
        hd = float(horiz.max()) if len(bx) > 1 else 0.0
        drift = max(vd, hd)
        conf = float(np.mean(tr['confs']))
        # a cut between the first and the last frame the box was actually seen on
        spans_cut = any(ftimes[tr['first']] + 0.05 < c < ftimes[tr['last']] - 0.05 for c in cut_t)
        lo, hi = int(t0 * SAMPLE_FPS), int(t1 * SAMPLE_FPS)
        cam = [m for m in motion[lo:hi] if m is not None]
        cam_speed = float(np.median([math.hypot(m[0], m[1]) for m in cam])) * SAMPLE_FPS * 100 if cam else 0.0
        cam_zoom = abs(float(np.median([m[2] for m in cam]))) * SAMPLE_FPS * 100 if cam else 0.0
        life = t1 - t0
        # the shot the track starts in; edit text pops in or out mid-shot, a sign stays for the whole shot
        s0 = max([0.0] + [c for c in cut_t if c <= t0 + 0.1])
        s1 = min([dur_v] + [c for c in cut_t if c > t0 + 0.1])
        pops = t0 > s0 + 0.75 or t1 < s1 - 0.75
        if conf < 0.3:
            kind = 'noise'          # textures read as text: the recogniser finds nothing in them (real text, Arabic included, scores 0.4+)
        elif spans_cut and vd < 0.02:
            kind = 'overlay'        # the picture changed under it and the text line stayed (its words may change)
        elif life >= 1.0 and drift < 0.015 and (cam_speed > 1.5 or cam_zoom > 2):
            kind = 'overlay'        # stays put while the camera moves
        elif life >= 1.0 and vd < 0.02 and hd < 0.03 and pops:
            kind = 'overlay'        # pops in or out mid-shot
        elif life >= 1.0 and drift < 0.01:
            kind = 'static?'        # still box on a still shot for the whole shot: could be either; checked on the crops
        else:
            kind = 'scene'
        m = bx.mean(axis=0)
        out.append({'t0': round(t0, 2), 't1': round(t1, 2), 'box': [round(float(x), 4) for x in m], 'height_px1920': round(float(m[3] - m[1]) * 1920, 1),
                    'kind': kind, 'drift': round(drift, 4), 'cam_speed': round(cam_speed, 2), 'text': max(tr['texts'], key=len)[:60],
                    'conf': round(conf, 2)})
    return out


def union_seconds(ranges):
    if not ranges:
        return 0.0
    rs = sorted(ranges)
    tot, (a, b) = 0.0, rs[0]
    for x, y in rs[1:]:
        if x > b:
            tot += b - a; a, b = x, y
        else:
            b = max(b, y)
    return tot + b - a


def audio_feats(path, duration):
    import librosa
    with tempfile.TemporaryDirectory() as td:
        wav = os.path.join(td, 'a.wav')
        run(['ffmpeg', '-hide_banner', '-v', 'error', '-i', path, '-vn', '-ac', '1', '-ar', '22050', wav])
        y, sr = librosa.load(wav, sr=22050, mono=True)
    if len(y) < sr or float(np.sqrt((y ** 2).mean())) < 1e-4:
        return {'silent': True}
    # tempo two ways at a fine hop (5.8 ms; librosa's default 23 ms hop only resolves ~5 BPM steps near 120):
    #  bpm_ac  autocorrelation peak of the onset envelope (60-200 BPM, log-normal prior at 110), refined by a parabola
    #  bpm     line fit through the tracked beat times (beat index from the median gap, so a skipped beat does not bend it)
    # 'agree' when they match within 3 % (or at double/half): the tempo is trustworthy; otherwise it is speech/ambient
    hop = 128
    oenv = librosa.onset.onset_strength(y=y, sr=sr, hop_length=hop)
    ac = librosa.autocorrelate(oenv - oenv.mean(), max_size=int(60 / 40 * sr / hop) + 2)
    ac = ac / ac[0] if ac[0] > 0 else ac
    lags = np.arange(len(ac), dtype=np.float64)
    bpm_of = 60 * sr / (hop * np.maximum(lags, 1))
    ok = (bpm_of >= 60) & (bpm_of <= 200)
    score = np.where(ok, ac * np.exp(-0.5 * ((np.log2(bpm_of) - np.log2(110)) / 1.0) ** 2), -np.inf)
    L = int(np.argmax(score))
    a0, a1, a2 = ac[L - 1], ac[L], ac[min(L + 1, len(ac) - 1)]
    den = a0 - 2 * a1 + a2
    Lr = L + (0.5 * (a0 - a2) / den if den < 0 else 0.0)
    bpm_ac = float(60 * sr / (hop * Lr))
    clarity = float(ac[ok].max()) if ok.any() else 0.0
    _, beats = librosa.beat.beat_track(onset_envelope=oenv, sr=sr, hop_length=hop, start_bpm=bpm_ac, units='time')
    bpm_fit = None
    if len(beats) >= 6:
        ibi = float(np.median(np.diff(beats)))
        idx = np.round((beats - beats[0]) / ibi)
        bpm_fit = 60 / float(np.polyfit(idx, beats, 1)[0])
    agree = bpm_fit is not None and min(abs(bpm_fit / bpm_ac * m - 1) for m in (0.5, 1, 2)) < 0.03
    hrm, per = librosa.effects.hpss(y)
    ph = float((per ** 2).sum() / max(1e-9, (per ** 2).sum() + (hrm ** 2).sum()))
    cent = float(librosa.feature.spectral_centroid(y=y, sr=sr).mean())
    onsets = librosa.onset.onset_detect(onset_envelope=oenv, sr=sr, hop_length=hop, units='time')
    rms = librosa.feature.rms(y=y)[0]
    db = 20 * np.log10(np.maximum(rms, 1e-6))
    # key and mode: harmonic part's mean chroma against the Krumhansl-Kessler profiles (all 24 rotations)
    chroma = librosa.feature.chroma_cqt(y=hrm, sr=sr).mean(axis=1)
    maj = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
    mnr = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
    names = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
    keys = [(float(np.corrcoef(chroma, np.roll(prof, k))[0, 1]), f'{names[k]} {mode}') for mode, prof in (('major', maj), ('minor', mnr)) for k in range(12)]
    kc, key = max(keys)
    return {'key': key, 'key_corr': round(kc, 2),'silent': False, 'bpm': round(bpm_fit, 1) if bpm_fit else None, 'bpm_ac': round(bpm_ac, 1), 'tempo_agree': bool(agree),
            'beats': [round(float(b), 3) for b in beats], 'percussive': round(ph, 3),
            'centroid_hz': round(cent), 'onset_rate': round(len(onsets) / duration, 2), 'dyn_range_db': round(float(np.percentile(db, 95) - np.percentile(db, 10)), 1),
            'pulse_clarity': round(clarity, 3)}


def analyze(item, force=False):
    out_json = os.path.join(HERE, 'data', f"{item['id']}.json")
    if os.path.exists(out_json) and not force:
        return item['id'], 'cached'
    meta = probe(item['file'])
    dur = meta['duration']
    times, scores = scene_scores(item['file'])
    frames = read_frames(item['file'], SAMPLE_FPS, meta['width'], meta['height'], 384)
    cuts = detect_cuts(times, scores, dur)
    soft = detect_soft(times, scores, cuts, frames, dur)
    bounds = sorted([c['t'] for c in cuts] + [s['t'] for s in soft])
    edges = [0.0] + bounds + [dur]
    motion, sharp = motion_track(frames)
    shots = []
    for i in range(len(edges) - 1):
        a, b = edges[i], edges[i + 1]
        lo, hi = int(math.ceil(a * SAMPLE_FPS)), int(math.floor(b * SAMPLE_FPS))
        seg = motion[lo:max(lo, hi - 1)]
        fr = frames[lo:max(lo + 1, hi)]
        sh = sharp[lo:max(lo + 1, hi)]
        shots.append({'i': i, 't0': round(a, 3), 't1': round(b, 3), 'dur': round(b - a, 3), 'camera': classify_camera(seg),
                      'colour': colour_stats(fr) if len(fr) else None, 'sharpness': round(float(np.median(sh)), 1) if sh else None})
    # transitions: whip = the 0.3 s around a cut is much blurrier than the shots on either side and the camera moves fast
    trans = []
    for c in sorted(cuts + soft, key=lambda x: x['t']):
        k = c['kind']
        if k == 'cut':
            i0 = int(c['t'] * SAMPLE_FPS)
            near = sharp[max(0, i0 - 2):i0 + 2]
            far = sharp[max(0, i0 - 12):max(0, i0 - 4)] + sharp[i0 + 4:i0 + 12]
            mv = [m for m in motion[max(0, i0 - 3):i0 + 2] if m is not None]
            fast = max([math.hypot(m[0], m[1]) * SAMPLE_FPS * 100 for m in mv], default=0)
            zm = max([abs(m[2]) * SAMPLE_FPS * 100 for m in mv], default=0)
            if near and far and np.median(near) < 0.45 * np.median(far) and fast > 25:
                k = 'whip'
            elif zm > 25:
                k = 'zoom'
            else:
                a, b = frame_at(frames, c['t'] - 0.1), frame_at(frames, c['t'] + 0.1)
                ga = (a.mean(axis=2)[::8, ::8]); gb = (b.mean(axis=2)[::8, ::8])
                ga = (ga - ga.mean()) / (ga.std() + 1e-6); gb = (gb - gb.mean()) / (gb.std() + 1e-6)
                if float((ga * gb).mean()) > 0.55:
                    k = 'match'
        trans.append({'t': round(c['t'], 3), 'kind': k, 'score': round(c['score'], 1)})
    text = ocr_tracks(item['file'], meta['width'], meta['height'], cuts + soft, motion, dur, meta['fps'])
    over = [t for t in text if t['kind'] == 'overlay']
    amb = [t for t in text if t['kind'] == 'static?']
    au = audio_feats(item['file'], dur) if meta['audio'] else {'silent': True}
    beat_sync = None
    if not au.get('silent') and len(au.get('beats', [])) > 4 and len(bounds) >= 2:
        bt = np.array(au['beats'])
        period = float(np.median(np.diff(bt)))
        hits = [float(np.min(np.abs(bt - c))) <= BEAT_WIN for c in bounds]
        beat_sync = {'share': round(sum(hits) / len(hits), 2), 'chance': round(min(1.0, 2 * BEAT_WIN / period), 2), 'n': len(bounds)}
    first = [s for s in shots if s['t0'] < 2.0]
    res = {
        **item, 'meta': meta, 'n_shots': len(shots),
        'shot_len': {'mean': round(float(np.mean([s['dur'] for s in shots])), 2), 'median': round(float(np.median([s['dur'] for s in shots])), 2),
                     'min': round(min(s['dur'] for s in shots), 2), 'max': round(max(s['dur'] for s in shots), 2)},
        'shots': shots, 'transitions': trans,
        'text': {'overlay_s': round(union_seconds([(t['t0'], t['t1']) for t in over]), 2),
                 'overlay_or_static_s': round(union_seconds([(t['t0'], t['t1']) for t in over + amb]), 2),
                 'tracks': text},
        'palette': palette(frames), 'colour': colour_stats(frames), 'audio': au, 'beat_sync': beat_sync,
        'first2s': {'cuts': sum(1 for b in bounds if b < 2.0), 'shots': len(first),
                    'camera': [s['camera']['class'] for s in first],
                    'overlay_text': any(t['t0'] < 2.0 for t in over)},
    }
    os.makedirs(os.path.dirname(out_json), exist_ok=True)
    with open(out_json, 'w', encoding='utf-8') as f:
        json.dump(res, f, ensure_ascii=False, indent=1)
    sheet(item, res)
    return item['id'], f"{len(shots)} shots, text {res['text']['overlay_s']}s, bpm {au.get('bpm')}"


def sheet(item, res):
    """One contact sheet per video: header, the first 2 s (9 frames, 0.25 s apart), then the middle frame of every shot
    with its number, start, length and camera class; overlay text boxes in red, still-box-on-still-shot in amber."""
    from PIL import Image, ImageDraw, ImageFont
    meta = res['meta']
    portrait = meta['height'] >= meta['width']
    tw, th = (128, 228) if portrait else (228, 128)
    cols = 11 if portrait else 6
    font = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 13)
    small = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 12)

    def grab(times):
        imgs = []
        with tempfile.TemporaryDirectory() as td:
            for k, t in enumerate(times):
                p = os.path.join(td, f'{k}.png')
                subprocess.run(['ffmpeg', '-hide_banner', '-v', 'error', '-ss', f'{max(0, t):.3f}', '-i', item['file'], '-frames:v', '1',
                                '-vf', f'scale={tw}:{th}:force_original_aspect_ratio=decrease,pad={tw}:{th}:(ow-iw)/2:(oh-ih)/2', p], capture_output=True)
                imgs.append(Image.open(p).convert('RGB') if os.path.exists(p) else Image.new('RGB', (tw, th)))
        return imgs

    def boxes(img, t):
        d = ImageDraw.Draw(img)
        for tr in res['text']['tracks']:
            if tr['t0'] <= t < tr['t1'] and tr['kind'] in ('overlay', 'static?'):
                x0, y0, x1, y1 = tr['box']
                d.rectangle([x0 * tw, y0 * th, x1 * tw, y1 * th], outline=(255, 40, 40) if tr['kind'] == 'overlay' else (255, 190, 0), width=2)

    first_t = [k * 0.25 for k in range(9)]
    shots = res['shots']
    mids = [(s['t0'] + s['t1']) / 2 for s in shots]
    rows = 1 + math.ceil(len(shots) / cols)
    W = cols * (tw + 6) + 6
    H = 44 + rows * (th + 34)
    im = Image.new('RGB', (W, H), (24, 24, 24))
    d = ImageDraw.Draw(im)
    a = res['audio']
    d.text((8, 6), f"{item['id']}  [{item['group']}]  {meta['width']}x{meta['height']} {meta['fps']}fps  {meta['duration']:.1f}s  shots {res['n_shots']}  "
           f"ASL {res['shot_len']['mean']}s (min {res['shot_len']['min']} max {res['shot_len']['max']})  overlay text {res['text']['overlay_s']}s  "
           f"bpm {a.get('bpm', '-')}  beat-sync {res['beat_sync']['share'] if res['beat_sync'] else '-'}", font=font, fill=(240, 240, 240))
    d.text((8, 24), 'row 1: first 2 s, 0.25 s apart.  then: middle frame of each shot (#, start, length, camera). red = overlay text, amber = still box on still shot',
           font=small, fill=(170, 170, 170))
    y = 44
    for k, img in enumerate(grab(first_t)):
        boxes(img, first_t[k])
        im.paste(img, (6 + k * (tw + 6), y))
        d.text((6 + k * (tw + 6), y + th + 2), f'{first_t[k]:.2f}s', font=small, fill=(255, 220, 120))
    y += th + 34
    for k, img in enumerate(grab(mids)):
        s = shots[k]
        boxes(img, mids[k])
        x = 6 + (k % cols) * (tw + 6)
        yy = y + (k // cols) * (th + 34)
        im.paste(img, (x, yy))
        d.text((x, yy + th + 2), f"#{k + 1} {s['t0']:.1f}s +{s['dur']:.1f}", font=small, fill=(230, 230, 230))
        d.text((x, yy + th + 16), s['camera']['class'], font=small, fill=(140, 200, 255))
    os.makedirs(os.path.join(HERE, 'sheets'), exist_ok=True)
    im.save(os.path.join(HERE, 'sheets', f"{item['id']}.jpg"), quality=88)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('list')
    ap.add_argument('-j', type=int, default=4)
    ap.add_argument('--only', default='')
    ap.add_argument('--force', action='store_true')
    a = ap.parse_args()
    items = json.load(open(a.list, encoding='utf-8'))
    if a.only:
        keep = set(a.only.split(','))
        items = [i for i in items if i['id'] in keep]
    with ProcessPoolExecutor(a.j) as ex:
        futs = {ex.submit(analyze, it, a.force): it['id'] for it in items}
        for f in as_completed(futs):
            try:
                print(*f.result(), flush=True)
            except Exception as e:
                print(futs[f], 'FAILED', repr(e)[:300], flush=True)


if __name__ == '__main__':
    main()
