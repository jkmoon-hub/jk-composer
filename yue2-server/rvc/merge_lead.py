"""화음 빼기(가라오케) 단계가 '혼자 부른 구간'까지 지운 곳을 되살림.

  /workspace/sep/bin/python merge_lead.py <작업 폴더 prep2> --data /workspace/rvc_data2

프레임(약 23ms)마다:
  - 리드(lead→dry) 소리가 남아 있으면  → 리드(dry) 그대로
  - 리드가 지워졌고(보컬 대비 10% 미만) 보컬(반주만 뺀 것→잔향 뺌)이 '한 음이 또렷'하면 → 보컬 dry 로 되살림
  - 리드가 지워졌고 여러 소리가 겹침(음 흐림) → 버림(무음)
필요: <작업>/vocals_dry/<id>.wav (stage1 보컬을 디리버브한 것), <작업>/dry/<id>_dry.wav
"""
import argparse
import json
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.ndimage import median_filter

ap = argparse.ArgumentParser()
ap.add_argument("work")
ap.add_argument("--data", required=True)
a = ap.parse_args()
W = Path(a.work)
rep = json.loads((W / "report.json").read_text(encoding="utf-8"))
HOP, N = 1024, 2048


def frames(m):
    n = max(0, (len(m) - N) // HOP)
    return m[np.arange(N)[None, :] + HOP * np.arange(n)[:, None]] * np.hanning(N)


def clear_pitch(fr, sr):
    ac = np.fft.irfft(np.abs(np.fft.rfft(fr, 2 * N)) ** 2)[:, :N]
    ac = ac / (ac[:, :1] + 1e-12) / (1 - np.arange(N) / N)
    lo, hi = int(sr / 1000), int(sr / 70)
    return ac[:, lo:hi].max(1) > 0.75


summary = []
for it in rep["items"]:
    if it["keep"]:
        continue
    sid = it["id"]
    L, sr = sf.read(str(W / "dry" / f"{sid}_dry.wav"), always_2d=True)
    V, sr2 = sf.read(str(W / "vocals_dry" / f"{sid}.wav"), always_2d=True)
    assert sr == sr2
    n = min(len(L), len(V))
    L, V = L[:n], V[:n]
    fl, fv = frames(L.mean(1)), frames(V.mean(1))
    eL, eV = (fl ** 2).sum(1), (fv ** 2).sum(1)
    act = eV > eV.max() * 1e-4
    lost = act & (eL < 0.1 * eV)
    restore = lost & clear_pitch(fv, sr)
    restore = median_filter(restore.astype(float), 9) > 0.5      # 짧게 튀는 프레임 정리
    use_l = ~lost | (median_filter(lost.astype(float), 9) <= 0.5)
    use_l &= ~restore
    t = HOP * np.arange(len(eL)) + N // 2
    gl = np.interp(np.arange(n), t, use_l.astype(float))
    gv = np.interp(np.arange(n), t, restore.astype(float))
    out = L * gl[:, None] + V * gv[:, None]
    sf.write(str(Path(a.data) / f"{sid}.wav"), out, sr, subtype="PCM_24")
    sf.write(str(W / "final" / f"{sid}_merged.wav"), out, sr, subtype="PCM_24")
    s = {"id": sid, "lost_s": round(lost.sum() * HOP / sr, 1), "restored_s": round(restore.sum() * HOP / sr, 1),
         "dropped_s": round((lost & ~restore).sum() * HOP / sr, 1)}
    summary.append(s)
    print(s, flush=True)
(W / "merge.json").write_text(json.dumps(summary, indent=1), encoding="utf-8")
print("MERGE_DONE", flush=True)
