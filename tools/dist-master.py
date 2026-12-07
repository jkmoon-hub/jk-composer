"""유통사 제출용 마스터 WAV 만들기 (음원 원본 → WAV 16비트/44.1kHz, 목표 음량, 최고점 제한).

  python tools/dist-master.py <원본(flac/wav)> <출력.wav> [--lufs -14] [--tp -1.0]

처리 순서 (소리 색은 바꾸지 않고 음량·최고점·규격만 맞춤):
  1) 4배 표본율(176.4kHz)로 올림 → 그 상태에서 최고점을 재므로 true peak(표본 사이 최고점)까지 잡힘
  2) 목표 음량까지 음량 올림(고정 이득, 압축 아님)
  3) 앞을 내다보는 리미터로 넘치는 순간만 살짝 누름
  4) 44.1kHz 로 내리고 16비트로 줄일 때 삼각 디더
  5) 처음 5ms 페이드인(시작 '틱' 방지), 끝 20ms 페이드아웃
결과를 다시 재서 목표(±0.5 LU, 최고점 ≤ tp)를 못 맞추면 이득을 고쳐 한 번 더 함.
"""
import argparse
import json
import re
import subprocess
import sys


def measure(path):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-i", path, "-af", "loudnorm=print_format=json", "-f", "null", "-"],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    j = json.loads(re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", r.stderr, re.S).group(0))
    return float(j["input_i"]), float(j["input_tp"]), float(j["input_lra"])


def duration(path):
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
                                capture_output=True, text=True).stdout)


def render(src, out, gain_db, ceil_db, dur):
    lim = 10 ** (ceil_db / 20)
    af = (f"aresample=176400:filter_size=64:cutoff=0.97,volume={gain_db:.2f}dB,"
          f"alimiter=limit={lim:.4f}:attack=5:release=80:level=disabled:latency=1,"
          f"aresample=44100:filter_size=64:cutoff=0.97:dither_method=triangular,"
          f"afade=t=in:d=0.005,afade=t=out:st={dur - 0.02:.3f}:d=0.02")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", src, "-af", af, "-ar", "44100", "-c:a", "pcm_s16le", out], check=True)


ap = argparse.ArgumentParser()
ap.add_argument("src")
ap.add_argument("out")
ap.add_argument("--lufs", type=float, default=-14.0)
ap.add_argument("--tp", type=float, default=-1.0)
a = ap.parse_args()

i0, tp0, lra0 = measure(a.src)
dur = duration(a.src)
gain, ceil = a.lufs - i0, a.tp - 0.4          # 리미터 천장은 여유 0.4dB (16비트·재표본화 뒤 최고점 오차 몫)
for k in range(3):
    render(a.src, a.out, gain, ceil, dur)
    i1, tp1, lra1 = measure(a.out)
    if abs(i1 - a.lufs) <= 0.3 and tp1 <= a.tp:
        break
    gain += a.lufs - i1
    if tp1 > a.tp:
        ceil -= (tp1 - a.tp) + 0.1
print(json.dumps({"src": a.src, "out": a.out, "원본": {"LUFS": i0, "TP": tp0, "LRA": lra0},
                  "결과": {"LUFS": i1, "TP": tp1, "LRA": lra1}, "올린_음량_dB": round(gain, 2), "리미터_천장_dB": round(ceil, 2),
                  "길이_초": round(dur, 3), "통과": abs(i1 - a.lufs) <= 0.5 and tp1 <= a.tp}, ensure_ascii=False))
sys.exit(0 if tp1 <= a.tp else 1)
