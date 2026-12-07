// "AI 곡" 패널용 서버 기능 — 이미 있는 도구(tools/*.mjs)를 앱에서 부를 수 있게 감싼다. (server.js 가 /api/yue2/ 요청을 여기로 넘긴다)
//   GET  /api/yue2/runs                    yue2-out/<묶음>/<조건>/audio.flac 목록 + 악보 수치(마디·키·가수 음 수·중앙 음높이)
//   GET  /api/yue2/audio/<묶음>/<조건>      음원(Range 지원 — 듣다가 건너뛰기)
//   GET/PUT /api/yue2/notes/<묶음>          조건별 별표·메모(yue2-out/<묶음>/notes.json)
//   POST /api/yue2/import                  서버에서 받은 결과 zip(본문 그대로) → tools/yue2-import.mjs
//   POST /api/yue2/compose                 "작곡 먼저" 1단계 요청 + 작업 zip 만들기 → yue2-queue-ui/, yue2-jobs/
//   GET  /api/yue2/jobs/<yue2_job_….zip>   작업 zip 내려받기
//   GET  /api/yue2/lyrics[/<이름>.txt]     lyrics/ 폴더의 가사 파일 목록·내용
//   POST /api/yue2/pack                    고른 조건의 음원+악보+가사 → tools/ai-song-pack.mjs → ai-songs/<id>/
// 안전: 서버는 내 컴퓨터(127.0.0.1)에서만 열리고, 쓰기 요청은 같은 출처만 받는다(server.js). 도구는 쉘 없이 인자 배열로만 부르고, 이름·경로는 모두 패턴으로 검사한다.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseAbc } from './app/js/abcnotes.js';

const pexec = promisify(execFile);
const SAFE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,59}$/;
const SECTIONS = ['intro', 'verse', 'pre-chorus', 'chorus', 'interlude', 'bridge', 'outro'];

export function makeYue2Api({ ROOT, send, readBody }) {
  const OUT = path.join(ROOT, 'yue2-out'), JOBS = path.join(ROOT, 'yue2-jobs'), UIQ = path.join(ROOT, 'yue2-queue-ui'), LYR = path.join(ROOT, 'lyrics'), AI = path.join(ROOT, 'ai-songs');
  const rel = (f) => path.relative(ROOT, f).split(path.sep).join('/');
  const node = (script, args, timeout = 600000) => pexec(process.execPath, [path.join(ROOT, 'tools', script), ...args], { cwd: ROOT, timeout, maxBuffer: 32 << 20, windowsHide: true });
  const readJson = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  const tail = (s, n = 4000) => (s.length > n ? '…' + s.slice(-n) : s);
  const bodyJson = async (req) => { try { return JSON.parse((await readBody(req, 2 << 20)).toString('utf8')); } catch { return null; } };

  // 악보 수치 (파일 수정 시각이 같으면 다시 계산하지 않는다)
  const statCache = new Map();
  function scoreStats(file) {
    if (!fs.existsSync(file)) return null;
    const key = file + ':' + fs.statSync(file).mtimeMs;
    if (statCache.has(key)) return statCache.get(key);
    let out = null;
    try {
      const a = parseAbc(fs.readFileSync(file, 'utf8')), v = (a.voices.Vocal || []).map((n) => n.p).sort((x, y) => x - y);
      out = { bars: a.bars, bpm: Math.round(a.bpm), key: a.key, notes: v.length, medianMidi: v.length ? v[Math.floor(v.length / 2)] : null };
    } catch { out = null; }
    statCache.set(key, out);
    return out;
  }

  function listRuns() {
    const sets = [];
    if (!fs.existsSync(OUT)) return sets;
    for (const s of fs.readdirSync(OUT, { withFileTypes: true })) {
      if (!s.isDirectory() || !SAFE.test(s.name)) continue;
      const items = [];
      for (const c of fs.readdirSync(path.join(OUT, s.name), { withFileTypes: true })) {
        if (!c.isDirectory() || !SAFE.test(c.name)) continue;
        const dir = path.join(OUT, s.name, c.name), audio = path.join(dir, 'audio.flac');
        if (!fs.existsSync(audio)) continue;
        const res = readJson(path.join(dir, 'result.json'), {}), req = readJson(path.join(dir, 'request.json'), {});
        items.push({ cond: c.name, seconds: res.audio_seconds ? +res.audio_seconds.toFixed(1) : null, seed: req.seed ?? null, style: req.style || '', cot: req.cot || '', mb: +(fs.statSync(audio).size / 1048576).toFixed(1), score: scoreStats(path.join(dir, 'score.abc')), mtime: fs.statSync(audio).mtimeMs });
      }
      if (!items.length) continue;
      const maxSec = Math.max(...items.map((i) => i.seconds || 0));
      items.forEach((i) => { i.full = !!i.seconds && i.seconds >= maxSec * 0.85 && items.length > 1; });
      items.sort((a, b) => a.cond.localeCompare(b.cond));
      sets.push({ set: s.name, mtime: Math.max(...items.map((i) => i.mtime)), items });
    }
    return sets.sort((a, b) => b.mtime - a.mtime);
  }

  function streamFile(req, res, file, type) {
    const st = fs.statSync(file), range = req.headers.range;
    const head = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
    const m = range && /^bytes=(\d*)-(\d*)$/.exec(range);
    if (m && (m[1] || m[2])) {
      let s = m[1] ? +m[1] : st.size - +m[2], e = m[1] && m[2] ? +m[2] : st.size - 1;
      e = Math.min(e, st.size - 1);
      if (s < 0 || s > e) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { ...head, 'Content-Range': `bytes ${s}-${e}/${st.size}`, 'Content-Length': e - s + 1 });
      return fs.createReadStream(file, { start: s, end: e }).pipe(res);
    }
    res.writeHead(200, { ...head, 'Content-Length': st.size });
    return fs.createReadStream(file).pipe(res);
  }

  const str = (v, max, d = '') => (typeof v === 'string' ? v.replace(/[\r\n]+/g, ' ').trim().slice(0, max) : d);

  /** @returns {Promise<boolean>} 처리했으면 true */
  return async function handle(req, res, p) {
    if (!p.startsWith('/api/yue2/')) return false;
    const get = req.method === 'GET';

    if (p === '/api/yue2/runs' && get) { send(res, 200, listRuns()); return true; }

    let m = /^\/api\/yue2\/audio\/([^/]+)\/([^/]+)$/.exec(p);
    if (m && get) {
      if (!SAFE.test(m[1]) || !SAFE.test(m[2])) { send(res, 400, { error: '이름이 올바르지 않아요' }); return true; }
      const f = path.join(OUT, m[1], m[2], 'audio.flac');
      if (!fs.existsSync(f)) { send(res, 404, { error: 'not found' }); return true; }
      streamFile(req, res, f, 'audio/flac'); return true;
    }

    m = /^\/api\/yue2\/notes\/([^/]+)$/.exec(p);
    if (m) {
      if (!SAFE.test(m[1]) || !fs.existsSync(path.join(OUT, m[1]))) { send(res, 404, { error: 'not found' }); return true; }
      const f = path.join(OUT, m[1], 'notes.json');
      if (get) { send(res, 200, readJson(f, {})); return true; }
      if (req.method === 'PUT') {
        const b = await bodyJson(req);
        if (!b || typeof b !== 'object' || Array.isArray(b)) { send(res, 400, { error: 'JSON 객체가 필요해요' }); return true; }
        const clean = {};
        for (const [k, v] of Object.entries(b).slice(0, 100)) if (SAFE.test(k) && v && typeof v === 'object') clean[k] = { star: !!v.star, note: str(v.note, 500) };
        fs.writeFileSync(f, JSON.stringify(clean, null, 1) + '\n'); send(res, 200, { ok: true }); return true;
      }
    }

    if (p === '/api/yue2/import' && req.method === 'POST') {
      fs.mkdirSync(UIQ, { recursive: true });
      const tmp = path.join(UIQ, `_upload_${Date.now()}.zip`);
      try {
        let n = 0; const LIMIT = 1.5 * 1024 ** 3;
        await new Promise((resolve, reject) => {
          const ws = fs.createWriteStream(tmp);
          req.on('data', (c) => { n += c.length; if (n > LIMIT) { reject(new Error('파일이 너무 커요')); req.destroy(); } });
          req.on('error', reject); ws.on('error', reject); ws.on('finish', resolve);
          req.pipe(ws);
        });
        if (n < 100) throw new Error('받은 파일이 비어 있어요');
        const r = await node('yue2-import.mjs', [tmp], 300000);
        send(res, 200, { ok: true, bytes: n, log: tail(r.stdout) });
      } catch (e) { send(res, 400, { error: '가져오지 못했어요: ' + tail(String(e.stderr || e.stdout || e.message || e), 800) }); }
      finally { try { fs.unlinkSync(tmp); } catch { /* 없음 */ } }
      return true;
    }

    if (p === '/api/yue2/compose' && req.method === 'POST') {
      const b = await bodyJson(req);
      if (!b) { send(res, 400, { error: '요청을 읽을 수 없어요' }); return true; }
      const id = str(b.id, 30);
      if (!/^[A-Za-z0-9_-]{2,30}$/.test(id)) { send(res, 400, { error: '이름(id)은 영어·숫자·-·_ 2~30자로 써 주세요' }); return true; }
      const bpm = Math.round(+b.bpm);
      if (!(bpm >= 60 && bpm <= 200)) { send(res, 400, { error: '빠르기(BPM)는 60~200 으로 써 주세요' }); return true; }
      const secs = Array.isArray(b.sections) ? b.sections : [];
      if (!secs.length || secs.length > 40 || secs.some((s) => !Array.isArray(s) || !SECTIONS.includes(s[0]) || !(Number.isInteger(s[1]) && s[1] >= 1 && s[1] <= 32))) { send(res, 400, { error: `구간표가 올바르지 않아요 (구간 이름: ${SECTIONS.join(', ')} / 마디 1~32)` }); return true; }
      const seeds = (Array.isArray(b.seeds) ? b.seeds : []).map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x < 2 ** 31).slice(0, 6);
      if (!seeds.length) { send(res, 400, { error: '시드(숫자)를 1개 이상 써 주세요' }); return true; }
      try {
        fs.mkdirSync(UIQ, { recursive: true });
        const brief = path.join(UIQ, `${id}.brief.json`), qdir = path.join(UIQ, `${id}_job`);
        fs.writeFileSync(brief, JSON.stringify({ title: str(b.title, 80) || id, bpm, timeSig: [4, 4], key: str(b.key, 20) || 'C major', brief: '앱 AI 곡 패널에서 만든 구간표', sections: secs, tracks: [] }, null, 1) + '\n');
        const args = [brief, '--id', id, '--out', qdir, '--seeds', seeds.join(',')];
        for (const [opt, key] of [['base', 'base'], ['voice', 'voice'], ['voice-e', 'voiceE'], ['voice-f', 'voiceF']]) { const v = str(b[key], 400); if (v) args.push('--' + opt, v); }
        const r1 = await node('yue2-compose-first.mjs', args, 60000);
        const r2 = await node('yue2-job.mjs', ['--queue', qdir, '--out', JOBS], 60000);
        const mz = /(yue2_job_[0-9-]+\.zip)/.exec(r2.stdout);
        if (!mz) throw new Error('작업 zip 이름을 찾지 못했어요');
        const conds = fs.readdirSync(path.join(qdir, id), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
        send(res, 200, { ok: true, zip: mz[1], zipPath: rel(path.join(JOBS, mz[1])), conditions: conds, log: tail(r1.stdout + '\n' + r2.stdout, 3000) });
      } catch (e) { send(res, 400, { error: '요청을 만들지 못했어요: ' + tail(String(e.stderr || e.stdout || e.message || e), 800) }); }
      return true;
    }

    m = /^\/api\/yue2\/jobs\/(yue2_job_[0-9-]+\.zip)$/.exec(p);
    if (m && get) {
      const f = path.join(JOBS, m[1]);
      if (!fs.existsSync(f)) { send(res, 404, { error: 'not found' }); return true; }
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': fs.statSync(f).size, 'Content-Disposition': `attachment; filename="${m[1]}"`, 'Cache-Control': 'no-store' });
      fs.createReadStream(f).pipe(res); return true;
    }

    if (p === '/api/yue2/lyrics' && get) {
      const list = fs.existsSync(LYR) ? fs.readdirSync(LYR).filter((f) => f.endsWith('.txt') && !f.startsWith('.')).sort() : [];
      send(res, 200, list); return true;
    }
    m = /^\/api\/yue2\/lyrics\/(.+\.txt)$/.exec(p);
    if (m && get) {
      const name = m[1];
      if (path.basename(name) !== name || name.startsWith('.') || !fs.existsSync(path.join(LYR, name))) { send(res, 404, { error: 'not found' }); return true; }
      send(res, 200, fs.readFileSync(path.join(LYR, name)), 'text/plain; charset=utf-8'); return true;
    }

    if (p === '/api/yue2/pack' && req.method === 'POST') {
      const b = await bodyJson(req);
      if (!b) { send(res, 400, { error: '요청을 읽을 수 없어요' }); return true; }
      const set = str(b.set, 60), cond = str(b.cond, 60), id = str(b.id, 40);
      if (!SAFE.test(set) || !SAFE.test(cond)) { send(res, 400, { error: '고른 조건 이름이 올바르지 않아요' }); return true; }
      if (!/^[a-z0-9][a-z0-9_-]{1,39}$/i.test(id)) { send(res, 400, { error: '패키지 이름(id)은 영어·숫자·-·_ 2~40자로 써 주세요' }); return true; }
      const dir = path.join(OUT, set, cond), audio = path.join(dir, 'audio.flac'), abc = path.join(dir, 'score.abc');
      if (!fs.existsSync(audio) || !fs.existsSync(abc)) { send(res, 404, { error: '그 조건의 음원이나 악보(score.abc)가 없어요' }); return true; }
      const lyrics = typeof b.lyrics === 'string' ? b.lyrics.replace(/\r\n/g, '\n') : '';
      if (!lyrics.trim() || lyrics.length > 100000) { send(res, 400, { error: '가사를 넣어 주세요 ([Verse] 같은 구간 이름 아래에 줄을 적어요)' }); return true; }
      if (fs.existsSync(path.join(AI, id)) && !b.overwrite) { send(res, 409, { error: `ai-songs/${id} 가 이미 있어요. 덮어쓰려면 확인을 눌러 주세요.`, exists: true }); return true; }
      try {
        fs.mkdirSync(UIQ, { recursive: true });
        const lf = path.join(UIQ, `${id}.lyrics.txt`);
        fs.writeFileSync(lf, lyrics);
        const args = ['--id', id, '--title', str(b.title, 80) || id, '--audio', rel(audio), '--abc', rel(abc), '--lyrics', rel(lf)];
        const sub = str(b.subtitle, 120); if (sub) args.push('--subtitle', sub);
        const r = await node('ai-song-pack.mjs', args, 900000);
        send(res, 200, { ok: true, id, log: tail(r.stdout) });
      } catch (e) { send(res, 400, { error: '패키지를 만들지 못했어요: ' + tail(String(e.stderr || e.stdout || e.message || e), 1500) }); }
      return true;
    }

    send(res, 404, { error: 'not found' });
    return true;
  };
}
