"""Studio audio-post 의 Rust 시험(#[test])을 같은 조건·같은 기준으로 옮긴 것 + 우리 쪽 추가 확인.
   python yue2-post/test_audio_post.py
"""
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import audio_post as A  # noqa: E402

fails = 0


def check(cond, msg):
    global fails
    print(("  OK   " if cond else "  FAIL ") + msg)
    if not cond:
        fails += 1


def lcg_noise(n, seed):
    out = np.empty(n, np.float32)
    s = seed
    for i in range(n):
        s = (s * 1_664_525 + 1_013_904_223) & 0xFFFFFFFF
        out[i] = (s >> 8) / (1 << 24) - 0.5
    return out


# stft.rs: 나눴다 합치면 처음·끝까지 원래 신호
x = (np.sin(np.arange(10_000) * 0.031) * 0.5 + ((np.arange(10_000) % 17) - 8.0) * 0.01).astype(np.float32)
for size, hop in ((2048, 512), (8192, 4096)):
    st = A.Stft(size, hop)
    back = st.synthesize(st.analyze(x))
    check(len(back) == len(x) and np.max(np.abs(back - x)) < 1e-4, f"STFT {size}/{hop} 왕복 오차 {np.max(np.abs(back - x)):.2e}")

# denoise.rs: 쉭 소리는 줄고 음은 그대로
rate = 48_000
n = 6 * rate
clean = (0.4 * np.sin(2 * np.pi * 330 * np.arange(n) / rate)).astype(np.float32)
noisy1 = clean + 0.02 * lcg_noise(n, 12345)
noisy = np.stack([noisy1, noisy1])


def residual(sig):
    c = clean.astype(np.float64)
    g = np.dot(sig, c) / np.dot(c, c)
    return g, np.sqrt(np.mean((sig - g * c) ** 2))


_, before = residual(noisy[0])
out = A.denoise(noisy, rate, A.DenoiseSettings(strength=0.6, smoothing=0.5, mix=1.0))
gain, after = residual(out[0])
check(after < before * 0.7, f"잡음 제거 0.6: 남은 잡음 {before:.4f} → {after:.4f}")
check(abs(gain - 1) < 0.03, f"잡음 제거 0.6: 음 크기 변화 {gain:.4f}")
check(out.shape == noisy.shape, "잡음 제거: 길이 그대로")
out1 = A.denoise(noisy, rate, A.DenoiseSettings(strength=1.0, smoothing=0.5, mix=1.0))
g1, stronger = residual(out1[0])
check(stronger < after and abs(g1 - 1) < 0.05, f"잡음 제거 1.0: 더 줄어듦 {stronger:.4f}, 음 크기 {g1:.4f}")
off = A.denoise(noisy[:, :2 * rate], rate, A.DenoiseSettings(strength=0.0))
check(np.array_equal(off, noisy[:, :2 * rate]), "잡음 제거 0 = 원본")

# lifter.rs: 길이 유지, 유한값, 좌우 균형 유지
n = rate * 4
i = np.arange(n, dtype=np.float32)
left = (0.3 * np.sin(i * 0.02) + 0.05 * np.sin(i * 1.7)).astype(np.float32)
out = A.lift(np.stack([left, left * 0.8]), rate, A.LifterSettings(hf_mix=0.2, transient_boost=0.5))
ratio = np.sum(out[1].astype(np.float64) ** 2) / np.sum(out[0].astype(np.float64) ** 2)
check(out.shape[1] == n and np.all(np.isfinite(out)) and abs(ratio - 0.64) < 0.02, f"리프터: 길이·유한값·좌우 비율 {ratio:.4f}(기대 0.64)")

# naturalize.rs: 같은 시드 같은 결과, 피크 0.95 이하, amount 0 = 원본
rate2 = 44_100
left = (0.5 * np.sin(np.arange(rate2 * 2) * 0.07)).astype(np.float32)
au = np.stack([left, left])
a, b = A.naturalize(au, rate2), A.naturalize(au, rate2)
check(np.array_equal(a, b) and A.peak(a) <= 0.95 + 1e-6, f"자연화: 결정적, 피크 {A.peak(a):.4f}")
check(np.array_equal(A.naturalize(au, rate2, A.NaturalizeSettings(amount=0.0)), au), "자연화 0 = 원본")
g = A.gaussian(200_001, 1)
check(abs(g.mean()) < 0.01 and abs(g.std() - 1) < 0.01, f"정규 잡음 평균 {g.mean():.4f}, 표준편차 {g.std():.4f}")

# limiter.rs
l = np.stack([np.full(1000, 0.5, np.float32), np.full(1000, -0.4, np.float32)])
check(np.array_equal(A.limit(l, 48_000, 0.998), l), "리미터: 기준 아래는 그대로")
s = (1.6 * np.sin(np.arange(48_000) * 0.05)).astype(np.float32)
lim = A.limit(np.stack([s, s]), 48_000, 0.998)
check(0.8 < A.peak(lim) <= 0.999, f"리미터: 피크 1.6 → {A.peak(lim):.4f}")

# lowess.rs
xs = np.arange(400) / 399
fit = A.lowess(xs, 3 * xs - 1, 0.0375, 0.001)
check(np.max(np.abs(fit - (3 * xs - 1))) < 1e-9, "LOWESS: 직선은 직선")
xs = np.arange(2000) / 1999
ys = xs + np.where(np.arange(2000) % 2 == 0, 0.1, -0.1)
fit = A.lowess(xs, ys, 0.05, 0.0)
check(np.max(np.abs(fit - xs)[100:1900]) < 0.01, "LOWESS: 톱니 잡음 평활")

# mastering.rs: 작은 곡을 참고곡 크기로
def tone(f, amp, sec, r):
    t = (amp * np.sin(2 * np.pi * f * np.arange(int(sec * r)) / r)).astype(np.float32)
    return np.stack([t, t])


t0 = time.time()
target = tone(440, 0.05, 20, 48_000)
reference = tone(440, 0.5, 20, 48_000)   # Rust 시험은 44.1k 참고곡을 내부에서 48k 로 바꿈 — 우리는 읽을 때 ffmpeg 로 바꿈
out = A.master(target, reference, 48_000)
level = np.sqrt(np.mean(out[0, 48_000:-48_000].astype(np.float64) ** 2))
want = 0.5 / np.sqrt(2)
check(abs(level / want - 1) < 0.1 and A.peak(out) <= 1.0, f"마스터링: RMS {level:.4f}(기대 {want:.4f}), 피크 {A.peak(out):.4f}, {time.time() - t0:.1f}초")

# quality.rs: 깨끗한 낮은 음이 백색 잡음보다 좋은 점수
n = 48_000 * 3
tn = (0.5 * np.sin(2 * np.pi * 200 * np.arange(n) / 48_000)).astype(np.float32)
nz = lcg_noise(n, 7)
qt, qn = A.quality(np.stack([tn, tn]), 48_000), A.quality(np.stack([nz, nz]), 48_000)
check(qt["metallic"] > qn["metallic"] and qt["noise"] > qn["noise"], f"품질: 음 {qt['score']:.2f} > 잡음 {qn['score']:.2f}")

# 우리 추가 불량 검사: 중간 무음·끝 잘림은 잡고, 페이드아웃 곡은 통과
r = 48_000
t = np.arange(30 * r) / r
song = (0.3 * np.sin(2 * np.pi * 220 * t) * (1 + 0.3 * np.sin(2 * np.pi * 2 * t))).astype(np.float32)
fade = song * np.clip((30 - t) / 3, 0, 1).astype(np.float32)
gap = fade.copy()
gap[12 * r:15 * r] = 0
d_ok, d_gap, d_cut = A.defects(np.stack([fade, fade]), r), A.defects(np.stack([gap, gap]), r), A.defects(np.stack([song, song]), r)
check(not d_ok["flags"], f"불량 검사: 페이드아웃 곡은 통과 {d_ok['flags']}")
check(any("중간 무음 12~15" in f for f in d_gap["flags"]), f"불량 검사: 12~15초 무음 잡음 {d_gap['flags']}")
check(any("끊김" in f for f in d_cut["flags"]), f"불량 검사: 뚝 끊긴 끝 잡음 {d_cut['flags']}")

# normalize
x = np.stack([np.linspace(-0.5, 0.5, 100_000, dtype=np.float32)] * 2)
check(abs(A.peak(A.normalize_peak(x, 10)) - 1) < 1e-3, "피크 정규화: 최대치 1")

# 설정 모양(Studio ProcessingModal 이 보내는 것과 같은 JSON)
c = A.Chain.from_dict({"denoise": {"strength": 0.5}, "lifter": {"denoise_strength": 0.3, "shimmer_reduction_db": 6, "hf_mix": 0, "transient_boost": 0},
                       "naturalize": {"amount": 0.4}, "normalize": {"peak_clip": 10}})
check(c.stages() == ["denoise", "lifter", "naturalize", "normalize"] and c.denoise.strength == 0.5 and c.denoise.smoothing == 0.5, "설정 JSON 읽기(빠진 값은 Studio 기본값)")

print("실패", fails)
sys.exit(1 if fails else 0)
