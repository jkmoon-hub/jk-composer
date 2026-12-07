// 허밍 → 음표 변환 엔진 (순수 함수 — 브라우저·Node 공용)
//   소리 샘플 → 프레임별 음높이(YIN) → 음표 덩어리로 분할 → 박자 격자에 맞춤 → 키 추정/보정
import { estimateKey } from './analyze.js';
import { scalePcs } from './theory.js';

const midiOf = (f) => 69 + 12 * Math.log2(f / 440);
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
const r4 = (x) => Math.round(x * 10000) / 10000;

/** 계산을 줄이려고 ~16kHz로 낮춤 (평균 필터) */
export function decimate(x, sr, target = 16000) {
  const f = Math.max(1, Math.floor(sr / target));
  if (f === 1) return { x, sr };
  const out = new Float32Array(Math.floor(x.length / f));
  for (let i = 0; i < out.length; i++) { let s = 0; for (let k = 0; k < f; k++) s += x[i * f + k]; out[i] = s / f; }
  return { x: out, sr: sr / f };
}

/** YIN 음높이 검출. buf[off .. off+n) 구간. 못 찾으면 null */
export function yin(buf, off, n, sr, { minF = 70, maxF = 900, thr = 0.15 } = {}) {
  const half = n >> 1;
  const tauMax = Math.min(half - 1, Math.floor(sr / minF));
  const tauMin = Math.max(2, Math.floor(sr / maxF));
  const cm = new Float32Array(tauMax + 2);
  cm[0] = 1;
  let run = 0;
  for (let tau = 1; tau <= tauMax; tau++) {
    let s = 0;
    for (let i = 0; i < half; i++) { const d = buf[off + i] - buf[off + i + tau]; s += d * d; }
    run += s;
    cm[tau] = run > 0 ? (s * tau) / run : 1;
  }
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (cm[t] < thr) { while (t + 1 <= tauMax && cm[t + 1] < cm[t]) t++; tau = t; break; }
  }
  if (tau < 0) {
    let best = tauMin;
    for (let t = tauMin; t <= tauMax; t++) if (cm[t] < cm[best]) best = t;
    if (cm[best] > 0.4) return null;
    tau = best;
  }
  let shift = 0;
  if (tau > 1 && tau < tauMax) {
    const s0 = cm[tau - 1], s1 = cm[tau], s2 = cm[tau + 1];
    const den = 2 * (s0 - 2 * s1 + s2);
    if (den !== 0) shift = (s0 - s2) / den;
  }
  return { freq: sr / (tau + shift), conf: 1 - cm[tau] };
}

/** 샘플 전체를 프레임으로 분석: [{t(초), midi|null, rms}] */
export function analyzeSamples(samples, sr, { hop = 0.01, win = 0.046 } = {}) {
  const d = decimate(samples, sr);
  const x = d.x, s = d.sr;
  const n = Math.max(256, Math.floor((win * s) / 2) * 2);
  const hopN = Math.max(1, Math.floor(hop * s));
  const frames = [];
  for (let i = 0; i + n + 1 <= x.length; i += hopN) {
    let e = 0;
    for (let k = 0; k < n; k++) e += x[i + k] * x[i + k];
    const rms = Math.sqrt(e / n);
    const p = rms > 0.003 ? yin(x, i, n, s) : null;
    frames.push({ t: (i + n / 2) / s, rms, midi: p && p.conf >= 0.7 ? midiOf(p.freq) : null, conf: p ? p.conf : 0 });
  }
  // 소리 크기 기준으로 "말하는 구간"만 남기기 (적응형 문턱값)
  const sorted = frames.map((f) => f.rms).sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.15)] || 0;
  const peak = sorted[Math.floor(sorted.length * 0.95)] || 0;
  const gate = Math.max(0.006, floor * 2.5, peak * 0.1);
  for (const f of frames) if (f.rms < gate) f.midi = null;
  return { frames, hop: hopN / s, gate };
}

/** 프레임 → 음표(초 단위). 비브라토는 하나의 음으로, 음이 바뀌면 새 음표로 */
export function framesToNotes(frames, hop = 0.01) {
  // 5프레임 중앙값으로 튀는 값 제거
  const sm = frames.map((f, i) => {
    if (f.midi === null) return null;
    const w = [];
    for (let k = -2; k <= 2; k++) { const g = frames[i + k]; if (g && g.midi !== null) w.push(g.midi); }
    return w.length >= 3 ? median(w) : null;
  });
  const notes = [];
  let cur = null, gap = 0, pend = [];
  const close = (endT) => {
    if (!cur) return;
    if (endT - cur.start >= 0.08) notes.push({ start: cur.start, end: endT, midi: median(cur.vals), rms: cur.rms / cur.vals.length });
    cur = null; pend = [];
  };
  for (let i = 0; i < frames.length; i++) {
    const m = sm[i], t = frames[i].t;
    if (m === null) {
      if (cur) { gap++; if (gap * hop > 0.07) close(cur.last + hop); }
      continue;
    }
    gap = 0;
    if (!cur) { cur = { start: t, vals: [m], rms: frames[i].rms, last: t }; continue; }
    const med = median(cur.vals.slice(-9));
    if (Math.abs(m - med) > 0.8) {
      pend.push({ t, m, rms: frames[i].rms });
      if (pend.length >= 4) {
        const moved = pend;
        const first = moved[0];
        close(first.t);
        cur = { start: first.t, vals: moved.map((p) => p.m), rms: moved.reduce((a, p) => a + p.rms, 0), last: t };
        pend = [];
      }
    } else {
      pend = [];
      cur.vals.push(m); cur.rms += frames[i].rms; cur.last = t;
    }
  }
  if (cur) close(cur.last + hop);
  // 같은 높이로 이어지는 짧은 끊김 합치기
  const merged = [];
  for (const n of notes) {
    const p = merged[merged.length - 1];
    if (p && Math.round(p.midi) === Math.round(n.midi) && n.start - p.end < 0.1) { p.end = n.end; p.rms = (p.rms + n.rms) / 2; }
    else merged.push({ ...n });
  }
  return merged;
}

/** 초 단위 음표 → 박 단위 음표(격자에 맞춤). offsetSec = 0박에 해당하는 시각 */
export function toBeats(notes, { bpm, offsetSec = 0, grid = 0.5 }) {
  const k = bpm / 60;
  const out = [];
  for (const n of notes) {
    let t = Math.round(((n.start - offsetSec) * k) / grid) * grid;
    const endB = Math.round(((n.end - offsetSec) * k) / grid) * grid;
    if (endB <= 0) continue;
    t = Math.max(0, t);
    out.push({ t: r4(t), d: r4(Math.max(grid, endB - t)), p: Math.round(n.midi), raw: n.midi, v: Math.max(60, Math.min(112, Math.round(55 + n.rms * 600))) });
  }
  out.sort((a, b) => a.t - b.t);
  // 겹침·같은 시작 정리
  const res = [];
  for (const n of out) {
    const p = res[res.length - 1];
    if (p && Math.abs(p.t - n.t) < 1e-6) { if (n.d > p.d) res[res.length - 1] = n; continue; }
    if (p && p.t + p.d > n.t) p.d = r4(Math.max(0, n.t - p.t));
    if (p && p.d < 1e-6) res.pop();
    res.push(n);
  }
  return res;
}

/** 멜로디 중앙값이 C4~G5 부근이 되도록 옥타브 이동. 이동한 반음 수 반환 */
export function normalizeOctave(notes) {
  if (!notes.length) return 0;
  const m = median(notes.map((n) => n.p));
  let shift = 0;
  while (m + shift < 60) shift += 12;
  while (m + shift > 76) shift -= 12;
  for (const n of notes) { n.p += shift; n.raw += shift; }
  return shift;
}

/** 멜로디로 조성 추정 (처음·끝 음에 가중치 — 곡은 보통 으뜸음으로 끝나므로) */
export function melodyKey(notes) {
  if (!notes.length) return null;
  const first = notes[0], last = notes[notes.length - 1];
  const extra = [{ t: 0, d: last.d * 2 + 1, p: last.p, v: 100 }, { t: 0, d: first.d, p: first.p, v: 100 }];
  const song = { timeSig: [4, 4], tracks: [{ role: 'melody', notes: [...notes, ...extra] }] };
  return estimateKey(song);
}

/** 키에 안 맞는 음을 가장 가까운 스케일 음으로 (원래 검출된 소수점 음높이 기준) */
export function snapToKey(notes, key) {
  const pcs = scalePcs(key);
  let moved = 0;
  for (const n of notes) {
    if (pcs.has(((n.p % 12) + 12) % 12)) continue;
    let best = null;
    for (let c = Math.floor(n.raw) - 2; c <= Math.ceil(n.raw) + 2; c++) {
      if (!pcs.has(((c % 12) + 12) % 12)) continue;
      if (best === null || Math.abs(c - n.raw) < Math.abs(best - n.raw)) best = c;
    }
    if (best !== null) { n.p = best; moved++; }
  }
  return moved;
}

/** 한 번에: 샘플 → 박 단위 멜로디 */
export function humToMelody(samples, sr, { bpm = 100, grid = 0.5, offsetSec = null, snap = true } = {}) {
  const { frames, hop } = analyzeSamples(samples, sr);
  const secNotes = framesToNotes(frames, hop);
  if (!secNotes.length) return { notes: [], key: null, shift: 0, frames, secNotes, moved: 0 };
  const off = offsetSec === null ? secNotes[0].start : offsetSec;
  const notes = toBeats(secNotes, { bpm, offsetSec: off, grid });
  const shift = normalizeOctave(notes);
  const key = melodyKey(notes);
  const moved = snap && key ? snapToKey(notes, key) : 0;
  return { notes, key, shift, moved, frames, secNotes };
}
