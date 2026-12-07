"""음원에서 박자(비트)·마디 첫 박 시각을 찾아 beats.json 으로 저장한다 (뮤직비디오 컷·번쩍임을 박자에 맞추기 위함).

  python tools/mv-beats.py <audio> <out.json> --bpm 128 [--meter 4] [--lyrics lyrics_timing.json]
방법: 10ms 간격 스펙트럼 변화량(onset) → 악보에 적힌 빠르기 ±4% 안에서 템포·위상을 고름(박 위치의 onset 합이 가장 큰 것).
      AI 곡은 템포가 거의 일정하므로 한 템포로 맞춘다. 마디 첫 박은 저음(150Hz 아래) onset 이 큰 위상 + 가사 구간 시작과 가까운 위상.
결과: { bpm, offset, meter, beats:[초], downbeats:[초], strength:[0~1, 박마다 onset 세기], fit } — fit 은 맞음 정도(0~1, 높을수록 박이 또렷)
"""
import argparse
import json
import subprocess

import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument("audio")
ap.add_argument("out")
ap.add_argument("--bpm", type=float, required=True)
ap.add_argument("--meter", type=int, default=4)
ap.add_argument("--lyrics", default="")
a = ap.parse_args()
SR, HOP, N = 22050, 220, 2048
x = np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", a.audio, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                                 capture_output=True, check=True).stdout, np.float32)
dur = len(x) / SR
n = (len(x) - N) // HOP
win = np.hanning(N).astype(np.float32)
mag = np.empty((n, N // 2 + 1), np.float32)
for i in range(0, n, 512):
    j = min(n, i + 512)
    fr = np.lib.stride_tricks.sliding_window_view(x, N)[i * HOP:j * HOP:HOP] * win
    mag[i:j] = np.abs(np.fft.rfft(fr, axis=1))
lm = np.log1p(100 * mag)
flux = np.maximum(0, np.diff(lm, axis=0)).sum(1)
low = np.maximum(0, np.diff(lm[:, : int(150 / (SR / N)) + 1], axis=0)).sum(1)
fps = SR / HOP
def norm(v):
    v = v - np.convolve(v, np.ones(51) / 51, "same")
    v = np.maximum(v, 0)
    return v / (v.max() + 1e-9)
on, lo = norm(flux), norm(low)
comb = norm(on + lo)   # 위상은 저음(킥) onset 을 함께 봐야 정확함(전체 onset 만 쓰면 30~50ms 이르게 잡힘, 2026-11-18 시험)
t_on = (np.arange(len(on)) + 1) * HOP / SR + N / 2 / SR


def score(bpm, ph, env):
    p = 60 / bpm
    bt = np.arange(ph, dur, p)
    idx = np.clip(np.round((bt - t_on[0]) * fps).astype(int), 0, len(env) - 1)
    # 박 근처 ±2칸 최댓값
    s = np.max(np.stack([env[np.clip(idx + k, 0, len(env) - 1)] for k in (-2, -1, 0, 1, 2)]), 0)
    return s.mean(), bt, s


best = (-1, None)
for bpm in np.arange(a.bpm * 0.96, a.bpm * 1.04, 0.02):
    p = 60 / bpm
    for ph in np.arange(0, p, 0.005):
        sc = score(bpm, ph, comb)[0]
        if sc > best[0]:
            best = (sc, (bpm, ph))
fit, (bpm, ph) = best
# 위상 다듬기: 저음(150Hz 아래) 에너지를 한 박 길이로 겹쳐 쌓아(fold) 킥이 실제로 올라오는 곳에 박을 맞춤.
# spectral flux 만으로는 120~170ms 어긋나는 곡이 있었음(점프 컷 s7177, 2026-11-18). 겹친 모양이 또렷할 때(최고/평균 > 2)만 씀.
from scipy.signal import butter, sosfilt
yl = sosfilt(butter(4, 150, "low", fs=SR, output="sos"), x.astype(np.float64)) ** 2
fr4 = int(SR * 0.004)
envl = np.convolve(yl, np.ones(fr4) / fr4, "same")
P = 60 / bpm
NBF = 240
fold = np.zeros(NBF)
for t in np.arange(ph, dur - P, P)[4:-4]:
    i0 = int(t * SR)
    fold += envl[i0 + (np.arange(NBF) * P * SR / NBF).astype(int)]
refine = 0.0
if fold.max() / (fold.mean() + 1e-12) > 2:
    pk = int(np.argmax(fold))
    lo_v, hi_v = fold.min(), fold[pk]
    j = pk
    while j > -NBF and fold[j % NBF] > lo_v + 0.5 * (hi_v - lo_v):
        j -= 1
    refine = (j + 1) * P / NBF   # 킥이 절반 높이를 넘는 곳
    if refine > P / 2:
        refine -= P
    ph = (ph + refine) % P
_, beats, strength = score(bpm, ph, comb)
# 마디 첫 박: 저음 onset + (있으면) 가사 구간 시작과의 거리
starts = []
if a.lyrics:
    L = json.load(open(a.lyrics, encoding="utf-8"))["lines"]
    prev = None
    for l in L:
        if l["sec"] != prev:
            starts.append(l["s"])
        prev = l["sec"]
cand = []
for k in range(a.meter):
    db = beats[k::a.meter]
    _, _, s = score(bpm, db[0] if len(db) else 0, lo)
    s = s[: len(db)]
    near = np.mean([np.min(np.abs(db - t)) for t in starts]) if starts else 0
    cand.append((float(s.mean()) - 0.5 * near / (60 / bpm), k))
k = max(cand)[1]
res = {"bpm": round(float(bpm), 3), "offset": round(float(ph), 3), "meter": a.meter,
       "beats": [round(float(t), 3) for t in beats], "downbeats": [round(float(t), 3) for t in beats[k::a.meter]],
       "strength": [round(float(s), 3) for s in strength], "fit": round(float(fit), 3), "refine_ms": round(refine * 1000), "duration": round(dur, 2)}
json.dump(res, open(a.out, "w", encoding="utf-8"), indent=0)
print(f"{a.audio}: {res['bpm']} BPM, 첫 박 {res['offset']}s, 박 {len(beats)}개, 마디 {len(res['downbeats'])}개, 맞음 {res['fit']}")
