// Cotton Sky 4인 줄별 멤버 배분 JSON 만들기 (규칙 → lyrics/cotton_멤버배분.json). 만든 뒤 파일을 직접 고쳐도 된다.
//   node tools/yue2-assign-cotton.mjs --abc 공용악보.abc --lyrics lyrics/cotton_원문.txt --out lyrics/cotton_멤버배분.json
// 멤버 코드: M 메인(c) · S1 서브(a) · S2 포인트(f) · W 속삭임(e)   — 괄호는 1단계 시험 조건 이름
// 줄 항목: { lead:'S1', with:['W'] } — lead 가 그 줄의 주인공(화면 색·이름), with 는 같이 겹쳐 부르는 멤버(작은 소리)
// 규칙(사용자 취향: 메인은 크게, 나머지는 후렴에서 코러스처럼 작게 / c 가 가장 잘 부름 / a·f 는 개성 / e 는 속삭임)
//   인트로·아웃트로: 메인 + 겹침   벌스1: 서브→포인트→메인   벌스2: 포인트→서브→메인
//   세 번째 벌스(브릿지 역할 8줄): 속삭임 4줄 → 메인 → 포인트 → 메인(겹침) 2줄
//   후렴: 메인이 이끌고, 훅 줄에만 서브(·마지막 후렴은 포인트도) 겹침, 끝 줄(들)은 전원
import fs from 'node:fs';
import { parseAbc } from '../app/js/abcnotes.js';
import { lyricPlan, parseLyricSections } from '../app/js/lyrics.js';

const args = process.argv.slice(2);
const opt = (n, d = '') => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const abcFile = opt('abc'), out = opt('out', 'cotton_멤버배분.json'), lyricFile = opt('lyrics');
if (!abcFile || !lyricFile) { console.error('사용법: node tools/yue2-assign-cotton.mjs --abc 악보.abc --lyrics 가사.txt --out 배분.json'); process.exit(1); }

const MEMBERS = [
  { id: 'M', name: '메인', stem: 'main_c', color: '#ff7aa8' },
  { id: 'S1', name: '서브', stem: 'sub_a', color: '#6cc8ff' },
  { id: 'S2', name: '포인트', stem: 'pt_f', color: '#ffd166' },
  { id: 'W', name: '속삭임', stem: 'whisper_e', color: '#b69cff' },
];
const plan = lyricPlan(parseAbc(fs.readFileSync(abcFile, 'utf8')));
const lyr = parseLyricSections(fs.readFileSync(lyricFile, 'utf8'));
const nth = { verse: 0, chorus: 0 };
const sections = plan.map((sec, si) => {
  const key = sec.name, k = nth[key] !== undefined ? nth[key]++ : 0, n = sec.lines.length;
  const lines = sec.lines.map((_, i) => {
    const text = (lyr[si] && lyr[si].lines[i]) || '';
    if (key === 'intro') return { lead: 'M', with: ['S1', 'W'] };
    if (key === 'outro') return { lead: 'M', with: ['S1', 'S2', 'W'] };
    if (key === 'verse' && k === 0) return { lead: ['S1', 'S2', 'M'][Math.floor(i / 2)], with: [] };
    if (key === 'verse' && k === 1) return { lead: ['S2', 'S1', 'M'][Math.floor(i / 2)], with: [] };
    if (key === 'verse') {                       // 세 번째 벌스 = 브릿지 역할
      if (i < 4) return { lead: 'W', with: [] };
      if (i === 4) return { lead: 'M', with: [] };
      if (i === 5) return { lead: 'S2', with: [] };
      return { lead: 'M', with: ['S1', 'W'] };
    }
    if (key === 'chorus') {
      const allLast = (k === 0 && i === n - 1) || (k >= 1 && i >= n - 3);
      const hook = /^Cotton sky, 말랑말랑/i.test(text);
      if (allLast) return { lead: 'M', with: ['S1', 'S2', 'W'] };
      if (hook) return { lead: 'M', with: k === 2 ? ['S1', 'S2'] : ['S1'] };
      return { lead: 'M', with: [] };
    }
    return { lead: 'M', with: [] };
  });
  return { tag: sec.tag, lines };
});
fs.writeFileSync(out, JSON.stringify({ version: 1, note: '줄 순서는 가사 파일의 줄 순서(쉬는 2마디 제외)와 같다. lead=주인공, with=겹침', members: MEMBERS, sections }, null, 1) + '\n');
console.log(`배분 ${sections.reduce((a, s) => a + s.lines.length, 0)}줄 → ${out}`);
for (const s of sections) console.log(`  [${s.tag}] ${s.lines.map((l) => l.lead + (l.with.length ? '+' + l.with.length : '')).join(' ')}`);
