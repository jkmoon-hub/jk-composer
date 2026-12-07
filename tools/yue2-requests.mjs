// 곡 하나 → YuE2 편곡 3종 요청 파일을 대기열(queue) 폴더에 쌓는다.
//   node tools/yue2-requests.mjs songs/곡.json [옵션]
// 결과: yue2-queue/<곡id>/<편곡>/request.json + score.abc  (+ 곡id/manifest.json)
// 옵션
//   --out 폴더       대기열 폴더 (기본 yue2-queue)
//   --seed 2026      기준 시드 (편곡2는 +1, 편곡3은 +2)
//   --mood "문구"    영어 분위기 문구 (예: "warm and nostalgic autumn mood")
//   --alt 이름|문장  편곡2 스타일: lofi | orchestral | folk | synth | jazz 또는 직접 쓴 영어 문장 (기본: 시드로 자동 선택)
//   --cot full|melody|off   기본: 악보를 주는 요청(노편곡·재편곡)은 melody, 악보 없는 완전자유는 full
//   --id 이름        요청 id 접두어 (기본: 영문 제목 또는 파일 이름)
//   --melody 이름|번호 · --key auto|C   멜로디 트랙 / 조표 방식 (tools/json2abc.mjs 와 같음)
import fs from 'node:fs';
import path from 'node:path';
import { loadSong } from './song-io.mjs';
import { buildRequests } from '../app/js/yue2.js';

const args = process.argv.slice(2);
const file = args.find((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--'));
const opt = (name, d) => { const i = args.indexOf('--' + name); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
if (!file) { console.error('사용법: node tools/yue2-requests.mjs 곡.json [--mood "..."] [--alt jazz] [--seed 2026] [--out yue2-queue]'); process.exit(1); }

const song = loadSong(file);
const stem = path.basename(file).replace(/\.[^.]+$/, '');
const id = opt('id') || (/^[\x00-\x7f]+$/.test(song.title) ? song.title : stem);
const reqs = buildRequests(song, { seed: opt('seed', 2026), mood: opt('mood', ''), alt: opt('alt'), cot: opt('cot'), id, abcOptions: { melody: opt('melody'), keySig: opt('key', 'auto') } });
const root = path.join(opt('out', 'yue2-queue'), reqs[0].request.id.replace(/-noarr$/, ''));
fs.mkdirSync(root, { recursive: true });
const manifest = { song: file, title: song.title, bpm: song.bpm, key: song.key, bars: reqs[0].report.bars, sections: reqs[0].report.sections, items: [] };
for (const r of reqs) {
  const dir = path.join(root, r.variant);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'request.json'), JSON.stringify(r.request, null, 2) + '\n');
  if (r.abc) fs.writeFileSync(path.join(dir, 'score.abc'), r.abc);
  manifest.items.push({ variant: r.variant, label: r.label, id: r.request.id, seed: r.request.seed, style: r.request.style, hasAbc: !!r.abc, notes: r.notes });
  console.log(`${r.label}\n  → ${path.join(dir, 'request.json')}  (seed ${r.request.seed})\n  style: ${r.request.style}`);
}
fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
for (const w of reqs[0].report.warnings) console.log('⚠ ' + w);
