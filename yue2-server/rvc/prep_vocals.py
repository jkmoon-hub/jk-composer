"""목소리 학습용 보컬 고품질 추출 (서버, audio-separator 가상환경에서 실행).

  /workspace/sep/bin/python prep_vocals.py <입력 폴더> <작업 폴더> --data /workspace/rvc_data2 [--keep-name 목소리만]

단계 (반주 섞인 곡만):
  1) 보컬 분리     BS-RoFormer (model_bs_roformer_ep_317_sdr_12.9755)
  2) 화음·코러스 빼기  Mel-RoFormer 가라오케 (aufr33·viperx) → 리드 보컬만
  3) 잔향 빼기     Mel-RoFormer 디리버브 (anvuew)
이름에 --keep-name 글자가 든 파일(이미 목소리만)은 음량만 맞추고 그대로 씀.
2·3단계 결과 중 어느 쪽이 '남길 소리'인지는 이름 대신 입력과의 상관으로 고름(모델마다 이름이 달라서).
모델 하나가 없거나 실패하면 그 단계는 건너뛰고 앞 단계 결과를 씀(로그에 남김).
결과: <data>/<id>.wav, <작업>/final/<id>.flac, <작업>/stage1/<id>.flac, <작업>/report.json
"""
import argparse
import json
import re
import shutil
import subprocess
from pathlib import Path

import numpy as np
import soundfile as sf

ap = argparse.ArgumentParser()
ap.add_argument("inp")
ap.add_argument("work")
ap.add_argument("--data", required=True)
ap.add_argument("--keep-name", default="목소리만")
ap.add_argument("--models-dir", default="/workspace/sep-models")
a = ap.parse_args()

STAGES = [
    ("vocals", ["model_bs_roformer_ep_317_sdr_12.9755.ckpt"]),
    ("lead", ["mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956.ckpt", "mel_band_roformer_karaoke_gabox.ckpt"]),
    ("dry", ["dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt", "dereverb_mel_band_roformer_less_aggressive_anvuew_sdr_18.8050.ckpt"]),
]
W = Path(a.work)
D = Path(a.data)
for p in (W / "norm", W / "final", W / "stage1", D):
    p.mkdir(parents=True, exist_ok=True)


def log(*x):
    import time
    print(time.strftime("[%H:%M:%S]"), *x, flush=True)


def peak_db(path):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(path), "-af", "volumedetect", "-f", "null", "-"],
                       capture_output=True, text=True).stderr
    m = re.search(r"max_volume:\s*(-?[\d.]+) dB", r)
    return float(m.group(1)) if m else 0.0


def load(p):
    x, sr = sf.read(str(p), always_2d=True)
    return x.T.astype(np.float64), sr


def energy(x):
    return float((x ** 2).mean())


def to_flac(src, dst):
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-c:a", "flac", "-sample_fmt", "s32", str(dst)], check=True)


# 0) 이름을 영문 id 로, 음량을 봉우리 -1dB 로(원본 녹음이 -45 LUFS 처럼 아주 작은 것이 있음)
items = []
for i, f in enumerate(sorted(Path(a.inp).iterdir()), 1):
    if not f.is_file():
        continue
    keep = a.keep_name in f.name
    sid = f"v{i:02d}"
    g = -1.0 - peak_db(f)
    dst = W / "norm" / f"{sid}.wav"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(f), "-af", f"volume={g:.2f}dB", "-ar", "44100", "-ac", "2",
                    "-c:a", "pcm_s24le", str(dst)], check=True)
    items.append({"id": sid, "name": f.name, "keep": keep, "gain_db": round(g, 2), "cur": str(dst), "stages": {}})
    log(sid, f.name, "목소리만(분리 안 함)" if keep else "분리", f"음량 {g:+.1f}dB")

from audio_separator.separator import Separator  # noqa: E402

for stage, models in STAGES:
    todo = [it for it in items if not it["keep"]]
    out_dir = W / stage
    out_dir.mkdir(exist_ok=True)
    sep = None
    for m in models:
        try:
            sep = Separator(output_dir=str(out_dir), model_file_dir=a.models_dir, output_format="WAV")
            sep.load_model(model_filename=m)
            log("단계", stage, "모델", m)
            break
        except Exception as e:  # noqa: BLE001
            log("단계", stage, "모델 실패", m, repr(e)[:200])
            sep = None
    if sep is None:
        log("단계", stage, "건너뜀 — 앞 단계 결과 그대로")
        for it in todo:
            it["stages"][stage] = "skipped"
        continue
    for it in todo:
        src = Path(it["cur"])
        try:
            outs = [out_dir / Path(o).name for o in sep.separate(str(src))]
        except Exception as e:  # noqa: BLE001
            log(it["id"], stage, "실패", repr(e)[:200])
            it["stages"][stage] = "failed"
            continue
        x, _ = load(src)
        best, best_c, info = None, -9, []
        for o in outs:
            y, _ = load(o)
            n = min(x.shape[1], y.shape[1])
            if stage == "vocals":
                c = 1.0 if "(vocals)" in o.name.lower() else 0.0
            else:
                c = float((x[:, :n] * y[:, :n]).sum() / (np.sqrt((x[:, :n] ** 2).sum() * (y[:, :n] ** 2).sum()) + 1e-12))
            info.append({"file": o.name, "corr": round(c, 3), "energy_ratio": round(energy(y) / (energy(x) + 1e-12), 3)})
            if c > best_c:
                best, best_c = o, c
        keep_path = out_dir / f"{it['id']}_{stage}.wav"
        shutil.move(str(best), keep_path)
        for o in outs:
            if o.exists():
                o.unlink()
        it["stages"][stage] = {"model": sep.model_name if hasattr(sep, "model_name") else "", "outputs": info, "picked": best.name}
        it["cur"] = str(keep_path)
        er = [i["energy_ratio"] for i in info if i["file"] == best.name][0]
        log(it["id"], stage, "골라 남김", best.name, "에너지 비율", er, "⚠ 많이 깎임" if stage != "vocals" and er < 0.5 else "")
        if stage == "vocals":
            to_flac(keep_path, W / "stage1" / f"{it['id']}.flac")
    del sep


def active_sec(x, sr):
    m = x.mean(0)
    h = int(0.05 * sr)
    n = len(m) // h
    e = 10 * np.log10((m[: n * h].reshape(n, h) ** 2).mean(1) + 1e-12)
    return float((e > e.max() - 40).sum() * 0.05)


tot = 0.0
for it in items:
    src = Path(it["cur"])
    shutil.copy(src, D / f"{it['id']}.wav")
    to_flac(src, W / "final" / f"{it['id']}.flac")
    x, sr = load(src)
    it["sec"] = round(x.shape[1] / sr, 1)
    it["active_sec"] = round(active_sec(x, sr), 1)
    tot += it["active_sec"]
    log(it["id"], it["name"], "길이", it["sec"], "소리 있는 시간", it["active_sec"])
(W / "report.json").write_text(json.dumps({"items": items, "active_total_sec": round(tot, 1)}, ensure_ascii=False, indent=1), encoding="utf-8")
log("소리 있는 시간 합계", round(tot / 60, 1), "분")
log("PREP_DONE")
