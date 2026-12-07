// JK 작곡실 로컬 서버 (외부 패키지 없음)
//  - app/ 정적 파일 제공
//  - songs/ 폴더 읽기·쓰기  ← Claude Code가 이 폴더에 곡을 넣으면 앱이 알아챈다
//  - /api/compose : ANTHROPIC_API_KEY가 있으면 앱에서 곧바로 Claude에게 작곡을 맡긴다
// 실행: node server.js   (기본 http://localhost:5757, 내 컴퓨터에서만 접속 가능)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeYue2Api } from './server-yue2.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(ROOT, 'app');
const SONGS = path.join(ROOT, 'songs');
const SF_DIR = path.join(ROOT, 'soundfonts');
const AV_DIR = path.join(ROOT, 'avatars');
const AI_DIR = path.join(ROOT, 'ai-songs');
const GUIDE = path.join(ROOT, 'COMPOSER_GUIDE.md');
const PORT = Number(process.env.PORT) || 5757;

// .env 간단 읽기 (KEY=VALUE)
try {
  for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch { /* .env 없음 */ }

const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.md': 'text/markdown; charset=utf-8', '.mid': 'audio/midi', '.wav': 'audio/wav' };
const SONG_EXT = new Set(['.mid', '.midi', '.json']);

fs.mkdirSync(SONGS, { recursive: true });
fs.mkdirSync(SF_DIR, { recursive: true });
fs.mkdirSync(AV_DIR, { recursive: true });

const send = (res, code, body, type = 'application/json; charset=utf-8') => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const safeSongName = (name) => {
  const base = path.basename(decodeURIComponent(name || ''));
  if (!base || base !== decodeURIComponent(name) || base.startsWith('.') || !SONG_EXT.has(path.extname(base).toLowerCase())) return null;
  return base;
};
const readBody = (req, limit = 8 * 1024 * 1024) => new Promise((resolve, reject) => {
  const chunks = []; let n = 0;
  req.on('data', (c) => { n += c.length; if (n > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
  req.on('end', () => resolve(Buffer.concat(chunks)));
  req.on('error', reject);
});
// 다른 웹사이트가 이 서버로 몰래 요청하는 것을 막는다 (쓰기·API 호출은 같은 출처만)
const sameOrigin = (req) => {
  const o = req.headers.origin;
  if (!o) return true;
  try { const u = new URL(o); return ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) && String(u.port || 80) === String(PORT); } catch { return false; }
};

const yue2Api = makeYue2Api({ ROOT, send, readBody });

function listSongs() {
  return fs.readdirSync(SONGS)
    .filter((f) => SONG_EXT.has(path.extname(f).toLowerCase()) && !f.startsWith('.'))
    .map((f) => { const st = fs.statSync(path.join(SONGS, f)); return { name: f, size: st.size, mtime: st.mtimeMs }; })
    .sort((a, b) => b.mtime - a.mtime);
}

// ── Claude에게 작곡 요청 (스트리밍) ─────────────────────────────
async function compose(req, res) {
  if (!process.env.ANTHROPIC_API_KEY) return send(res, 400, { error: 'ANTHROPIC_API_KEY가 설정되어 있지 않아요. README의 "앱에서 바로 Claude 쓰기"를 보세요.' });
  let body;
  try { body = JSON.parse((await readBody(req)).toString('utf8')); } catch { return send(res, 400, { error: '요청을 읽을 수 없어요.' }); }
  const guide = (fs.existsSync(GUIDE) ? fs.readFileSync(GUIDE, 'utf8') : '').split('<!-- CLAUDE-CODE-ONLY -->')[0];
  const system = `${guide}\n\n---\n응답 규칙: 설명 없이 위 "곡 JSON 형식"을 따르는 JSON 객체 하나만 출력하세요. 코드블록(\`\`\`json)으로 감싸도 됩니다.`;
  const user = body.song
    ? `현재 곡(JSON)입니다:\n${body.song}\n\n수정 요청: ${body.request}\n\n요청한 부분만 바꾸고 나머지는 최대한 그대로 유지한 전체 곡 JSON을 출력하세요.`
    : `새 곡을 작곡해 주세요.\n요청: ${body.request}\n${body.concept ? `컨셉: ${body.concept}\n` : ''}${body.bars ? `길이: 약 ${body.bars}마디\n` : ''}`;

  res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
  const line = (o) => res.write(JSON.stringify(o) + '\n');
  const ac = new AbortController();
  res.on('close', () => ac.abort());
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: ac.signal,
      headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 32000, stream: true, system, messages: [{ role: 'user', content: user }] }),
    });
    if (!r.ok) { line({ type: 'error', message: `Claude API 오류 ${r.status}: ${(await r.text()).slice(0, 400)}` }); return res.end(); }
    const dec = new TextDecoder();
    let buf = '', text = '', lastNotify = 0, stop = null;
    for await (const chunk of r.body) {
      buf += dec.decode(chunk, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!l.startsWith('data:')) continue;
        let ev; try { ev = JSON.parse(l.slice(5)); } catch { continue; }
        if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') {
          text += ev.delta.text;
          if (text.length - lastNotify > 400) { lastNotify = text.length; line({ type: 'progress', chars: text.length }); }
        } else if (ev.type === 'message_delta' && ev.delta?.stop_reason) stop = ev.delta.stop_reason;
        else if (ev.type === 'error') { line({ type: 'error', message: ev.error?.message || 'API 스트림 오류' }); return res.end(); }
      }
    }
    line({ type: 'done', text, stop });
  } catch (e) {
    if (e.name !== 'AbortError') line({ type: 'error', message: String(e.message || e) });
  }
  res.end();
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const p = decodeURIComponent(url.pathname);

    if (p.startsWith('/api/')) {
      if (req.method !== 'GET' && !sameOrigin(req)) return send(res, 403, { error: 'forbidden origin' });
      if (p === '/api/status') return send(res, 200, { ok: true, hasKey: !!process.env.ANTHROPIC_API_KEY, model: MODEL, songsDir: SONGS });
      if (p === '/api/guide') return send(res, 200, fs.existsSync(GUIDE) ? fs.readFileSync(GUIDE, 'utf8') : '', 'text/markdown; charset=utf-8');
      if (p === '/api/songs' && req.method === 'GET') return send(res, 200, listSongs());
      if (p.startsWith('/api/songs/')) {
        const name = safeSongName(p.slice('/api/songs/'.length));
        if (!name) return send(res, 400, { error: '파일 이름이 올바르지 않아요 (.mid/.json만 가능)' });
        const file = path.join(SONGS, name);
        if (req.method === 'GET') return fs.existsSync(file) ? send(res, 200, fs.readFileSync(file), MIME[path.extname(name)] || 'application/octet-stream') : send(res, 404, { error: 'not found' });
        if (req.method === 'PUT') { fs.writeFileSync(file, await readBody(req)); return send(res, 200, { ok: true, name }); }
      }
      if (p === '/api/soundfonts' && req.method === 'GET') {
        const list = fs.readdirSync(SF_DIR).filter((f) => /\.(sf2|sf3)$/i.test(f) && !f.startsWith('.')).map((f) => ({ name: f, size: fs.statSync(path.join(SF_DIR, f)).size }));
        return send(res, 200, list);
      }
      if (p.startsWith('/api/soundfonts/') && req.method === 'GET') {
        const raw = p.slice('/api/soundfonts/'.length);
        const name = path.basename(raw);
        if (!name || name !== raw || name.startsWith('.') || !/\.(sf2|sf3)$/i.test(name)) return send(res, 400, { error: '파일 이름이 올바르지 않아요 (.sf2만 가능)' });
        const file = path.join(SF_DIR, name);
        if (!fs.existsSync(file)) return send(res, 404, { error: 'not found' });
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': fs.statSync(file).size, 'Cache-Control': 'no-store' });
        return fs.createReadStream(file).pipe(res);
      }
      // 춤추는 아바타(VRM) 목록·파일 — avatars/ 폴더
      if (p === '/api/avatars' && req.method === 'GET') {
        const list = fs.readdirSync(AV_DIR).filter((f) => /\.(vrm|glb)$/i.test(f) && !f.startsWith('.')).map((f) => ({ name: f, size: fs.statSync(path.join(AV_DIR, f)).size }));
        return send(res, 200, list);
      }
      if (p.startsWith('/api/avatars/') && req.method === 'GET') {
        const raw = p.slice('/api/avatars/'.length);
        const name = path.basename(raw);
        if (!name || name !== raw || name.startsWith('.') || !/\.(vrm|glb)$/i.test(name)) return send(res, 400, { error: '파일 이름이 올바르지 않아요 (.vrm만 가능)' });
        const file = path.join(AV_DIR, name);
        if (!fs.existsSync(file)) return send(res, 404, { error: 'not found' });
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': fs.statSync(file).size, 'Cache-Control': 'no-store' });
        return fs.createReadStream(file).pipe(res);
      }
      // AI 곡 영상 패키지 — ai-songs/<id>/{meta.json,score.abc,lyrics.txt,sync.json}, 음원은 meta.audio 가 가리키는 파일(JK-COMPOSER 폴더 안)
      if (p === '/api/aisongs' && req.method === 'GET') {
        const out = [];
        if (fs.existsSync(AI_DIR)) for (const d of fs.readdirSync(AI_DIR, { withFileTypes: true })) {
          if (!d.isDirectory() || d.name.startsWith('.')) continue;
          try { const m = JSON.parse(fs.readFileSync(path.join(AI_DIR, d.name, 'meta.json'), 'utf8')); if (m.id === d.name && fs.existsSync(path.join(ROOT, m.audio))) out.push({ id: m.id, title: m.title, subtitle: m.subtitle, audioSeconds: m.audioSeconds, lines: m.lines, shorts: m.shorts || null }); } catch { /* 깨진 패키지는 건너뜀 */ }
        }
        return send(res, 200, out);
      }
      // 가사 저장: 화면에 쓰는 가사만 고칠 수 있다(악보·음원·보정값은 도구가 만든 그대로)
      const lm = /^\/api\/aisongs\/([A-Za-z0-9_-]+)\/lyrics\.txt$/.exec(p);
      if (lm && req.method === 'PUT') {
        const dir = path.join(AI_DIR, lm[1]);
        if (!fs.existsSync(path.join(dir, 'meta.json'))) return send(res, 404, { error: 'not found' });
        const body = await readBody(req);
        if (body.length > 100000) return send(res, 413, { error: '가사가 너무 길어요' });
        fs.writeFileSync(path.join(dir, 'lyrics.txt'), body);
        return send(res, 200, { ok: true });
      }
      const am = /^\/api\/aisongs\/([A-Za-z0-9_-]+)\/(meta\.json|score\.abc|lyrics\.txt|sync\.json|extras\.json|members\.json|story\.json|lyric_timing\.json|audio)$/.exec(p);
      if (am && req.method === 'GET') {
        const dir = path.join(AI_DIR, am[1]);
        let file = path.join(dir, am[2]);
        if (am[2] === 'audio') {
          let m; try { m = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')); } catch { return send(res, 404, { error: 'not found' }); }
          file = path.resolve(ROOT, m.audio);
          if (!file.startsWith(ROOT + path.sep) || !/\.(flac|wav|mp3|m4a|ogg)$/i.test(file)) return send(res, 400, { error: '음원 경로가 올바르지 않아요' });
        }
        if (!fs.existsSync(file)) return send(res, 404, { error: 'not found' });
        const type = am[2] === 'audio' ? 'application/octet-stream' : am[2].endsWith('.json') ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8';
        res.writeHead(200, { 'Content-Type': type, 'Content-Length': fs.statSync(file).size, 'Cache-Control': 'no-store' });
        return fs.createReadStream(file).pipe(res);
      }
      if (await yue2Api(req, res, p)) return;      // AI 곡 패널(결과 가져오기·비교 청취·요청 만들기·패키지 만들기) — server-yue2.mjs
      // 만든 영상을 JK-COMPOSER/videos/ 에도 저장(브라우저 다운로드와 별개) — 이름은 영상 창이 정한 것만 받는다
      const vm = /^\/api\/videos\/([^/\\]{1,120}\.(mp4|webm))$/.exec(p);
      if (vm && req.method === 'PUT') {
        const name = vm[1];
        if (name.startsWith('.')) return send(res, 400, { error: '파일 이름이 올바르지 않아요' });
        const dir = path.join(ROOT, 'videos'); fs.mkdirSync(dir, { recursive: true });
        const body = await readBody(req, 700 * 1024 * 1024);
        fs.writeFileSync(path.join(dir, name), body);
        return send(res, 200, { ok: true, name, bytes: body.length });
      }
      if (p === '/api/compose' && req.method === 'POST') return compose(req, res);
      return send(res, 404, { error: 'not found' });
    }

    // 정적 파일
    let rel = p === '/' ? '/index.html' : p;
    const file = path.normalize(path.join(APP, rel));
    if (!file.startsWith(APP + path.sep) && file !== APP) return send(res, 403, 'forbidden', 'text/plain');
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return send(res, 200, fs.readFileSync(file), MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
    return send(res, 404, 'not found', 'text/plain');
  } catch (e) {
    send(res, 500, { error: String(e.message || e) });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  🎼 JK 작곡실이 열렸어요 →  http://localhost:${PORT}`);
  console.log(`  곡 폴더: ${SONGS}`);
  console.log(`  앱에서 Claude 호출: ${process.env.ANTHROPIC_API_KEY ? '사용 가능 (' + MODEL + ')' : '꺼짐 (ANTHROPIC_API_KEY 없음 — 복사/붙여넣기·Claude Code 연동은 그대로 쓸 수 있어요)'}\n`);
});
