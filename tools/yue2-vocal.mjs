// 가사 입히기 요청 만들기 — 가수 파트가 있는 악보 + 가사 파일 → YuE2 요청(request.json)
//   ① 곡 파일로:  node tools/yue2-vocal.mjs songs/곡.json --lyrics 가사.txt [--lyrics 다른가사.txt …] [옵션]
//   ② 악보로:     node tools/yue2-vocal.mjs --abc 악보.abc --lyrics 가사.txt [옵션]   (YuE2 가 쓴 악보처럼 곡 파일이 없을 때)
// 가사 파일에는 구간 태그([Intro] [Verse] [Pre-Chorus] [Chorus] [Interlude] [Outro] …)와 줄이 들어 있어야 한다. 태그 순서는 악보의 "% 구간" 순서와 같아야 한다.
// 줄은 2마디마다 한 줄이 기본이다(두 마디가 통째로 쉬는 줄은 가사 줄이 없다). 도구가 멜로디의 음 수와 가사 음절 수를 대조해서 맞지 않는 줄을 알려 준다.
//   한글: 글자(음절) 수 / 영어: 사전 없이 모음 덩어리로 세는 어림 계산(예외 단어 목록 있음 — 틀렸다고 나오면 직접 세어 보고, 맞으면 무시해도 된다).
// 가사를 여러 개 주면(예: 표준 표기 / 가창 발음 표기) 같은 시드로 각각 요청을 만들어 소리를 비교할 수 있다.
// 옵션
//   --names 이름1,이름2   요청 이름(영문 권장, 기본 v1,v2…)      --id 곡id (기본 song)
//   --voice "문구"        목소리 설명 (기본: female vocal, clear gentle voice, Korean lyrics) — 실존 가수 이름은 쓰지 않는다
//   --mood "문구"         영어 분위기 문구              --seed 2026       --cot melody|full|off (기본 melody)
//   --style "문구"        스타일 문장 전체를 직접 지정 (--abc 일 때 기본: voice + pop + 템포 낱말)
//   --out 폴더            대기열 폴더 (기본 yue2-queue-vocal)
import fs from 'node:fs';
import path from 'node:path';
import { loadSong } from './song-io.mjs';
import { abcSlots } from './abc-slots.mjs';
import { lineSyllables } from '../app/js/lyrics.js';
import { songToAbc, slotCounts, sectionTag } from '../app/js/abc.js';
import { styleFromSong } from '../app/js/yue2.js';

const args = process.argv.slice(2);
const all = (n) => args.flatMap((a, i) => (a === '--' + n && args[i + 1] ? [args[i + 1]] : []));
const opt = (n, d) => all(n)[0] ?? d;
const file = args.find((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--'));
const abcFile = opt('abc', '');
const lyricFiles = all('lyrics');
if ((!file && !abcFile) || !lyricFiles.length) { console.error('사용법: node tools/yue2-vocal.mjs 곡.json --lyrics 가사.txt  또는  --abc 악보.abc --lyrics 가사.txt  [--names a,b] [--seed 2026] [--style "..."]'); process.exit(1); }

const names = (opt('names', '') ? opt('names').split(',') : []).map((s) => s.trim());
const id = opt('id', 'song');
const seed = +opt('seed', 2026);
const cot = opt('cot', 'melody');
const voice = opt('voice', 'female vocal, clear gentle voice, Korean lyrics');

let abc, report, slots, song = null, title;
if (abcFile) {
  abc = fs.readFileSync(abcFile, 'utf8').replace(/\r\n/g, '\n');
  const a = abcSlots(abc);
  slots = a.slots; title = path.basename(abcFile);
  report = { bars: a.bars, sections: a.sections.map((s) => ({ name: s.name, start: s.start, bars: s.bars })), tempo: a.tempo };
} else {
  song = loadSong(file); title = song.title;
  ({ abc, report } = songToAbc(song, { mode: 'vocal' }));
  slots = slotCounts(song);
}

// 가사 파일 읽기: [{tag, lines[]}]
function parseLyrics(text) {
  const secs = []; let cur = null;
  for (const l of text.replace(/\r\n/g, '\n').split('\n')) {
    const m = /^\[(.+)\]\s*$/.exec(l);
    if (m) { cur = { tag: m[1], lines: [] }; secs.push(cur); } else if (l.trim() && cur) cur.lines.push(l.trim());
  }
  return secs;
}
const hangul = (s) => (s.match(/[가-힣]/g) || []).length;

function check(secs, label) {
  const problems = [];
  if (secs.length !== report.sections.length) problems.push(`구간 수가 달라요: 가사 ${secs.length}개 / 악보 ${report.sections.length}개`);
  report.sections.forEach((sec, i) => {
    const g = secs[i]; if (!g) return;
    const want = sectionTag(sec.name);
    if (g.tag !== want) problems.push(`${i + 1}번째 구간 이름이 달라요: 가사 [${g.tag}] / 악보 [${want}]`);
    const bars = slots.slice(sec.start - 1, sec.start - 1 + sec.bars);
    const pairs = []; for (let b = 0; b < bars.length; b += 2) pairs.push(bars.slice(b, b + 2).reduce((a, x) => a + x, 0));
    const exp = pairs.filter((x) => x > 0);                // 두 마디가 통째로 쉬는 줄은 가사 줄이 없다
    const total = bars.reduce((a, x) => a + x, 0);
    if (total === 0) { if (g.lines.length) problems.push(`[${g.tag}] 구간은 가수가 부르지 않는 구간인데 가사가 있어요`); return; }
    if (g.lines.length !== exp.length) problems.push(`[${g.tag}] ${sec.start}~${sec.start + sec.bars - 1}마디: 줄 수 ${g.lines.length}줄 / 쉬지 않는 2마디 줄 ${exp.length}줄 필요`);
    g.lines.forEach((ln, k) => {
      if (exp[k] === undefined) return;
      const latin = /[A-Za-z]/.test(ln), n = lineSyllables(ln);
      if (n !== exp[k]) problems.push(`[${g.tag}] ${k + 1}번째 줄 "${ln}": ${n}음절${latin ? '(어림)' : ''} / 멜로디 ${exp[k]}음`);
    });
  });
  console.log(`  ${label}: ` + (problems.length ? `⚠ ${problems.length}건` : '✔ 모든 줄의 음절 수가 멜로디 음 수와 같아요'));
  for (const p of problems) console.log('     - ' + p);
  return problems;
}

const root = path.join(opt('out', 'yue2-queue-vocal'), id);
fs.mkdirSync(root, { recursive: true });
const style = opt('style', '') || (song ? `${voice}, ${styleFromSong(song, { vocal: true, mood: opt('mood', '') })}` : [voice, 'pop', opt('mood', ''), report.tempo ? (report.tempo <= 72 ? 'slow and gentle' : report.tempo <= 90 ? 'slow tempo' : report.tempo <= 110 ? 'mid-tempo' : 'upbeat') : ''].filter(Boolean).join(', '));
console.log(`곡 "${title}" · ${report.bars}마디 · 가수 멜로디 ${slots.reduce((a, x) => a + x, 0)}음 · 구간 ${report.sections.map((s) => `${s.name}[${s.start}~${s.start + s.bars - 1}]`).join(' ')}\n`);
let bad = 0; const made = [];
lyricFiles.forEach((lf, i) => {
  const text = fs.readFileSync(lf, 'utf8').replace(/\r\n/g, '\n').trimEnd() + '\n';
  const name = names[i] || `v${i + 1}`;
  const probs = check(parseLyrics(text), `${name} (${path.basename(lf)})`); bad += probs.length;
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  const request = { style, lyrics: text, cot, seed, abc, cfg_scale: null, id: `${id}-${name}` };
  fs.writeFileSync(path.join(dir, 'request.json'), JSON.stringify(request, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'score.abc'), abc);
  fs.writeFileSync(path.join(dir, 'lyrics.txt'), text);
  made.push(dir);
});
console.log(`\n스타일: ${style}\ncot ${cot} · 시드 ${seed} (모든 요청 같음 → 가사만 다르게 비교)`);
console.log('요청 파일:\n' + made.map((d) => '  ' + path.join(d, 'request.json')).join('\n'));
if (bad) console.log(`\n⚠ 확인할 줄이 ${bad}건 있어요. 그래도 요청은 만들었지만, 맞추는 편이 노래가 자연스러워요.`);
