// 곡 → YuE2식 ABC 악보 변환 도구
//   node tools/json2abc.mjs songs/곡.json [옵션]
// 옵션
//   --mode instrumental|vocal   instrumental(기본): 멜로디를 악기 보이스에, Vocal은 코드+쉼표 / vocal: 멜로디를 Vocal 보이스에(가사 입힐 때)
//   --melody 이름|번호          멜로디로 쓸 트랙 (기본: 첫 melody 역할 트랙)
//   --key auto|C                C 이면 조표 없이(K:C) 모든 임시표를 적는다 (기본 auto = 곡의 조성)
//   --chords basic|full         추정한 코드의 단순화 정도 (기본 basic: maj7·add9 등을 기본 코드로)
//   --no-fill                   멜로디 시작 전 빈 마디를 다른 악기로 채우지 않음
//   --out 파일.abc              파일로 저장 (없으면 화면에 출력)
//   --lyrics                    구간 태그만 있는 가사 틀([Intro]\n\n[Verse]…)도 함께 출력
// 곡 JSON에 chords(마디별 코드)·sections(구간표)가 있으면 그것을 쓰고, 없으면 분석해서 추정한다.
import fs from 'node:fs';
import { loadSong } from './song-io.mjs';
import { songToAbc, lyricsTemplate } from '../app/js/abc.js';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--') && !(args[args.indexOf(a) - 1] || '').startsWith('--'));
const opt = (name, d) => { const i = args.indexOf('--' + name); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
if (!file) { console.error('사용법: node tools/json2abc.mjs 곡.json [--mode vocal] [--out 곡.abc]  (자세한 옵션은 이 파일 맨 위 설명)'); process.exit(1); }

const song = loadSong(file);
const { abc, report } = songToAbc(song, {
  mode: opt('mode', 'instrumental'), melody: opt('melody'), keySig: opt('key', 'auto'), chordStyle: opt('chords', 'basic'),
  fill: args.includes('--no-fill') ? false : 'auto',
});
const out = opt('out');
if (out) { fs.writeFileSync(out, abc); console.error(`저장: ${out}`); } else process.stdout.write(abc);
const r = report;
console.error(`\n── 변환 결과 ──\n모드 ${r.mode} · ${r.bars}마디 · ${r.timeSig} · ♩=${r.bpm} · K:${r.keyHeader} (곡 조성 ${r.songKey})\n멜로디 "${r.melody.track}" ${r.melody.notes}음 (음역 ${r.melody.lowest}~${r.melody.highest})` +
  (r.fill.length ? `\n앞 빈 마디 채움: ${r.fill.map((f) => `"${f.track}" ${f.notes}음 (${f.untilBar}마디 전까지)`).join(', ')}` : '') +
  `\n구간(${r.sectionSource}): ${r.sections.map((s) => `${s.name}[${s.start}~${s.start + s.bars - 1}]`).join(' ')}\n코드: ${r.chords.map((c, i) => `${i + 1}:${c}`).join(' ')}`);
for (const w of r.warnings) console.error('⚠ ' + w);
if (args.includes('--lyrics')) console.error('\n── 가사 틀 ──\n' + lyricsTemplate(r.sections.map((s) => ({ name: s.name }))));
