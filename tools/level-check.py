"""곡 파일들의 음량·저음 비교 (원인 시험용).

  python tools/level-check.py 파일1 파일2 ...
열: 대역별 에너지 비율(dB, 30~90초 구간), 전체 음량(LUFS 근사 아님: 2048 샘플 RMS 의 중앙값·95% 값, dBFS)
"""
import subprocess
import sys
from pathlib import Path

import numpy as np

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
BANDS = [(0, 100), (100, 300), (300, 1000), (1000, 3000), (3000, 6000), (6000, 10000), (10000, 16000), (16000, 22050)]
print(" " * 30 + "  <100 100-3h 300-1k  1-3k  3-6k 6-10k 10-16k  16k+ | 중앙값 95%값 최고점")
for p in sys.argv[1:]:
    y = np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", p, "-f", "f32le", "-ac", "1", "-ar", "44100", "-"],
                                     capture_output=True).stdout, np.float32)
    seg = y[44100 * 30:44100 * 90]
    S = np.abs(np.fft.rfft(seg)) ** 2
    f = np.fft.rfftfreq(len(seg), 1 / 44100)
    tot = S.sum()
    fr = 2048
    n = len(y) // fr
    r = 20 * np.log10(np.sqrt((y[:n * fr].reshape(n, fr) ** 2).mean(1)) + 1e-9)
    name = (Path(p).parent.name + "/" + Path(p).name)[-30:]
    print(name.ljust(30), " ".join(f"{10 * np.log10(S[(f >= a) & (f < b)].sum() / tot + 1e-12):5.1f}" for a, b in BANDS),
          f"| {np.median(r):5.1f} {np.percentile(r, 95):5.1f} {20 * np.log10(np.abs(y).max() + 1e-9):5.1f}")
