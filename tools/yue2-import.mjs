// YuE2 결과 가져오기 — 서버에서 받은 yue2_out_*.zip 을 yue2-out/ 에 풀고 결과를 요약한다.
//   node tools/yue2-import.mjs 받은파일.zip [--out yue2-out]
// 풀린 구조: yue2-out/<곡>/<편곡>/ audio.flac, score.abc, result.json, status.json, run.log …
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readZip } from './zip-lite.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const file = args.find((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--'));
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
if (!file) { console.error('사용법: node tools/yue2-import.mjs 받은파일.zip [--out yue2-out]'); process.exit(1); }
const outDir = path.resolve(opt('out', path.join(ROOT, 'yue2-out')));

const entries = readZip(fs.readFileSync(file));   // CRC까지 검사 — 받다가 끊겼으면 여기서 알려 준다
let n = 0, bytes = 0;
for (const e of entries) {
  if (e.isDir) continue;
  const dest = path.resolve(outDir, e.name);
  // 서버에서 온 파일이라도 yue2-out 밖으로 풀리지 않게 막는다
  if (!dest.startsWith(outDir + path.sep)) { console.error(`⚠ 건너뜀(폴더 밖으로 나가는 경로): ${e.name}`); continue; }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, e.data); n++; bytes += e.data.length;
}
console.log(`풀었어요: ${outDir}  (${n}개 파일, ${(bytes / 1048576).toFixed(1)}MB)\n`);

const sp = path.join(outDir, 'summary.json');
if (fs.existsSync(sp)) {
  const s = JSON.parse(fs.readFileSync(sp, 'utf8'));
  console.log(`전체 ${s.total}개 · 성공 ${s.ok} · 실패 ${s.failed} · 서버 작업 시간 ${s.seconds}초`);
  for (const it of s.items) {
    const mark = it.status === 'ok' ? '✔' : '✘';
    const flac = path.join(outDir, it.job, 'audio.flac');
    const mb = fs.existsSync(flac) ? ` · audio.flac ${(fs.statSync(flac).size / 1048576).toFixed(1)}MB` : '';
    console.log(`${mark} ${it.job}  seed ${it.seed ?? '-'}  ${it.seconds}초${it.audio_seconds ? ` · 오디오 ${Math.round(it.audio_seconds)}초` : ''}${mb}` + (it.error ? `\n    원인: ${it.error}` : '') + (it.warnings || []).map((w) => `\n    ⚠ ${w}`).join(''));
  }
  if (s.failed) console.log('\n실패한 곡은 yue2-out/<곡>/<편곡>/run.log 에 자세한 기록이 있어요. 서버를 다시 켜서 그 요청만 다시 돌릴 수 있어요 (--only 편곡이름).');
} else console.log('summary.json 이 없어요 — yue2-server/run_batch.py 로 만든 결과가 맞는지 확인하세요.');
