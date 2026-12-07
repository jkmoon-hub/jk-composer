// 서버 시험 묶음 — 곡의 앞부분(기본 8마디, 약 25초)만 잘라 짧은 요청 3개를 만들어 작업 zip 으로 묶는다.
//   node tools/yue2-smoke.mjs [songs/곡.json] [--bars 8] [--seed 2026]
// 서버를 켜 둔 시간(과금)을 줄이면서 한 번에 확인하려는 것들:
//   full   : abc + cot=full   → 악보를 주는 호출이 되는지, 멜로디를 얼마나 지키는지
//   melody : abc + cot=melody → 모델 카드가 커버에 권장하는 방식. full 과 들어 보고 비교
//   free   : abc 없이         → 완전자유 호출이 되는지
// 같은 서버 실행에서 probe.json(호출 규격·GPU·버전)과 곡별 소요 시간·GPU 최대 메모리도 함께 받아 온다.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadSong } from './song-io.mjs';
import { normalizeSong } from '../app/js/score.js';
import { beatsPerBar } from '../app/js/analyze.js';
import { buildRequests } from '../app/js/yue2.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const file = args.find((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--')) || path.join(ROOT, 'songs', '가을_품에_안기듯_v3.json');
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
const N = Math.max(4, Math.round(+opt('bars', 8)));
const seed = +opt('seed', 2026);

const song = loadSong(file);
const limit = N * beatsPerBar(song);
// 앞 N마디만 남기기 (걸치는 음은 자른다)
const mini = normalizeSong({
  title: song.title, bpm: song.bpm, timeSig: song.timeSig, key: song.key, concept: song.concept, bars: N,
  sections: song.sections, chords: song.chords ? song.chords.slice(0, N) : undefined,
  tracks: song.tracks.map((t) => ({ name: t.name, role: t.role, patch: t.patch, notes: t.notes.filter((n) => n.t < limit - 1e-6).map((n) => ({ ...n, d: Math.min(n.d, limit - n.t) })) })),
});
const fullReq = buildRequests(mini, { seed, cot: 'full', id: 'smoke' });
const melReq = buildRequests(mini, { seed, cot: 'melody', id: 'smoke' });
const pick = [
  ['full', fullReq.find((r) => r.variant === 'noarr')],
  ['melody', melReq.find((r) => r.variant === 'noarr')],
  ['free', fullReq.find((r) => r.variant === 'free')],
];
const q = path.join(ROOT, 'yue2-queue-smoke');
fs.rmSync(q, { recursive: true, force: true });
for (const [name, r] of pick) {
  const dir = path.join(q, 'smoke', name);
  fs.mkdirSync(dir, { recursive: true });
  const req = { ...r.request, id: `smoke-${name}` };
  fs.writeFileSync(path.join(dir, 'request.json'), JSON.stringify(req, null, 2) + '\n');
  if (req.abc) fs.writeFileSync(path.join(dir, 'score.abc'), req.abc);
}
const secs = Math.round((limit / song.bpm) * 60);
console.log(`시험곡: "${song.title}" 앞 ${N}마디 (♩=${Math.round(song.bpm)}, 약 ${secs}초 분량) → ${q}`);
for (const [name, r] of pick) console.log(`  smoke/${name}  seed ${seed}  cot ${name === 'melody' ? 'melody' : 'full'}  ${r.request.abc ? 'abc 있음' : 'abc 없음'}`);
console.log('');
const res = spawnSync('node', [path.join(ROOT, 'tools', 'yue2-job.mjs'), '--queue', q], { encoding: 'utf8', cwd: ROOT });
process.stdout.write(res.stdout); process.stderr.write(res.stderr);
process.exit(res.status ?? 1);
