"""생성된 곡마다: 보컬 분리(BS-RoFormer) -> 목소리 변환(Applio) -> 결과 묶기. 섞기·마스터링은 PC 에서.

  python3 convert_all.py --out /workspace/yue2-out/lovewins --name jkrvc --pitch-map pitch.json
pitch.json: {"<편곡 폴더 이름>": -5, ...}  (없으면 0)
결과: /workspace/rvc_out/<편곡>/{audio.flac, vocals.wav, inst.wav, converted.wav} + 모델 파일 -> /workspace/rvc_result.zip
"""
import argparse
import glob
import json
import os
import shutil
import subprocess
import sys
import time
import zipfile
from pathlib import Path

ap = argparse.ArgumentParser()
ap.add_argument("--out", required=True)
ap.add_argument("--name", default="jkrvc")
ap.add_argument("--pitch-map", default="")
ap.add_argument("--index-rate", type=float, default=0.5)
ap.add_argument("--protect", type=float, default=0.33)
ap.add_argument("--pth", default="")
ap.add_argument("--sep-model", default="model_bs_roformer_ep_317_sdr_12.9755.ckpt")
ap.add_argument("--extra", nargs="*", default=[], help="변환만 할 추가 보컬 wav (이름=경로)")
ap.add_argument("--auto-ref", default="", help="이 녹음(사장님 목소리)의 가운데 음높이에 맞춰 곡마다 변환 음높이를 자동으로 정함")
ap.add_argument("--allow-raise", action="store_true", help="곡이 기준보다 낮을 때도 음을 올림(기본은 내리기만 함)")
ap.add_argument("--skip-model", action="store_true", help="결과 zip 에 모델 파일을 넣지 않음(이미 가진 모델로 변환만 할 때)")
ap.add_argument("--ref-hz", type=float, default=0.0, help="--auto-ref 대신 기준 음높이(Hz)를 바로 줌. 사장님 녹음은 281Hz")
ap.add_argument("--index", default="", help="검색 파일(.index) 경로를 바로 줌(--pth 와 함께, Applio logs 밖의 모델을 쓸 때)")
ap.add_argument("--split-harmony", action="store_true",
                help="보컬을 리드·화음으로 나눠 따로 변환한 뒤 합침(겹친 화음에서 발음이 뭉개지는 것 방지, 2026-11-15)")
ap.add_argument("--karaoke-model", default="mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956.ckpt")
ap.add_argument("--vocals-dir", default="", help="이미 분리한 보컬로 변환만: <폴더>/<곡>/vocals.(wav|flac). --out 대신 씀")
# ── 내 목소리 세팅(2026-11-20): 학습 녹음 10곡 가운데 음높이 222~271Hz(전체 약 250), 사장님이 고른 변환 판은 258~271Hz ──
ap.add_argument("--raise-max", type=int, default=0, help="곡이 기준보다 낮으면 이 반음 수까지만 올림(0=안 올림). --allow-raise 는 제한 없음")
ap.add_argument("--split-max", type=float, default=0.0,
                help="리드·화음을 나눴는데 화음/리드 비가 이 값보다 크면(분리가 실패해 리드가 비었다고 보고) 나누지 않고 보컬 전체를 변환. 0=항상 나눔")
ap.add_argument("--dereverb", action="store_true", help="변환 전에 보컬 잔향을 뺌(잔향·숨 많은 창법에서 변환이 탁해지는 것 줄이기). 잔향은 PC 섞기에서 다시 입힘")
ap.add_argument("--dereverb-model", default="dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt")
a = ap.parse_args()
pm = json.load(open(a.pitch_map)) if a.pitch_map and os.path.exists(a.pitch_map) else {}


def median_hz(path):
    """노래 부분의 가운데 음높이(Hz). 자기상관 방식(PC 점검과 같은 방식)."""
    import numpy as np
    sr, N, H = 16000, 1024, 320
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-ac", "1", "-ar", str(sr), "-"], capture_output=True).stdout
    y = np.frombuffer(raw, np.float32)
    n = (len(y) - N) // H
    fr = y[np.arange(N)[None, :] + H * np.arange(n)[:, None]] * np.hanning(N)
    e = (fr ** 2).sum(1)
    fr = fr[e > e.max() * 10 ** -3.5]
    ac = np.fft.irfft(np.abs(np.fft.rfft(fr, 2 * N)) ** 2)[:, :N]
    ac = ac / (ac[:, :1] + 1e-12) / (1 - np.arange(N) / N)
    lo, hi = int(sr / 900), int(sr / 70)
    seg = ac[:, lo:hi]
    f = sr / (seg.argmax(1) + lo)
    f = f[seg.max(1) > 0.75]
    return float(np.median(f)) if len(f) else 0.0


REF_HZ = a.ref_hz or (median_hz(a.auto_ref) if a.auto_ref else 0.0)
if REF_HZ:
    print("사장님 녹음 가운데 음높이", round(REF_HZ, 1), "Hz", flush=True)
used = {}


def log(*x):
    print(time.strftime("[%H:%M:%S]"), *x, flush=True)


logs = Path("/workspace/Applio/logs") / a.name


def epoch_of(p):
    for part in os.path.basename(p).split("_"):
        if part.endswith("e") and part[:-1].isdigit():
            return int(part[:-1])
    return 0


pths = sorted(glob.glob(f"{logs}/*.pth") + glob.glob(f"/workspace/Applio/logs/{a.name}_*.pth"), key=epoch_of)
pths = [p for p in pths if not os.path.basename(p).startswith(("G_", "D_"))]
pth = a.pth or (pths[-1] if pths else "")
idx = a.index or (sorted(glob.glob(f"{logs}/*.index")) or [""])[0]
log("모델", pth, "index", idx, "전체", [os.path.basename(p) for p in pths])
if not pth:
    sys.exit("모델(.pth)을 찾지 못함")
R = Path("/workspace/rvc_out")
R.mkdir(exist_ok=True)


def convert(src, dst, pitch):
    subprocess.run(["/workspace/Applio/.venv/bin/python", "core.py", "infer", "--input-path", str(src), "--output-path", str(dst),
                    "--pth-path", pth, "--index-path", idx, "--pitch", str(pitch), "--index-rate", str(a.index_rate),
                    "--protect", str(a.protect), "--f0-method", "rmvpe", "--export-format", "WAV"],
                   check=True, cwd="/workspace/Applio", stdout=subprocess.DEVNULL)


SR = 44100


def read_mono(path):
    import numpy as np
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-ac", "1", "-ar", str(SR), "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64)


def write_mono(path, x):
    import numpy as np
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", "-c:a", "pcm_f32le", str(path)],
                   input=np.asarray(x, np.float32).tobytes(), check=True)


def active_rms(x, fr=2048):
    import numpy as np
    n = len(x) // fr
    r = np.sqrt((x[: n * fr].reshape(n, fr) ** 2).mean(1)) if n else np.array([0.0])
    v = r[r > r.max() * 10 ** (-30 / 20)]
    return float(np.sqrt((v ** 2).mean())) if len(v) else 1e-9


def split_harmony(d):
    """vocals.wav → lead.wav(리드) + backing.wav(화음·코러스). 가라오케 모델은 (Vocals)=리드, (Instrumental)=화음."""
    if (d / "lead.wav").exists() and (d / "backing.wav").exists():
        return
    tmp = d / "sep_k"
    tmp.mkdir(exist_ok=True)
    subprocess.run(["/workspace/sep/bin/audio-separator", str(d / "vocals.wav"), "-m", a.karaoke_model, "--output_dir", str(tmp),
                    "--output_format", "WAV", "--model_file_dir", "/workspace/sep-models"], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for f in tmp.glob("*.wav"):
        n = f.name.lower()
        if "(vocals)" in n:
            shutil.move(str(f), d / "lead.wav")
        elif "(instrumental)" in n:
            shutil.move(str(f), d / "backing.wav")
    shutil.rmtree(tmp, ignore_errors=True)


def dereverb(d):
    """vocals.wav 의 잔향을 뺌 → vocals.wav 를 마른 소리로 바꾸고 원래 것은 vocals_wet.wav 로 남김."""
    tmp = d / "sep_dr"
    tmp.mkdir(exist_ok=True)
    subprocess.run(["/workspace/sep/bin/audio-separator", str(d / "vocals.wav"), "-m", a.dereverb_model, "--output_dir", str(tmp),
                    "--output_format", "WAV", "--model_file_dir", "/workspace/sep-models"], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    dry = [f for f in tmp.glob("*.wav") if "noreverb" in f.name.lower()]
    if dry:
        shutil.move(str(d / "vocals.wav"), d / "vocals_wet.wav")
        shutil.move(str(dry[0]), d / "vocals.wav")
    shutil.rmtree(tmp, ignore_errors=True)


def join_harmony(d):
    """리드·화음 변환 결과를 원래 비율대로 합침. 화음은 원래 화음이 있는 곳에서만 살림(조용한 곳 변환 잡음 막기)."""
    import numpy as np
    li, bi = read_mono(d / "lead.wav"), read_mono(d / "backing.wav")
    cl, cb = read_mono(d / "conv_lead_raw.wav"), read_mono(d / "conv_backing_raw.wav")
    n = max(len(li), len(cl))
    fit = lambda x: x[:n] if len(x) >= n else np.pad(x, (0, n - len(x)))
    li, bi, cl, cb = map(fit, (li, bi, cl, cb))
    ratio = active_rms(bi) / max(active_rms(li), 1e-9)
    if ratio < 0.05:   # 화음이 거의 없는 곡
        out, cbo = cl, np.zeros(n)
    else:
        fr = 2048
        m = len(bi) // fr
        r = np.sqrt((bi[: m * fr].reshape(m, fr) ** 2).mean(1))
        mask = (r > r.max() * 10 ** (-40 / 20)).astype(float)
        mask = np.maximum.reduce([np.roll(mask, k) for k in (-2, -1, 0, 1, 2)])   # 앞뒤 2프레임 여유
        env = np.interp(np.arange(n), fr * np.arange(m) + fr // 2, mask)
        g = ratio * active_rms(cl) / max(active_rms(cb), 1e-9)
        cbo = cb * g * env
        out = cl + cbo
    write_mono(d / "converted_lead.wav", cl)
    write_mono(d / "converted_backing.wav", cbo)
    write_mono(d / "converted.wav", out)
    return round(ratio, 3)


if a.vocals_dir:
    songs = sorted(p for p in Path(a.vocals_dir).iterdir() if p.is_dir() and any(p.glob("vocals.*")))
else:
    songs = sorted(Path(a.out).rglob("audio.flac"))
log("곡", len(songs))
for s in songs:
    key = s.name if a.vocals_dir else "_".join(s.parent.relative_to(a.out).parts)  # 곡_목소리 (예: lovewins_m_power)
    d = R / key
    tmp = d / "sep"
    tmp.mkdir(parents=True, exist_ok=True)
    if a.vocals_dir and not (d / "vocals.wav").exists():
        src = sorted(s.glob("vocals.*"))[0]
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-c:a", "pcm_s24le", str(d / "vocals.wav")], check=True)
    if not (d / "vocals.wav").exists():
        log(key, "보컬 분리")
        subprocess.run(["/workspace/sep/bin/audio-separator", str(s), "-m", a.sep_model, "--output_dir", str(tmp),
                        "--output_format", "WAV", "--model_file_dir", "/workspace/sep-models"], check=True, stdout=subprocess.DEVNULL)
        for f in tmp.glob("*.wav"):
            n = f.name.lower()
            shutil.move(str(f), d / ("vocals.wav" if "(vocals)" in n else "inst.wav" if "(instrumental)" in n else f.name))
    import math
    vh = median_hz(d / "vocals.wav")
    if key in pm:
        p = int(pm[key])
    elif REF_HZ and vh:
        p = max(-24, min(24, round(12 * math.log2(REF_HZ / vh))))
        if not a.allow_raise:
            p = min(p, max(0, a.raise_max))   # 낮은 곡은 raise_max 반음까지만 올림(0이면 그대로)
    else:
        p = 0
    used[key] = {"pitch": p, "vocal_median_hz": round(vh, 1), "ref_median_hz": round(REF_HZ, 1)}
    if a.dereverb and not (d / "vocals_wet.wav").exists():
        dereverb(d)
        used[key]["dereverb"] = True
    whole = False
    if a.split_harmony:
        split_harmony(d)
        pre = active_rms(read_mono(d / "backing.wav")) / max(active_rms(read_mono(d / "lead.wav")), 1e-9)
        used[key]["split_ratio_raw"] = round(pre, 3)
        whole = bool(a.split_max) and pre > a.split_max
    if whole:
        log(key, f"화음/리드 {pre:.2f} > {a.split_max} → 나누지 않고 보컬 전체 변환 (음높이 {p:+d})")
        convert(d / "vocals.wav", d / "converted.wav", p)
        shutil.copy(d / "converted.wav", d / "converted_lead.wav")
        write_mono(d / "converted_backing.wav", [0.0] * len(read_mono(d / "converted.wav")))
        used[key]["whole_vocal"] = True
    elif a.split_harmony:
        convert(d / "lead.wav", d / "conv_lead_raw.wav", p)
        convert(d / "backing.wav", d / "conv_backing_raw.wav", p)
        ratio = join_harmony(d)
        used[key]["backing_ratio"] = ratio
        for f in ("conv_lead_raw.wav", "conv_backing_raw.wav"):
            (d / f).unlink()
        log(key, f"목소리 변환 — 리드·화음 따로 (곡 보컬 가운데 {vh:.0f}Hz, 음높이 {p:+d}, 화음/리드 {ratio})")
    else:
        log(key, f"목소리 변환 (곡 보컬 가운데 {vh:.0f}Hz, 음높이 {p:+d})")
        convert(d / "vocals.wav", d / "converted.wav", p)
    if not a.vocals_dir:
        shutil.copy(s, d / "audio.flac")
        for extra in ("score.abc", "request.json", "status.json"):
            if (s.parent / extra).exists():
                shutil.copy(s.parent / extra, d / extra)
for e in a.extra:
    nm, path = e.split("=", 1)
    d = R / ("_" + nm)
    d.mkdir(exist_ok=True)
    log(nm, "목소리 변환(추가)")
    convert(path, d / "converted.wav", 0)
(R / "pitch_used.json").write_text(json.dumps({"pth": os.path.basename(pth), "index_rate": a.index_rate, "protect": a.protect, "songs": used},
                                              ensure_ascii=False, indent=1), encoding="utf-8")
zp = "/workspace/rvc_result.zip"
with zipfile.ZipFile(zp, "w", zipfile.ZIP_STORED) as z:
    for f in sorted(R.rglob("*")):
        if f.is_file() and "sep" not in f.relative_to(R).parts and not (a.vocals_dir and f.name in ("vocals.wav", "lead.wav", "backing.wav")):
            z.write(f, "songs/" + f.relative_to(R).as_posix())
    for f in ([] if a.skip_model else pths + ([idx] if idx else []) + glob.glob(f"{logs}/*.json")):
        z.write(f, "model/" + os.path.basename(f))
log("RESULT_ZIP", zp, os.path.getsize(zp))
