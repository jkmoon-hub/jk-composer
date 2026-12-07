"""변환 모델끼리 비교: 같은 곡 보컬을 여러 모델(저장본)로 변환한 결과를 '새 섞기'로 반주와 합쳐 이어 붙임.

  python tools/rvc-model-compare.py <곡 폴더 songs> <새 변환 폴더 test> --out <들을 폴더> [--keys ballad_s2611,folk_s2611]

songs/<곡>/ : audio.flac, vocals.wav, inst.wav, converted.wav(지난 모델), songs/pitch_used.json
test/<곡>_e<회>.flac : 새 모델 저장본별 변환 결과
섞기는 rvc-mix.py 의 새 방식(대역 맞춤 -1.5dB, 잔향 15%, 원곡 기준 마스터링, 반주 키 맞춤)과 같음.
구간은 곡마다 원래 보컬이 가장 높게 부르는 25초를 자동으로 고름(고음 비교용).
결과: 모델비교_<곡>.mp3(섞은 것), 보컬만비교_<곡>.mp3, <곡>_<모델>.mp3(전체), 모델비교_목차.txt
"""
import argparse
import importlib.util
import json
import re
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("rvcmix", HERE / "rvc-mix.py")
rm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rm)
ap_ = rm.ap_
SR = rm.SR
KO = {"ballad": "그리움", "folk": "선인장", "rnb": "남의 창", "citypop": "먼저 내릴래", "rock": "공백"}


def high_window(voc, win=25.0):
    """원래 보컬에서 가장 높게 부르는 win초 구간 시작(초)."""
    from scipy.signal import resample_poly
    m = resample_poly(voc.mean(0), 160, 441)  # 16k
    sr, N, H = 16000, 1024, 320
    n = (len(m) - N) // H
    fr = m[np.arange(N)[None, :] + H * np.arange(n)[:, None]] * np.hanning(N)
    e = (fr ** 2).sum(1)
    ac = np.fft.irfft(np.abs(np.fft.rfft(fr, 2 * N)) ** 2)[:, :N]
    ac = ac / (ac[:, :1] + 1e-12) / (1 - np.arange(N) / N)
    lo, hi = int(sr / 1000), int(sr / 70)
    seg = ac[:, lo:hi]
    f = sr / (seg.argmax(1) + lo)
    ok = (seg.max(1) > 0.75) & (e > e.max() * 1e-4)
    midi = np.where(ok, 69 + 12 * np.log2(f / 440), np.nan)
    step = int(sr / H)  # 1초
    w = int(win * sr / H)
    best, bt = -1, 40.0
    for s in range(0, max(1, n - w), step):
        x = midi[s: s + w]
        x = x[~np.isnan(x)]
        if len(x) < w * 0.25:
            continue
        sc = np.percentile(x, 90)
        if sc > best:
            best, bt = sc, s * H / sr
    return bt


def main():
    p = argparse.ArgumentParser()
    p.add_argument("songs")
    p.add_argument("test")
    p.add_argument("--out", required=True)
    p.add_argument("--keys", default="")
    p.add_argument("--vocal-db", type=float, default=-1.5)
    p.add_argument("--reverb", type=float, default=0.15)
    a = p.parse_args()
    songs, test, out = Path(a.songs), Path(a.test), Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    pitch = json.loads((songs / "pitch_used.json").read_text(encoding="utf-8")).get("songs", {})
    keys = a.keys.split(",") if a.keys else sorted({re.sub(r"_e\d+$", "", f.stem) for f in test.glob("*_e*.flac")})
    gap = np.zeros((2, int(1.5 * SR)), np.float32)
    toc = ["목소리 변환 모델 비교 — 지난 모델(3곡 6분50초 학습) vs 새 모델(10곡 24.7분, 저장본 50·100·150·200회)",
           "같은 곡·같은 구간(원래 보컬이 가장 높게 부르는 25초)을 이어 붙임. 섞기는 새 방식(보컬 대역 맞춤 -1.5dB·잔향 15%·원곡 기준 마스터링). 사이 1.5초 쉼.", ""]
    for key in keys:
        d = songs / key
        orig, _ = ap_.read_audio(d / "audio.flac", SR)
        n = orig.shape[1]
        voc = rm.fit(ap_.read_audio(d / "vocals.wav", SR)[0], n)
        inst = rm.fit(ap_.read_audio(d / "inst.wav", SR)[0], n)
        pt = pitch.get(key, {}).get("pitch", 0)
        if pt:
            inst = rm.fit(rm.shift(inst, pt), n)
        models = [("지난 모델", d / "converted.wav")]
        for f in sorted(test.glob(f"{key}_e*.flac"), key=lambda f: int(f.stem.rsplit("_e", 1)[1])):
            models.append((f"새 {f.stem.rsplit('_e', 1)[1]}회", f))
        t0 = high_window(voc)
        c0, c1 = t0, t0 + 25
        vref = rm.band_rms(voc)
        mix_parts, voc_parts, idx, t = [], [], [], 0.0
        o = rm.loudnorm(orig)
        mix_parts += [rm.clip(o, c0, c1), gap]
        vv = voc / max(1e-9, np.abs(voc).max()) * 0.7
        voc_parts += [rm.clip(vv, c0, c1), gap]
        idx.append(f"  {int(t // 60)}:{int(t % 60):02d}  원래 곡(YuE2 생성 목소리)")
        t += 26.5
        for label, path in models:
            conv = rm.fit(ap_.read_audio(path, SR)[0], n)
            g = vref / rm.band_rms(conv) * 10 ** (a.vocal_db / 20)
            cv = conv * g
            cvr = rm.reverb(cv, a.reverb) if a.reverb > 0 else cv
            mix = rm.loudnorm(ap_.master(inst + cvr, orig, SR))
            ap_.write_audio(out / f"{key}_{label.replace(' ', '')}.mp3", mix, SR)
            mix_parts += [rm.clip(mix, c0, c1), gap]
            voc_parts += [rm.clip(cv * (0.7 / max(1e-9, np.abs(voc).max())), c0, c1), gap]
            idx.append(f"  {int(t // 60)}:{int(t % 60):02d}  {label}")
            t += 26.5
            print("완료", key, label, f"보컬 x{g:.2f}", flush=True)
        name = f"{KO.get(key.split('_')[0], key)}_{key.split('_')[1]}"
        ap_.write_audio(out / f"모델비교_{name}.mp3", np.concatenate(mix_parts, 1), SR)
        ap_.write_audio(out / f"보컬만비교_{name}.mp3", np.concatenate(voc_parts, 1), SR)
        toc += [f"모델비교_{name}.mp3 / 보컬만비교_{name}.mp3  (곡 {int(c0 // 60)}:{int(c0 % 60):02d}~{int(c1 // 60)}:{int(c1 % 60):02d} 구간, 변환 음높이 {pt:+d})"] + idx + [""]
    (out / "모델비교_목차.txt").write_text("\n".join(toc) + "\n", encoding="utf-8")
    print("\n".join(toc))


if __name__ == "__main__":
    main()
