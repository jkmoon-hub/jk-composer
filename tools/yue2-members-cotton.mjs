// Cotton Sky 4인 보컬 요청 만들기 — 모델이 쓴 공용 악보(c)에 멤버마다 "그 목소리를 만든 스타일·시드"를 그대로 써서 부르게 한다.
//   node tools/yue2-members-cotton.mjs [--abc 악보.abc] [--lyrics 가창.txt] [--alt-lyrics 원문.txt] [--src yue2-out/cotton-compose] [--id cotton4] [--out yue2-queue-cotton-members]
// 멤버: main_c(메인) · sub_a · pt_f · whisper_e — 각 조건의 스타일·시드는 1단계 요청(request.json)에서 읽는다(BPM 낱말만 악보 템포로 바꿈).
// main_c_src: 메인을 표준 표기(원문)로 부른 비교용(발음 표기 효과 확인).
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (n, d = '') => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const src = opt('src', 'yue2-out/cotton-compose');
const abcFile = opt('abc', path.join(src, 'c_girl_s2033', 'score.abc'));
const lyricFile = opt('lyrics', 'lyrics/cotton_가창.txt');
const altFile = opt('alt-lyrics', 'lyrics/cotton_원문.txt');
const id = opt('id', 'cotton4'), outDir = opt('out', 'yue2-queue-cotton-members');

const rd = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const abc = rd(abcFile);
const lyrics = rd(lyricFile).trimEnd() + '\n', alt = rd(altFile).trimEnd() + '\n';
const bpm = Math.round(+(/Q:\s*1\/4\s*=\s*(\d+)/.exec(abc) || [0, 132])[1]);
const req = (dir) => JSON.parse(fs.readFileSync(path.join(src, dir, 'request.json'), 'utf8'));
const styleOf = (dir) => req(dir).style.replace(/\b\d+ BPM\b/, `${bpm} BPM`);

const MEMBERS = [
  { name: 'main_c', from: 'c_girl_s2033', lyrics, note: '메인(가장 잘 부름) — 조건 c' },
  { name: 'sub_a', from: 'a_girl_s2031', lyrics, note: '개성 있는 서브 — 조건 a' },
  { name: 'pt_f', from: 'f_voice_f', lyrics, note: '개성 있는 포인트 — 조건 f' },
  { name: 'whisper_e', from: 'e_voice_e', lyrics, note: '속삭임 음색 — 조건 e' },
  { name: 'main_c_src', from: 'c_girl_s2033', lyrics: alt, note: '비교용: 메인을 표준 표기(원문)로' },
];
const root = path.join(outDir, id);
fs.rmSync(root, { recursive: true, force: true });
for (const m of MEMBERS) {
  const r = req(m.from);
  const dir = path.join(root, m.name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'request.json'), JSON.stringify({ style: styleOf(m.from), lyrics: m.lyrics, cot: 'melody', seed: r.seed, abc, cfg_scale: null, id: `${id}-${m.name}` }, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'score.abc'), abc);
  fs.writeFileSync(path.join(dir, 'lyrics.txt'), m.lyrics);
}
fs.writeFileSync(path.join(root, '조건표.md'), '# Cotton Sky 4인 보컬 조건\n\n' + MEMBERS.map((m, i) => `${i + 1}. \`${m.name}\` — ${m.note} (시드 ${req(m.from).seed})`).join('\n') + `\n\n공통: 악보 ${path.basename(path.dirname(abcFile))}/score.abc (${bpm}BPM), cot=melody, 가사는 가창 표기(main_c_src 만 원문).\n`);
console.log(`Cotton Sky 멤버 요청 ${MEMBERS.length}개 → ${root}\n` + MEMBERS.map((m) => `  ${m.name.padEnd(11)} 시드 ${req(m.from).seed} — ${m.note}`).join('\n'));
