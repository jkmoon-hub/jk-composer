// "작곡 먼저" 1단계 요청 만들기 — 가사 없이 곡의 구간 구조(태그)와 스타일만 주고 YuE2 가 멜로디(악보)를 직접 쓰게 한다 (cot=full, 악보 없음).
//   node tools/yue2-compose-first.mjs songs/곡.json [--id velvet-compose] [--out yue2-queue-compose]
// 왜: YuE2 는 원래 악보를 먼저 쓰고 그 악보대로 노래한다. 우리가 악보를 정해 주면(예: 플루트용 멜로디) 보컬이 어색해질 수 있어서,
//     모델이 자기가 부르기 좋은 멜로디를 쓰게 한 뒤 그 악보에 맞춰 가사를 쓰는 순서(= Wild Heart 때 방식)를 시험한다.
// 결과: 각 조건의 score.abc(모델이 쓴 악보) + audio.flac(가사 없이 부른 소리 — 목소리 성별·음색을 먼저 확인할 수 있음).
//       마음에 드는 조건의 악보에 맞춰 가사를 쓰고(tools/abc-slots·yue2-vocal --abc), 그 악보+가사로 2단계 생성(cot=melody).
import fs from 'node:fs';
import path from 'node:path';
import { loadSong } from './song-io.mjs';
import { sectionTag } from '../app/js/abc.js';

const args = process.argv.slice(2);
const opt = (n, d = '') => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const file = args.find((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--'));
const id = opt('id', 'compose'), outDir = opt('out', 'yue2-queue-compose');
if (!file) { console.error('사용법: node tools/yue2-compose-first.mjs 곡.json [--id 이름]'); process.exit(1); }

const song = loadSong(file);
if (!song.sections || !song.sections.length) { console.error('곡 파일에 sections(구간표)가 없어요.'); process.exit(1); }
// 구간 태그만 (가사 줄 없음). 모델이 구간마다 멜로디를 쓴다.
const lyrics = song.sections.map((s) => `[${sectionTag(s.name)}]\n`).join('\n');

// 옵션: --base "반주·장르 문장"  --voice "기본 목소리 문장(a~d)"  --voice-e "e 조건 목소리"  --voice-f "f 조건 스타일 전체 앞부분"  --seeds 2026,2027,2028,2029
const BASE = opt('base') || `trendy K-pop house pop, four-on-the-floor kick, synth bass, electric piano, warm synth pad, catchy hook, upbeat, ${Math.round(song.bpm)} BPM`;
const VOICE = opt('voice') || 'female vocal, bright energetic girl group voice, Korean lyrics';
const VOICE_E = opt('voice-e') || 'young female vocalist, sweet airy high-pitched voice, K-pop girl group idol vocal, no male vocals, Korean lyrics';
const VOICE_F = opt('voice-f') || 'female vocal, energetic dance hip-hop, K-pop inspired production, rhythmic rap-sung Korean vocals';
const SEEDS = (opt('seeds') || '2026,2027,2028,2029').split(',').map(Number);
const VARIANTS = [
  ...SEEDS.map((sd, i) => ({ name: `${'abcd'[i]}_girl_s${sd}`, seed: sd, style: `${VOICE}, ${BASE}`, note: i === 0 ? '기본 목소리 문장' : '같은 조건, 시드만 다름' })),
  { name: 'e_voice_e', seed: SEEDS[0], style: `${VOICE_E}, ${BASE}`, note: '목소리 문장 e (기본과 다른 음색 시도)' },
  { name: 'f_voice_f', seed: SEEDS[0], style: `${VOICE_F}, ${BASE}`, note: '목소리 문장 f (또 다른 시도)' },
];
const root = path.join(outDir, id);
fs.rmSync(root, { recursive: true, force: true });
for (const v of VARIANTS) {
  const dir = path.join(root, v.name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'request.json'), JSON.stringify({ style: v.style, lyrics, cot: 'full', seed: v.seed, abc: null, cfg_scale: null, id: `${id}-${v.name}` }, null, 2) + '\n');
}
fs.writeFileSync(path.join(root, '조건표.md'), '# 작곡 먼저(1단계) 조건\n\n' + VARIANTS.map((v, i) => `${i + 1}. \`${v.name}\` — ${v.note} (시드 ${v.seed})`).join('\n') + `\n\n공통: cot=full, 악보 없음, 구간 태그 ${song.sections.map((s) => sectionTag(s.name)).join(' → ')} (가사 줄 없음)\n`);
console.log(`작곡 먼저 1단계 ${VARIANTS.length}개 → ${root}\n` + VARIANTS.map((v) => `  ${v.name.padEnd(13)} 시드 ${v.seed} — ${v.note}`).join('\n'));
