// 앱 "AI 곡" 패널용 서버 기능(server-yue2.mjs) 시험 — 임시 포트로 서버를 띄워 실제 요청을 보낸다. 시험이 만든 임시 파일은 끝에 지운다.
//   node tools/test-yue2-api.mjs
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { writeZip } from './zip-lite.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 5798, B = `http://127.0.0.1:${PORT}`;
let fails = 0;
const ok = (c, m) => { console.log((c ? '  ✔ ' : '  ✘ ') + m); if (!c) fails++; };
const J = async (url, init) => { const r = await fetch(B + url, init); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* 글자 */ } return { r, t, j }; };
const post = (url, body) => J(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const rm = (p) => { const a = path.resolve(p); if (a.startsWith(ROOT + path.sep) && a !== ROOT) fs.rmSync(a, { recursive: true, force: true, maxRetries: 15, retryDelay: 200 }); };
const LEFT = [['yue2-out', 'uitestset'], ['yue2-queue-ui', 'uitest.brief.json'], ['yue2-queue-ui', 'uitest_job'], ['ai-songs', 'uitest-pack'], ['yue2-queue-ui', 'uitest-pack.lyrics.txt']].map((x) => path.join(ROOT, ...x));
LEFT.forEach(rm);   // 지난 시험이 남긴 것

const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
const cleanup = [];
try {
  for (let i = 0; i < 40; i++) { try { await fetch(B + '/api/status'); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }

  console.log('[1] 결과 목록·음원 Range');
  const runs = await J('/api/yue2/runs');
  ok(Array.isArray(runs.j), '목록이 배열');
  const cot = (runs.j || []).find((s) => s.set === 'cotton4');
  if (cot) {
    ok(cot.items.length >= 5 && cot.items.every((i) => i.seconds > 100), 'cotton4: 조건 5개 이상, 모두 길이 100초 초과');
    const mc = cot.items.find((i) => i.cond === 'main_c');
    ok(mc && mc.score && mc.score.bars === 97 && mc.score.bpm === 132 && mc.score.key === 'D' && mc.score.notes === 450, `main_c 악보 수치: ${JSON.stringify(mc && mc.score)}`);
    const r = await fetch(`${B}/api/yue2/audio/cotton4/main_c`, { headers: { Range: 'bytes=0-9' } });
    const buf = Buffer.from(await r.arrayBuffer());
    ok(r.status === 206 && buf.length === 10 && buf.toString('latin1', 0, 4) === 'fLaC', `Range 206, 앞 10바이트, 'fLaC' 머리 (${buf.toString('latin1', 0, 4)})`);
  } else console.log('  (cotton4 결과가 없어 이 부분은 건너뜀)');
  ok((await J('/api/yue2/audio/cotton4/nope')).r.status === 404, '없는 조건은 404');
  ok((await J('/api/yue2/audio/..%2f..%2fserver.js/x')).r.status >= 400, '경로 탈출 시도는 거부');

  console.log('[2] 메모 저장');
  if (cot) {
    const f = path.join(ROOT, 'yue2-out', 'cotton4', 'notes.json'), had = fs.existsSync(f), old = had ? fs.readFileSync(f) : null;
    const put = await J('/api/yue2/notes/cotton4', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ main_c: { star: true, note: '시험 메모' }, '../x': { star: true } }) });
    ok(put.j && put.j.ok, '메모 PUT');
    const got = await J('/api/yue2/notes/cotton4');
    ok(got.j && got.j.main_c && got.j.main_c.star === true && got.j.main_c.note === '시험 메모' && !('../x' in got.j), '메모 GET 은 같은 값, 이상한 이름은 버림');
    if (had) fs.writeFileSync(f, old); else fs.rmSync(f);
  }

  console.log('[3] 결과 zip 가져오기');
  const zip = writeZip([{ name: 'uitestset/c1/audio.flac', data: Buffer.from('fLaC' + 'x'.repeat(200)) }, { name: 'uitestset/c1/result.json', data: Buffer.from(JSON.stringify({ audio_seconds: 12.5 })) }, { name: '../evil.txt', data: Buffer.from('x') }]);
  cleanup.push(path.join(ROOT, 'yue2-out', 'uitestset'));
  const imp = await J('/api/yue2/import', { method: 'POST', body: zip });
  ok(imp.j && imp.j.ok && fs.existsSync(path.join(ROOT, 'yue2-out', 'uitestset', 'c1', 'audio.flac')), '가져오기 성공, 파일이 풀림');
  ok(!fs.existsSync(path.join(ROOT, 'evil.txt')) && !fs.existsSync(path.join(ROOT, 'yue2-out', '..', 'evil.txt')), '폴더 밖으로 나가는 경로는 건너뜀');
  const runs2 = await J('/api/yue2/runs');
  const us = (runs2.j || []).find((s) => s.set === 'uitestset');
  ok(us && us.items[0].seconds === 12.5, '가져온 묶음이 목록에 보임(길이 12.5초)');
  ok((await J('/api/yue2/import', { method: 'POST', body: Buffer.from('not a zip at all, but long enough to pass the size check.....................................................') })).r.status === 400, '깨진 zip 은 400');

  console.log('[4] 작곡 먼저 요청 만들기');
  cleanup.push(path.join(ROOT, 'yue2-queue-ui', 'uitest.brief.json'), path.join(ROOT, 'yue2-queue-ui', 'uitest_job'));
  const comp = await post('/api/yue2/compose', { id: 'uitest', title: '시험', bpm: 120, key: 'A minor', sections: [['intro', 4], ['verse', 8], ['chorus', 8]], seeds: [2031, 2032] });
  ok(comp.j && comp.j.ok && /^yue2_job_[0-9-]+\.zip$/.test(comp.j.zip || ''), `요청 zip 생성: ${comp.j && (comp.j.zip || comp.j.error)}`);
  if (comp.j && comp.j.zip) {
    cleanup.push(path.join(ROOT, 'yue2-jobs', comp.j.zip));
    ok(comp.j.conditions.length === 4, `조건 4개(시드 2 + e + f): ${comp.j.conditions.join(',')}`);
    const dl = await fetch(`${B}/api/yue2/jobs/${comp.j.zip}`); const zb = Buffer.from(await dl.arrayBuffer());
    ok(dl.status === 200 && zb.readUInt32LE(0) === 0x04034b50 && zb.length > 1000, `작업 zip 내려받기 ${zb.length}바이트, zip 머리`);
  }
  for (const [bad, why] of [[{ id: 'x', bpm: 120, sections: [['verse', 4]], seeds: [1] }, 'id 가 짧음'], [{ id: 'uitest2', bpm: 999, sections: [['verse', 4]], seeds: [1] }, 'BPM 범위 밖'], [{ id: 'uitest2', bpm: 120, sections: [['rap', 4]], seeds: [1] }, '모르는 구간 이름'], [{ id: 'uitest2', bpm: 120, sections: [['verse', 4]], seeds: [] }, '시드 없음']]) ok((await post('/api/yue2/compose', bad)).r.status === 400, `잘못된 입력 거부: ${why}`);

  console.log('[5] 패키지 만들기');
  const lyr = await J('/api/yue2/lyrics/' + encodeURIComponent('cotton_원문.txt'));
  ok(lyr.r.status === 200 && /\[Intro\]/.test(lyr.t), '가사 파일 읽기');
  if (cot && lyr.t) {
    cleanup.push(path.join(ROOT, 'ai-songs', 'uitest-pack'), path.join(ROOT, 'yue2-queue-ui', 'uitest-pack.lyrics.txt'));
    const pk = await post('/api/yue2/pack', { set: 'cotton4', cond: 'main_c', id: 'uitest-pack', title: 'UI Test', subtitle: '시험', lyrics: lyr.t });
    ok(pk.j && pk.j.ok && /49개가 가수 음 450\/450/.test(pk.j.log), `패키지 생성, 가사 49줄이 450/450 음에 짝지어짐 (${pk.j && (pk.j.error || '').slice(0, 120)})`);
    const meta = await J('/api/aisongs/uitest-pack/meta.json');
    ok(meta.j && meta.j.id === 'uitest-pack' && meta.j.lines === 49 && meta.j.audio === 'yue2-out/cotton4/main_c/audio.flac', 'meta.json 이 만들어지고 음원 경로가 그 조건을 가리킴');
    const again = await post('/api/yue2/pack', { set: 'cotton4', cond: 'main_c', id: 'uitest-pack', title: 'UI Test', lyrics: lyr.t });
    ok(again.r.status === 409, '이미 있는 이름은 덮어쓰기 확인 전엔 409');
  }
  ok((await post('/api/yue2/pack', { set: 'cotton4', cond: 'main_c', id: 'uitest-pack2', lyrics: '' })).r.status === 400, '가사가 비면 400');
} catch (e) { console.log('  ✘ 시험 중 오류: ' + (e.stack || e)); fails++; }
finally {
  srv.kill();
  await new Promise((r) => setTimeout(r, 800));
  for (const p of cleanup) rm(p);
  fs.readdirSync(path.join(ROOT, 'yue2-queue-ui')).filter((f) => f.startsWith('_upload_')).forEach((f) => rm(path.join(ROOT, 'yue2-queue-ui', f)));
}
console.log(fails ? `\n❌ ${fails}개 실패` : '\n✅ 모두 통과');
process.exit(fails ? 1 : 0);
