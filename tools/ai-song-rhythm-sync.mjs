// 박자(음 시작 시각) 기준으로 AI 곡 음원과 악보의 시간 어긋남을 재서 sync.json 을 만든다 — 랩처럼 음 높이를 악보대로 부르지 않는 곡용.
//   node tools/ai-song-rhythm-sync.mjs --audio 음원.flac --abc 악보.abc --out sync.json [--bars 4] [--range 3]
// 방법: 음원에서 사람 목소리 대역(300~4000Hz)의 "소리가 새로 시작하는 정도"(onset 세기, 10ms 간격)를 구하고, 악보의 가수 음 시작 시각들을
//       마디 몇 개씩 묶어 어긋남 후보(−range~+range 초, 0.01초 간격)마다 겹치는 정도를 점수로 매긴 뒤, 구간 사이 어긋남 변화에 벌점을 줘서
//       (동적계획법) 가장 알맞은 값 열을 고른다. ai-song-align.mjs(음 높이 크로마)와 같은 sync.json 모양이라 영상 쪽은 그대로 쓴다.
// 한계: 반주 드럼의 시작도 섞여 들어간다(목소리 대역으로 줄였지만 완전히 못 뺌). 점수가 우연보다 얼마나 높은지(stats.lift)를 함께 알려 준다.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { parseAbc } from '../app/js/abcnotes.js';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const audio = opt('audio', ''), abcFile = opt('abc', ''), out = opt('out', 'sync.json');
const WIN_BARS = +opt('bars', 4), RANGE = +opt('range', 3), LAG_STEP = 0.01, JUMP = +opt('jump', 0.6);
if (!audio || !abcFile) { console.error('사용법: node tools/ai-song-rhythm-sync.mjs --audio 음원.flac --abc 악보.abc --out sync.json'); process.exit(1); }

// 1) 소리 → onset 세기 (10ms)
const SR = 16000, FRAME = 320, HOP = 160, NFFT = 512, DT = HOP / SR;
const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', audio, '-ac', '1', '-ar', String(SR), '-f', 's16le', '-'], { maxBuffer: 1 << 29 });
const pcm = new Float32Array(raw.length >> 1); for (let i = 0; i < pcm.length; i++) pcm[i] = raw.readInt16LE(i * 2) / 32768;
const dur = pcm.length / SR;
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) { const a = i + k, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr; re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr; } }
  }
}
const nF = Math.floor((pcm.length - FRAME) / HOP) + 1;
const hann = new Float64Array(FRAME).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME - 1)));
const b0 = Math.round((300 * NFFT) / SR), b1 = Math.round((4000 * NFFT) / SR);
const re = new Float64Array(NFFT), im = new Float64Array(NFFT);
let prev = new Float64Array(b1 - b0 + 1);
const flux = new Float32Array(nF);
for (let f = 0; f < nF; f++) {
  re.fill(0); im.fill(0);
  for (let i = 0; i < FRAME; i++) re[i] = pcm[f * HOP + i] * hann[i];
  fft(re, im);
  let s = 0;
  for (let k = b0; k <= b1; k++) { const m = Math.log1p(40 * Math.hypot(re[k], im[k])); const d = m - prev[k - b0]; if (d > 0) s += d; prev[k - b0] = m; }
  flux[f] = s;
}
// 가우시안 σ=25ms 로 부드럽게 한 뒤, ±5초 안에서 평균·표준편차로 정규화(소리 크기 차이 줄이기)
const sigF = 0.025 / DT, kr = Math.ceil(sigF * 3), ker = Array.from({ length: 2 * kr + 1 }, (_, i) => Math.exp(-0.5 * ((i - kr) / sigF) ** 2));
const kS = ker.reduce((a, b) => a + b, 0);
const sm = new Float32Array(nF);
for (let f = 0; f < nF; f++) { let s = 0; for (let k = -kr; k <= kr; k++) { const j = f + k; if (j >= 0 && j < nF) s += flux[j] * ker[k + kr]; } sm[f] = s / kS; }
const env = new Float32Array(nF), HW = Math.round(5 / DT);
{ const cs = new Float64Array(nF + 1), cq = new Float64Array(nF + 1); for (let f = 0; f < nF; f++) { cs[f + 1] = cs[f] + sm[f]; cq[f + 1] = cq[f] + sm[f] * sm[f]; }
  for (let f = 0; f < nF; f++) { const a = Math.max(0, f - HW), b = Math.min(nF, f + HW + 1), n = b - a, mu = (cs[b] - cs[a]) / n, v = (cq[b] - cq[a]) / n - mu * mu; env[f] = (sm[f] - mu) / Math.sqrt(Math.max(v, 1e-9)); } }
const envAt = (t) => { const x = t / DT, i = Math.floor(x); if (i < 0 || i + 1 >= nF) return 0; return env[i] * (1 - (x - i)) + env[i + 1] * (x - i); };

// 2) 악보의 가수 음 시작 시각(초)
const abc = parseAbc(fs.readFileSync(abcFile, 'utf8'));
const barSec = (60 / abc.bpm) * ((4 * abc.timeSig[0]) / abc.timeSig[1]);
const onsets = (abc.voices.Vocal || []).map((n) => (n.s / abc.unitsPerBeat) * (60 / abc.bpm)).sort((a, b) => a - b);
if (onsets.length < 20) { console.error('가수 음이 너무 적어요'); process.exit(1); }

// 3) 창마다 어긋남 점수표
const winSec = WIN_BARS * barSec, nWin = Math.ceil((abc.bars * barSec) / winSec);
const lags = []; for (let l = -RANGE; l <= RANGE + 1e-9; l += LAG_STEP) lags.push(+l.toFixed(3));
const scores = [], wins = [];
for (let w = 0; w < nWin; w++) {
  const t0 = w * winSec, t1 = t0 + winSec, ons = onsets.filter((t) => t >= t0 && t < t1);
  if (ons.length < 6) { scores.push(null); wins.push({ t: t0 + winSec / 2, n: ons.length }); continue; }
  scores.push(lags.map((lag) => ons.reduce((a, t) => a + envAt(t + lag), 0) / ons.length));
  wins.push({ t: t0 + winSec / 2, n: ons.length });
}
// 4) 동적계획법: 창 사이 어긋남 변화에 벌점
const idx = scores.map((s, i) => (s ? i : -1)).filter((i) => i >= 0);
const L = lags.length, cost = idx.map(() => new Float64Array(L)), back = idx.map(() => new Int32Array(L));
idx.forEach((wi, k) => {
  for (let j = 0; j < L; j++) {
    if (k === 0) { cost[k][j] = scores[wi][j]; continue; }
    let best = -1e9, bj = 0;
    for (let q = Math.max(0, j - 60); q <= Math.min(L - 1, j + 60); q++) { const v = cost[k - 1][q] - JUMP * Math.abs(lags[j] - lags[q]); if (v > best) { best = v; bj = q; } }
    cost[k][j] = best + scores[wi][j]; back[k][j] = bj;
  }
});
let j = 0; { let b = -1e9; for (let q = 0; q < L; q++) if (cost[idx.length - 1][q] > b) { b = cost[idx.length - 1][q]; j = q; } }
const pick = new Array(idx.length); for (let k = idx.length - 1; k >= 0; k--) { pick[k] = j; j = back[k][j]; }
const points = idx.map((wi, k) => ({ t: +wins[wi].t.toFixed(2), off: lags[pick[k]], score: +scores[wi][pick[k]].toFixed(3) }));
// 앞뒤는 가장 가까운 값으로 이어 둔다
points.unshift({ t: 0, off: points[0].off, score: 0 }); points.push({ t: +(abc.bars * barSec).toFixed(2), off: points[points.length - 1].off, score: 0 });

// 5) 점검: 고른 값의 평균 점수 vs 모든 어긋남 후보의 평균 점수(우연), 그리고 우연 상위 5%를 넘은 창 비율
let chosen = 0, nullMean = 0, over = 0;
idx.forEach((wi, k) => { const s = scores[wi]; chosen += s[pick[k]]; nullMean += s.reduce((a, b) => a + b, 0) / s.length; const sorted = [...s].sort((a, b) => a - b); if (s[pick[k]] > sorted[Math.floor(s.length * 0.95)]) over++; });
const stats = { audioSeconds: +dur.toFixed(1), top1: +(over / idx.length).toFixed(2), lift: +(chosen / idx.length - nullMean / idx.length).toFixed(3), chosenMean: +(chosen / idx.length).toFixed(3), nullMean: +(nullMean / idx.length).toFixed(3), top5pct: +(over / idx.length).toFixed(2), windows: idx.length };
fs.writeFileSync(out, JSON.stringify({ version: 1, method: 'rhythm', bpm: abc.bpm, points: points.map(({ t, off }) => ({ t, off })), stats }, null, 1) + '\n');
console.log('어긋남(음원−악보 초): ' + points.map((p) => p.off.toFixed(2)).join(' '));
console.log(`박자 점검: 고른 값의 겹침 점수 ${stats.chosenMean} (우연 평균 ${stats.nullMean}, 차이 ${stats.lift}) · 우연 상위 5%를 넘은 창 ${(stats.top5pct * 100).toFixed(0)}% (${stats.windows}개 창) · 음원 ${dur.toFixed(1)}초 / 악보 ${(abc.bars * barSec).toFixed(1)}초`);
console.log('저장: ' + out);
