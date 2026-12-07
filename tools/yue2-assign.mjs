// Velvet 5인조 줄별 멤버 배분 JSON 만들기 (규칙 → lyrics/velvet5_멤버배분.json). 만든 뒤 파일을 직접 고쳐도 된다.
//   node tools/yue2-assign.mjs --abc 공용악보.abc --out lyrics/velvet5_멤버배분.json
// 멤버 코드: M 메인(c) · S1 서브1(e) · S2 서브2(d) · B 저음(b) · R 랩(f)  — 괄호는 시험 조건(곡) 이름
// 줄 항목: { lead:'S1', with:['S2'] }  — lead 가 그 줄의 주인공(화면 색·이름), with 는 같이 겹쳐 부르는 멤버(작은 소리)
import fs from 'node:fs';
import { parseAbc } from '../app/js/abcnotes.js';
import { lyricPlan, parseLyricSections } from '../app/js/lyrics.js';

const args = process.argv.slice(2);
const opt = (n, d = '') => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const abcFile = opt('abc'), out = opt('out', 'velvet5_멤버배분.json'), lyricFile = opt('lyrics');
// 겹침(코러스) 멤버: 분리 보컬에 남은 소리가 적은 멤버만 쓴다(측정: 서브1(e)·저음(b) 깨끗, 서브2(d)·랩은 남은 소리가 많음). 기본 S1,B. 후렴 겹침은 훅 줄("Velvet signal …")과 끝줄에만.
const LAYERS = (opt('layers', 'S1,B') || '').split(',').filter(Boolean);
const lyr = lyricFile ? parseLyricSections(fs.readFileSync(lyricFile, 'utf8')) : null;
if (!abcFile) { console.error('사용법: node tools/yue2-assign.mjs --abc 공용악보.abc --out 배분.json'); process.exit(1); }

const MEMBERS = [
  { id: 'M', name: '메인', stem: 'sub1_c', color: '#ff7aa8' },      // 사용자 선택(2026-11-08): c 가 메인 보컬 같음 → c 를 메인으로
  { id: 'S1', name: '서브1', stem: 'main_e', color: '#6cc8ff' },   // 이전 메인(e)은 서브로 내림
  { id: 'S2', name: '서브2', stem: 'sub2_d', color: '#ffd166' },
  { id: 'B', name: '저음', stem: 'low_b', color: '#b69cff' },
  { id: 'R', name: '랩', stem: 'rap_f', color: '#5eead4' },
];
const ALL = ['M', 'S1', 'S2', 'B', 'R'];
const plan = lyricPlan(parseAbc(fs.readFileSync(abcFile, 'utf8')));
const nth = { verse: 0, chorus: 0, bridge: 0 };
const sec_i = (sec) => plan.indexOf(sec);
const sections = plan.map((sec) => {
  const key = sec.name; const k = nth[key] !== undefined ? nth[key]++ : 0;
  const n = sec.lines.length;
  const lines = sec.lines.map((_, i) => {
    if (key === 'intro') return { lead: 'M', with: LAYERS };                                  // 구호: 깨끗한 겹침 멤버만
    if (key === 'verse') {                                                                   // 서브·서브·저음·메인 순으로 두 줄씩 (2절은 서브 순서를 바꿈)
      const order = k === 0 ? ['S1', 'S2', 'B', 'M'] : ['S2', 'S1', 'B', 'M'];
      return { lead: order[Math.floor(i / 2)], with: [] };
    }
    if (key === 'bridge') return k === 1 && i === n - 1 ? { lead: 'M', with: LAYERS } : { lead: 'R', with: [] };   // 랩, 2절 브릿지 마지막 줄은 메인+겹침
    if (key === 'chorus') {
      const allLast = (k === 0 && i === n - 1) || (k === 1 && i >= n - 3) || k === 2;     // 후렴1 끝줄, 후렴2 끝 3줄, 마지막 후렴 전부는 전원
      const text = lyr && lyr[sec_i(sec)] && lyr[sec_i(sec)].lines[i] || '';
      const hook = /^Velvet signal/i.test(text);                                             // 훅 줄에만 겹침(가사 파일을 안 주면 모든 줄)
      return { lead: 'M', with: (allLast || hook || !lyr) ? LAYERS : [] };
    }
    return { lead: 'M', with: [] };
  });
  return { tag: sec.tag, lines };
});
fs.writeFileSync(out, JSON.stringify({ version: 1, note: '줄 순서는 가사 파일의 줄 순서(쉬는 2마디 제외)와 같다. lead=주인공, with=겹침', members: MEMBERS, sections }, null, 1) + '\n');
console.log(`배분 ${sections.reduce((a, s) => a + s.lines.length, 0)}줄 → ${out}`);
for (const s of sections) console.log(`  [${s.tag}] ${s.lines.map((l) => l.lead + (l.with.length ? '+' + l.with.length : '')).join(' ')}`);
