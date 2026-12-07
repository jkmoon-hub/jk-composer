// 멤버별 보컬 요청 만들기 — 같은 악보·가사로 멤버마다 스타일·시드(·음높이)를 달리해 여러 번 생성한다 (5인조 걸그룹 시험).
//   node tools/yue2-members.mjs --abc 공용악보.abc --lyrics 가사.txt [--id velvet5] [--out yue2-queue-members] [--bpm 125]
// 멤버(조건)
//   main_e   메인 보컬  : 여성·고음·아이돌 스타일, 시드 2026 (앞선 e 조건)
//   sub1_c   서브 보컬1 : 걸그룹 여성 보컬, 시드 2028 (c)
//   sub2_d   서브 보컬2 : 걸그룹 여성 보컬, 시드 2029 (d)
//   low_b    저음 보컬  : "여성 알토, 낮고 따뜻한 허스키" 스타일, 시드 2027 (b), 악보는 그대로(같은 키)
//   low_b_oct 저음 보컬(옥타브 아래): 같은 조건이지만 가수 멜로디를 한 옥타브 내림 — 후렴 아래에 깔아 두껍게 할 때 쓴다(남성 같은 목소리가 날 위험)
//   rap_f    랩 파트    : 여성 랩 스타일, 시드 2026 (f), bridge 구간의 멜로디를 한 음(E5)으로 평평하게 → 노래보다 말에 가깝게
//   rap_f_plain 랩 파트(악보 그대로): 평평하게 만들기 전과 비교용
// 왜 악보 음높이를 안 바꾸나: 솔로 구간이 반주와 같은 키여야 어울리기 때문(옥타브 이동만 안전).
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (n, d = '') => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const abcFile = opt('abc'), lyricFile = opt('lyrics'), id = opt('id', 'members'), outDir = opt('out', 'yue2-queue-members'), bpm = Math.round(+opt('bpm', 125));
if (!abcFile || !lyricFile) { console.error('사용법: node tools/yue2-members.mjs --abc 공용악보.abc --lyrics 가사.txt [--id velvet5]'); process.exit(1); }

const abc = fs.readFileSync(abcFile, 'utf8').replace(/\r\n/g, '\n');
const lyrics = fs.readFileSync(lyricFile, 'utf8').replace(/\r\n/g, '\n').trimEnd() + '\n';

/** 가수(Vocal) 보이스 줄의 음표만 고친다. section: 'bridge' 처럼 구간 이름을 주면 그 구간만. fn(음표 조각) → 새 조각 */
function mapVocalNotes(text, fn, section = null) {
  let voice = null, sec = null;
  return text.split('\n').map((line) => {
    const t = line.trim();
    if (t.startsWith('% ')) { sec = t.slice(2).trim(); voice = null; return line; }
    const v = /^V:\s*(\S+)/.exec(t);
    if (v) { voice = v[1]; return line; }
    if (voice !== 'Vocal' || !t || /^[A-Za-z]:/.test(t) || t.startsWith('%')) return line;
    if (section && sec !== section) return line;
    return line.split(/("[^"]*")/).map((part) => (part.startsWith('"') ? part : part.replace(/([\^_=]?)([A-Ga-g])([',]*)/g, (m, acc, L, marks) => fn(acc, L, marks)))).join('');
  }).join('\n');
}
/** 한 옥타브 아래 */
const octaveDown = (acc, L, marks) => {
  if (L === L.toLowerCase()) { if (marks.includes("'")) return acc + L + marks.replace("'", ''); return acc + L.toUpperCase() + marks; }
  return acc + L + marks + ',';
};
/** 한 음(E5 = 'e')으로 평평하게 */
const flat = () => 'e';

const BASE = `trendy K-pop house pop, four-on-the-floor kick, synth bass, electric piano, warm synth pad, catchy hook, upbeat, ${bpm} BPM`;
const GIRL = `female vocal, bright energetic girl group voice, Korean and English lyrics, ${BASE}`;
const MEMBERS = [
  { name: 'main_e', seed: 2026, abc, style: `young female vocalist, sweet airy high-pitched voice, K-pop girl group idol vocal, no male vocals, Korean and English lyrics, ${BASE}`, note: '메인 보컬(여성·고음·아이돌)' },
  { name: 'sub1_c', seed: 2028, abc, style: GIRL, note: '서브 보컬 1(걸그룹)' },
  { name: 'sub2_d', seed: 2029, abc, style: GIRL, note: '서브 보컬 2(걸그룹)' },
  { name: 'low_b', seed: 2027, abc, style: `female alto vocalist, low warm husky voice, K-pop girl group, no male vocals, Korean and English lyrics, ${BASE}`, note: '저음 보컬(같은 키, 알토 스타일)' },
  { name: 'low_b_oct', seed: 2027, abc: mapVocalNotes(abc, octaveDown), style: `female alto vocalist, low warm husky voice, K-pop girl group, no male vocals, Korean and English lyrics, ${BASE}`, note: '저음 보컬(멜로디 한 옥타브 아래 — 후렴 아래에 깔기)' },
  { name: 'rap_f', seed: 2026, abc: mapVocalNotes(abc, flat, 'bridge'), style: `female rapper, rhythmic rap vocals, K-pop girl group rap part, no male vocals, Korean and English lyrics, ${BASE}`, note: '랩(bridge 멜로디를 한 음으로 평평하게)' },
  { name: 'rap_f_plain', seed: 2026, abc, style: `female rapper, rhythmic rap vocals, K-pop girl group rap part, no male vocals, Korean and English lyrics, ${BASE}`, note: '랩(악보 그대로, 비교용)' },
];
const root = path.join(outDir, id);
fs.rmSync(root, { recursive: true, force: true });
for (const m of MEMBERS) {
  const dir = path.join(root, m.name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'request.json'), JSON.stringify({ style: m.style, lyrics, cot: 'melody', seed: m.seed, abc: m.abc, cfg_scale: null, id: `${id}-${m.name}` }, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'score.abc'), m.abc);
  fs.writeFileSync(path.join(dir, 'lyrics.txt'), lyrics);
}
fs.writeFileSync(path.join(root, '조건표.md'), '# 멤버별 보컬 조건\n\n' + MEMBERS.map((m, i) => `${i + 1}. \`${m.name}\` — ${m.note} (시드 ${m.seed})`).join('\n') + '\n\n공통: 같은 가사(가창 표기), cot=melody, 같은 반주 스타일.\n');
console.log(`멤버별 요청 ${MEMBERS.length}개 → ${root}\n` + MEMBERS.map((m) => `  ${m.name.padEnd(12)} 시드 ${m.seed} — ${m.note}`).join('\n'));
