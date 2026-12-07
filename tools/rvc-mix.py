"""목소리 변환 결과(rvc_result.zip 을 푼 폴더) → 반주와 다시 섞고 마스터링 → 전/후 비교 파일.

  python tools/rvc-mix.py <풀린 폴더> --listen <들을 폴더> [--clip 47:70] [--user-ref 사장님녹음.wav --user-clip 49:67]

곡 폴더마다(songs/<곡_목소리>/): audio.flac(변환 전 원본), vocals.wav, inst.wav, converted.wav
- 변환 보컬 음량을 원래 보컬과 같게(노래 부분 RMS) 맞춘 뒤 반주와 더함
- 마스터링: 원본 곡(audio.flac)을 기준으로 음량·음색 맞춤(yue2-post/audio_post.master)
- 들을 파일: <곡_목소리>_전.mp3, _후.mp3, 그리고 비교_<곡>.mp3(같은 구간을 전→후 순서로, 목소리별로 이어 붙임)
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "yue2-post"))
import audio_post as ap_  # noqa: E402

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
SR = 44100
KO = {"m_power": "남자 파워풀", "m_husky": "남자 허스키", "f_emotional_v1": "여자 감성(1차)", "f_sorrow": "여자 애절", "f_emotional_v2": "여자 감성(여자판)"}
ORDER = ["m_power", "m_husky", "f_emotional_v1", "f_sorrow", "f_emotional_v2"]


def active_rms(x):
    m = x.mean(0)
    fr = 2048
    n = len(m) // fr
    r = np.sqrt((m[: n * fr].reshape(n, fr) ** 2).mean(1))
    thr = r.max() * 10 ** (-30 / 20)
    v = r[r > thr]
    return float(np.sqrt((v ** 2).mean())) if len(v) else 1e-9


def loudnorm(x, target="-14"):
    """ffmpeg loudnorm(EBU R128) 로 음량 맞춤 + 최고점 -1dBTP."""
    import subprocess
    data = np.ascontiguousarray(x.T.astype("<f4")).tobytes()
    raw = subprocess.run(["ffmpeg", "-v", "error", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-", "-af",
                          f"loudnorm=I={target}:TP=-1:LRA=11", "-ar", str(SR), "-f", "f32le", "-"], input=data, capture_output=True, check=True).stdout
    return np.frombuffer(raw, "<f4").reshape(-1, 2).T.copy()


def shift(x, semi):
    """반주 음높이를 보컬 변환과 같은 반음만큼 옮김(ffmpeg rubberband, 길이 그대로). 2026-11-15 러브윈즈에서 보컬만 옮겨 키가 어긋난 실수 방지."""
    if not semi:
        return x
    import subprocess
    data = np.ascontiguousarray(x.T.astype("<f4")).tobytes()
    raw = subprocess.run(["ffmpeg", "-v", "error", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-", "-af",
                          f"rubberband=pitch={2 ** (semi / 12):.6f}:pitchq=quality", "-f", "f32le", "-"],
                         input=data, capture_output=True, check=True).stdout
    return np.frombuffer(raw, "<f4").reshape(-1, 2).T.copy()


def band_rms(x, lo=300, hi=4000):
    """귀가 크게 느끼는 대역(300Hz~4kHz)만 본 노래 부분 RMS. 변환 보컬은 원래 보컬보다 이 대역이 촘촘해서 전체 RMS 로 맞추면 크게 들림."""
    from scipy import signal
    sos = signal.butter(4, [lo, hi], "bandpass", fs=SR, output="sos")
    return active_rms(signal.sosfilt(sos, x.mean(0))[None, :])


def reverb(x, wet, seconds=1.6, seed=7):
    """간단한 잔향(감쇠하는 잡음 충격응답, 좌우 다르게). 변환 보컬은 원래 잔향이 거의 사라져 반주에서 떠 보임 → 조금 입혀 붙게 함."""
    from scipy import signal
    n = int(seconds * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(seed)
    env = np.exp(-6.9 * t / seconds)
    pre = np.zeros(int(0.02 * SR))
    sos_lp = signal.butter(2, 6000, "lowpass", fs=SR, output="sos")
    sos_hp = signal.butter(2, 250, "highpass", fs=SR, output="sos")
    out = []
    for ch in range(2):
        ir = np.concatenate([pre, signal.sosfilt(sos_lp, rng.standard_normal(n)) * env])
        ir /= np.sqrt((ir ** 2).sum())
        w = signal.fftconvolve(x[ch], ir)[: x.shape[1]]
        out.append(signal.sosfilt(sos_hp, w))
    w = np.stack(out).astype(np.float32)
    w *= np.sqrt((x ** 2).mean() / max((w ** 2).mean(), 1e-12))
    return (x * (1 - wet) + w * wet).astype(np.float32)


def fit(x, n):
    return x[:, :n] if x.shape[1] >= n else np.pad(x, ((0, 0), (0, n - x.shape[1])))


def clip(x, a, b):
    s = x[:, int(a * SR): int(b * SR)].copy()
    f = int(0.3 * SR)
    s[:, :f] *= np.linspace(0, 1, f)
    s[:, -SR:] *= np.linspace(1, 0, SR)
    return s


def main():
    p = argparse.ArgumentParser()
    p.add_argument("src")
    p.add_argument("--listen", required=True)
    p.add_argument("--clip", default="47:70")
    p.add_argument("--user-ref", default="")
    p.add_argument("--user-clip", default="49:67")
    p.add_argument("--selfcheck-ref", default="", help="자기 점검에 쓴 원래 녹음(홀씨)")
    p.add_argument("--band-match", action="store_true", help="보컬 음량을 300Hz~4kHz 대역 기준으로 맞춤(전체 RMS 기준보다 덜 커짐)")
    p.add_argument("--vocal-db", type=float, default=0.0, help="맞춘 뒤 보컬을 더 줄이거나 키움(dB)")
    p.add_argument("--reverb", type=float, default=0.0, help="변환 보컬에 잔향 비율(0~1, 0.15 정도)")
    p.add_argument("--master-orig", action="store_true", help="섞은 결과를 원본 곡 기준으로 마스터링(음량·음색 맞춤)")
    p.add_argument("--only", default="", help="이 곡만(쉼표로 여러 개, 예: rock_s2611,folk_s2611)")
    p.add_argument("--shift-inst", action="store_true", help="변환 음높이만큼 반주도 옮김(키 맞춤). 새 곡은 항상 켤 것")
    p.add_argument("--backing-db", type=float, default=0.0,
                   help="리드·화음 따로 변환한 곡(converted_lead/backing.wav)에서 화음만 더 줄이거나 키움(dB)")
    p.add_argument("--conv-dir", default="",
                   help="변환 결과를 이 폴더에서 읽음: <폴더>/<곡>/converted_lead.flac + converted_backing.flac (리드·화음 따로 변환한 결과)")
    p.add_argument("--title", default="러브윈즈 시험 — 창법 5개 생성(변환 전) → 사장님 목소리 변환(변환 후)")
    a = p.parse_args()
    src, out = Path(a.src), Path(a.listen)
    out.mkdir(parents=True, exist_ok=True)
    c0, c1 = map(float, a.clip.split(":"))
    gap = np.zeros((2, int(1.5 * SR)), np.float32)
    clips = {}
    rows = []
    pitch = {}
    pu = src / "songs" / "pitch_used.json"
    if pu.exists():
        pitch = json.loads(pu.read_text(encoding="utf-8")).get("songs", {})
    def pick(d, stem):
        """같은 이름의 .wav 가 없으면 .flac (서버에서 flac 으로 묶어 온 결과, 2026-11-16)"""
        return d / f"{stem}.wav" if (d / f"{stem}.wav").exists() else d / f"{stem}.flac"

    for d in sorted(p for p in (src / "songs").iterdir() if p.is_dir()):
        has_split = pick(d, "converted_lead").exists() and pick(d, "converted_backing").exists()
        if not (pick(d, "converted").exists() or has_split) or not (d / "audio.flac").exists():
            continue
        key = d.name
        song, voice = key.split("_", 1)
        orig, _ = ap_.read_audio(d / "audio.flac", SR)
        voc, _ = ap_.read_audio(pick(d, "vocals"), SR)
        inst, _ = ap_.read_audio(pick(d, "inst"), SR)
        cdir = Path(a.conv_dir) / d.name if a.conv_dir else None
        if cdir is None and has_split:   # 리드·화음 따로 변환한 결과를 같은 폴더에서 읽음
            cl, _ = ap_.read_audio(pick(d, "converted_lead"), SR)
            cb, _ = ap_.read_audio(pick(d, "converted_backing"), SR)
            m = min(cl.shape[1], cb.shape[1])
            conv = cl[:, :m] + cb[:, :m] * 10 ** (a.backing_db / 20)
        else:
            conv, _ = ap_.read_audio(pick(d, "converted"), SR) if pick(d, "converted").exists() else (None, None)
        if cdir is not None:
            if not (cdir / "converted_lead.flac").exists():
                continue
            cl, _ = ap_.read_audio(cdir / "converted_lead.flac", SR)
            cb, _ = ap_.read_audio(cdir / "converted_backing.flac", SR)
            m = min(cl.shape[1], cb.shape[1])
            conv = cl[:, :m] + cb[:, :m] * 10 ** (a.backing_db / 20)
        elif a.backing_db and (d / "converted_lead.wav").exists() and (d / "converted_backing.wav").exists():
            cl, _ = ap_.read_audio(d / "converted_lead.wav", SR)
            cb, _ = ap_.read_audio(d / "converted_backing.wav", SR)
            m = min(cl.shape[1], cb.shape[1])
            conv = cl[:, :m] + cb[:, :m] * 10 ** (a.backing_db / 20)
        n = orig.shape[1]
        voc, inst, conv = fit(voc, n), fit(inst, n), fit(conv, n)
        pt0 = pitch.get(key, {}).get("pitch", 0)
        if a.shift_inst and isinstance(pt0, int) and pt0:
            inst = fit(shift(inst, pt0), n)   # 보컬을 옮긴 만큼 반주도 옮겨 키를 맞춤
        if a.only and key not in a.only.split(","):
            continue
        g = (band_rms(voc) / band_rms(conv)) if a.band_match else (active_rms(voc) / active_rms(conv))
        g *= 10 ** (a.vocal_db / 20)
        cv = conv * g
        if a.reverb > 0:
            cv = reverb(cv, a.reverb)
        mix = inst + cv
        if a.master_orig:   # 원본 곡(YuE2 가 마스터링한 소리)의 음량·음색에 맞춤(matchering 방식)
            mix = ap_.master(mix, orig, SR)
        # 전·후 모두 같은 음량(-14 LUFS)으로 맞춰 공정하게 비교
        orig, after = loudnorm(orig), loudnorm(mix)
        ap_.write_audio(out / f"{key}_전.mp3", orig, SR)
        ap_.write_audio(out / f"{key}_후.mp3", after, SR)
        clips.setdefault(song, []).append((voice, clip(orig, c0, c1), clip(after, c0, c1)))
        pt = pitch.get(key, {}).get("pitch", "?")
        rows.append(f"  {key:28s} 변환 음높이 {pt:+}  보컬 음량 맞춤 x{g:.2f}" if isinstance(pt, int) else f"  {key:28s} 보컬 음량 맞춤 x{g:.2f}")
        print("완료", key, flush=True)
    toc = [a.title, "",
           f"비교_<곡>.mp3: 목소리마다 {int(c0)}~{int(c1)}초 구간을 '전 → 후' 순서로 이어 붙임(사이 1.5초 쉼).", ""]
    for song, items in clips.items():
        items.sort(key=lambda t: ORDER.index(t[0]) if t[0] in ORDER else 99)
        parts, t, idx = [], 0.0, []
        if song == "lovewins" and a.user_ref:
            u, _ = ap_.read_audio(a.user_ref, SR)
            u0, u1 = map(float, a.user_clip.split(":"))
            uc = clip(u, u0, u1)
            uc *= 0.5 / max(1e-6, np.abs(uc).max())
            parts += [uc, gap]
            idx.append(f"  {int(t // 60)}:{int(t % 60):02d}  사장님 원래 녹음({int(u0)}~{int(u1)}초)")
            t += (uc.shape[1] + gap.shape[1]) / SR
        for voice, b, af in items:
            idx.append(f"  {int(t // 60)}:{int(t % 60):02d}  {KO.get(voice, voice)} — 전")
            t += (b.shape[1] + gap.shape[1]) / SR
            idx.append(f"  {int(t // 60)}:{int(t % 60):02d}  {KO.get(voice, voice)} — 후(사장님 목소리)")
            t += (af.shape[1] + gap.shape[1]) / SR
            parts += [b, gap, af, gap]
        ap_.write_audio(out / f"비교_{song}.mp3", np.concatenate(parts, 1), SR)
        toc += [f"비교_{song}.mp3"] + idx + [""]
    # 자기 점검: 사장님 녹음(홀씨)을 그대로 모델에 통과시킨 것 — 변환 모델이 사장님 목소리를 얼마나 잘 재현하는지
    sc = src / "songs" / "_holssi_selfcheck" / "converted.wav"
    if sc.exists() and a.selfcheck_ref:
        o, _ = ap_.read_audio(a.selfcheck_ref, SR)
        c, _ = ap_.read_audio(sc, SR)
        o0, o1 = 40.0, 70.0
        oc, cc = clip(loudnorm(o, "-16"), o0, o1), clip(loudnorm(fit(c, o.shape[1]), "-16"), o0, o1)
        ap_.write_audio(out / "자기점검_홀씨_원본→변환.mp3", np.concatenate([oc, gap, cc], 1), SR)
        toc += ["자기점검_홀씨_원본→변환.mp3", "  0:00  사장님 원래 녹음(홀씨 40~70초)",
                f"  0:{int(oc.shape[1] / SR + 1.5):02d}  같은 녹음을 변환 모델에 통과시킨 것(모델이 사장님 목소리를 얼마나 똑같이 내는지)", ""]
    toc += ["곡별 전체 파일: <곡_목소리>_전.mp3 / _후.mp3 (전·후 모두 같은 음량 -14 LUFS 로 맞춤)", "변환 정보:"] + rows
    (out / "목차.txt").write_text("\n".join(toc) + "\n", encoding="utf-8")
    print("\n".join(toc))


if __name__ == "__main__":
    main()
