"""뮤직비디오 MP4 렌더용: 음원의 '소리 반응' 데이터를 미리 계산한다 (브라우저 AnalyserNode 를 흉내 내기 위함).

  python tools/mv-spectrum.py <audio.mp3> <out.bin> [--fps 30] [--bins 300]

웹 오디오 AnalyserNode(fftSize 1024, 48kHz, 블랙먼 창, 모노)와 같은 방식으로 프레임마다(1/fps 초) 직전 1024 표본의
크기 |X|/N 을 dB 로 바꿔 0~255 (−140~0 dB) 로 저장한다. 시간 방향 다듬기(smoothing)는 렌더러가 페이지 설정값으로 한다.
파일: 헤더 16바이트(b'MVSP', fps u32, bins u32, frames u32) + frames×bins uint8 + frames float32(RMS)
"""
import argparse
import struct
import subprocess

import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument("audio")
ap.add_argument("out")
ap.add_argument("--fps", type=int, default=30)
ap.add_argument("--bins", type=int, default=300)
a = ap.parse_args()
SR, N = 48000, 1024
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", a.audio, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                     capture_output=True, check=True).stdout
x = np.frombuffer(raw, np.float32)
x = np.concatenate([np.zeros(N, np.float32), x])
n = int(len(x) / SR * a.fps)
i = np.arange(N)
w = 0.42 - 0.5 * np.cos(2 * np.pi * i / N) + 0.08 * np.cos(4 * np.pi * i / N)   # 웹 오디오 블랙먼(alpha 0.16)
spec = np.zeros((n, a.bins), np.uint8)
rms = np.zeros(n, np.float32)
for f in range(n):
    end = N + int(round(f / a.fps * SR))
    seg = x[max(0, end - N):end]
    if len(seg) < N:
        seg = np.pad(seg, (N - len(seg), 0))
    mag = np.abs(np.fft.rfft(seg * w))[:a.bins] / N
    db = 20 * np.log10(mag + 1e-12)
    spec[f] = np.clip(np.round((db + 140) / 140 * 255), 0, 255).astype(np.uint8)
    rms[f] = np.sqrt(np.mean(seg ** 2))
with open(a.out, "wb") as fh:
    fh.write(b"MVSP" + struct.pack("<III", a.fps, a.bins, n))
    fh.write(spec.tobytes())
    fh.write(rms.tobytes())
print(f"spectrum {a.out}: {n} frames x {a.bins} bins")
