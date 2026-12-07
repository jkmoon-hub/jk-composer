// 보컬 목소리 시험 세트 만들기 — 곡의 앞부분(첫 후렴까지)만 여러 조건으로 짧게 생성해서 어떤 설정이 원하는 목소리(예: 걸그룹 여성 보컬)를 내는지 비교한다.
//   node tools/yue2-voice-test.mjs songs/곡.json --lyrics 가사.txt [--upto interlude] [--out yue2-queue-voice] [--id 이름]
// 조건(변형): ① 지금 설정 그대로(대조) ② 스타일 문장에 여성·고음·아이돌 보컬을 강하게 ③ 멜로디를 3반음 올림 ④ 5반음 올림 ⑤ 3반음 + cfg_scale 1.2(문서의 "텍스트 지시 강화") ⑥ 3반음 + 다른 시드
// 왜 키를 올리나: YuE2 는 목소리 성별을 고르는 기능이 없고(문서에 없음), 악보의 음높이를 그대로 따라 부른다. 멜로디가 남성 음역(C4~B4 부근)이면 남성·소년 같은 목소리가 나오기 쉬워서 여성 음역으로 올려 본다.
// 가사는 시험 구간(첫 후렴까지)만 쓴다. 곡의 구간 이름·순서는 곡 파일의 sections 와 같아야 한다.
import fs from 'node:fs';
import path from 'node:path';
import { loadSong } from './song-io.mjs';
import { songToAbc } from '../app/js/abc.js';
import { parseLyricSections } from '../app/js/lyrics.js';
import { parseKey, pcName, usesFlats } from '../app/js/theory.js';

const args = process.argv.slice(2);
const opt = (n, d = '') => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const file = args.find((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--'));
const lyricFile = opt('lyrics'), upto = opt('upto', 'interlude'), outDir = opt('out', 'yue2-queue-voice'), id = opt('id', 'voice');
if (!file || !lyricFile) { console.error('사용법: node tools/yue2-voice-test.mjs 곡.json --lyrics 가사.txt [--upto interlude]'); process.exit(1); }

const STYLE_BASE = 'trendy K-pop house pop, four-on-the-floor kick, synth bass, electric piano, warm synth pad, catchy hook, upbeat, 124 BPM';
const OLD = `female vocal, bright energetic girl group voice, Korean and English lyrics, ${STYLE_BASE}`;
const FEM = `young female vocalist, sweet airy high-pitched voice, K-pop girl group idol vocal, no male vocals, Korean and English lyrics, ${STYLE_BASE}`;
const VARIANTS = [
  { name: 'a_now', shift: 0, style: OLD, seed: 2026, note: '지금 설정 그대로(대조)' },
  { name: 'b_tags', shift: 0, style: FEM, seed: 2026, note: '스타일 문장만 여성·고음·아이돌로 강화' },
  { name: 'c_up3', shift: 3, style: FEM, seed: 2026, note: '멜로디 +3반음 + 강화 스타일' },
  { name: 'd_up5', shift: 5, style: FEM, seed: 2026, note: '멜로디 +5반음 + 강화 스타일' },
  { name: 'e_up3_cfg', shift: 3, style: FEM, seed: 2026, cfg: 1.2, note: '+3반음 + cfg_scale 1.2(텍스트 지시 강화)' },
  { name: 'f_up3_seed', shift: 3, style: FEM, seed: 2027, note: '+3반음 + 다른 시드(2027)' },
];

function transposed(song, k) {
  const s = JSON.parse(JSON.stringify(song));
  for (const t of s.tracks) if (t.role !== 'drums') for (const n of t.notes) n.p += k;
  if (k && s.key) { const pk = parseKey(s.key); if (pk) { const tonic = (pk.tonic + k + 12) % 12; s.key = `${pcName(tonic, usesFlats(tonic, pk.mode))} ${pk.mode}`; } }
  return s;
}

const base = loadSong(file);
const lyrSecs = parseLyricSections(fs.readFileSync(lyricFile, 'utf8'));
const names = (base.sections || []).map((x) => x.name);
const cut = names.indexOf(upto);
if (cut < 0) { console.error(`곡 파일 sections 에 "${upto}" 가 없어요: ${names.join(', ')}`); process.exit(1); }
const lyrics = lyrSecs.slice(0, cut).map((g) => `[${g.tag}]\n${g.lines.join('\n')}`).join('\n\n') + '\n';

const root = path.join(outDir, id);
fs.rmSync(root, { recursive: true, force: true });
const rows = [];
for (const v of VARIANTS) {
  const song = transposed(base, v.shift);
  const { abc: full, report } = songToAbc(song, { mode: 'vocal' });
  const lines = full.split('\n'), at = lines.findIndex((l) => l.trim() === `% ${upto}`);
  const abc = (at > 0 ? lines.slice(0, at) : lines).join('\n') + '\n';
  const dir = path.join(root, v.name);
  fs.mkdirSync(dir, { recursive: true });
  const request = { style: v.style, lyrics, cot: 'melody', seed: v.seed, abc, cfg_scale: v.cfg ?? null, id: `${id}-${v.name}` };
  fs.writeFileSync(path.join(dir, 'request.json'), JSON.stringify(request, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'score.abc'), abc);
  fs.writeFileSync(path.join(dir, 'lyrics.txt'), lyrics);
  const ps = song.tracks.find((t) => t.role === 'melody').notes.map((n) => n.p);
  rows.push(`  ${v.name.padEnd(10)} 키 ${(song.key || '').padEnd(9)} 멜로디 음역 ${Math.min(...ps)}~${Math.max(...ps)} · 시드 ${v.seed}${v.cfg ? ' · cfg ' + v.cfg : ''} — ${v.note}`);
}
fs.writeFileSync(path.join(root, '조건표.md'), '# 보컬 시험 조건\n\n' + VARIANTS.map((v, i) => `${i + 1}. \`${v.name}\` — ${v.note} (시드 ${v.seed}${v.cfg ? ', cfg ' + v.cfg : ''}, +${v.shift}반음)`).join('\n') + `\n\n공통: 곡 앞부분(첫 후렴까지), 가사 ${lyrSecs.slice(0, cut).map((g) => g.tag).join(' → ')}, cot melody.\n`);
console.log(`보컬 시험 ${VARIANTS.length}개 → ${root}\n` + rows.join('\n'));
