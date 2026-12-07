// 음성 인식 결과(Whisper 낱말 시각)와 우리 가사를 맞춰 줄별·음절별 시각(lyric_timing.json)을 만든다.
//   node tools/ai-song-lyric-timing.mjs --words a.json[,b.json,…] --lyrics 가사.txt --out lyric_timing.json [--report 보고.md]
// 방법: 들린 글자(낱말 안 글자는 낱말 구간을 고르게 나눔)와 가사 글자를 편집거리(동적계획법)로 짝지어, 가사 음절마다 "소리에서 들린 시각"을 붙인다.
//       짝이 없는 음절은 앞뒤 짝 사이를 직선으로 채운다. 여러 인식 결과를 주면 가사와 가장 많이 맞은 것을 쓴다.
// --free: AI 가 가사를 건너뛰거나 되풀이해도 되도록, 들린 순서대로 "어느 가사 줄을 불렀나"를 줄 단위로 찾는다(건너뛴 줄은 빠지고, 되풀이한 줄은 여러 번 나온다).
// 결과: { version, mode, source, lines:[{ src(가사 줄 번호), s, e, starts:[음절 시작 초], ends:[음절 끝 초], matched, ratio }], stats } — 시간은 음원 시각(초)
import fs from 'node:fs';
import { parseLyricSections, engWord } from '../app/js/lyrics.js';

const args = process.argv.slice(2);
const FREE = args.includes('--free');
const opt = (n, d = '') => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const wordFiles = opt('words').split(',').filter(Boolean), lyricFile = opt('lyrics'), out = opt('out', 'lyric_timing.json'), reportFile = opt('report');
if (!wordFiles.length || !lyricFile) { console.error('사용법: node tools/ai-song-lyric-timing.mjs --words a.json,b.json --lyrics 가사.txt --out lyric_timing.json'); process.exit(1); }

const isH = (c) => /[가-힣]/.test(c);
// 가사 음절 스트림 (한글만 센다 — 앱의 lineTokens 와 같은 규칙)
const secs = parseLyricSections(fs.readFileSync(lyricFile, 'utf8'));
const lyr = []; const lineOf = []; let lineNo = 0; const lineSyl = [];
// 영어 낱말은 음절 어림만큼 '*'(아무 글자나 맞음)로 센다 — 앱의 줄 음절 수(lineSyllables)와 같은 규칙이라 시각 배열 길이가 앱 토큰과 맞는다
for (const sec of secs) for (const ln of sec.lines) {
  const arr = [];
  for (const w of ln.trim().split(/\s+/)) { if (/[가-힣]/.test(w)) for (const c of w) { if (isH(c)) arr.push(c); } else if (/[A-Za-z]/.test(w)) for (let k = 0; k < Math.max(1, engWord(w.replace(/['’]/g, ''))); k++) arr.push('*'); }
  lineSyl.push(arr.length); for (const ch of arr) { lyr.push(ch); lineOf.push(lineNo); } lineNo++;
}
const eq = (a, b) => a === '*' || (a === b && b !== '?');
const LEN = lyr.length;
const lineChars = []; { let q = 0; for (let l = 0; l < lineSyl.length; l++) { lineChars.push(lyr.slice(q, q + lineSyl[l])); q += lineSyl[l]; } }

const EN = { ai: '에이아이', gpu: '지피유', ad: '에이디' };
function heard(file) {
  const d = JSON.parse(fs.readFileSync(file, 'utf8')), ch = [], tm = [];
  for (const s of d.segments) for (const w of s.words) {
    let txt = w.word.trim(); const low = txt.toLowerCase().replace(/[^a-z]/g, ''); if (EN[low]) txt = EN[low];
    let hs = [...txt].filter(isH);
    if (!hs.length && /[A-Za-z]/.test(txt)) hs = Array.from({ length: Math.max(1, engWord(txt.replace(/[^A-Za-z']/g, ''))) }, () => '?');   // 영어로 인식된 낱말: 아무 글자 자리
    if (!hs.length) continue;
    const dur = Math.max(0.05, w.end - w.start);
    hs.forEach((c, k) => { ch.push(c); tm.push({ s: w.start + (dur * k) / hs.length, e: w.start + (dur * (k + 1)) / hs.length }); });
  }
  return { ch, tm, name: d.name || file };
}
// 편집거리 정렬: 가사 i ↔ 들린 j. 점수 일치 +2, 다름 −1, 빠짐 −1.
function align(a, b) {
  const n = a.length, m = b.length, W = m + 1, sc = new Int32Array((n + 1) * W), tb = new Uint8Array((n + 1) * W);
  for (let i = 1; i <= n; i++) { sc[i * W] = -i; tb[i * W] = 1; }
  for (let j = 1; j <= m; j++) { sc[j] = -j; tb[j] = 2; }
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    const d = sc[(i - 1) * W + j - 1] + (eq(a[i - 1], b[j - 1]) ? 2 : -1), u = sc[(i - 1) * W + j] - 1, l = sc[i * W + j - 1] - 1;
    let best = d, t = 0; if (u > best) { best = u; t = 1; } if (l > best) { best = l; t = 2; }
    sc[i * W + j] = best; tb[i * W + j] = t;
  }
  const map = new Int32Array(n).fill(-1); let i = n, j = m;
  while (i > 0 || j > 0) { const t = i === 0 ? 2 : j === 0 ? 1 : tb[i * W + j]; if (t === 0) { map[i - 1] = j - 1; i--; j--; } else if (t === 1) i--; else j--; }
  return map;
}


// ── 자유 해독: 들린 글자열을 가사 줄(아무 순서·되풀이 가능)로 나눈다.
function lineAlign(a, b, p, extra) {           // a: 가사 줄 글자, b: 들린 글자 전체, p: 시작 위치. 들린 쪽 끝은 자유(± extra)
  const n = a.length, mmax = Math.min(b.length - p, n + extra), W = mmax + 1, sc = new Int32Array((n + 1) * W), tb = new Uint8Array((n + 1) * W);
  for (let i = 1; i <= n; i++) { sc[i * W] = -i; tb[i * W] = 1; }
  for (let j = 1; j <= mmax; j++) { sc[j] = -j; tb[j] = 2; }
  for (let i = 1; i <= n; i++) for (let j = 1; j <= mmax; j++) {
    const d = sc[(i - 1) * W + j - 1] + (eq(a[i - 1], b[p + j - 1]) ? 2 : -1), u = sc[(i - 1) * W + j] - 1, l = sc[i * W + j - 1] - 1;
    let best = d, t = 0; if (u > best) { best = u; t = 1; } if (l > best) { best = l; t = 2; }
    sc[i * W + j] = best; tb[i * W + j] = t;
  }
  let jb = Math.max(1, n - extra), bs = -1e9; for (let j = Math.max(1, n - extra); j <= mmax; j++) if (sc[n * W + j] > bs) { bs = sc[n * W + j]; jb = j; }
  const map = new Int32Array(n).fill(-1); let i = n, j = jb, m = 0;
  while (i > 0 && j > 0) { const t = tb[i * W + j]; if (t === 0) { map[i - 1] = p + j - 1; if (eq(a[i - 1], b[p + j - 1])) m++; i--; j--; } else if (t === 1) i--; else j--; }
  return { exact: m, used: jb, map };
}
function decodeFree(h) {
  const M = h.ch.length, NL = lineChars.length, NEG = -1e9;
  const best = new Float64Array(M + 1).fill(NEG), from = new Array(M + 1).fill(null); best[0] = 0;
  for (let p = 0; p < M; p++) {
    if (best[p] === NEG) continue;
    if (best[p] - 0.3 > best[p + 1]) { best[p + 1] = best[p] - 0.3; from[p + 1] = { skip: true, p }; }
    const prevLine = from[p] && from[p].line !== undefined ? from[p].line : -2;
    for (let l = 0; l < NL; l++) {
      const a = lineChars[l]; if (a.length < 3) continue;
      const r = lineAlign(a, h.ch, p, 5), ratio = r.exact / a.length;
      if (ratio < 0.4) continue;
      const val = best[p] + 2 * r.exact - 0.5 * (a.length - r.exact) + (l === prevLine + 1 ? 0.8 : 0), q = p + r.used;
      if (val > best[q]) { best[q] = val; from[q] = { line: l, p, map: r.map, exact: r.exact }; }
    }
  }
  let q = M; while (q > 0 && best[q] === NEG) q--;
  const seq = []; while (q > 0 && from[q]) { const f = from[q]; if (!f.skip) seq.push({ ...f, q }); q = f.p; }
  return seq.reverse();
}

let best = null;
for (const f of wordFiles) {
  const h = heard(f), map = align(lyr, h.ch);
  let exact = 0, any = 0; for (let i = 0; i < LEN; i++) if (map[i] >= 0) { any++; if (eq(lyr[i], h.ch[map[i]])) exact++; }
  const r = { f, h, map, exact, any, ratio: exact / LEN };
  console.log(`${h.name}: 들린 글자 ${h.ch.length}개 · 가사 ${LEN}음절 · 글자가 같은 짝 ${exact}개 (${(r.ratio * 100).toFixed(1)}%)`);
  if (!best || r.ratio > best.ratio) best = r;
}
if (FREE) {
  // 들린 순서대로 줄 찾기: 인식 결과마다 해독해서 맞은 글자가 가장 많은 것을 쓴다
  let pick = null;
  for (const f of wordFiles) {
    const hh = heard(f), seq = decodeFree(hh), ex = seq.reduce((a, x) => a + x.exact, 0);
    console.log(`${hh.name}: 줄 ${seq.length}개를 찾음 · 맞은 글자 ${ex}개 (들린 글자의 ${(ex / hh.ch.length * 100).toFixed(1)}%)`);
    if (!pick || ex > pick.ex) pick = { hh, seq, ex };
  }
  const { hh, seq } = pick, flines = [];
  for (const it of seq) {
    const a = lineChars[it.line], n = a.length, st2 = new Array(n).fill(null), en2 = new Array(n).fill(null);
    for (let i = 0; i < n; i++) if (it.map[i] >= 0) { st2[i] = hh.tm[it.map[i]].s; en2[i] = hh.tm[it.map[i]].e; }
    for (let i = 0; i < n; i++) if (st2[i] === null) {
      let x = i - 1; while (x >= 0 && st2[x] === null) x--; let y = i + 1; while (y < n && st2[y] === null) y++;
      if (x >= 0 && y < n) { const k = (i - x) / (y - x); st2[i] = st2[x] + (st2[y] - st2[x]) * k; en2[i] = st2[i] + 0.1; }
      else if (x >= 0) { st2[i] = en2[x] + 0.05; en2[i] = st2[i] + 0.1; } else { st2[i] = st2[y] - 0.12 * (y - i); en2[i] = st2[i] + 0.1; }
    }
    for (let i = 1; i < n; i++) if (st2[i] < st2[i - 1]) st2[i] = st2[i - 1] + 0.02;
    for (let i = 0; i < n; i++) { const nx = i + 1 < n ? st2[i + 1] : st2[i] + 0.4; en2[i] = Math.min(Math.max(en2[i], st2[i] + 0.05), Math.max(st2[i] + 0.05, nx)); }
    flines.push({ src: it.line, s: +st2[0].toFixed(3), e: +en2[n - 1].toFixed(3), starts: st2.map((x) => +x.toFixed(3)), ends: en2.map((x) => +x.toFixed(3)), matched: it.exact, ratio: +(it.exact / n).toFixed(2) });
  }
  // 겹침 정리: 다음 줄이 시작하기 전에 끝나게
  for (let i = 0; i + 1 < flines.length; i++) if (flines[i].e > flines[i + 1].s) { flines[i].e = flines[i + 1].s; const L = flines[i]; L.ends = L.ends.map((x) => Math.min(x, L.e)); L.starts = L.starts.map((x) => Math.min(x, L.e - 0.02)); }
  const counts = new Array(lineChars.length).fill(0); flines.forEach((x) => counts[x.src]++);
  const skipped = counts.map((c, i) => (c === 0 && lineChars[i].length >= 3 ? i : -1)).filter((i) => i >= 0), repeated = counts.map((c, i) => (c > 1 ? i : -1)).filter((i) => i >= 0);
  const stats = { source: hh.name, mode: 'free', sungLines: flines.length, lyricLines: lineChars.length, skipped, repeated, matchRatio: +(flines.reduce((a, x) => a + x.matched, 0) / flines.reduce((a, x) => a + x.starts.length, 0)).toFixed(3) };
  fs.writeFileSync(out, JSON.stringify({ version: 2, mode: 'free', source: hh.name, lines: flines, stats }, null, 1) + '\n');
  console.log(`선택: ${hh.name} · 들린 줄 ${flines.length}개(가사는 ${lineChars.length}줄) · 건너뛴 가사 줄: ${skipped.map((x) => x + 1).join(',') || '없음'} · 되풀이된 줄: ${repeated.map((x) => x + 1).join(',') || '없음'} · 맞은 글자 ${(stats.matchRatio * 100).toFixed(1)}%`);
  if (reportFile) {
    const rows = flines.map((x, k) => `| ${k + 1} | ${x.src + 1} | ${x.s.toFixed(2)} ~ ${x.e.toFixed(2)} | ${(x.ratio * 100).toFixed(0)}% | ${lineChars[x.src].join('').slice(0, 14)} |`);
    fs.writeFileSync(reportFile, `# 들린 순서대로 본 가사 (${hh.name})\n\n건너뛴 가사 줄(번호): ${skipped.map((x) => x + 1).join(', ') || '없음'}\n되풀이된 줄: ${repeated.map((x) => x + 1).join(', ') || '없음'}\n\n| 순서 | 가사 줄 번호 | 시각(초) | 글자 맞음 | 앞부분 |\n|---|---|---|---|---|\n${rows.join('\n')}\n`);
  }
  console.log('저장: ' + out);
  process.exit(0);
}
const { h, map } = best;
// 음절 시각: 짝이 있으면 그 시각, 없으면 앞뒤 짝 사이 직선(앞뒤가 없으면 가장 가까운 값)
const st = new Array(LEN).fill(null), en = new Array(LEN).fill(null);
for (let i = 0; i < LEN; i++) if (map[i] >= 0) { st[i] = h.tm[map[i]].s; en[i] = h.tm[map[i]].e; }
for (let i = 0; i < LEN; i++) if (st[i] === null) {
  let a = i - 1; while (a >= 0 && st[a] === null) a--; let b = i + 1; while (b < LEN && st[b] === null) b++;
  if (a >= 0 && b < LEN) { const k = (i - a) / (b - a); st[i] = st[a] + (st[b] - st[a]) * k; en[i] = st[i] + Math.max(0.06, (st[b] - st[a]) / (b - a) * 0.9); }
  else if (a >= 0) { st[i] = en[a] + 0.05 * (i - a); en[i] = st[i] + 0.12; } else { st[i] = st[b] - 0.15 * (b - i); en[i] = st[i] + 0.12; }
}
// 단조 증가 보정(앞 음절보다 앞서지 않게) + 끝은 다음 음절 시작을 넘지 않게
for (let i = 1; i < LEN; i++) if (st[i] < st[i - 1]) st[i] = st[i - 1] + 0.02;
for (let i = 0; i < LEN; i++) { const nx = i + 1 < LEN ? st[i + 1] : st[i] + 0.4; en[i] = Math.min(Math.max(en[i], st[i] + 0.05), Math.max(st[i] + 0.05, nx)); }
const lines = []; const per = [];
let p = 0;
for (let l = 0; l < lineSyl.length; l++) {
  const n = lineSyl[l], a = p, b = p + n; p = b;
  if (!n) { lines.push({ s: lines.length ? lines[lines.length - 1].e : 0, e: lines.length ? lines[lines.length - 1].e : 0, starts: [], ends: [], matched: 0 }); continue; }
  let matched = 0, exact = 0; for (let i = a; i < b; i++) if (map[i] >= 0) { matched++; if (eq(lyr[i], h.ch[map[i]])) exact++; }
  lines.push({ s: +st[a].toFixed(3), e: +en[b - 1].toFixed(3), starts: st.slice(a, b).map((x) => +x.toFixed(3)), ends: en.slice(a, b).map((x) => +x.toFixed(3)), matched: exact });
  per.push({ line: l, syl: n, exact, ratio: +(exact / n).toFixed(2) });
}
const stats = { source: h.name, matchRatio: +best.ratio.toFixed(3), lines: lines.length, weakLines: per.filter((x) => x.ratio < 0.5).map((x) => x.line) };
fs.writeFileSync(out, JSON.stringify({ version: 1, source: h.name, lines, stats }, null, 1) + '\n');
console.log(`선택: ${h.name} · 줄 ${lines.length}개 · 맞은 글자 ${(best.ratio * 100).toFixed(1)}% · 절반도 못 맞은 줄 ${stats.weakLines.length}개 ${stats.weakLines.length ? '(' + stats.weakLines.join(',') + ')' : ''}`);
if (reportFile) {
  const rows = per.map((x) => `| ${x.line + 1} | ${x.syl} | ${x.exact} | ${(x.ratio * 100).toFixed(0)}% | ${lines[x.line].s.toFixed(2)} ~ ${lines[x.line].e.toFixed(2)} |`);
  fs.writeFileSync(reportFile, `# 가사 시각 보고 (${h.name})\n\n전체 맞은 글자 ${(best.ratio * 100).toFixed(1)}%\n\n| 줄 | 음절 | 맞은 글자 | 비율 | 시각(초) |\n|---|---|---|---|---|\n${rows.join('\n')}\n`);
}
console.log('저장: ' + out);
