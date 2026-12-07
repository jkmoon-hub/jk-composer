// YuE2 작업 묶음 만들기 — 대기열(queue)의 요청들 + 서버 스크립트를 zip 하나로 묶는다.
//   node tools/yue2-job.mjs [--queue yue2-queue] [--out yue2-jobs]
// 서버에는 이 zip 하나만 올리면 된다 (Jupyter 파일 올리기). 풀어서 bash yue2-server/run_all.sh 를 실행하면 설치 → 생성 → 결과 묶기까지 진행한다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeZip } from './zip-lite.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
const queue = path.resolve(opt('queue', path.join(ROOT, 'yue2-queue')));
const outDir = path.resolve(opt('out', path.join(ROOT, 'yue2-jobs')));

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
if (!fs.existsSync(queue)) { console.error(`대기열 폴더가 없어요: ${queue}\n먼저 node tools/yue2-requests.mjs 곡.json 으로 요청을 만드세요.`); process.exit(1); }
const reqs = walk(queue).filter((f) => path.basename(f) === 'request.json');
if (!reqs.length) { console.error(`대기열에 request.json 이 없어요: ${queue}`); process.exit(1); }

const entries = [];
for (const f of fs.readdirSync(path.join(ROOT, 'yue2-server'))) {
  const full = path.join(ROOT, 'yue2-server', f);
  if (!fs.statSync(full).isFile()) continue;
  // 줄바꿈은 항상 LF 로 (윈도우에서 만든 파일이 서버에서 깨지지 않게)
  const text = /\.(sh|py|md)$/.test(f) ? Buffer.from(fs.readFileSync(full, 'utf8').replace(/\r\n/g, '\n')) : fs.readFileSync(full);
  entries.push({ name: 'yue2-server/' + f, data: text, mode: /\.(sh|py)$/.test(f) ? 0o755 : 0o644 });
}
for (const f of walk(queue)) {
  const rel = path.relative(queue, f).split(path.sep).join('/');
  entries.push({ name: 'queue/' + rel, data: fs.readFileSync(f) });
}
fs.mkdirSync(outDir, { recursive: true });
const d = new Date(), p2 = (n) => String(n).padStart(2, '0');
const name = `yue2_job_${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.zip`;
const file = path.join(outDir, name);
fs.writeFileSync(file, writeZip(entries));
const kb = (fs.statSync(file).size / 1024).toFixed(0);
console.log(`작업 묶음: ${file}  (${kb}KB, 요청 ${reqs.length}개)`);
for (const r of reqs) console.log('  - ' + path.relative(queue, path.dirname(r)).split(path.sep).join('/'));
console.log(`\n서버에서 할 일 (자세한 안내: yue2-server/README.md)
  1) Jupyter 에 ${name} 올리기 → 터미널에서:  cd /workspace && python -m zipfile -e ${name} . && bash yue2-server/run_all.sh
  2) 끝나면 yue2_out_*.zip 을 크롬 주소창에 .../files/workspace/<이름>?download=1 로 받기
  3) 받은 것을 확인한 뒤에 서버 정지 (정지하면 데이터 삭제)
  4) 이 PC 에서:  node tools/yue2-import.mjs <받은 zip>`);
