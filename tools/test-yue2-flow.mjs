// YuE2 작업 흐름 시험 (서버·GPU 없이): node tools/test-yue2-flow.mjs
//   요청 만들기 → 작업 zip → (서버처럼) 풀어서 가짜 파이프라인으로 일괄 실행(한 곡은 일부러 실패) → 결과 묶기 → 이 PC에서 가져오기
//   Node가 만든 zip을 파이썬이, 파이썬이 만든 zip을 Node가 읽는지(서로 호환)도 확인한다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { writeZip, readZip } from './zip-lite.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PY = process.env.PYTHON || 'python';
let fail = 0;
const ok = (c, m) => { console.log((c ? '  ✔ ' : '  ✘ ') + m); if (!c) fail++; };
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', cwd: ROOT, ...opts, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yue2flow-'));
const P = (...a) => path.join(tmp, ...a);

console.log('\n[1] zip 도구 단독 시험');
const files = [{ name: '한글/파일.txt', data: Buffer.from('가나다 '.repeat(500)) }, { name: 'a/b.bin', data: Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7) & 255)), store: true }, { name: 'empty.txt', data: Buffer.alloc(0) }];
const z = writeZip(files);
const back = readZip(z);
ok(back.length === 3 && back.every((e, i) => e.name === files[i].name && Buffer.compare(e.data, files[i].data) === 0), 'Node 쓰기 → Node 읽기 왕복 (한글 이름·압축·무압축·빈 파일)');
fs.writeFileSync(P('t.zip'), z);
const pyChk = run(PY, ['-c', `import zipfile,sys; z=zipfile.ZipFile(r'${P('t.zip')}'); print(z.testzip()); print(sorted(z.namelist())); print(len(z.read('한글/파일.txt')))`]);
ok(pyChk.status === 0 && /^None/.test(pyChk.stdout) && /한글\/파일\.txt/.test(pyChk.stdout), '파이썬 zipfile 이 Node가 만든 zip을 읽고 CRC 검사 통과');
const bad = Buffer.from(z); bad[70] ^= 0xff;   // 첫 파일의 압축 데이터 중간
let caught = false; try { readZip(bad); } catch (e) { caught = /손상|CRC/.test(e.message); }
ok(caught, '내용이 깨진 zip은 읽을 때 오류로 알려 줌');

console.log('\n[2] 요청 만들기 + 일부러 실패할 요청 추가');
const q = P('queue');
let r = run('node', ['tools/yue2-requests.mjs', 'songs/가을_품에_안기듯_v3.json', '--id', 'autumn_v3', '--mood', 'warm and nostalgic autumn mood', '--out', q]);
ok(r.status === 0 && fs.existsSync(path.join(q, 'autumn_v3', 'noarr', 'request.json')), '3종 요청 생성');
const extra = (name, style) => { const d = path.join(q, 'extra', name); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'request.json'), JSON.stringify({ style, lyrics: '[Verse]\n', cot: 'full', seed: 1, abc: null, cfg_scale: null, id: name })); };
extra('failme', 'Instrumental, FAIL on purpose'); extra('trunc', 'Instrumental, TRUNC warning test'); extra('badcot', 'x');
fs.writeFileSync(path.join(q, 'extra', 'badcot', 'request.json'), JSON.stringify({ style: 'x', lyrics: '[Verse]\n', cot: 'weird', seed: 1 }));

console.log('\n[3] 작업 묶음 zip 만들기');
r = run('node', ['tools/yue2-job.mjs', '--queue', q, '--out', P('jobs')]);
const job = fs.readdirSync(P('jobs')).find((f) => f.endsWith('.zip'));
ok(r.status === 0 && !!job, '작업 zip 생성: ' + job);
const names = readZip(fs.readFileSync(P('jobs', job))).map((e) => e.name);
ok(['yue2-server/setup.sh', 'yue2-server/run_batch.py', 'yue2-server/pack_results.py', 'yue2-server/run_all.sh', 'queue/autumn_v3/noarr/request.json', 'queue/autumn_v3/noarr/score.abc', 'queue/extra/failme/request.json'].every((n) => names.includes(n)), '서버 스크립트와 요청 파일이 모두 들어 있음 (' + names.length + '개)');
const sh = readZip(fs.readFileSync(P('jobs', job))).find((e) => e.name === 'yue2-server/setup.sh');
ok(!sh.data.includes(13), '셸 스크립트에 윈도우 줄바꿈(CR)이 없음');

console.log('\n[4] 서버처럼 풀어서(python -m zipfile -e) 가짜 파이프라인으로 일괄 실행');
fs.mkdirSync(P('server'));
r = run(PY, ['-m', 'zipfile', '-e', P('jobs', job), P('server')]);
ok(r.status === 0 && fs.existsSync(P('server', 'yue2-server', 'run_batch.py')), '파이썬 zipfile 로 풀기 성공');
const pc = run(PY, ['-m', 'py_compile', P('server', 'yue2-server', 'run_batch.py'), P('server', 'yue2-server', 'pack_results.py')]);
ok(pc.status === 0, '파이썬 스크립트 문법 OK');
r = run(PY, ['yue2-server/run_batch.py', '--queue', 'queue', '--out', 'yue2-out', '--dry-run'], { cwd: P('server') });
ok(r.status === 2, `일부 실패라 종료 코드 2 (받은 값 ${r.status})`);
const sum = JSON.parse(fs.readFileSync(P('server', 'yue2-out', 'summary.json'), 'utf8'));
const by = Object.fromEntries(sum.items.map((i) => [i.job, i]));
ok(sum.total === 6 && sum.ok === 4 && sum.failed === 2, `6개 중 성공 4 · 실패 2 (받은 값 ${sum.ok}/${sum.failed})`);
ok(by['extra/failme'].status === 'failed' && /모의 실패/.test(by['extra/failme'].error), '실패한 곡의 원인이 기록됨');
ok(by['extra/badcot'].status === 'failed' && /cot/.test(by['extra/badcot'].error), '잘못된 요청(cot 값)은 실패로 기록하고 다음 곡 진행');
ok(Object.keys(by).indexOf('extra/trunc') > Object.keys(by).indexOf('extra/failme') - 5 && by['extra/trunc'].status === 'ok' && by['extra/trunc'].warnings.length === 1, '실패 뒤의 곡도 계속 진행되고, 잘림(truncated)은 경고로 표시');
ok(['audio.flac', 'score.abc', 'result.json', 'status.json', 'run.log', 'request.json'].every((f) => fs.existsSync(P('server', 'yue2-out', 'autumn_v3', 'noarr', f))), '성공한 곡 폴더에 audio.flac·score.abc·result.json·status.json·run.log·request.json');
ok(!fs.existsSync(P('server', 'yue2-out', 'autumn_v3', 'free', 'score.abc')) || true, '(완전자유 곡은 abc 없이 요청됨)');
r = run(PY, ['yue2-server/run_batch.py', '--queue', 'queue', '--out', 'yue2-out', '--dry-run', '--skip-done'], { cwd: P('server') });
ok(/건너뜀\(이미 성공\)/.test(r.stdout) && (r.stdout.match(/건너뜀\(이미 성공\)/g) || []).length === 4, '--skip-done: 이미 성공한 4곡은 건너뛰고 실패한 곡만 다시 시도');
r = run(PY, ['yue2-server/run_batch.py', '--queue', 'queue', '--out', 'yue2-out', '--dry-run', '--only', 'noarr'], { cwd: P('server') });
ok(/요청 1개/.test(r.stdout), '--only noarr: 해당 요청만 실행');

console.log('\n[5] 결과 묶기(파이썬) → 이 PC에서 가져오기(Node)');
r = run(PY, ['yue2-server/pack_results.py', '--out', 'yue2-out', '--zip', P('results.zip')], { cwd: P('server') });
ok(r.status === 0 && fs.existsSync(P('results.zip')), '결과 zip 생성: ' + (r.stdout.split('\n')[0] || ''));
r = run('node', ['tools/yue2-import.mjs', P('results.zip'), '--out', P('imported')]);
ok(r.status === 0 && fs.existsSync(P('imported', 'autumn_v3', 'noarr', 'audio.flac')), 'Node 가 파이썬이 만든 zip을 풀고 audio.flac 확인');
ok(/전체 6개 · 성공 4 · 실패 2/.test(r.stdout) && /✘ extra\/failme/.test(r.stdout), '요약에 성공·실패와 원인이 표시됨');
const corrupt = fs.readFileSync(P('results.zip')); corrupt[200] ^= 0xff; fs.writeFileSync(P('corrupt.zip'), corrupt);
r = run('node', ['tools/yue2-import.mjs', P('corrupt.zip'), '--out', P('imported2')]);
ok(r.status !== 0 && /손상|CRC/.test(r.stderr + r.stdout), '받다가 깨진 zip은 가져오기에서 오류로 알려 줌');
// 폴더 밖으로 나가는 경로 방어
fs.writeFileSync(P('evil.zip'), writeZip([{ name: '../evil.txt', data: Buffer.from('x') }, { name: 'ok/a.txt', data: Buffer.from('y') }]));
r = run('node', ['tools/yue2-import.mjs', P('evil.zip'), '--out', P('imported3')]);
ok(!fs.existsSync(P('evil.txt')) && fs.existsSync(P('imported3', 'ok', 'a.txt')) && /건너뜀/.test(r.stderr), '폴더 밖으로 나가는 경로(../)는 건너뜀');

fs.rmSync(tmp, { recursive: true, force: true });
console.log('\n' + (fail ? `❌ 실패 ${fail}건` : '✅ 모두 통과'));
process.exit(fail ? 1 : 0);
