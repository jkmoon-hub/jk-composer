// 나레이션(랩풍) 시험 요청 만들기 — 한국어 대본을 한 음(E5)으로 평평한 악보에 줄마다 맞춰 넣고, 목소리·시드를 달리한 요청을 만든다.
//   node tools/yue2-narration.mjs --lyrics lyrics/narration_test.txt [--bpm 128] [--id narr] [--out yue2-queue-narration]
// 악보: 줄(두 마디) 하나가 대본 한 줄. 음절 11개 이상이면 8분음표(마디당 최대 8음), 10개 이하면 점8분음표(마디당 5음)로 깔고 나머지는 쉼표(숨 쉬는 자리).
//       음 높이는 전부 같아서(E5) 노래보다 말에 가깝게 나오게 한다. 코드는 Am7 – Fmaj7 – Cmaj7 – G 반복(A 단조).
// 왜: 모델이 쓴 멜로디를 따라 노래하면 말이 길게 늘어져 나레이션으로 쓰기 어렵다 → 평평한 박자 악보로 "말하듯 랩"이 되는지 시험(가설, 미검증).
import fs from 'node:fs';
import path from 'node:path';
import { parseAbc } from '../app/js/abcnotes.js';
import { parseLyricSections, lineSyllables } from '../app/js/lyrics.js';

const args = process.argv.slice(2);
const opt = (n, d = '') => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const lyricFile = opt('lyrics'), bpm = Math.round(+opt('bpm', 128)), id = opt('id', 'narr'), outDir = opt('out', 'yue2-queue-narration');
if (!lyricFile) { console.error('사용법: node tools/yue2-narration.mjs --lyrics 대본.txt [--bpm 128] [--id narr]'); process.exit(1); }

const text = fs.readFileSync(lyricFile, 'utf8').replace(/\r\n/g, '\n').trimEnd() + '\n';
const secs = parseLyricSections(text);
const CH = ['Am7', 'Fmaj7', 'Cmaj7', 'G'];
const NOTE = 'e';
let barNo = 0;

/** 한 마디: 음 n개를 d 단위(1/16)로 깔고 남는 자리는 쉼표 */
function bar(n, d) {
  const chord = `"${CH[barNo++ % 4]}"`;
  if (n <= 0) return `${chord}z16|`;
  const used = n * d;
  return chord + Array.from({ length: n }, () => NOTE + d).join('') + (used < 16 ? `z${16 - used}` : '') + '|';
}
/** 줄 하나(두 마디): 음절 수 → [첫 마디 음 수, 둘째 마디 음 수, 음 길이] */
function split(n) {
  if (n > 16) throw new Error(`한 줄이 16음절을 넘어요(${n}): 줄을 나눠 주세요`);
  if (n >= 11) return [Math.ceil(n / 2), Math.floor(n / 2), 2];
  const d = 3, a = Math.min(n, 5);
  return [a, n - a, d];
}

const out = ['X:1', 'T:', 'M:4/4', 'L:1/16', `Q:1/4=${bpm}`, 'V: Vocal clef=treble name="Vocal Melody" snm="Vocal"', 'V: Ins clef=treble name="Ins Melody" snm="Inst."', 'K:Am'];
const fixTag = (t) => t.toLowerCase().replace(/\s+/g, '-');
for (const sec of secs) {
  out.push('% ' + fixTag(sec.tag));
  if (!sec.lines.length) { out.push('V: Vocal', 'Z2|', 'V: Ins', 'Z2|'); continue; }
  if (sec.lines.length % 2) throw new Error(`[${sec.tag}] 줄 수가 홀수예요(${sec.lines.length}): 4마디 단위로 맞추려면 짝수 줄이 필요해요`);
  for (let i = 0; i < sec.lines.length; i += 2) {
    const bars = [];
    for (const ln of sec.lines.slice(i, i + 2)) { const [a, b, d] = split(lineSyllables(ln)); bars.push(bar(a, d), bar(b, d)); }
    out.push('V: Vocal', bars.join(''), 'V: Ins', 'Z4|');
  }
}
const abc = out.join('\n') + '\n';

// 점검: 악보를 다시 읽어 줄별 음 수와 대본 음절 수가 같은지
const parsed = parseAbc(abc);
let bad = 0;
parsed.sections.forEach((sec, si) => {
  const g = secs[si]; const pairs = [];
  for (let b = 0; b < sec.slots.length; b += 2) pairs.push((sec.slots[b] || 0) + (sec.slots[b + 1] || 0));
  const exp = pairs.filter((x) => x > 0);
  if (!g || exp.length !== g.lines.length) { console.log(`⚠ [${sec.name}] 줄 수 ${g ? g.lines.length : 0} / 악보 ${exp.length}`); bad++; return; }
  g.lines.forEach((ln, k) => { if (lineSyllables(ln) !== exp[k]) { console.log(`⚠ [${sec.name}] ${k + 1}번째 줄 "${ln}": ${lineSyllables(ln)}음절 / 악보 ${exp[k]}음`); bad++; } });
});
const totalSyl = secs.reduce((a, s) => a + s.lines.reduce((x, l) => x + lineSyllables(l), 0), 0);
const sec = parsed.bars * 4 * 60 / bpm;
console.log(`나레이션 악보: ${parsed.bars}마디 · 약 ${sec.toFixed(0)}초 · 대본 ${secs.reduce((a, s) => a + s.lines.length, 0)}줄 ${totalSyl}음절 · ${bad ? `⚠ 맞지 않는 줄 ${bad}건` : '✔ 모든 줄이 악보와 맞음'}`);

const BASE = `calm spoken-word rap, speaking voice not singing, steady monotone flow, clear articulation of every word, Korean lyrics, lo-fi hip hop beat, soft piano chords, minimal drums, ${bpm} BPM`;
const VARIANTS = [
  { name: 'fem_s2031', seed: 2031, cfg: null, style: `female rapper, ${BASE}`, note: '여성 · 시드 2031' },
  { name: 'fem_s2032', seed: 2032, cfg: null, style: `female rapper, ${BASE}`, note: '여성 · 시드 2032' },
  { name: 'male_s2031', seed: 2031, cfg: null, style: `male rapper, calm deep voice, ${BASE}`, note: '남성 · 시드 2031' },
  { name: 'fem_cfg12', seed: 2031, cfg: 1.2, style: `female rapper, ${BASE}`, note: '여성 · 시드 2031 · cfg 1.2(문장 지시를 더 따름)' },
];
const root = path.join(outDir, id);
fs.rmSync(root, { recursive: true, force: true, maxRetries: 15, retryDelay: 300 });
for (const v of VARIANTS) {
  const dir = path.join(root, v.name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'request.json'), JSON.stringify({ style: v.style, lyrics: text, cot: 'melody', seed: v.seed, abc, cfg_scale: v.cfg, id: `${id}-${v.name}` }, null, 2) + '\n');
}
fs.writeFileSync(path.join(root, 'score.abc'), abc);
fs.writeFileSync(path.join(root, '조건표.md'), '# 나레이션(랩풍) 시험 조건\n\n' + VARIANTS.map((v, i) => `${i + 1}. \`${v.name}\` — ${v.note}`).join('\n') + `\n\n공통: cot=melody, 한 음(E5) 평평한 악보 ${parsed.bars}마디 ${bpm}BPM, 대본 ${lyricFile}\n`);
console.log(`요청 ${VARIANTS.length}개 → ${root}\n` + VARIANTS.map((v) => `  ${v.name.padEnd(11)} ${v.note}`).join('\n'));
