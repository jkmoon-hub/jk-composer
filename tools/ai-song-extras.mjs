// AI 곡 음원에서 드럼·베이스를 "추정"해서 영상에 보여 줄 데이터(extras.json)를 만든다.
//   node tools/ai-song-extras.mjs --audio 음원.flac --abc 악보.abc --out extras.json
// 주의: 음원 하나에서 소리의 변화·낮은 음의 높이를 읽어 낸 어림값이다. 악기를 따로 분리한 것이 아니고 정확한 연주 기록도 아니다.
//   - 드럼: 소리 세기가 갑자기 커지는 순간을 낮은 대역(킥)·중간 대역(스네어)·높은 대역(하이햇)에서 따로 잡는다.
//   - 베이스: 40~330Hz 소리에서 가장 또렷한 낮은 음의 높이를 따라가며 같은 높이가 이어지면 한 음으로 묶는다.
// 점검(extras.stats): 드럼이 박 격자(악보 템포)에 얼마나 맞는지, 베이스 음이 악보 코드의 뿌리음과 얼마나 같은지.
import fs from 'node:fs';
import { readAudio, fft, median } from './dsp.mjs';
import { parseAbc } from '../app/js/abcnotes.js';
import { makeWarp } from '../app/js/aisong-core.js';

const args = process.argv.slice(2);
const opt = (n, d = '') => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const audio = opt('audio'), abcFile = opt('abc'), out = opt('out', 'extras.json');
if (!audio) { console.error('사용법: node tools/ai-song-extras.mjs --audio 음원.flac [--abc 악보.abc] --out extras.json'); process.exit(1); }

// ───────── 드럼
const SR = 32000, N = 1024, HOP = 256, FPS = SR / HOP;
const { pcm, seconds } = readAudio(audio, SR);
const nF = Math.floor((pcm.length - N) / HOP) + 1;
const hann = new Float64Array(N).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
const hz2bin = (f) => Math.round((f * N) / SR);
const BANDS = { kick: [40, 110], body: [150, 330], noise: [2000, 5000], hat: [7000, 14000] };
const E = Object.fromEntries(Object.keys(BANDS).map((k) => [k, new Float64Array(nF)]));
{
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let f = 0; f < nF; f++) {
    for (let i = 0; i < N; i++) { re[i] = pcm[f * HOP + i] * hann[i]; im[i] = 0; }
    fft(re, im);
    for (const [k, [lo, hi]] of Object.entries(BANDS)) {
      let s = 0; for (let b = hz2bin(lo); b <= hz2bin(hi); b++) s += Math.hypot(re[b], im[b]);
      E[k][f] = s;
    }
  }
}
// 세기가 갑자기 커지는 정도(로그 세기의 증가분)
function flux(e) {
  const l = Float64Array.from(e, (x) => Math.log(1e-4 + x));
  const o = new Float64Array(nF);
  for (let f = 3; f < nF; f++) o[f] = Math.max(0, l[f] - Math.max(l[f - 1], l[f - 2], l[f - 3]));
  return o;
}
let TH = 0.08;
function pickPeaks(x, { minGap, k }) {
  const win = Math.round(FPS * 1.0), peaks = [];
  // 지역 문턱: 앞뒤 1초의 중앙값 + k×평균 흔들림
  const med = new Float64Array(nF), dev = new Float64Array(nF);
  for (let f = 0; f < nF; f += 8) {
    const a = Math.max(0, f - win), b = Math.min(nF, f + win), seg = x.subarray(a, b);
    const m = median(seg); let d = 0; for (const v of seg) d += Math.abs(v - m); d /= seg.length;
    for (let j = f; j < Math.min(nF, f + 8); j++) { med[j] = m; dev[j] = d; }
  }
  let last = -1e9;
  for (let f = 2; f < nF - 2; f++) {
    if (x[f] < med[f] + k * dev[f] + TH) continue;
    if (x[f] < x[f - 1] || x[f] < x[f + 1] || x[f] < x[f - 2] || x[f] < x[f + 2]) continue;
    if ((f - last) / FPS < minGap) { if (peaks.length && x[f] > peaks[peaks.length - 1].h) { peaks[peaks.length - 1] = { f, h: x[f] }; last = f; } continue; }
    peaks.push({ f, h: x[f] }); last = f;
  }
  return peaks;
}
const fK = flux(E.kick), fB = flux(E.body), fN = flux(E.noise), fH = flux(E.hat);
const snareX = Float64Array.from(fN, (v, i) => 0.7 * v + 0.3 * fB[i]);
const KK = +opt('kk', 5), KS = +opt('ks', 5), KH = +opt('kh', 5); TH = +opt('th', 0.3);
const kicks = pickPeaks(fK, { minGap: 0.12, k: KK }), snares = pickPeaks(snareX, { minGap: 0.18, k: KS }), hats = pickPeaks(fH, { minGap: 0.07, k: KH });
const mkHits = (list, pad) => { const mx = Math.max(1e-9, ...list.map((p) => p.h)); return list.map((p) => ({ t: +((p.f * HOP + N / 2) / SR).toFixed(3), pad, v: Math.round(55 + 65 * Math.min(1, p.h / (0.7 * mx))) })); };
// 킥과 겹친 스네어 후보(같은 순간 높은 대역이 같이 튀는 큰 타격)는 둘 다 남긴다. 하이햇이 스네어와 같은 순간이면 하이햇은 빼서 화면이 지저분해지지 않게 한다.
const hits = [...mkHits(kicks, 0), ...mkHits(snares, 1), ...mkHits(hats, 2).filter((h) => !snares.some((s) => Math.abs((s.f * HOP + N / 2) / SR - h.t) < 0.03))].sort((a, b) => a.t - b.t);

// ───────── 베이스 (8kHz 로 줄여서 낮은 음 높이를 따라간다)
const D = 4, sr2 = SR / D, n2 = Math.floor(pcm.length / D);
const lo = new Float32Array(n2);
for (let i = 0; i < n2; i++) { let s = 0; for (let j = 0; j < D; j++) s += pcm[i * D + j]; lo[i] = s / D; }
const W2 = 2048, H2 = Math.round(sr2 * 0.03), NF2 = 8192;
const nB = Math.floor((n2 - W2) / H2) + 1;
const hannB = new Float64Array(W2).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (W2 - 1)));
const bassMidi = new Int16Array(nB).fill(-1), bassStr = new Float64Array(nB);
{
  const re = new Float64Array(NF2), im = new Float64Array(NF2);
  const mags = new Float64Array(NF2 / 2);
  for (let f = 0; f < nB; f++) {
    re.fill(0); im.fill(0);
    for (let i = 0; i < W2; i++) re[i] = lo[f * H2 + i] * hannB[i];
    fft(re, im);
    for (let b = 0; b < NF2 / 2; b++) mags[b] = Math.hypot(re[b], im[b]);
    const binHz = sr2 / NF2; let best = -1, bs = 0, tot = 0;
    for (let m = 28; m <= 55; m++) {                   // E1(41Hz) ~ G3(196Hz)
      const f0 = 440 * 2 ** ((m - 69) / 12); let s = 0;
      for (let h = 1; h <= 4; h++) {
        const c = Math.round((f0 * h) / binHz); let mx = 0;
        for (let b = c - 3; b <= c + 3; b++) mx = Math.max(mx, mags[b] || 0);
        s += mx * (h === 1 ? 1 : h === 2 ? 0.9 : 0.6);
      }
      tot += s; if (s > bs) { bs = s; best = m; }
    }
    bassMidi[f] = best; bassStr[f] = bs / (tot / 28 + 1e-9);   // 가장 또렷한 후보가 평균의 몇 배인가
  }
}
// 낮은 대역이 충분히 있는 프레임만, 5프레임 중앙값으로 다듬고, 같은 높이가 이어지면 한 음
const medStr = median(bassStr);
const sm = new Int16Array(nB).fill(-1);
for (let f = 2; f < nB - 2; f++) { const w = [bassMidi[f - 2], bassMidi[f - 1], bassMidi[f], bassMidi[f + 1], bassMidi[f + 2]].sort((a, b) => a - b); if (bassStr[f] > 1.6 * medStr * 0.6 + 0.0) sm[f] = w[2]; }
const bass = [];
for (let f = 0; f < nB;) {
  if (sm[f] < 0) { f++; continue; }
  let g = f; while (g + 1 < nB && (sm[g + 1] === sm[f] || (sm[g + 1] < 0 && g + 2 < nB && sm[g + 2] === sm[f]))) g++;
  const t0 = (f * H2) / sr2, t1 = ((g + 1) * H2 + W2 / 2) / sr2;
  if (t1 - t0 >= 0.12) bass.push({ s: +t0.toFixed(3), e: +t1.toFixed(3), p: sm[f] });
  f = g + 1;
}

// ───────── 점검
const stats = { audioSeconds: +seconds.toFixed(1), drums: { kick: kicks.length, snare: snares.length, hat: hats.length }, bassNotes: bass.length };
if (abcFile) {
  const abc = parseAbc(fs.readFileSync(abcFile, 'utf8'));
  const spb = 60 / abc.bpm;
  const sync = (() => { try { return JSON.parse(fs.readFileSync(opt('sync'), 'utf8')); } catch { return null; } })();
  const warp = makeWarp(sync ? sync.points : null);          // 음원 시각 → 악보 시각
  // 박 격자 일치: 타격이 8분음표 격자(= 박의 절반) 가까이에 떨어지는 비율 (우연이면 허용폭/격자 간격)
  const grid = spb / 2, tol = 0.06;
  const near = (t) => { const x = warp.inv(t) % grid, d = Math.min(x, grid - x); return d <= tol; };
  stats.gridMatch = { kick: +(kicks.length ? mkHits(kicks, 0).filter((h) => near(h.t)).length / kicks.length : 0).toFixed(2), snare: +(snares.length ? mkHits(snares, 1).filter((h) => near(h.t)).length / snares.length : 0).toFixed(2), chance: +((2 * tol) / grid).toFixed(2) };
  // 베이스 음이 그 시각 코드의 뿌리음과 같은 비율
  const roots = {}; const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const chords = abc.chords.map((c) => { const m = /^([A-G])([#b]?)/.exec(c.sym || ''); return m ? { u: c.u, pc: (NOTE[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12 } : null; }).filter(Boolean);
  let agree = 0, cnt = 0;
  for (const n of bass) {
    const ts = warp.inv((n.s + n.e) / 2), u = (ts / spb) * abc.unitsPerBeat; let ch = null;
    for (const c of chords) if (c.u <= u) ch = c; else break;
    if (!ch) continue; cnt++; if (n.p % 12 === ch.pc) agree++;
  }
  stats.bassRootMatch = { rate: +(cnt ? agree / cnt : 0).toFixed(2), notes: cnt, chance: 0.1 };
}
// 쓸 만한 것만 영상에 쓰도록 표시: 박 격자에 우연보다 8%p 이상 맞는 타악기만, 베이스는 코드 뿌리음 일치 40% 이상일 때
const gm = stats.gridMatch, rm = stats.bassRootMatch;
stats.use = { kick: !!gm && gm.kick >= gm.chance + 0.08, snare: !!gm && gm.snare >= gm.chance + 0.08, bass: !!rm && rm.rate >= 0.4 };
stats.use.hat = stats.use.kick || stats.use.snare;
fs.writeFileSync(out, JSON.stringify({ version: 1, drums: hits, bass, stats }) + '\n');
console.log(`드럼: 킥 ${kicks.length} · 스네어 ${snares.length} · 하이햇 ${hats.length} / 베이스 ${bass.length}음 (음원 ${seconds.toFixed(1)}초)`);
if (stats.gridMatch) console.log(`박 격자 일치(킥 ${(stats.gridMatch.kick * 100) | 0}% · 스네어 ${(stats.gridMatch.snare * 100) | 0}% / 우연이면 ${(stats.gridMatch.chance * 100) | 0}%) · 베이스 뿌리음 일치 ${(stats.bassRootMatch.rate * 100) | 0}% (${stats.bassRootMatch.notes}음, 우연이면 약 10%)`);
if (stats.use) console.log(`영상에 쓸 것: ${Object.entries(stats.use).filter(([, v]) => v).map(([k]) => ({ kick: '킥', snare: '스네어', hat: '하이햇', bass: '베이스' })[k]).join('·') || '없음'}`);
console.log(`저장: ${out}`);
