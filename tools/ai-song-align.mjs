// AI 곡(YuE2 음원)과 악보(ABC)의 시간 어긋남을 구간별로 재서 sync 점들을 만든다.
//   node tools/ai-song-align.mjs --audio 음원.flac --abc 악보.abc --out sync.json [--bars 4] [--range 3]
// 이유: YuE2 는 악보의 템포를 대충만 따라서 음원이 악보보다 0.5~1.5초 앞서거나 뒤처지고, 곡 안에서도 조금씩 달라진다.
//       영상에서 떨어지는 음표·가사가 소리와 맞으려면 악보 시간 → 음원 시간 대응표가 필요하다.
// 방법: 음원을 0.05초 간격 크로마(12음이름 세기)로 바꾸고, 가수 멜로디 음이 나올 것으로 보는 시각에서 그 음이름이 강한지를
//       마디 몇 개씩(기본 4마디) 묶어 어긋남 후보(−3~+3초, 0.05초 간격)마다 점수를 매기고, 구간 사이 어긋남 변화에 벌점을 줘서(동적계획법) 가장 알맞은 값 열을 고른다.
// 결과 sync.json: { points:[{t(악보 초), off(음원 시각 − 악보 시각)}], stats:{top1,top3} } — 영상 쪽은 점 사이를 직선으로 이은 시간 대응표로 쓴다.
// 한계: 반주가 섞인 소리로 재므로 아주 정확하지는 않다(±0.1초 정도). 가수가 아닌 악기가 멜로디를 따라 해도 점수가 올라간다.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { parseAbc } from '../app/js/abcnotes.js';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const audio = opt('audio', ''), abcFile = opt('abc', ''), out = opt('out', 'sync.json');
const WIN_BARS = +opt('bars', 4), RANGE = +opt('range', 3), STEP = 0.05;
if (!audio || !abcFile) { console.error('사용법: node tools/ai-song-align.mjs --audio 음원.flac --abc 악보.abc --out sync.json'); process.exit(1); }

// 1) 소리 읽기: ffmpeg 로 16kHz 모노 16비트
const SR = 16000;
const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', audio, '-ac', '1', '-ar', String(SR), '-f', 's16le', '-'], { maxBuffer: 1 << 29 });
const pcm = new Float32Array(raw.length >> 1);
for (let i = 0; i < pcm.length; i++) pcm[i] = raw.readInt16LE(i * 2) / 32768;
const dur = pcm.length / SR;

// 2) 크로마 프레임
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}
const WLEN = 3200, NFFT = 8192, HOP = 800;               // 0.2초 창, 0.05초 간격
const hann = new Float64Array(WLEN).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WLEN - 1)));
const nFrames = Math.max(0, Math.floor((pcm.length - WLEN) / HOP) + 1);
const chroma = new Float32Array(nFrames * 12);
const re = new Float64Array(NFFT), im = new Float64Array(NFFT);
const bin = (f) => Math.round((f * NFFT) / SR);
for (let fi = 0; fi < nFrames; fi++) {
  re.fill(0); im.fill(0);
  for (let i = 0; i < WLEN; i++) re[i] = pcm[fi * HOP + i] * hann[i];
  fft(re, im);
  const pc = new Float64Array(12);
  for (let m = 45; m <= 88; m++) {
    const f0 = 440 * 2 ** ((m - 69) / 12); let s = 0;
    for (let h = 1; h <= 4; h++) {
      const f = f0 * h; if (f > 3800) break;
      const b = bin(f); let mx = 0;
      for (let k = b - 2; k <= b + 2; k++) mx = Math.max(mx, Math.hypot(re[k], im[k]));
      s += mx / Math.sqrt(h);
    }
    pc[m % 12] += s;
  }
  let tot = 0; for (let k = 0; k < 12; k++) tot += pc[k];
  for (let k = 0; k < 12; k++) chroma[fi * 12 + k] = tot > 0 ? pc[k] / tot : 1 / 12;
}
const frameTime = (fi) => (fi * HOP + WLEN / 2) / SR;

// 3) 악보의 가수 음 → 악보 초
const abc = parseAbc(fs.readFileSync(abcFile, 'utf8'));
const sec = (u) => (u / abc.unitsPerBeat) * (60 / abc.bpm);
const notes = (abc.voices.Vocal || []).map((n) => ({ a: sec(n.s), b: sec(n.s + n.du), pc: n.p % 12 }));
const winLen = WIN_BARS * abc.barUnits;
const nWin = Math.ceil(abc.bars / WIN_BARS);
const wins = Array.from({ length: nWin }, () => []);
(abc.voices.Vocal || []).forEach((n, i) => { wins[Math.min(nWin - 1, Math.floor(n.s / winLen))].push(notes[i]); });

const noteScore = (n, off) => {
  const d = n.b - n.a, a = n.a + 0.15 * d + off, b = Math.max(n.b - 0.05 * d + off, a + 0.1);
  const f0 = Math.max(0, Math.ceil((a * SR - WLEN / 2) / HOP)), f1 = Math.min(nFrames - 1, Math.floor((b * SR - WLEN / 2) / HOP));
  if (f1 < f0) { const f = Math.min(nFrames - 1, Math.max(0, Math.round((((a + b) / 2) * SR - WLEN / 2) / HOP))); return chroma[f * 12 + n.pc]; }
  let s = 0; for (let f = f0; f <= f1; f++) s += chroma[f * 12 + n.pc];
  return s / (f1 - f0 + 1);
};
const offs = []; for (let o = -RANGE; o <= RANGE + 1e-9; o += STEP) offs.push(+o.toFixed(3));
const sc = wins.map((w) => (w.length >= 3 ? offs.map((o) => w.reduce((s, n) => s + noteScore(n, o), 0) / w.length) : null));

// 4) 동적계획법: 구간 점수 합 − 어긋남 변화 벌점
const LAMBDA = +opt('lambda', 0.15);   // 초당 벌점 (0.25초 변하면 0.0375)
let prev = offs.map(() => 0), back = [];
sc.forEach((row, wi) => {
  const cur = new Array(offs.length), bk = new Array(offs.length);
  for (let j = 0; j < offs.length; j++) {
    let best = -Infinity, arg = 0;
    for (let k = 0; k < offs.length; k++) { const v = prev[k] - LAMBDA * Math.abs(offs[j] - offs[k]); if (v > best) { best = v; arg = k; } }
    cur[j] = best + (row ? row[j] : 0); bk[j] = arg;
  }
  prev = cur; back.push(bk);
});
let j = prev.indexOf(Math.max(...prev));
const pick = new Array(nWin);
for (let wi = nWin - 1; wi >= 0; wi--) { pick[wi] = offs[j]; j = back[wi][j]; }

// 5) 점으로 정리 + 점검 수치
const points = [];
wins.forEach((w, wi) => { if (w.length >= 3) points.push({ t: +((w[0].a + w[w.length - 1].b) / 2).toFixed(2), off: pick[wi] }); });
if (!points.length) { console.error('가수 음이 없어서 맞출 수 없어요'); process.exit(1); }
points.unshift({ t: 0, off: points[0].off });
points.push({ t: +sec(abc.bars * abc.barUnits).toFixed(2), off: points[points.length - 1].off });
let n1 = 0, n3 = 0, nn = 0, n1flat = 0;
wins.forEach((w, wi) => {
  for (const n of w) {
    const d = n.b - n.a, a = n.a + 0.15 * d + pick[wi], b = Math.max(n.b - 0.05 * d + pick[wi], a + 0.1);
    const f = Math.min(nFrames - 1, Math.max(0, Math.round((((a + b) / 2) * SR - WLEN / 2) / HOP)));
    const row = chroma.subarray(f * 12, f * 12 + 12); const rank = [...row].filter((x) => x > row[n.pc]).length;
    nn++; if (rank === 0) n1++; if (rank <= 2) n3++;
  }
});
const stats = { top1: +(n1 / nn).toFixed(3), top3: +(n3 / nn).toFixed(3), notes: nn, audioSeconds: +dur.toFixed(1), scoreSeconds: +sec(abc.bars * abc.barUnits).toFixed(1) };
fs.writeFileSync(out, JSON.stringify({ version: 1, bpm: abc.bpm, points, stats }, null, 1) + '\n');
console.log(`어긋남(음원−악보 초): ${points.map((p) => p.off.toFixed(2)).join(' ')}`);
console.log(`맞춘 뒤 점검: 기대 음이름 1위 ${(stats.top1 * 100).toFixed(0)}% · 3위 안 ${(stats.top3 * 100).toFixed(0)}% (우연이면 8%·25%) · 음원 ${stats.audioSeconds}초 / 악보 ${stats.scoreSeconds}초`);
console.log(`저장: ${out}`);
