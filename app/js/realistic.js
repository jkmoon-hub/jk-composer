// 현실감 음원 — 단순한 파형+필터 대신, 실제 악기가 소리 나는 원리를 계산해서 음을 만든다.
//  · 피아노      : 줄의 배음(약간 어긋난 "비조화" 배음) + 두 줄이 만드는 울렁임 + 두 단계로 줄어드는 소리 + 해머 위치·세기에 따른 음색 + 해머 소리
//  · 기타·베이스·피치카토 : Karplus-Strong 줄 모델 (줄이 왕복하며 고음부터 사라지는 원리) + 악기 몸통 공명
//  · 비브라폰·오르골·전자피아노 : 금속 막대/소리굽쇠의 울림(모달 합성), 전자피아노는 픽업의 찌그러짐(바크)까지
// 만들어진 음은 (악기, 음높이, 세기 층) 별로 한 번만 계산해서 보관하고, 재생할 때는 샘플처럼 쓴다.
// 같은 입력이면 항상 같은 소리가 나도록 난수는 고정 시드로 쓴다(실시간 재생과 WAV 내보내기가 같은 소리).

import { PATCHES_BY_ID } from './patches.js';

export const REAL = { on: true };
export const setRealistic = (b) => { REAL.on = !!b; };

const TAU = Math.PI * 2;
const hzOf = (p) => 440 * Math.pow(2, (p - 69) / 12);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }

// ───────── 필터 (RBJ 쌍2차)
function coef(type, f, q, gainDb, sr) {
  const A = Math.pow(10, (gainDb || 0) / 40), w = TAU * Math.min(f, sr * 0.49) / sr, cs = Math.cos(w), al = Math.sin(w) / (2 * q);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lowpass') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
  else if (type === 'highpass') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
  else if (type === 'bandpass') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
  else { b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cs; a2 = 1 - al / A; } // peaking
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}
function runFilter(x, c, from = 0) {
  const [b0, b1, b2, a1, a2] = c; let z1 = 0, z2 = 0;
  for (let i = from; i < x.length; i++) { const v = x[i]; const y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y; x[i] = y; }
}
const applyModes = (x, modes, sr) => { for (const [f, q, g] of modes) runFilter(x, coef('peaking', f, q, g, sr)); };

// 감쇠하는 사인파 하나를 buf에 더한다 (복소수 회전으로 sin 계산 없이 빠르게). rho: 초당 감쇠율(=6.9/T60)
function addPartial(out, f, a, rho, sr, phase = 0, start = 0) {
  const tEnd = Math.min(out.length, start + Math.floor((sr * 11.5) / rho));
  const w = TAU * f / sr, r = Math.exp(-rho / sr), c = r * Math.cos(w), s = r * Math.sin(w);
  let re = a * Math.cos(phase), im = a * Math.sin(phase);
  for (let i = start; i < tEnd; i++) { out[i] += im; const nre = re * c - im * s; im = re * s + im * c; re = nre; }
}
function rmsOf(x, secs, sr) { const n = Math.min(x.length, Math.floor(secs * sr)); let s = 0; for (let i = 0; i < n; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, n)); }
function finish(x, sr, target = 0.6) {
  const r = rmsOf(x, 1.0, sr) || 1e-6, k = target / r;
  const fi = Math.floor(0.0006 * sr), fo = Math.min(x.length, Math.floor(0.06 * sr));
  for (let i = 0; i < x.length; i++) x[i] *= k;
  for (let i = 0; i < fi; i++) x[i] *= i / fi;
  for (let i = 0; i < fo; i++) x[x.length - 1 - i] *= i / fo;
  return x;
}
// 짧은 대역 노이즈 덩어리 (해머·피크·말렛이 닿는 순간의 소리)
function addBurst(out, R, sr, { f, q = 1, dur, amp, at = 0, type = 'bandpass' }) {
  const n = Math.min(out.length - at, Math.floor(dur * 5 * sr)); if (n <= 0) return;
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) b[i] = (R() * 2 - 1) * Math.exp(-i / (dur * sr));
  runFilter(b, coef(type, f, q, 0, sr));
  for (let i = 0; i < n; i++) out[at + i] += b[i] * amp;
}

// ───────── 피아노
function bakePiano(cfg, pitch, v, sr, R) {
  const f0 = hzOf(pitch);
  const T60 = 17 * Math.pow(2, -(pitch - 36) / 24);
  const lenS = clamp(T60 * 0.62, 1.8, 6.5);
  const out = new Float32Array(Math.floor(lenS * sr));
  const B = 1.2e-4 * (pitch < 60 ? 1 + (60 - pitch) / 36 : Math.pow(2, (pitch - 60) / 14));   // 줄의 뻣뻣함 → 배음이 조금씩 높아짐
  const stretch = 1 + Math.pow((pitch - 60) / 48, 3) * 0.003;                                    // 피아노 특유의 늘려 맞춘 조율
  const x0 = pitch < 45 ? 0.115 : pitch < 80 ? 0.125 : 0.135;                                    // 해머가 줄을 치는 위치(줄 길이의 비율)
  const fc = 650 + 6200 * Math.pow(v, 1.4);                                                      // 세게 칠수록 해머가 단단해져 고음이 크게 늘어남
  const slope = 0.7 + 1.0 * (1 - v);                                                             // 약하게 치면 배음이 가파르게 줄어드는 어두운 소리
  const nyq = Math.min(sr * 0.45, 17000);
  const tp = clamp(T60 * 0.25, 0.6, 3.5);
  for (let n = 1; n < 120; n++) {
    const fn = n * f0 * stretch * Math.sqrt(1 + B * n * n);
    if (fn > nyq) break;
    const A = Math.pow(n, -slope) * Math.abs(Math.sin(Math.PI * n * x0)) / Math.sqrt(1 + Math.pow(fn / fc, 4));
    if (A < 2e-4) continue;
    const cents = 0.35 + R() * 0.9;
    const wA = n <= 3 ? 0.55 : 0.45;
    // 줄 두 개: 바로 사라지는 줄(빠른 감쇠)과 오래 남는 줄(여운). 약간 어긋난 음정이 피아노 특유의 울렁임을 만든다.
    addPartial(out, fn * Math.pow(2, -cents / 1200), A * (1 - wA), 6.908 / (tp / (1 + Math.pow(fn / 1400, 1.5))), sr, 0);
    addPartial(out, fn * Math.pow(2, cents / 1200), A * wA, 6.908 / (T60 / (1 + Math.pow(fn / 4500, 1.5))), sr, 0);
  }
  const r1 = rmsOf(out, 0.5, sr);
  addBurst(out, R, sr, { f: 260, q: 0.8, dur: 0.012, amp: r1 * (0.3 + 0.9 * v) * (pitch < 64 ? 1.2 : 0.7), type: 'lowpass' });   // 해머가 닿는 둔탁한 소리
  addBurst(out, R, sr, { f: 3200, q: 0.7, dur: 0.0025, amp: r1 * 0.35 * v * v });                                                   // 딱 하는 고음 성분
  runFilter(out, coef('peaking', 110, 1.0, 2.5, sr));      // 울림통 저음 공명
  runFilter(out, coef('lowpass', 9500 + 5000 * v, 0.6, 0, sr));
  return finish(out, sr, 0.6);
}

// ───────── 뜯는 악기 (Karplus-Strong)
function bakePluck(cfg, pitch, v, sr, R) {
  const f0 = hzOf(pitch);
  const T60 = cfg.t60 * Math.pow(2, -(pitch - cfg.t60p) / cfg.t60d);
  const out = new Float32Array(Math.floor(clamp(T60 + 0.4, 0.5, cfg.maxLen || 5) * sr));
  const tilt = clamp(cfg.tilt + 0.12 * clamp((pitch - 55) / 30, -0.5, 1) + 0.1 * (v - 0.5), 0.02, 0.47);
  const a0 = 0.5 + tilt, a1 = 0.5 - tilt;
  const g = Math.pow(10, -3 / (f0 * T60));
  const tau = sr / f0 - a1;                      // 한 바퀴 지연(샘플): 지연선 + 소수점 보정용 올패스
  const L = Math.max(2, Math.floor(tau - 0.5)), d = tau - L, eta = (1 - d) / (1 + d);
  const rb = new Float32Array(L);
  // 뜯는 순간의 에너지: 대역을 제한한 노이즈 한 주기 + 뜯는 위치에 따른 빗살 모양(위치마다 사라지는 배음이 다름)
  const N = Math.max(4, Math.round(sr / f0));
  const e = new Float32Array(N);
  const c = clamp((0.1 + 0.75 * Math.pow(v, 0.8)) * cfg.exb, 0.04, 1);
  let y = 0, mean = 0;
  for (let i = 0; i < N; i++) { y += c * ((R() * 2 - 1) - y); e[i] = y; mean += y; }
  mean /= N; for (let i = 0; i < N; i++) e[i] -= mean;
  const bd = Math.max(1, Math.round(cfg.pos * N));
  const ex = new Float32Array(N);
  for (let i = 0; i < N; i++) ex[i] = e[i] - (i >= bd ? e[i - bd] : 0);
  let ri = 0, xp = 0, apx = 0, apy = 0;
  for (let n = 0; n < out.length; n++) {
    const x = rb[ri];
    const lp = a0 * x + a1 * xp; xp = x;
    const ap = eta * lp + apx - eta * apy; apx = lp; apy = ap;
    const sn = g * ap + (n < N ? ex[n] : 0);
    rb[ri] = sn; if (++ri >= L) ri = 0;
    out[n] = sn;
  }
  if (cfg.click) addBurst(out, R, sr, { f: cfg.clickF, q: 1.2, dur: 0.003, amp: rmsOf(out, 0.3, sr) * cfg.click * (0.4 + v) });
  if (cfg.thump) addBurst(out, R, sr, { f: cfg.thumpF, q: 0.9, dur: 0.02, amp: rmsOf(out, 0.3, sr) * cfg.thump * (0.3 + v), type: 'lowpass' });
  if (cfg.modes) applyModes(out, cfg.modes, sr);
  if (cfg.lp) { runFilter(out, coef('lowpass', cfg.lp, 0.7, 0, sr)); if (cfg.lp2) runFilter(out, coef('lowpass', cfg.lp, 0.7, 0, sr)); }
  if (cfg.hp) runFilter(out, coef('highpass', cfg.hp, 0.7, 0, sr));
  return finish(out, sr, 0.6);
}

// ───────── 두드리는 금속 막대·소리굽쇠 (모달 합성)
function bakeModal(cfg, pitch, v, sr, R) {
  const f0 = hzOf(pitch);
  const T60 = clamp(cfg.t60 * Math.pow(2, -(pitch - cfg.t60p) / cfg.t60d), cfg.tMin, cfg.tMax);
  const out = new Float32Array(Math.floor(clamp(T60 * 0.8 + 0.3, 0.6, 6) * sr));
  const parts = cfg.parts(v);
  for (const [ratio, amp, tScale, phase] of parts) {
    const f = f0 * ratio;
    if (f > Math.min(sr * 0.45, 17000)) continue;
    addPartial(out, f, amp, 6.908 / Math.max(0.03, T60 * tScale), sr, phase || 0);
  }
  if (cfg.click) addBurst(out, R, sr, { f: cfg.clickF, q: 1.2, dur: 0.003, amp: rmsOf(out, 0.3, sr) * cfg.click * (0.3 + v) });
  if (cfg.tremolo) { const ph = R() * TAU; for (let i = 0; i < out.length; i++) out[i] *= 1 - cfg.tremolo + cfg.tremolo * (0.5 + 0.5 * Math.cos(TAU * cfg.tremRate * i / sr + ph)); }
  if (cfg.post) cfg.post(out, v, sr, R);
  if (cfg.lp) runFilter(out, coef('lowpass', cfg.lp, 0.7, 0, sr));
  return finish(out, sr, 0.6);
}
// 전자피아노 픽업의 비대칭 찌그러짐 (세게 칠수록 거칠어지는 "바크")
function rhodesPost(out, v) {
  let pk = 0; for (let i = 0; i < out.length; i++) pk = Math.max(pk, Math.abs(out[i]));
  const k = 1 / (pk || 1), drive = 0.6 + 2.6 * Math.pow(v, 1.4), bias = 0.22, t0 = Math.tanh(bias);
  for (let i = 0; i < out.length; i++) out[i] = (Math.tanh(drive * out[i] * k + bias) - t0) / drive;
}

// ───────── 악기별 설정
export const MODELS = {
  piano: { kind: 'piano', layers: [38, 78, 112], step: 3, level: 0.525, rel: 0.28 },
  epiano: { kind: 'modal', layers: [50, 90, 118], step: 1, level: 0.519, rel: 0.3,
    t60: 4.5, t60p: 60, t60d: 18, tMin: 0.7, tMax: 7, click: 0.5, clickF: 2600, lp: 6500, post: rhodesPost,
    parts: (v) => [[1, 1, 1], [2, 0.3 * (0.4 + v), 0.55], [3, 0.1, 0.35], [4, 0.05, 0.25], [7.1, 0.18 * v * v, 0.04]] },
  vibes: { kind: 'modal', layers: [55, 105], step: 1, level: 0.596, rel: 0.35,
    t60: 5.5, t60p: 60, t60d: 20, tMin: 0.8, tMax: 9, click: 0.4, clickF: 3200, tremolo: 0.2, tremRate: 5.2,
    parts: (v) => [[1, 1, 1], [3.98, 0.16 + 0.25 * v, 0.22], [9.9, 0.04 + 0.12 * v, 0.07]] },
  musicbox: { kind: 'modal', layers: [90], step: 1, level: 0.684, rel: 0.5,
    t60: 3.2, t60p: 84, t60d: 24, tMin: 0.9, tMax: 4, click: 0.6, clickF: 5000,
    parts: (v) => [[1, 1, 1], [6.27, 0.5, 0.35], [17.55, 0.22, 0.15], [34.4, 0.09, 0.07]] },
  'guitar-ac': { kind: 'pluck', layers: [50, 105], step: 1, level: 0.343, rel: 0.16,
    t60: 4.2, t60p: 45, t60d: 36, tilt: 0.3, exb: 0.9, pos: 0.14, click: 0.35, clickF: 2800, maxLen: 4.5,
    modes: [[100, 5, 7], [205, 5, 4], [390, 6, 2.5], [1150, 3, -2]], lp: 6000, hp: 60 },
  'guitar-clean': { kind: 'pluck', layers: [50, 105], step: 1, level: 0.447, rel: 0.18,
    t60: 4.5, t60p: 45, t60d: 36, tilt: 0.36, exb: 0.8, pos: 0.18, click: 0.15, clickF: 3000, maxLen: 4.5,
    modes: [[3500, 1.2, 4], [180, 1.5, 2]], lp: 5200, hp: 70 },
  'bass-finger': { kind: 'pluck', layers: [55, 108], step: 1, level: 0.507, rel: 0.12,
    t60: 3.4, t60p: 40, t60d: 30, tilt: 0.14, exb: 0.55, pos: 0.28, click: 0.1, clickF: 700, thump: 0.5, thumpF: 160, maxLen: 4.5,
    modes: [[700, 1.2, 3]], lp: 1900, hp: 28 },
  'bass-upright': { kind: 'pluck', layers: [55, 108], step: 1, level: 0.394, rel: 0.14,
    t60: 1.7, t60p: 40, t60d: 30, tilt: 0.2, exb: 0.5, pos: 0.3, click: 0.4, clickF: 850, thump: 0.4, thumpF: 140, maxLen: 3,
    modes: [[95, 4, 8], [185, 4, 4], [290, 5, 3], [600, 3, 2]], lp: 1500, hp: 30 },
  pizz: { kind: 'pluck', layers: [60, 110], step: 1, level: 0.26, rel: 0.08,
    t60: 0.55, t60p: 69, t60d: 24, tilt: 0.28, exb: 0.8, pos: 0.15, click: 0.3, clickF: 3200, maxLen: 1.4,
    modes: [[290, 6, 5], [460, 5, 4], [700, 4, 3], [1100, 3, 2]], lp: 6500, hp: 150 },
};
export const hasModel = (id) => !!MODELS[id];

// ───────── 계속 울리는 악기 (활·숨으로 소리를 늘리는 악기)
// 음마다 배음 구성(파형)을 새로 계산한다: 줄·관의 소리 + 악기 몸통의 "고정된 공명 위치".
// 몸통 공명은 음높이와 상관없이 같은 주파수에 있어서, 음이 바뀔 때마다 어떤 배음이 커지는지가 달라지고 이것이 악기다운 음색이 된다.
const lor = (f, res) => { let g = 1; for (const [fc, gain, bw] of res) g += (gain - 1) / (1 + ((f - fc) / bw) ** 2); return g; };
export const SUSTAIN = {
  violin: { level: 0.912, voices: [{ d: -3, g: 1 }, { d: 3.5, g: 0.9 }],
    src: (k, f) => 1 / k / (1 + (f / 4200) ** 2), res: [[290, 2.4, 45], [450, 2.1, 55], [700, 1.5, 90], [1150, 1.6, 110], [2900, 2.0, 600]],
    vib: { rate: 5.6, depth: 14, delay: 0.18 }, scoop: 14, noise: { g: 0.04, f: 3600, q: 0.8, onset: 0.5 },
    filt: { f: 2600, q: 0.5, env: 2600, ea: 0.025, ed: 0.2, kt: 0.5 } },
  strings: { level: 1.047, voices: [{ d: -12, g: 1 }, { d: -4, g: 1 }, { d: 5, g: 1 }, { d: 12, g: 1 }], jit: 3,
    src: (k, f) => 1 / k / (1 + (f / 3200) ** 2), res: [[300, 1.8, 60], [500, 1.7, 80], [1100, 1.4, 150], [2800, 1.5, 700]],
    vib: { rate: 5.2, depth: 7, delay: 0.3 }, scoop: 8, noise: { g: 0.025, f: 3000, q: 0.7, onset: 0.2 },
    filt: { f: 2600, q: 0.4, env: 0, kt: 0.4 } },
  cello: { level: 1.035, voices: [{ d: -4, g: 1 }, { d: 4, g: 0.85 }],
    src: (k, f) => 1 / k / (1 + (f / 2000) ** 2), res: [[110, 2.3, 25], [200, 2.2, 35], [330, 1.8, 60], [520, 1.6, 100], [1000, 1.5, 200], [2200, 1.4, 500]],
    vib: { rate: 5.0, depth: 10, delay: 0.2 }, scoop: 10, noise: { g: 0.05, f: 1600, q: 0.7, onset: 0.6 },
    filt: { f: 1800, q: 0.5, env: 1500, ea: 0.03, ed: 0.25, kt: 0.5 } },
  flute: { level: 1, voices: [{ d: 0, g: 1 }],
    src: (k, f, f0) => (k === 1 ? 1 : 0.32 * Math.pow(k, -2.2) * (f0 < 500 ? 1.5 : 0.8)), res: [],
    vib: { rate: 5.0, depth: 9, delay: 0.25 }, scoop: 20, noise: { g: 0.11, f: 4300, q: 0.7, onset: 1.0 },
    filt: { f: 6000, q: 0.3, env: 0, kt: 0.2 } },
  clarinet: { level: 0.851, voices: [{ d: 0, g: 1 }],
    src: (k, f) => (k % 2 ? Math.pow(k, -1.1) : 0.04 * Math.pow(k, -1.1)), res: [[1500, 1.5, 500]],
    vib: { rate: 5.0, depth: 4, delay: 0.4 }, scoop: 6, noise: { g: 0.03, f: 3200, q: 0.7, onset: 0.5 },
    filt: { f: 3200, q: 0.5, env: 0, kt: 0.3 } },
  trumpet: { level: 1.585, voices: [{ d: -3, g: 1 }, { d: 3, g: 1 }],
    src: (k, f) => Math.pow(k, -0.7) / (1 + (f / 3800) ** 2), res: [[1200, 1.7, 500], [2600, 1.5, 700]],
    vib: { rate: 5.5, depth: 7, delay: 0.35 }, scoop: 28, noise: { g: 0.035, f: 3500, q: 0.8, onset: 0.8 },
    filt: { f: 1500, q: 0.8, env: 3600, ea: 0.045, ed: 0.25, kt: 0.5 } },
  horn: { level: 0.556, voices: [{ d: 0, g: 1 }],
    src: (k, f) => 1 / k / (1 + (f / 1500) ** 2), res: [[420, 1.8, 150], [900, 1.4, 300]],
    vib: { rate: 5.0, depth: 4, delay: 0.4 }, scoop: 20, noise: { g: 0.02, f: 2200, q: 0.7, onset: 0.5 },
    filt: { f: 1100, q: 0.5, env: 1300, ea: 0.1, ed: 0.4, kt: 0.5 } },
  brass: { level: 1.109, voices: [{ d: -6, g: 1 }, { d: 0, g: 1 }, { d: 7, g: 1 }],
    src: (k, f) => Math.pow(k, -0.85) / (1 + (f / 3500) ** 2), res: [[900, 1.6, 400], [2200, 1.5, 700]],
    vib: null, scoop: 16, noise: { g: 0.03, f: 3000, q: 0.8, onset: 0.8 },
    filt: { f: 900, q: 0.7, env: 3400, ea: 0.07, ed: 0.35, kt: 0.5 } },
  choir: { level: 1, voices: [{ d: -11, g: 1 }, { d: -4, g: 1 }, { d: 5, g: 1 }, { d: 12, g: 1 }], jit: 4,
    src: (k, f) => Math.pow(k, -1.4), res: [[300, 3.2, 70], [870, 2.0, 110], [2240, 1.3, 250]],
    vib: { rate: 4.8, depth: 8, delay: 0.35 }, scoop: 6, noise: { g: 0.03, f: 2500, q: 0.6, onset: 0.2 },
    filt: { f: 2600, q: 0.5, env: 0, kt: 0.4 } },
};
// 오르간: 톤휠 드로바 배음(8'·4'·2⅔'·2'…)에 16' 사인파를 더하고, 건반을 누를 때의 "톡" 하는 키 클릭
SUSTAIN.organ = { level: 1, voices: [{ d: 0, g: 1 }, { d: 0, g: 0.55, o: -1, sine: true }],
  src: (k) => [0, 1, 0.75, 0.5, 0.55, 0.28, 0.3, 0.14, 0.2][k] || 0, res: [],
  vib: { rate: 6.4, depth: 5, delay: 0.05 }, scoop: 0, noise: { g: 0, f: 2800, q: 0.9, onset: 0.7 },
  filt: { f: 5200, q: 0.2, env: 0, kt: 0.2 } };
export const hasSustain = (id) => !!SUSTAIN[id];
/** 음 하나의 배음 진폭 목록(허수부). f0 이하 모든 배음에 악기 몸통 공명을 곱해서 만든다. */
export function sustainHarmonics(id, pitch, sr) {
  const rs = SUSTAIN[id], f0 = hzOf(pitch), K = clamp(Math.floor(Math.min(17000, sr * 0.45) / f0), 4, 96);
  const imag = new Float32Array(K + 1);
  for (let k = 1; k <= K; k++) imag[k] = rs.src(k, k * f0, f0) * lor(k * f0, rs.res);
  return imag;
}
export { rng, hashStr };

// ───────── 보관소: (악기, 음높이, 세기 층) → 계산된 음
const store = new Map();
function pick(cfg, pitch, vel) {
  const root = cfg.step > 1 ? Math.round(pitch / cfg.step) * cfg.step : Math.round(pitch);
  let li = 0, best = 1e9;
  cfg.layers.forEach((L, i) => { const d = Math.abs(L - vel); if (d < best) { best = d; li = i; } });
  return { root, li, rate: Math.pow(2, (pitch - root) / 12) };
}
export function bake(id, pitch, vel, sr) {
  const cfg = MODELS[id];
  const { root, li, rate } = pick(cfg, pitch, vel);
  const key = id + '|' + root + '|' + li + '|' + sr;
  let data = store.get(key);
  if (!data) {
    const v = cfg.layers[li] / 127, R = rng(hashStr(key));
    data = cfg.kind === 'piano' ? bakePiano(cfg, root, v, sr, R) : cfg.kind === 'pluck' ? bakePluck(cfg, root, v, sr, R) : bakeModal(cfg, root, v, sr, R);
    store.set(key, data);
  }
  return { data, rate, key, level: cfg.level, rel: cfg.rel };
}
export const isBaked = (id, pitch, vel, sr) => { const cfg = MODELS[id]; const { root, li } = pick(cfg, pitch, vel); return store.has(id + '|' + root + '|' + li + '|' + sr); };

// ───────── 어쿠스틱 드럼 (막(멤브레인)의 여러 진동 모드 + 스네어 줄 + 금속판의 비조화 배음)
// 같은 북을 칠 때마다 조금씩 다르게 들리도록 변형을 3개씩 만들어 번갈아 쓴다. 전자 드럼 킷(808·하우스 등)은 건드리지 않는다.
export const REAL_KITS = new Set(['kit-acoustic', 'kit-rock', 'kit-jazz', 'kit-lofi']);
export const DRUM_LAYERS = [45, 85, 118], DRUM_VARIANTS = 3;
const DRUM_PEAK = { 35: 0.95, 36: 0.95, 37: 0.5, 38: 0.9, 40: 0.9, 41: 0.8, 43: 0.8, 45: 0.8, 47: 0.8, 48: 0.8, 50: 0.8, 42: 0.32, 44: 0.28, 46: 0.3, 49: 0.38, 57: 0.38, 51: 0.22, 59: 0.22, 53: 0.25 };
const TOM_HZ = { 41: 82, 43: 98, 45: 118, 47: 140, 48: 165, 50: 195 };
export const realDrumCovers = (pitch) => pitch in DRUM_PEAK;

function noiseEnv(out, R, sr, { at = 0, dur, attack = 0.0008, d1, d2 = 0, w2 = 0, amp = 1, filters = [] }) {
  const n = Math.min(out.length - at, Math.floor(dur * sr)); if (n <= 0) return;
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / sr; b[i] = (R() * 2 - 1) * (1 - Math.exp(-t / attack)) * ((1 - w2) * Math.exp(-t / d1) + (w2 ? w2 * Math.exp(-t / d2) : 0)); }
  for (const [type, f, q, g] of filters) runFilter(b, coef(type, f, q, g || 0, sr));
  for (let i = 0; i < n; i++) out[at + i] += b[i] * amp;
}
function sweepTone(out, sr, { f0, f1, tau, decay, amp }) {
  let ph = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / sr, e = Math.exp(-t / decay); if (e < 1e-4) break;
    ph += TAU * (f1 + (f0 - f1) * Math.exp(-t / tau)) / sr;
    out[i] += amp * Math.sin(ph) * e * (1 - Math.exp(-t / 0.0006));
  }
}
function bakeDrum(k, pitch, v, sr, R) {
  const len = (secs) => new Float32Array(Math.floor(clamp(secs, 0.15, 5) * sr));
  const vr = 0.97 + R() * 0.06;   // 변형마다 미세하게 다른 음정
  let out;
  if (pitch === 35 || pitch === 36) {                       // 킥: 막의 첫 두 모드 + 비터가 닿는 소리
    out = len(k.kd * 2.4 + 0.15);
    sweepTone(out, sr, { f0: k.kf0 * vr * (0.85 + 0.3 * v), f1: k.kf1 * vr, tau: 0.035, decay: k.kd / 3.2, amp: 1 });
    sweepTone(out, sr, { f0: k.kf0 * 1.6 * vr, f1: k.kf1 * 1.59 * vr, tau: 0.02, decay: k.kd / 6, amp: 0.22 });
    noiseEnv(out, R, sr, { dur: 0.012, attack: 0.0004, d1: 0.003, amp: 0.55 * k.click * (0.3 + v), filters: [['bandpass', 3800, 1.0]] });
    noiseEnv(out, R, sr, { dur: 0.05, d1: 0.012, amp: 0.2, filters: [['lowpass', 150, 0.7]] });
  } else if (pitch === 37) {                                 // 림샷
    out = len(0.25);
    sweepTone(out, sr, { f0: 950, f1: 900, tau: 0.01, decay: 0.03, amp: 0.7 });
    noiseEnv(out, R, sr, { dur: 0.08, attack: 0.0003, d1: 0.01, amp: 0.8, filters: [['bandpass', 3500, 1.2]] });
  } else if (pitch === 38 || pitch === 40) {                // 스네어: 막 진동 6개 + 줄(와이어)이 떨리는 노이즈
    out = len(k.sd * 3 + 0.2);
    const modes = [[1, 1, 1], [1.59, 0.55, 0.8], [2.14, 0.32, 0.6], [2.30, 0.26, 0.55], [2.65, 0.15, 0.45], [2.92, 0.1, 0.4]];
    for (const [r, a, d] of modes) addPartial(out, k.sbf * r * vr, 0.5 * k.sbody * a * (0.5 + v), 6.908 / (0.11 * d), sr, R() * 0.5);
    const soft = k.soft ? 1 : 0;
    noiseEnv(out, R, sr, { dur: k.sd * 3, attack: soft ? 0.014 : 0.0008, d1: k.sd * 0.35, d2: k.sd * 1.1, w2: 0.45, amp: (soft ? 0.4 : 0.9) * (0.35 + 0.8 * v), filters: [['highpass', 1100, 0.7], ['peaking', k.sf, 1.0, 6]] });
    if (!soft) noiseEnv(out, R, sr, { dur: 0.012, attack: 0.0003, d1: 0.002, amp: 0.3 * v, filters: [['bandpass', 5500, 0.9]] });
  } else if (pitch in TOM_HZ) {                              // 탐: 피치가 떨어지며 울리는 기본음 + 윗모드
    const f = TOM_HZ[pitch] * k.tf * vr;
    out = len(k.td * 2.6 + 0.2);
    sweepTone(out, sr, { f0: f * 1.28, f1: f, tau: 0.05, decay: k.td / 3.2, amp: 1 });
    sweepTone(out, sr, { f0: f * 1.6, f1: f * 1.58, tau: 0.03, decay: k.td / 5, amp: 0.3 });
    noiseEnv(out, R, sr, { dur: 0.02, attack: 0.0004, d1: 0.004, amp: 0.4 * (0.3 + v), filters: [['bandpass', f * 8, 1]] });
  } else if (pitch === 42 || pitch === 44 || pitch === 46) { // 하이햇: 얇은 금속판의 거친 노이즈 + 공명 대역
    const open = pitch === 46, d = open ? k.hod : k.hd * (pitch === 44 ? 0.7 : 1);
    out = len(d * 3.2 + 0.1);
    noiseEnv(out, R, sr, { dur: d * 3.2, attack: 0.0006, d1: d * 0.55, d2: d * 1.5, w2: 0.3, amp: 1,
      filters: [['highpass', k.hf * 0.7, 0.8], ['peaking', 4300 * vr, 2, 5], ['peaking', 6600 * vr, 2, 5], ['peaking', 9400, 2, 4], ['peaking', 12200, 2, 3]] });
    noiseEnv(out, R, sr, { dur: 0.006, attack: 0.0003, d1: 0.0015, amp: 0.5 * v, filters: [['bandpass', 8500, 1]] });
  } else if (pitch === 49 || pitch === 57) {                // 크래시: 수십 개의 어긋난 배음이 쏟아지는 소리
    out = len(k.crd * 2.6 + 0.3);
    for (let i = 0; i < 64; i++) {
      const f = Math.exp(Math.log(350) + R() * (Math.log(13000) - Math.log(350)));
      addPartial(out, f, Math.pow(f, -0.35) * (0.4 + R()), 6.908 / (k.crd * (0.3 + 0.9 * R()) / (1 + f / 9000)), sr, R() * TAU);
    }
    noiseEnv(out, R, sr, { dur: 0.35, attack: 0.002, d1: 0.06, amp: 1.2, filters: [['highpass', 3500, 0.7]] });
  } else {                                                   // 라이드(51·59) / 벨(53)
    const bell = pitch === 53;
    out = len(2.4);
    for (let i = 0; i < 28; i++) {
      const f = Math.exp(Math.log(700) + R() * (Math.log(11000) - Math.log(700)));
      addPartial(out, f, Math.pow(f, -0.4) * (0.3 + R()) * (bell ? 0.5 : 1), 6.908 / ((bell ? 1.4 : 1.1) * (0.4 + 0.9 * R())), sr, R() * TAU);
    }
    const pf = (bell ? 1200 : 780) * vr;
    addPartial(out, pf, bell ? 1.6 : 0.5, 6.908 / (bell ? 1.6 : 1.0), sr, 0); addPartial(out, pf * 1.505, bell ? 0.7 : 0.2, 6.908 / 0.6, sr, 0);
    noiseEnv(out, R, sr, { dur: 0.01, attack: 0.0003, d1: 0.002, amp: 0.5, filters: [['bandpass', 6000, 1]] });
  }
  if (k.lp) runFilter(out, coef('lowpass', k.lp, 0.7, 0, sr));
  let pk = 0; for (let i = 0; i < out.length; i++) pk = Math.max(pk, Math.abs(out[i]));
  const s = (DRUM_PEAK[pitch] || 0.3) * (k.gain || 1) / (pk || 1), fo = Math.min(out.length, Math.floor(0.04 * sr));
  for (let i = 0; i < out.length; i++) out[i] *= s;
  for (let i = 0; i < fo; i++) out[out.length - 1 - i] *= i / fo;
  return out;
}
export function drumBake(kitId, spec, pitch, vel, when, sr) {
  let li = 0, best = 1e9; DRUM_LAYERS.forEach((L, i) => { const d = Math.abs(L - vel); if (d < best) { best = d; li = i; } });
  const variant = hashStr(pitch + '|' + Math.round(when * 1000)) % DRUM_VARIANTS;
  const key = kitId + '|' + pitch + '|' + li + '|' + variant + '|' + sr;
  let data = store.get(key);
  if (!data) data = (store.set(key, bakeDrum(spec, pitch, DRUM_LAYERS[li] / 127, sr, rng(hashStr(key)))), store.get(key));
  return { data, key };
}

/** 곡에 나오는 음을 미리 계산해 둔다 (재생 시작 때 끊기지 않도록). 오래 걸리면 중간중간 화면에 양보한다. */
export async function prepareSong(song, sr, onProgress) {
  const need = new Map();
  for (const tr of song.tracks) {
    const id = tr.patch;
    if (MODELS[id] && tr.role !== 'drums') {
      for (const n of tr.notes) {
        const cfg = MODELS[id], { root, li } = pick(cfg, n.p, n.v), key = id + '|' + root + '|' + li + '|' + sr;
        if (!store.has(key) && !need.has(key)) need.set(key, () => bake(id, n.p, n.v, sr));
      }
    } else if (REAL_KITS.has(id)) {
      const spec = PATCHES_BY_ID[id].spec;
      for (const n of tr.notes) {
        if (!realDrumCovers(n.p)) continue;
        let li = 0, best = 1e9; DRUM_LAYERS.forEach((L, i) => { const d = Math.abs(L - n.v); if (d < best) { best = d; li = i; } });
        for (let vi = 0; vi < DRUM_VARIANTS; vi++) {
          const key = id + '|' + n.p + '|' + li + '|' + vi + '|' + sr;
          if (!store.has(key) && !need.has(key)) need.set(key, () => store.set(key, bakeDrum(spec, n.p, DRUM_LAYERS[li] / 127, sr, rng(hashStr(key)))));
        }
      }
    }
  }
  let done = 0, last = performance.now();
  for (const [, job] of need) {
    job(); done++;
    if (performance.now() - last > 12) { if (onProgress) onProgress(done / need.size); await new Promise((r) => setTimeout(r, 0)); last = performance.now(); }
  }
  return need.size;
}
