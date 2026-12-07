// 가사를 바꿨을 때, 곡의 멜로디(ABC)를 가사 음절 수에 맞게 "조금" 고친다 — 가사는 그대로 두고 음표 수만 늘리거나 줄인다.
//   node tools/abc-fit-lyrics.mjs --abc 악보.abc --lyrics 가사.txt --out 고친악보.abc [--lyrics-out 가창용가사.txt]
// 규칙: 가수 파트를 구간(% 이름)별로 2마디씩 묶어 줄 칸으로 보고, 칸마다 가사 음절 수와 음표 수를 같게 만든다.
//   음표가 많으면 → 붙어 있는 가장 짧은 두 음표를 하나로 합친다(앞 음의 높이, 길이는 합).  음표가 모자라면 → 가장 긴 음표를 둘로 나눈다(같은 높이).
//   구간의 가사 줄 수가 칸 수의 2배면(후렴이 "16음 한 줄 + 쉼" 형태) 가사 두 줄을 한 줄로 이어 붙인다. 가사가 없는 구간(인트로·간주·아웃트로)의 가수 음은 쉼표로 바꾼다.
//   붙임줄(-)로 이어진 음, 마디를 넘는 음은 건드리지 않는다. 결과는 parseAbc 로 다시 읽어 줄마다 음 수가 가사와 같은지 점검한다.
// 한계: 멜로디가 조금 달라진다(합치거나 나눈 곳만). 그 곡을 만든 AI 목소리·반주는 새로 만들어지므로 완전히 같지는 않다.
import fs from 'node:fs';
import { parseAbc } from '../app/js/abcnotes.js';
import { parseLyricSections, lineSyllables } from '../app/js/lyrics.js';

const args = process.argv.slice(2);
const opt = (n, d = '') => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const abcFile = opt('abc'), lyricFile = opt('lyrics'), outFile = opt('out'), lyricOut = opt('lyrics-out');
if (!abcFile || !lyricFile || !outFile) { console.error('사용법: node tools/abc-fit-lyrics.mjs --abc 악보.abc --lyrics 가사.txt --out 고친악보.abc [--lyrics-out 가창용가사.txt]'); process.exit(1); }

const src = fs.readFileSync(abcFile, 'utf8').replace(/\r\n/g, '\n').split('\n');
const lyr = parseLyricSections(fs.readFileSync(lyricFile, 'utf8'));
const RE = /"[^"]*"|[\^_=]*[A-Ga-g][,']*\d*-?|z\d*|Z\d*|\s+/g;

// ── 가수 줄 읽기
const sections = []; let cur = null, voice = null;
src.forEach((raw, li) => {
  const t = raw.trim();
  if (t.startsWith('% ')) { cur = { name: t.slice(2).trim(), rows: [] }; sections.push(cur); voice = null; return; }
  const v = /^V:\s*(\S+)/.exec(t); if (v) { voice = v[1]; return; }
  if (voice !== 'Vocal' || !t || /^[A-Za-z]:/.test(t) || t.startsWith('%') || !cur) return;
  const bars = [];
  for (const bs of t.replace(/\|\s*$/, '').split('|')) {
    const toks = []; let used = '';
    for (const m of bs.matchAll(RE)) {
      const s = m[0]; used += s;
      if (s.startsWith('"') || /^\s+$/.test(s)) toks.push({ k: 'x', s });
      else if (s[0] === 'z') toks.push({ k: 'r', d: +s.slice(1) || 1 });
      else if (s[0] === 'Z') toks.push({ k: 'Z', n: +s.slice(1) || 1 });
      else { const mm = /^([\^_=]*[A-Ga-g][,']*)(\d*)(-?)$/.exec(s); toks.push({ k: 'n', p: mm[1], d: +mm[2] || 1, tie: mm[3] === '-' }); }
    }
    if (used !== bs) throw new Error('이 마디를 읽지 못했어요(지원하지 않는 표기): ' + bs);
    bars.push(toks);
  }
  cur.rows.push({ li, bars });
});

const num = (n) => (n === 1 ? '' : String(n));
const tokStr = (t) => (t.k === 'x' ? t.s : t.k === 'r' ? 'z' + num(t.d) : t.k === 'Z' ? 'Z' + num(t.n) : t.p + num(t.d) + (t.tie ? '-' : ''));
const serialize = (bars) => bars.map((toks) => toks.map(tokStr).join('')).join('|') + '|';

// 구간의 마디 목록(Z n 은 n 마디 쉼으로 펼침). 각 마디: { toks(참조) } , cont 표시(앞 음이 붙임줄이면 이 음은 새 음절이 아님)
function flatBars(sec) {
  const out = []; let prevTie = false;
  for (const row of sec.rows) for (const toks of row.bars) {
    if (toks.length === 1 && toks[0].k === 'Z') { for (let k = 0; k < toks[0].n; k++) out.push({ toks: [], z: true }); continue; }
    for (const t of toks) if (t.k === 'n') { t.cont = prevTie; prevTie = t.tie; }
    out.push({ toks });
  }
  return out;
}

const log = [];
sections.forEach((sec, si) => {
  const bars = flatBars(sec), L = lyr[si];
  const windows = []; for (let b = 0; b < bars.length; b += 2) windows.push(bars.slice(b, b + 2));
  const notesOf = (w) => w.flatMap((bar) => bar.toks.filter((t) => t.k === 'n' && !t.cont));
  const need = windows.filter((w) => notesOf(w).length > 0);
  const tag = L ? L.tag : sec.name;
  if (!L || !L.lines.length) {                                    // 가사 없는 구간: 가수 음을 쉼표로
    let n = 0; for (const w of windows) for (const bar of w) bar.toks.forEach((t, i) => { if (t.k === 'n') { bar.toks[i] = { k: 'r', d: t.d }; n++; } });
    if (n) log.push(`[${tag}] 가사가 없어서 가수 음 ${n}개를 쉼표로`);
    return;
  }
  let lines = L.lines;
  if (lines.length === need.length * 2) { lines = []; for (let i = 0; i < L.lines.length; i += 2) lines.push(L.lines[i] + ' ' + L.lines[i + 1]); log.push(`[${tag}] 가사 두 줄씩 ${need.length}줄로 이어 붙임`); }
  if (lines.length !== need.length) { log.push(`⚠ [${tag}] 가사 줄 수 ${L.lines.length}줄 ↔ 악보 칸 ${need.length}칸을 맞출 수 없어요`); return; }
  L.fit = lines;
  need.forEach((w, k) => {
    const want = lineSyllables(lines[k]); let have = notesOf(w).length, merged = 0, split = 0;
    while (have > want) {                                         // 합치기
      let best = null;
      for (const bar of w) for (let i = 0; i + 1 < bar.toks.length; i++) { const a = bar.toks[i], b = bar.toks[i + 1]; if (a.k !== 'n' || b.k !== 'n' || a.tie || a.cont || b.cont || b.tie) continue; const sum = a.d + b.d; if (!best || sum < best.sum) best = { bar, i, sum }; }
      if (!best) { log.push(`⚠ [${tag}] ${k + 1}번째 줄: 합칠 음표가 없어요`); break; }
      best.bar.toks[best.i].d = best.sum; best.bar.toks.splice(best.i + 1, 1); have--; merged++;
    }
    while (have < want) {                                         // 나누기
      let best = null;
      for (const bar of w) for (let i = 0; i < bar.toks.length; i++) { const a = bar.toks[i]; if (a.k !== 'n' || a.tie || a.cont || a.d < 2) continue; if (!best || a.d > best.d) best = { bar, i, d: a.d }; }
      if (!best) { log.push(`⚠ [${tag}] ${k + 1}번째 줄: 나눌 음표가 없어요`); break; }
      const a = best.bar.toks[best.i], d1 = Math.ceil(a.d / 2), d2 = a.d - d1; a.d = d1; best.bar.toks.splice(best.i + 1, 0, { k: 'n', p: a.p, d: d2, tie: false }); have++; split++;
    }
    if (merged || split) log.push(`[${tag}] ${k + 1}번째 줄 "${lines[k].slice(0, 12)}…": 음 ${notesOf(w).length - split + merged}→${want} (${merged ? `합침 ${merged}` : ''}${split ? `나눔 ${split}` : ''})`);
  });
});

// ── 다시 쓰기
const out = src.slice();
for (const sec of sections) for (const row of sec.rows) out[row.li] = serialize(row.bars);
fs.writeFileSync(outFile, out.join('\n'));

// ── 점검
const a = parseAbc(fs.readFileSync(outFile, 'utf8')); let bad = 0;
a.sections.forEach((sec, si) => {
  const L = lyr[si]; if (!L) return;
  const exp = []; for (let b = 0; b < sec.slots.length; b += 2) { const n = (sec.slots[b] || 0) + (sec.slots[b + 1] || 0); if (n > 0) exp.push(n); }
  const lines = L.fit || L.lines;
  if (!L.lines.length) { if (exp.length) { console.log(`⚠ [${L.tag}] 가사가 없는데 가수 음이 남음`); bad++; } return; }
  if (exp.length !== lines.length) { console.log(`⚠ [${L.tag}] 줄 수 ${lines.length} / 칸 ${exp.length}`); bad++; return; }
  lines.forEach((ln, k) => { if (lineSyllables(ln) !== exp[k]) { console.log(`⚠ [${L.tag}] ${k + 1}번째 줄 "${ln}": 가사 ${lineSyllables(ln)}음절 / 악보 ${exp[k]}음`); bad++; } });
});
const before = parseAbc(fs.readFileSync(abcFile, 'utf8'));
console.log(log.join('\n'));
console.log(`\n가수 음 ${before.voices.Vocal.length}개 → ${a.voices.Vocal.length}개 · ${a.bars}마디 · ${bad ? `⚠ 맞지 않는 곳 ${bad}곳` : '✔ 모든 줄의 음 수가 가사 음절 수와 같음'}`);
if (lyricOut) {
  const txt = lyr.map((s) => `[${s.tag}]\n${(s.fit || s.lines).join('\n')}${(s.fit || s.lines).length ? '\n' : ''}`).join('\n');
  fs.writeFileSync(lyricOut, txt);
  console.log('가창용 가사 저장: ' + lyricOut);
}
console.log('악보 저장: ' + outFile);
