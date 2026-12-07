// 컨셉 갤러리, Claude 패널, 도움말
import { S, applyConcept, loadSong, emit } from './state.js';
import { CONCEPTS, CONCEPTS_BY_ID } from './concepts.js';
import { PATCHES_BY_ID } from './patches.js';
import { stringifySong, normalizeSong, extractJson } from './score.js';
import { toast, copyText } from './ui.js';
import { afterLoad, serverStatus, listFolder, loadFromFolder, saveToFolder } from './files.js';

const $ = (id) => document.getElementById(id);

// ───────── 컨셉 갤러리
function buildConceptGrid() {
  const grid = $('concept-grid');
  grid.innerHTML = '';
  for (const c of CONCEPTS) {
    const b = document.createElement('button');
    b.className = 'card' + (S.song.concept === c.id ? ' cur' : '');
    const nm = (r) => (PATCHES_BY_ID[c.roles[r].patch] || {}).name;
    b.innerHTML = `<div class="em">${c.emoji}</div><b>${c.name}</b><div class="d">${c.desc}</div>
      <div class="ins">🎤 ${nm('melody')}<br>🎹 ${nm('chords')}<br>🎸 ${nm('bass')}<br>🥁 ${nm('drums')}</div>`;
    b.addEventListener('click', () => {
      applyConcept(c.id, { withTempo: $('concept-tempo').checked });
      buildConceptGrid();
      toast(`${c.emoji} "${c.name}" 컨셉 적용 — 마음에 안 들면 Ctrl+Z`, { kind: 'ok', ms: 2500 });
    });
    grid.appendChild(b);
  }
}
export function openConcepts() { buildConceptGrid(); $('modal-concept').hidden = false; }

// ───────── Claude 패널
let guideCache = null;
async function getGuide() {
  if (guideCache) return guideCache;
  try {
    const r = await fetch('/api/guide');
    if (r.ok) guideCache = (await r.text()).split('<!-- CLAUDE-CODE-ONLY -->')[0];
  } catch { /* ignore */ }
  return guideCache || '(COMPOSER_GUIDE.md를 불러오지 못했어요 — 서버가 켜져 있는지 확인하세요)';
}

const conceptLine = (id) => (id && CONCEPTS_BY_ID[id] ? `컨셉: ${id} (${CONCEPTS_BY_ID[id].name})` : '');

async function buildNewPrompt(req, concept, bars) {
  return `${await getGuide()}\n\n---\n# 요청\n새 곡을 작곡해 주세요.\n${req}\n${conceptLine(concept)}\n길이: 약 ${bars}마디\n\n위 가이드의 "곡 JSON 형식"을 지켜서, 곡 전체를 JSON 객체 하나로만 출력하세요 (설명 글은 JSON 밖에 최소한으로).`;
}
async function buildRevisePrompt(req) {
  S.song.brief = $('song-brief').value || S.song.brief;
  return `${await getGuide()}\n\n---\n# 현재 곡 (JSON)\n${stringifySong(S.song)}\n\n# 수정 요청\n${req}\n\n요청한 부분만 바꾸고 나머지는 최대한 유지한, 수정된 곡 전체를 JSON 객체 하나로 출력하세요.`;
}

function importText(text) {
  const raw = extractJson(text);
  const song = normalizeSong(raw);
  if (!song.tracks.length) throw new Error('트랙이 없는 JSON이에요.');
  loadSong(song);
  return song;
}

async function runCompose(mode) {
  const req = $('auto-req').value.trim();
  if (!req) return toast('어떤 곡을 원하는지 먼저 적어 주세요.', { kind: 'err' });
  const prog = $('auto-progress');
  prog.hidden = false; prog.textContent = '🎼 Claude가 작곡 중이에요… (길면 1~3분 걸려요)';
  $('auto-new').disabled = $('auto-revise').disabled = true;
  try {
    const body = { request: req, concept: $('auto-concept').value, bars: +$('auto-bars').value };
    if (mode === 'revise') body.song = stringifySong(S.song);
    const r = await fetch('/api/compose', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok && r.headers.get('content-type')?.includes('json')) throw new Error((await r.json()).error);
    const reader = r.body.getReader(); const dec = new TextDecoder();
    let buf = '', done = null;
    for (;;) {
      const { value, done: fin } = await reader.read();
      if (fin) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        const ev = JSON.parse(line);
        if (ev.type === 'progress') prog.textContent = `🎼 작곡 중… ${ev.chars.toLocaleString()}자 받음`;
        else if (ev.type === 'error') throw new Error(ev.message);
        else if (ev.type === 'done') done = ev;
      }
    }
    if (!done) throw new Error('응답이 중간에 끊겼어요.');
    const song = importText(done.text);
    afterLoad(song, song.title);
    if (done.stop === 'max_tokens') toast('답이 너무 길어 잘렸을 수 있어요. 곡이 짧거나 끝이 어색하면 길이를 줄여 다시 요청해 보세요.', { kind: 'err', ms: 8000 });
    prog.hidden = true;
  } catch (e) {
    prog.textContent = '⚠ ' + e.message;
  } finally {
    $('auto-new').disabled = $('auto-revise').disabled = false;
  }
}

async function refreshSongs() {
  const list = $('song-list');
  try {
    const { groups } = await listFolder();
    list.innerHTML = groups.length ? '' : '<div class="small">아직 곡이 없어요. Claude Code가 곡을 만들거나 위 버튼으로 저장하면 여기에 나타나요.</div>';
    for (const g of groups) {
      const it = document.createElement('div');
      it.className = 'it';
      it.innerHTML = `<span title="${g.base}">${g.json ? '📄' : '🎵'} ${g.base}</span><small>${g.json ? 'json ' : ''}${g.mid ? 'mid' : ''}</small>`;
      const b = document.createElement('button'); b.textContent = '열기'; b.className = 'mini';
      b.addEventListener('click', () => loadFromFolder(g).catch((e) => toast(e.message, { kind: 'err' })));
      it.appendChild(b); list.appendChild(it);
    }
  } catch { list.innerHTML = '<div class="small">곡 폴더에 연결할 수 없어요. <code>node server.js</code>로 앱을 열었는지 확인하세요.</div>'; }
}

// 곡 폴더 감시: Claude Code가 새 파일을 넣거나 고치면 알림
let seen = null;
async function pollFolder() {
  try {
    const { raw } = await listFolder();
    const now = new Map(raw.map((x) => [x.name, x.mtime]));
    if (seen) {
      for (const [name, m] of now) {
        if (!seen.has(name) || seen.get(name) < m) {
          if (!/\.json$/i.test(name) && now.has(name.replace(/\.(mid|midi)$/i, '.json'))) continue; // json이 있으면 json만 알림
          const base = name.replace(/\.(mid|midi|json)$/i, '');
          toast(`📥 곡 폴더에 새 곡/수정본이 왔어요: ${base}`, { kind: 'ok', ms: 9000, actions: [{ label: '열기', fn: () => loadFromFolder({ base, json: /\.json$/i.test(name), mid: !/\.json$/i.test(name) }).catch((e) => toast(e.message, { kind: 'err' })) }] });
        }
      }
    }
    seen = now;
    if (!$('drawer').hidden) refreshSongs();
  } catch { /* 서버 없음 */ }
}
export function markFolderSeen() { listFolder().then(({ raw }) => { seen = new Map(raw.map((x) => [x.name, x.mtime])); }).catch(() => {}); }

export async function initPanels() {
  // 모달 닫기
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => { b.closest('.modal').hidden = true; }));
  document.querySelectorAll('.modal').forEach((m) => m.addEventListener('pointerdown', (e) => { if (e.target === m) m.hidden = true; }));
  document.querySelector('[data-close-drawer]').addEventListener('click', () => { $('drawer').hidden = true; });

  // 탭
  document.querySelectorAll('#claude-tabs button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('#claude-tabs button').forEach((x) => x.classList.toggle('on', x === b));
    document.querySelectorAll('.tab-body').forEach((t) => { t.hidden = t.dataset.tab !== b.dataset.tab; });
    if (b.dataset.tab === 'code') refreshSongs();
  }));
  $('auto-concept').innerHTML = '<option value="">알아서</option>' + CONCEPTS.map((c) => `<option value="${c.id}">${c.emoji} ${c.name}</option>`).join('');

  const st = await serverStatus();
  const box = $('auto-status');
  if (!st) { box.className = 'note warn'; box.textContent = '서버 없이 열린 상태예요. start.bat(또는 node server.js)으로 실행하면 이 기능을 쓸 수 있어요. 다른 두 탭은 서버 없이도 일부 쓸 수 있어요.'; $('auto-new').disabled = $('auto-revise').disabled = true; }
  else if (!st.hasKey) { box.className = 'note warn'; box.innerHTML = '아직 <b>Claude API 키</b>가 없어서 이 탭은 꺼져 있어요. <code>JK-COMPOSER/.env</code> 파일에 <code>ANTHROPIC_API_KEY=키</code>를 넣고 서버를 다시 켜면 돼요. 키 없이도 <b>"채팅에 복사"</b>·<b>"Claude Code 폴더"</b> 탭으로 똑같이 쓸 수 있어요.'; $('auto-new').disabled = $('auto-revise').disabled = true; }
  else { box.className = 'note'; box.textContent = `연결됨 · 모델 ${st.model}`; }
  if (st) $('songs-dir').textContent = st.songsDir;

  $('auto-new').addEventListener('click', () => runCompose('new'));
  $('auto-revise').addEventListener('click', () => runCompose('revise'));

  $('chat-copy-new').addEventListener('click', async () => {
    const req = $('chat-req').value.trim();
    if (!req) return toast('원하는 곡을 먼저 적어 주세요.', { kind: 'err' });
    const ok = await copyText(await buildNewPrompt(req, '', 32));
    toast(ok ? '복사했어요! Claude 채팅에 붙여넣으세요.' : '복사에 실패했어요.', { kind: ok ? 'ok' : 'err' });
  });
  $('chat-copy-revise').addEventListener('click', async () => {
    const req = $('chat-req').value.trim();
    if (!req) return toast('어떻게 고치고 싶은지 적어 주세요.', { kind: 'err' });
    const ok = await copyText(await buildRevisePrompt(req));
    toast(ok ? '현재 곡과 함께 복사했어요! Claude 채팅에 붙여넣으세요.' : '복사에 실패했어요.', { kind: ok ? 'ok' : 'err' });
  });
  $('chat-load').addEventListener('click', () => {
    try { const song = importText($('chat-paste').value); afterLoad(song, song.title); $('chat-paste').value = ''; }
    catch (e) { toast('곡을 읽지 못했어요: ' + e.message, { kind: 'err', ms: 6000 }); }
  });

  $('code-save').addEventListener('click', async () => {
    S.song.brief = $('song-brief').value;
    try { const base = await saveToFolder(); markFolderSeen(); toast(`songs/${base}.json · .mid 저장 완료 — 이제 Claude Code에게 읽고 고쳐 달라고 하세요`, { kind: 'ok', ms: 6000 }); setTimeout(refreshSongs, 300); }
    catch (e) { toast(e.message, { kind: 'err' }); }
  });
  $('code-refresh').addEventListener('click', refreshSongs);
  $('song-brief').addEventListener('input', () => { S.song.brief = $('song-brief').value; });

  markFolderSeen();
  setInterval(pollFolder, 3000);
}

export function openClaude() {
  $('drawer').hidden = false;
  $('song-brief').value = S.song.brief || '';
}
export function openHelp() { $('modal-help').hidden = false; }
void emit;
