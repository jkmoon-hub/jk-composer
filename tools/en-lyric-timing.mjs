// 영어 가사용 가사 시각: 받아 적은 낱말(Whisper JSON)과 가사 낱말을 낱말 단위로 짝지어 줄·음절 시각을 만든다.
//   node tools/en-lyric-timing.mjs --words a.json --lyrics lyrics.txt --out lyric_timing.json [--report 보고.md]
// 왜: ai-song-lyric-timing.mjs 는 한글 글자로 짝을 짓고 영어 낱말은 '아무 글자'로 쳐서, 전부 영어인 곡은 시각이 맞지 않는다(2026-11-17 Borrowed Umbrella).
// 방법: 편집거리(동적계획법). 같은 낱말(또는 철자가 75% 이상 비슷한 낱말)은 짝, 짝 없는 가사 낱말은 앞뒤 짝 사이를 고르게 채움.
// 결과 모양은 ai-song-lyric-timing 과 같다: { version, mode:'en-words', lines:[{ s, e, starts, ends, matched, ratio }], stats }
//   starts/ends 는 mv-lyrics-data 의 units 와 같은 칸(영어 낱말은 음절 어림 수만큼 칸, 낱말 시간을 고르게 나눔).
import fs from 'node:fs';
import { parseLyricSections, engWord } from '../app/js/lyrics.js';

const args = process.argv.slice(2);
const opt = (n, d = '') => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const norm = (w) => w.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]/g, '');
const J = JSON.parse(fs.readFileSync(opt('words'), 'utf8'));
const heard = J.segments.flatMap((s) => s.words || []).map((w) => ({ w: norm(w.word), s: w.start, e: w.end })).filter((w) => w.w);
const secs = parseLyricSections(fs.readFileSync(opt('lyrics'), 'utf8'));
const lines = []; secs.forEach((s) => s.lines.forEach((t) => lines.push(t)));
const lw = []; // 가사 낱말
lines.forEach((t, li) => t.trim().split(/\s+/).forEach((raw) => { const w = norm(raw); if (w) lw.push({ w, li, n: Math.max(1, engWord(raw.replace(/['’]/g, ''))) }); }));

function lev(a, b) { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length]; }
const sim = (a, b) => a === b ? 1 : 1 - lev(a, b) / Math.max(a.length, b.length);
const N = lw.length, M = heard.length;
const S = Array.from({ length: N + 1 }, () => new Float64Array(M + 1)), B = Array.from({ length: N + 1 }, () => new Uint8Array(M + 1));
for (let i = 1; i <= N; i++) { S[i][0] = -i; B[i][0] = 1; }
for (let j = 1; j <= M; j++) { S[0][j] = -0.3 * j; B[0][j] = 2; }   // 받아 적기에만 있는 낱말(헛들음)은 덜 깎음
for (let i = 1; i <= N; i++) for (let j = 1; j <= M; j++) {
  const s = sim(lw[i - 1].w, heard[j - 1].w), m = S[i - 1][j - 1] + (s >= 0.75 ? 2 * s : -1);
  const up = S[i - 1][j] - 1, left = S[i][j - 1] - 0.3;
  if (m >= up && m >= left) { S[i][j] = m; B[i][j] = 0; } else if (up >= left) { S[i][j] = up; B[i][j] = 1; } else { S[i][j] = left; B[i][j] = 2; }
}
const at = new Array(N).fill(null);
for (let i = N, j = M; i > 0 || j > 0;) {
  const b = B[i][j];
  if (i > 0 && j > 0 && b === 0) { if (sim(lw[i - 1].w, heard[j - 1].w) >= 0.75) at[i - 1] = heard[j - 1]; i--; j--; } else if (i > 0 && (j === 0 || b === 1)) i--; else j--;
}
// 짝 없는 낱말: 앞뒤 짝 사이를 고르게
const ws = lw.map((x, k) => at[k] ? { s: at[k].s, e: at[k].e, ok: 1 } : null);
for (let k = 0; k < N; k++) if (!ws[k]) {
  let a = k - 1; while (a >= 0 && !ws[a]?.ok) a--; let b = k + 1; while (b < N && !ws[b]?.ok) b++;
  const t0 = a >= 0 ? ws[a].e : (b < N ? Math.max(0, ws[b].s - (b - k) * 0.4) : 0), t1 = b < N ? ws[b].s : t0 + (k - a) * 0.4;
  const span = b - a; const p = (k - a) / span, q = (k - a + 1) / span;
  ws[k] = { s: t0 + (t1 - t0) * p, e: t0 + (t1 - t0) * q, ok: 0 };
}
const out = []; let matchedAll = 0;
lines.forEach((t, li) => {
  const idx = lw.map((x, k) => k).filter((k) => lw[k].li === li);
  const starts = [], ends = []; let matched = 0;
  for (const k of idx) { const { s, e, ok } = ws[k]; matched += ok; const n = lw[k].n; for (let q = 0; q < n; q++) { starts.push(+(s + (e - s) * q / n).toFixed(3)); ends.push(+(s + (e - s) * (q + 1) / n).toFixed(3)); } }
  matchedAll += matched;
  out.push({ s: starts[0], e: ends[ends.length - 1], starts, ends, matched, ratio: +(matched / Math.max(1, idx.length)).toFixed(3) });
});
const stats = { words: N, matched: matchedAll, ratio: +(matchedAll / N).toFixed(3) };
fs.writeFileSync(opt('out', 'lyric_timing.json'), JSON.stringify({ version: 1, mode: 'en-words', source: opt('words'), lines: out, stats }, null, 1));
console.log(`맞은 낱말 ${(stats.ratio * 100).toFixed(1)}% (${matchedAll}/${N}) · 절반도 못 맞은 줄 ${out.filter((l) => l.ratio < 0.5).length}개`);
if (opt('report')) fs.writeFileSync(opt('report'), ['# 영어 가사 시각 보고', '', `맞은 낱말 ${(stats.ratio * 100).toFixed(1)}%`, '', '| 줄 | 가사 | 맞음 | 시각 |', '|---|---|---|---|',
  ...out.map((l, i) => `| ${i + 1} | ${lines[i]} | ${Math.round(l.ratio * 100)}% | ${l.s.toFixed(2)} ~ ${l.e.toFixed(2)} |`)].join('\n') + '\n');
