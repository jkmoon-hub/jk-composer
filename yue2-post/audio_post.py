"""완성 음원 후처리와 품질 검사 — YuE2 Studio `crates/audio-post`(MIT, timoncool)를 numpy·scipy 로 옮김.

단계(Studio 와 같은 순서): 잡음 제거(denoise) → 스펙트럴 리프터(lifter) → 보컬 자연화(naturalize)
→ 참고곡 마스터링(master, matchering 2 방식) → 피크 정규화(normalize).  품질 검사(quality)는 따로.
모든 단계는 같은 입력·설정이면 같은 결과(결정적). 그래픽카드 필요 없음.

음원은 (2, n) float32 배열 + 표본율로 다룬다. 읽기·쓰기는 ffmpeg.
"""
from __future__ import annotations

import subprocess
from dataclasses import dataclass, field, asdict

import numpy as np
from scipy import ndimage, signal
from scipy.interpolate import CubicSpline


# ───────────────────────── 입출력 ─────────────────────────

def read_audio(path, rate=None):
    """아무 형식이나 → (2, n) float32, 표본율. rate 를 주면 그 표본율로 바꿔 읽음."""
    if rate is None:
        out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries",
                              "stream=sample_rate", "-of", "csv=p=0", str(path)], capture_output=True, text=True, check=True)
        rate = int(out.stdout.strip().split(",")[0])
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-acodec", "pcm_f32le",
                          "-ac", "2", "-ar", str(rate), "-"], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, dtype="<f4").reshape(-1, 2).T.copy()
    return x, rate


def write_audio(path, x, rate, bitrate="256k"):
    """확장자로 형식 결정(.wav 는 24비트, .flac, .mp3)."""
    path = str(path)
    codec = []
    if path.lower().endswith(".wav"):
        codec = ["-c:a", "pcm_s24le"]
    elif path.lower().endswith(".mp3"):
        codec = ["-b:a", bitrate]
    elif path.lower().endswith(".flac"):
        codec = ["-c:a", "flac", "-sample_fmt", "s32"]
    data = np.ascontiguousarray(np.asarray(x, dtype="<f4").T).tobytes()
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(rate), "-ac", "2", "-i", "-",
                    *codec, path], input=data, check=True)


def peak(x):
    return float(np.max(np.abs(x))) if x.size else 0.0


def keep_below(x, ceiling):
    p = peak(x)
    return x * np.float32(ceiling / p) if p > ceiling else x


# ───────────────────────── STFT (stft.rs) ─────────────────────────

class Stft:
    """한 창 크기만큼 앞뒤를 0으로 채운 뒤 나눔 → 아무것도 안 바꾸면 처음·끝까지 원래 신호로 돌아옴."""

    def __init__(self, size, hop):
        self.size, self.hop = size, hop
        i = np.arange(size, dtype=np.float32)
        self.window = (0.5 - 0.5 * np.cos(2 * np.pi * i / size)).astype(np.float32)

    def analyze(self, x):
        n = self.size
        padded = np.concatenate([np.zeros(n, np.float32), x.astype(np.float32), np.zeros(n, np.float32)])
        count = (len(padded) - n) // self.hop + 1
        frames = np.lib.stride_tricks.sliding_window_view(padded, n)[:: self.hop][:count] * self.window
        return np.fft.rfft(frames, axis=1).astype(np.complex64), len(x)

    def synthesize(self, spec):
        frames, length = spec
        n = self.size
        frames = frames.copy()
        frames[:, 0] = frames[:, 0].real
        frames[:, -1] = frames[:, -1].real
        time = np.fft.irfft(frames, n=n, axis=1).astype(np.float32) * self.window
        total = length + 3 * n
        out = np.zeros(total, np.float64)
        weight = np.zeros(total, np.float64)
        w2 = (self.window.astype(np.float64)) ** 2
        for f in range(len(frames)):
            s = f * self.hop
            out[s:s + n] += time[f]
            weight[s:s + n] += w2
        seg_o, seg_w = out[n:n + length], weight[n:n + length]
        return np.where(seg_w > 1e-8, seg_o / np.maximum(seg_w, 1e-30), 0.0).astype(np.float32)


def mid_magnitudes(left, right):
    return np.abs((left[0] + right[0]) * 0.5).astype(np.float32)


def apply_mask(left, right, mask):
    return (left[0] * mask, left[1]), (right[0] * mask, right[1])


# ───────────────────────── 잡음 제거 (denoise.rs) ─────────────────────────

@dataclass
class DenoiseSettings:
    strength: float = 0.4    # 0 끔, 1 가장 셈
    smoothing: float = 0.5   # 0 날카롭게, 1 부드럽게
    mix: float = 1.0         # 0 원본, 1 처리본


def noise_floor(mags, percentile):
    """칸(주파수)마다 시간에 걸친 낮은 백분위 크기 → 이웃 칸 중앙값(지속음은 좁은 봉우리라 걸러짐)."""
    frames, bins = mags.shape
    k = min(int(frames * percentile), frames - 1)
    over_time = np.partition(mags, k, axis=0)[k]
    out = np.empty(bins, np.float32)
    for b in range(bins):
        half = max(b // 24, 8)
        w = over_time[max(0, b - half): min(b + half, bins - 1) + 1]
        mid = len(w) // 2
        out[b] = np.partition(w, mid)[mid]
    return out


def smooth_over_time(mask, attack, release):
    frames = mask.shape[0]
    if frames < 2:
        return mask
    mask = mask.copy()
    prev = mask[0].copy()
    for f in range(1, frames):
        cur = mask[f]
        c = np.where(cur > prev, attack, release).astype(np.float32)
        prev = c * prev + (1 - c) * cur
        mask[f] = prev
    prev = mask[frames - 1].copy()
    for f in range(frames - 2, -1, -1):
        cur = mask[f]
        prev = 0.5 * cur + 0.5 * (release * prev + (1 - release) * cur)
        mask[f] = prev
    return mask


def blur_over_frequency(mask, sigma):
    if sigma <= 1:
        return mask
    k = np.arange(2 * sigma + 1, dtype=np.float64)
    kernel = np.exp(-0.5 * ((k - sigma) / sigma) ** 2)
    num = ndimage.correlate1d(mask.astype(np.float64), kernel, axis=1, mode="constant", cval=0.0)
    den = ndimage.correlate1d(np.ones(mask.shape[1]), kernel, mode="constant", cval=0.0)
    return (num / den).astype(np.float32)


def denoise(x, rate, s: DenoiseSettings = DenoiseSettings()):
    SIZE, HOP, FLOOR = 8192, 2048, 0.02
    strength, smoothing, mix = (float(np.clip(v, 0, 1)) for v in (s.strength, s.smoothing, s.mix))
    if strength <= 0 or mix <= 0 or x.shape[1] < SIZE:
        return x.copy()
    st = Stft(SIZE, HOP)
    L, R = st.analyze(x[0]), st.analyze(x[1])
    mags = mid_magnitudes(L, R)
    noise = noise_floor(mags, 0.1)
    over = 0.5 + 3.5 * strength
    sig = mags.astype(np.float32) ** 2
    floor = (noise * over) ** 2
    with np.errstate(divide="ignore", invalid="ignore"):
        g = np.sqrt(np.maximum(1 - floor / sig, 0)).astype(np.float32)
    mask = np.where(sig > 1e-12, np.maximum(g, FLOOR), FLOOR).astype(np.float32)
    mask = smooth_over_time(mask, 0.3, 0.5 + 0.49 * smoothing)
    mask = blur_over_frequency(mask, 1 + int(round(2 * smoothing)))
    L, R = apply_mask(L, R, mask)
    wet = np.stack([st.synthesize(L), st.synthesize(R)])
    return ((1 - mix) * x + mix * wet).astype(np.float32)


# ───────────────────────── 스펙트럴 리프터 (lifter.rs) ─────────────────────────

@dataclass
class LifterSettings:
    denoise_strength: float = 0.3      # 쉭 소리 게이트 0~1
    noise_floor: float = 0.1           # 게이트가 남기는 최소 이득 0.01~0.5
    hf_mix: float = 0.0                # 잘린 고음 위로 비춰 넣는 양 0~0.5
    transient_boost: float = 0.0       # 타악 강조 0~1
    shimmer_reduction_db: float = 6.0  # 10~14 kHz 반짝임 줄임 0~12 dB


def _hz_bin(hz, rate, bins, size):
    return min(int(hz * size / rate), bins - 1)


def _roll_off_bin(mags, rate, size):
    bins = mags.shape[1]
    mean = mags.sum(axis=0, dtype=np.float32)
    ref = float(mean.max())
    lo, hi = _hz_bin(12000, rate, bins, size), _hz_bin(16000, rate, bins, size)
    if ref <= 1e-10 or lo + 1 >= hi:
        return hi
    db = 20 * np.log10(np.maximum(mean, 1e-10) / ref)
    drops = db[lo + 1:hi + 1] - db[lo:hi]
    i = int(np.argmin(drops))
    return lo + i if drops[i] < 0 else lo


def _gate(mags, strength, floor):
    noise = noise_floor(mags, 0.05)
    thr = noise * (0.5 + 3.5 * strength)
    soft = np.maximum(thr * 0.3, 1e-8)
    with np.errstate(over="ignore"):
        mask = (1 / (1 + np.exp(-(mags - thr) / soft))).astype(np.float32)
    mask = smooth_over_time(mask, 0.3, 0.5 + 0.49 * 0.7)
    mask = blur_over_frequency(mask, 4)
    return np.maximum(mask, floor)


def _extend_high_band(spec, rate, roll_off, mix, size):
    frames, length = spec
    bins = frames.shape[1]
    src_lo = max(_hz_bin(8000, rate, bins, size), 1)
    src_hi = _hz_bin(16000, rate, bins, size)
    roll_hz = roll_off * rate / size
    dest = max(_hz_bin(max(roll_hz - 1000, 12000), rate, bins, size), 1)
    span = max(src_hi - src_lo, 0)
    if span == 0:
        return spec
    frames = frames.copy()
    count = min(span, bins - dest)
    taper = ((1 - np.arange(count) / span) ** 2 * mix).astype(np.float32)
    frames[:, dest:dest + count] += frames[:, src_lo:src_lo + count].copy() * taper
    return frames, length


def _percussive_mask(mags, boost):
    med = ndimage.median_filter(mags, size=(1, 15), mode="nearest")
    with np.errstate(divide="ignore", invalid="ignore"):
        ratio = np.where(mags > 1e-10, np.minimum(mags / (med + 1e-10), 4.0), 0.0)
    return (1 + boost * np.clip(ratio - 1, 0, 1)).astype(np.float32)


def _band_dynamics(mags, rate, shimmer_db, size):
    frames, bins = mags.shape
    mask = np.ones((frames, bins), np.float32)
    for lo_hz, hi_hz, red_db, pct in ((5000, 8000, 3.0, 0.80), (10000, 14000, shimmer_db, 0.60), (18000, 24000, 12.0, 0.50)):
        if red_db <= 0:
            continue
        lo = _hz_bin(lo_hz, rate, bins, size)
        hi = min(int(hi_hz * size / rate), bins)
        if lo >= hi:
            continue
        energy = mags[:, lo:hi].sum(axis=1, dtype=np.float32) / (hi - lo)
        thr = np.sort(energy)[min(int(frames * pct), frames - 1)]
        red = 10 ** (-red_db / 20)
        gains = np.where(energy > thr, red + (1 - red) * thr / (energy + 1e-10), 1.0)
        c = np.concatenate([[0], np.cumsum(gains)])
        f = np.arange(frames)
        a, b = np.maximum(f - 2, 0), np.minimum(f + 2, frames - 1)
        sm = np.clip((c[b + 1] - c[a]) / (b - a + 1), red, 1.0).astype(np.float32)
        mask[:, lo:hi] *= sm[:, None]
    return mask


def lift(x, rate, s: LifterSettings = LifterSettings()):
    SIZE, HOP = 2048, 512
    if not (s.denoise_strength > 0 or s.hf_mix > 0 or s.transient_boost > 0 or s.shimmer_reduction_db > 0) or x.shape[1] < SIZE:
        return x.copy()
    st = Stft(SIZE, HOP)
    L, R = st.analyze(x[0]), st.analyze(x[1])
    mags = mid_magnitudes(L, R)
    roll = _roll_off_bin(mags, rate, SIZE)
    if s.denoise_strength > 0:
        L, R = apply_mask(L, R, _gate(mags, float(np.clip(s.denoise_strength, 0, 1)), float(np.clip(s.noise_floor, 0.01, 0.5))))
    if s.hf_mix > 0:
        m = float(np.clip(s.hf_mix, 0, 0.5))
        L, R = _extend_high_band(L, rate, roll, m, SIZE), _extend_high_band(R, rate, roll, m, SIZE)
    if s.transient_boost > 0:
        L, R = apply_mask(L, R, _percussive_mask(mid_magnitudes(L, R), float(np.clip(s.transient_boost, 0, 1))))
    if s.shimmer_reduction_db > 0:
        L, R = apply_mask(L, R, _band_dynamics(mid_magnitudes(L, R), rate, float(np.clip(s.shimmer_reduction_db, 0, 12)), SIZE))
    return keep_below(np.stack([st.synthesize(L), st.synthesize(R)]), 0.999)


# ───────────────────────── 보컬 자연화 (naturalize.rs) ─────────────────────────

@dataclass
class NaturalizeSettings:
    amount: float = 0.5            # 전체 세기 0~1
    vibrato_rate: float = 4.5      # Hz
    vibrato_depth: float = 1.0
    formant_strength: float = 1.0
    metallic_reduction: float = 1.0  # 6~10 kHz 금속성 줄임
    quantization_mask: float = 0.0   # 1~4 kHz 가림 잡음(기본 끔)
    transition_smooth: float = 1.0
    seed: int = 1


def _biquad_lowpass(cut, rate):
    wc = np.tan(np.pi * cut / rate)
    wc2 = wc * wc
    norm = 1 / (1 + np.sqrt(2) * wc + wc2)
    return [wc2 * norm, 2 * wc2 * norm, wc2 * norm], [1.0, 2 * (wc2 - 1) * norm, (1 - np.sqrt(2) * wc + wc2) * norm]


def _biquad_bandpass(low, high, rate):
    wl, wh = np.tan(np.pi * low / rate), np.tan(np.pi * high / rate)
    w0 = np.sqrt(wl * wh)
    q = w0 / (wh - wl)
    alpha = np.sin(2 * np.arctan(w0)) / (2 * q)
    cos_w0 = (1 - w0 * w0) / (1 + w0 * w0)
    norm = 1 / (1 + alpha)
    return [alpha * norm, 0.0, -alpha * norm], [1.0, -2 * cos_w0 * norm, (1 - alpha) * norm]


def _run(ba, x):
    return signal.lfilter(ba[0], ba[1], x)


_M64 = np.uint64(0xFFFFFFFFFFFFFFFF)


def gaussian(length, seed):
    """SplitMix64 + Box-Muller — Studio 와 같은 수열."""
    with np.errstate(over="ignore"):
        pairs = (length + 1) // 2
        k = np.arange(1, 2 * pairs + 1, dtype=np.uint64)
        gold = np.uint64(0x9E3779B97F4A7C15)
        state = np.uint64(seed) + gold
        z = state + k * gold
        z = (z ^ (z >> np.uint64(30))) * np.uint64(0xBF58476D1CE4E5B9)
        z = (z ^ (z >> np.uint64(27))) * np.uint64(0x94D049BB133111EB)
        u = ((z ^ (z >> np.uint64(31))) >> np.uint64(11)).astype(np.float64) / float(1 << 53)
    u1, u2 = np.maximum(u[0::2], 1e-12), u[1::2]
    mag = np.sqrt(-2 * np.log(u1))
    out = np.empty(2 * pairs)
    out[0::2] = mag * np.cos(2 * np.pi * u2)
    out[1::2] = mag * np.sin(2 * np.pi * u2)
    return out[:length]


def _naturalize_channel(audio, rate, s: NaturalizeSettings, seed):
    amount = float(s.amount)
    n = len(audio)
    src = audio.astype(np.float64)
    res = src.copy()
    if s.vibrato_depth > 0.01:
        depth = 0.002 * amount * s.vibrato_depth
        t = np.arange(n) / rate
        phase = np.sin(2 * np.pi * s.vibrato_rate * t) * depth * 2 * np.pi
        mod = src * (1 + np.sin(phase) * 0.01 * amount * s.vibrato_depth)
        res = res * 0.7 + mod * 0.3
    if s.formant_strength > 0.01:
        f = s.formant_strength
        band = _run(_biquad_bandpass(200, 3000, rate), src)
        res = res + band * gaussian(n, seed) * 0.005 * amount * f * 0.15 * amount * f
    if s.metallic_reduction > 0.01 and rate > 12000:
        band = _run(_biquad_bandpass(6000, min(10000, rate * 0.45), rate), src)
        res = res - band * 0.3 * amount * s.metallic_reduction
    if s.quantization_mask > 0.01:
        raw = gaussian(n, (seed + 42) & 0xFFFFFFFFFFFFFFFF) * 0.002 * amount * s.quantization_mask
        res = res + _run(_biquad_bandpass(1000, 4000, rate), raw)
    if s.transition_smooth > 0.01:
        diff = np.zeros(n)
        diff[1:] = res[1:] - res[:-1]
        sm = _run(_biquad_lowpass(80, rate), diff)
        blend = 0.4 * amount * s.transition_smooth
        res = res - diff * blend + sm * blend
    return res.astype(np.float32)


def naturalize(x, rate, s: NaturalizeSettings = NaturalizeSettings()):
    if s.amount < 0.01:
        return x.copy()
    out = np.stack([_naturalize_channel(x[0], rate, s, s.seed), _naturalize_channel(x[1], rate, s, s.seed + 1)])
    return keep_below(out, 0.95)


# ───────────────────────── 마스터링 (mastering.rs, limiter.rs, lowess.rs) ─────────────────────────

THRESHOLD = (32768.0 - 61.0) / 32768.0


@dataclass
class MasteringConfig:
    max_piece_seconds: float = 15.0
    threshold: float = THRESHOLD
    min_value: float = 1e-6
    fft_size: int = 4096
    lin_log_oversampling: int = 4
    rms_correction_steps: int = 4
    lowess_frac: float = 0.0375
    lowess_delta: float = 0.001
    attack_ms: float = 1.0
    hold_ms: float = 1.0
    release_ms: float = 3000.0
    attack_coef: float = -2.0
    hold_coef: float = 7.0
    release_coef: float = 800.0


def _rms(v):
    v = np.asarray(v, np.float64)
    return float(np.sqrt(np.mean(v * v))) if v.size else 0.0


def _piece_levels(arr, piece, divisions):
    rmses = np.array([_rms(arr[d * piece:(d + 1) * piece]) for d in range(divisions)])
    avg = _rms(rmses)
    loud = [d for d in range(divisions) if rmses[d] >= avg]
    return rmses, loud, _rms(rmses[loud])


def _analyze_levels(x, rate, cfg):
    n = x.shape[1]
    mid = ((x[0] + x[1]) * 0.5).astype(np.float32)
    side = ((x[0] - x[1]) * 0.5).astype(np.float32)
    max_piece = int(cfg.max_piece_seconds * rate)
    divisions = n // max_piece + 1
    piece = n // divisions
    _, loud, match = _piece_levels(mid, piece, divisions)
    return dict(mid=mid, side=side, loud_mid=[mid[d * piece:(d + 1) * piece] for d in loud],
                loud_side=[side[d * piece:(d + 1) * piece] for d in loud], match_rms=match, divisions=divisions, piece=piece)


def _average_spectrum(pieces, fft_size):
    total, frames = np.zeros(fft_size // 2 + 1), 0
    for p in pieces:
        count = (len(p) - fft_size) // fft_size + 1 if len(p) >= fft_size else 0
        if count:
            fr = np.asarray(p[:count * fft_size], np.float64).reshape(count, fft_size)
            total += (np.abs(np.fft.rfft(fr, axis=1)) / fft_size).sum(axis=0)
            frames += count
    return total / frames if frames else total


def lowess(x, y, frac, delta):
    """statsmodels lowess(it=0) + delta 건너뛰기 — lowess.rs 그대로."""
    n = len(x)
    k = min(max(int(frac * n + 1e-10), 2), n)
    fit = np.zeros(n)
    left, right, i, last_fit = 0, k, 0, -1
    while True:
        xv = x[i]
        while right < n and xv > (x[left] + x[right]) / 2:
            left += 1
            right += 1
        radius = max(xv - x[left], x[right - 1] - xv)
        xs, ys = x[left:right], y[left:right]
        d = np.minimum(np.abs(xs - xv) / radius, 1.0) if radius > 0 else np.zeros(len(xs))
        w = (1 - d ** 3) ** 3
        if np.count_nonzero(w > 1e-12) < 2:
            fit[i] = y[i]
        else:
            w = w / w.sum()
            mx = float(np.sum(w * xs))
            spread = max(float(np.sum(w * (xs - mx) ** 2)), 1e-12)
            fit[i] = float(np.sum(w * (1 + (xv - mx) * (xs - mx) / spread) * ys))
        if last_fit < i - 1:
            fr = last_fit
            a = (x[fr + 1:i] - x[fr]) / (x[i] - x[fr])
            fit[fr + 1:i] = a * fit[i] + (1 - a) * fit[fr]
        last = i
        cut = x[last] + delta
        k_next = last
        for j in range(last + 1, n):
            k_next = j
            if x[j] > cut:
                break
            if x[j] == x[last]:
                fit[j] = fit[last]
                last = j
        last_fit = last
        if last_fit >= n - 1:
            break
        i = max(max(k_next - 1, 0), last + 1)
    return fit


def _correction_fir(target, reference, rate, cfg):
    fs = cfg.fft_size
    bins = fs // 2 + 1
    t_spec, r_spec = _average_spectrum(target, fs), _average_spectrum(reference, fs)
    matching = r_spec / np.maximum(t_spec, cfg.min_value)
    nyq = rate * 0.5
    linear = nyq * np.arange(bins) / (bins - 1)
    pts = (fs // 2) * cfg.lin_log_oversampling + 1
    start = np.log10(4 / fs)
    logarithmic = nyq * 10 ** (start + (0 - start) * np.arange(pts) / (pts - 1))
    on_log = CubicSpline(linear, matching, bc_type="not-a-knot", extrapolate=True)(logarithmic)
    unit = np.arange(pts) / (pts - 1)
    smoothed = lowess(unit, on_log, cfg.lowess_frac, cfg.lowess_delta)
    filtered = CubicSpline(logarithmic, smoothed, bc_type="not-a-knot", extrapolate=True)(linear)
    filtered[0] = 0.0
    filtered[1] = matching[1]
    t = np.fft.irfft(filtered.astype(np.complex128), n=fs)
    t = np.roll(t, fs // 2)
    return t * (0.5 - 0.5 * np.cos(2 * np.pi * np.arange(fs) / (fs - 1)))


def limit(x, rate, threshold, cfg: MasteringConfig = MasteringConfig()):
    """matchering 의 Hyrax 벽돌벽 리미터."""
    ms = lambda v: int(rate * v * 1e-3)
    pk = np.maximum(np.abs(x[0]), np.abs(x[1])).astype(np.float64)
    rect = np.maximum(pk, threshold) / threshold
    if np.all(np.abs(rect - 1) <= 1e-8 + 1e-5):
        return x
    hard = 1 - 1 / rect
    attack = max(ms(cfg.attack_ms), 1)
    odd = attack + 1 if attack % 2 == 0 else attack
    slided = ndimage.maximum_filter1d(hard, 2 * odd - 1, mode="nearest")
    c = np.exp(cfg.attack_coef / attack)
    gain_attack = signal.filtfilt([1 - c], [1, -c], slided)
    hold = max(ms(cfg.hold_ms), 1)
    held = np.maximum(_trailing_max(slided, hold), 0)
    b, a = signal.butter(1, cfg.hold_coef, fs=rate)
    hold_out = signal.lfilter(b, a, held)
    b, a = signal.butter(1, cfg.release_coef / cfg.release_ms, fs=rate)
    release_out = signal.lfilter(b, a, np.maximum(held, hold_out))
    g = np.maximum(np.maximum(hard, gain_attack), np.maximum(hold_out, release_out))
    return (x * (1 - g)).astype(np.float32)


def _trailing_max(x, size):
    """각 표본에서 끝나는 size 개의 최댓값(시작 앞은 0으로 채움)."""
    padded = np.concatenate([np.zeros(size - 1), x])
    return np.lib.stride_tricks.sliding_window_view(padded, size).max(axis=1)


def master(target, reference, rate, cfg: MasteringConfig = MasteringConfig()):
    """target 을 reference 의 음량·음색에 맞춤. reference 는 이미 같은 표본율이어야 함(read_audio(rate=) 로 읽기)."""
    if target.shape[1] < cfg.fft_size * 2 or reference.shape[1] < cfg.fft_size * 2:
        raise ValueError("두 곡 모두 최소 %.2f초가 필요해요" % (cfg.fft_size * 2 / rate))
    reference = reference.astype(np.float32).copy()
    pk = peak(reference)
    final_gain = 1.0
    if pk < cfg.threshold:
        coef = max(pk / cfg.threshold, cfg.min_value)
        reference *= np.float32(1 / coef)
        final_gain = coef
    T = _analyze_levels(target, rate, cfg)
    Rf = _analyze_levels(reference, rate, cfg)
    if T["match_rms"] <= 0:
        raise ValueError("곡이 무음이에요")
    gain = np.float32(Rf["match_rms"] / max(T["match_rms"], cfg.min_value))
    mid, side = T["mid"] * gain, T["side"] * gain
    loud_mid, loud_side = [p * gain for p in T["loud_mid"]], [p * gain for p in T["loud_side"]]
    mid_fir = _correction_fir(loud_mid, Rf["loud_mid"], rate, cfg)
    side_fir = _correction_fir(loud_side, Rf["loud_side"], rate, cfg)
    mid = signal.fftconvolve(mid.astype(np.float64), mid_fir, mode="same").astype(np.float32)
    side = signal.fftconvolve(side.astype(np.float64), side_fir, mode="same").astype(np.float32)
    left, right = mid + side, mid - side
    for _ in range(cfg.rms_correction_steps):
        _, _, cm = _piece_levels(np.clip(mid, -1, 1), T["piece"], T["divisions"])
        corr = np.float32(Rf["match_rms"] / max(cm, cfg.min_value))
        mid, left, right = mid * corr, left * corr, right * corr
    out = limit(np.stack([left, right]), rate, cfg.threshold, cfg)
    return (out * np.float32(final_gain)).astype(np.float32)


def normalize_peak(x, peak_clip=10):
    """표본 백만 개 중 peak_clip 개만 넘는 수준을 최대치로 → 그 몇 개는 잘림."""
    pc = min(int(peak_clip), 999)
    mags = np.abs(x).ravel()
    if not mags.size:
        return x
    idx = int((mags.size - 1) * (1 - pc / 1_000_000))
    ref = float(np.partition(mags, idx)[idx])
    if ref < 1e-6:
        return x
    return np.clip(x * np.float32(1 / ref), -1, 1).astype(np.float32)


# ───────────────────────── 품질 검사 (quality.rs) ─────────────────────────

def _sigmoid(x, c, k):
    return 1 / (1 + np.exp(k * (x - c)))


def quality(x, rate):
    """기술 검사 3가지: 금속성 고음(롤오프), 끊긴 낱말(스펙트럼 급변), 쉭 소리(영교차율). 취향 점수 아님.
    점수는 0~1, 높을수록 좋음. score = 금속성 0.4 + 끊김 0.4 + 잡음 0.2."""
    mono = (x[0].astype(np.float64) + x[1].astype(np.float64)) * 0.5
    N, HOP = 2048, 512
    count = (len(mono) - N) // HOP + 1 if len(mono) >= N else 0
    win = 0.5 * (1 - np.cos(2 * np.pi * np.arange(N) / (N - 1)))
    view = np.lib.stride_tricks.sliding_window_view(mono, N)[::HOP][:count] if count else None
    roll_bins, flux, prev = [], [], None
    for s in range(0, count, 2000):          # 긴 곡도 메모리 적게: 2000 틀씩
        mags = np.abs(np.fft.rfft(view[s:s + 2000] * win, axis=1))
        e = mags ** 2
        cum = np.cumsum(e, axis=1)
        hit = cum >= e.sum(axis=1, keepdims=True) * 0.85
        roll_bins.append(np.where(hit.any(axis=1), hit.argmax(axis=1), mags.shape[1] - 1))
        both = mags if prev is None else np.vstack([prev, mags])
        flux.append(np.sqrt(((both[1:] - both[:-1]) ** 2).sum(axis=1)))
        prev = mags[-1:]
    if count:
        rolloff = float(np.mean(np.concatenate(roll_bins) * rate / N))
        metallic = float(_sigmoid(rolloff, 3500, 0.0015))
    else:
        metallic, rolloff = 0.5, 0.0
    severe = moderate = 0
    if count >= 2:
        flux = np.concatenate(flux)
        m, sd = flux.mean(), flux.std()
        if sd < 1e-6:
            cuts = 0.0
        else:
            z = (flux - m) / sd
            severe = int(np.sum(z > 4))
            moderate = int(np.sum((z > 3) & (z <= 4)))
            cuts = float(_sigmoid(severe / len(flux) * 100, 0.04, 100) * 0.6 + _sigmoid(moderate / len(flux) * 100, 0.5, 6) * 0.4)
    else:
        cuts = 0.5
    if len(mono) >= 2:
        sgn = mono >= 0
        zcr = float(np.count_nonzero(sgn[1:] != sgn[:-1]) / (len(mono) - 1) * rate / 48000)
        noise = float(np.exp(-(zcr - 0.065) ** 2 / (2 * 0.02 ** 2)))
    else:
        noise, zcr = 0.5, 0.0
    return dict(score=metallic * 0.4 + cuts * 0.4 + noise * 0.2, metallic=metallic, word_cuts=cuts, noise=noise,
                rolloff_hz=rolloff, severe_cuts=severe, moderate_cuts=moderate, zcr=zcr)


def defects(x, rate):
    """우리 추가 검사 — 실제로 생기는 불량을 직접 잰다(Studio 점수는 우리 곡에서 두 항목이 늘 같은 값이라 보충).
    - 중간 무음: 처음·끝 3초를 뺀 곳에서 50ms 음량이 곡의 큰 부분보다 45dB 넘게 낮은 상태가 1.5초 이상
    - 클리핑: |표본| ≥ 0.999 비율
    - 끝 잘림: 마지막 0.5초가 곡의 큰 부분보다 15dB 이내로 큼(페이드·잔향 없이 뚝 끊김 = 최대 길이에서 잘림 의심)
    """
    mono = (x[0].astype(np.float64) + x[1].astype(np.float64)) * 0.5
    hop = int(rate * 0.05)
    n = len(mono) // hop
    if n < 20:
        return dict(duration=len(mono) / rate, flags=["너무 짧음"], dropouts=[], clip_ratio=0.0, end_db=0.0, rms_dbfs=-120.0)
    fr = mono[:n * hop].reshape(n, hop)
    db = 10 * np.log10(np.mean(fr * fr, axis=1) + 1e-12)
    loud = float(np.percentile(db, 95))
    quiet = db < loud - 45
    drops, run = [], 0
    edge = int(3 / 0.05)
    for i in range(edge, n - edge):
        run = run + 1 if quiet[i] else 0
        if run * 0.05 >= 1.5 and (not drops or drops[-1][1] < (i - run + 1) * 0.05):
            drops.append([(i - run + 1) * 0.05, (i + 1) * 0.05])
        elif run and drops and abs(drops[-1][1] - i * 0.05) < 1e-9:
            drops[-1][1] = (i + 1) * 0.05
    clip_ratio = float(np.mean(np.abs(x) >= 0.999))
    tail = mono[-int(rate * 0.5):]
    end_db = float(10 * np.log10(np.mean(tail * tail) + 1e-12) - loud)
    flags = []
    if drops:
        flags.append("중간 무음 " + ", ".join(f"{a:.0f}~{b:.0f}초" for a, b in drops))
    if clip_ratio > 1e-4:
        flags.append(f"클리핑 {clip_ratio * 100:.2f}%")
    if end_db > -15:
        flags.append(f"끝이 뚝 끊김(마지막 0.5초 {end_db:.0f}dB)")
    return dict(duration=len(mono) / rate, flags=flags, dropouts=drops, clip_ratio=clip_ratio, end_db=end_db,
                rms_dbfs=float(10 * np.log10(np.mean(mono * mono) + 1e-12)))


# ───────────────────────── 한 번에 ─────────────────────────

@dataclass
class Chain:
    """Studio 처리 요청(ProcessRequest)과 같은 모양. 빠진 단계는 건너뜀."""
    denoise: DenoiseSettings | None = None
    lifter: LifterSettings | None = None
    naturalize: NaturalizeSettings | None = None
    master: str | None = None          # 참고곡 파일 경로
    normalize: int | None = None       # peak_clip(백만 분의 몇 개까지 잘림 허용)

    @classmethod
    def from_dict(cls, d):
        pick = lambda C, v: None if v is None or v is False else C(**{k: v[k] for k in v if k in C.__dataclass_fields__}) if isinstance(v, dict) else C()
        norm = d.get("normalize")
        if isinstance(norm, dict):
            norm = norm.get("peak_clip", 10)
        elif norm is True:
            norm = 10
        m = d.get("master")
        if isinstance(m, dict):
            m = m.get("file") or m.get("path")
        return cls(denoise=pick(DenoiseSettings, d.get("denoise")), lifter=pick(LifterSettings, d.get("lifter")),
                   naturalize=pick(NaturalizeSettings, d.get("naturalize")), master=m or None,
                   normalize=None if norm in (None, False) else int(norm))

    def to_dict(self):
        out = {}
        for k in ("denoise", "lifter", "naturalize"):
            v = getattr(self, k)
            if v is not None:
                out[k] = asdict(v)
        if self.master:
            out["master"] = {"file": self.master}
        if self.normalize is not None:
            out["normalize"] = {"peak_clip": self.normalize}
        return out

    def stages(self):
        return [k for k in ("denoise", "lifter", "naturalize", "master", "normalize") if getattr(self, k) not in (None, "")]


def run_chain(x, rate, chain: Chain, reference=None, on_stage=None):
    """reference: (2, n) 이미 같은 표본율. 없으면 chain.master 경로에서 읽음."""
    if chain.denoise:
        on_stage and on_stage("denoise")
        x = denoise(x, rate, chain.denoise)
    if chain.lifter:
        on_stage and on_stage("lifter")
        x = lift(x, rate, chain.lifter)
    if chain.naturalize:
        on_stage and on_stage("naturalize")
        x = naturalize(x, rate, chain.naturalize)
    if chain.master:
        on_stage and on_stage("master")
        if reference is None:
            reference, _ = read_audio(chain.master, rate)
        x = master(x, reference, rate)
    if chain.normalize is not None:
        on_stage and on_stage("normalize")
        x = normalize_peak(x, chain.normalize)
    return x
