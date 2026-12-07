// "🤖 AI 곡" 창 — YuE2 작업의 앞뒤를 앱에서: ① 결과 zip 가져오기·조건별 비교 청취(별표·메모) ② 새 곡 요청(작곡 먼저 1단계) 만들기 ③ 영상 패키지 만들기.
// 서버 기능은 server-yue2.mjs (/api/yue2/…). AI 서버(RunPod)를 켜고 끄는 일은 비용이 들어 여기서 하지 않는다(Claude Code 가 사용자 승인 후 실행).
import { toast, copyText } from './ui.js';
import { openLyrics } from './lyriceditor.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const midiName = (m) => (m == null ? '-' : NOTE[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1));
export const mmss = (s) => (s == null ? '-' : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`);
const J = async (url, init) => { const r = await fetch(url, init); let j = null; try { j = await r.json(); } catch { /* 글자 */ } return { r, j }; };

let runs = [], curSet = '', playing = null, notes = {}, notesTimer = null;
const audio = () => $('ai-audio');

/** 구간표 글("intro 4" 줄들) → [[이름, 마디]] . 잘못되면 { error } */
export function parseSections(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim(); if (!line) continue;
    const m = /^([A-Za-z-]+)\s*[:\s]\s*(\d+)\s*(?:마디|bars?)?$/i.exec(line);
    if (!m) return { error: `이 줄을 읽을 수 없어요: "${line}" (예: verse 8)` };
    out.push([m[1].toLowerCase(), +m[2]]);
  }
  return out.length ? out : { error: '구간표가 비어 있어요' };
}

// ───────── 탭
function showTab(name) {
  document.querySelectorAll('[data-aitab]').forEach((b) => b.classList.toggle('on', b.dataset.aitab === name));
  for (const id of ['listen', 'req', 'pack']) $('ai-' + id).hidden = id !== name;
  if (name === 'pack') fillPackSelects();
}

// ───────── ① 결과 듣기
async function loadRuns(select) {
  const { j } = await J('/api/yue2/runs');
  runs = Array.isArray(j) ? j : [];
  const sel = $('ai-set');
  sel.innerHTML = '';
  for (const s of runs) { const o = el('option', '', `${s.set} (${s.items.length}곡)`); o.value = s.set; sel.appendChild(o); }
  if (!runs.length) { $('ai-msg').textContent = '아직 가져온 결과가 없어요 — 📥 로 서버에서 받은 zip 을 가져오세요.'; curSet = ''; renderList(); return; }
  curSet = select && runs.some((s) => s.set === select) ? select : (runs.some((s) => s.set === curSet) ? curSet : runs[0].set);
  sel.value = curSet;
  await loadNotes();
  renderList();
}
async function loadNotes() { const { j } = curSet ? await J(`/api/yue2/notes/${encodeURIComponent(curSet)}`) : { j: {} }; notes = j && typeof j === 'object' ? j : {}; }
function saveNotesSoon() {
  clearTimeout(notesTimer); const set = curSet, body = JSON.stringify(notes);
  notesTimer = setTimeout(() => fetch(`/api/yue2/notes/${encodeURIComponent(set)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body }).catch(() => toast('메모를 저장하지 못했어요', { kind: 'err' })), 500);
}

function renderList() {
  const box = $('ai-list'); box.innerHTML = '';
  const s = runs.find((x) => x.set === curSet); if (!s) return;
  for (const it of s.items) {
    const n = notes[it.cond] || {};
    const row = el('div', 'ai-row' + (playing === it.cond ? ' now' : ''));
    const play = el('button', 'mini ai-play', playing === it.cond && !audio().paused ? '⏸' : '▶'); play.title = '듣기 / 멈춤';
    play.addEventListener('click', () => playCond(it.cond));
    const star = el('button', 'mini ai-star' + (n.star ? ' on' : ''), n.star ? '★' : '☆'); star.title = '마음에 드는 곡 표시';
    star.addEventListener('click', () => { notes[it.cond] = { ...(notes[it.cond] || {}), star: !n.star }; saveNotesSoon(); renderList(); });
    const head = el('div', 'ai-head');
    head.appendChild(el('b', '', it.cond));
    head.appendChild(el('span', 'ai-len', mmss(it.seconds)));
    if (it.full) head.appendChild(el('span', 'ai-badge ok', '전체 구성'));
    const sc = it.score;
    head.appendChild(el('span', 'dim', sc ? `${sc.bars}마디 · ${sc.key} · ♩${sc.bpm} · 가수 음 ${sc.notes}개 · 중앙 ${midiName(sc.medianMidi)}` : '악보 없음'));
    head.appendChild(el('span', 'dim', `시드 ${it.seed ?? '-'} · ${it.cot || ''} · ${it.mb}MB`));
    const memo = el('input', 'ai-memo'); memo.type = 'text'; memo.placeholder = '메모 (예: 목소리 좋음, 영어 또렷)'; memo.value = n.note || '';
    memo.addEventListener('input', () => { notes[it.cond] = { ...(notes[it.cond] || {}), note: memo.value }; saveNotesSoon(); });
    const pack = el('button', 'mini', '📦'); pack.title = '이 조건으로 영상 패키지 만들기 (③)';
    pack.addEventListener('click', () => { showTab('pack'); fillPackSelects(curSet, it.cond, true); });
    const style = el('div', 'ai-style dim', it.style); style.title = it.style;
    const top = el('div', 'ai-top1'); top.append(play, star, head, pack);
    row.append(top, memo, style);
    box.appendChild(row);
  }
}

function playCond(cond) {
  const a = audio(), keep = $('ai-keep').checked, prevT = a.currentTime || 0;
  if (playing === cond) { a.paused ? a.play() : a.pause(); return; }
  const wasPlaying = !a.paused || prevT > 0;
  playing = cond;
  a.src = `/api/yue2/audio/${encodeURIComponent(curSet)}/${encodeURIComponent(cond)}`;
  a.addEventListener('loadedmetadata', function once() {
    a.removeEventListener('loadedmetadata', once);
    if (keep && wasPlaying && prevT > 0) a.currentTime = Math.min(prevT, Math.max(0, (a.duration || prevT) - 1));
    a.play().catch(() => {});
  });
  a.load();                                   // preload 가 꺼져 있어도 소리 정보를 받아 오게 한다(받아야 loadedmetadata 가 와서 이어 듣기가 됨)
  $('ai-now').textContent = `▶ ${curSet} / ${cond}`;
  renderList();
}

async function importZip(file) {
  if (!file) return;
  const msg = $('ai-msg'); msg.textContent = `가져오는 중… (${(file.size / 1048576).toFixed(0)}MB)`;
  try {
    const r = await fetch('/api/yue2/import', { method: 'POST', body: file });
    const j = await r.json();
    if (!r.ok || !j.ok) throw new Error(j.error || r.status);
    const sum = /전체 \d+개 · 성공 \d+ · 실패 \d+/.exec(j.log || '');
    toast('가져왔어요' + (sum ? ' — ' + sum[0] : ''), { kind: 'ok', ms: 5000 });
    msg.textContent = '';
    const before = new Set(runs.map((s) => s.set + ':' + s.mtime));
    await loadRuns();
    const fresh = runs.find((s) => !before.has(s.set + ':' + s.mtime)) || runs[0];
    if (fresh) { curSet = fresh.set; $('ai-set').value = curSet; await loadNotes(); renderList(); }
  } catch (e) { msg.textContent = ''; toast('가져오지 못했어요: ' + (e.message || e), { kind: 'err', ms: 7000 }); }
}

// ───────── ② 요청 만들기
const COTTON = {
  id: 'cottonsky', title: 'Cotton Sky', bpm: 130, key: 'A minor',
  sections: 'intro 4\nverse 8\npre-chorus 4\nchorus 8\ninterlude 4\nverse 8\npre-chorus 4\nchorus 8\nbridge 8\nchorus 8\noutro 4',
  base: 'Korean and English lyrics, Y2K-inspired K-pop, UK garage 2-step shuffle with Jersey club kick pattern, minimal sub bass, soft airy synth pads, plucky clean guitar, lo-fi dreamy bedroom-pop texture, short catchy repetitive hook, 130 BPM',
  voice: 'female vocal, airy breathy young girl-group voice, soft cool laid-back delivery, no belting',
  voiceE: 'whispery soft female vocals, intimate close-mic, gentle and sweet, no male vocals',
  voiceF: 'bright clear young female pop vocal, light and playful, subtle auto-tune, no male vocals',
  seeds: '2031,2032,2033,2034',
};
function fillReq(v) { $('rq-id').value = v.id; $('rq-title').value = v.title; $('rq-bpm').value = v.bpm; $('rq-key').value = v.key; $('rq-sections').value = v.sections; $('rq-base').value = v.base; $('rq-voice').value = v.voice; $('rq-voice-e').value = v.voiceE; $('rq-voice-f').value = v.voiceF; $('rq-seeds').value = v.seeds; }

async function makeRequest() {
  const msg = $('rq-msg'), out = $('rq-out'); out.hidden = true;
  const secs = parseSections($('rq-sections').value);
  if (secs.error) { msg.textContent = '⚠ ' + secs.error; return; }
  const seeds = $('rq-seeds').value.split(/[,\s]+/).filter(Boolean).map(Number);
  if (!seeds.length || seeds.some((x) => !Number.isInteger(x) || x < 0)) { msg.textContent = '⚠ 시드는 0 이상의 정수를 쉼표로 적어 주세요'; return; }
  msg.textContent = '만드는 중…';
  const { r, j } = await J('/api/yue2/compose', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: $('rq-id').value.trim(), title: $('rq-title').value.trim(), bpm: +$('rq-bpm').value, key: $('rq-key').value.trim(), sections: secs, seeds, base: $('rq-base').value, voice: $('rq-voice').value, voiceE: $('rq-voice-e').value, voiceF: $('rq-voice-f').value }) });
  if (!r.ok || !j || !j.ok) { msg.textContent = '⚠ ' + ((j && j.error) || r.status); return; }
  msg.textContent = '';
  out.hidden = false; out.innerHTML = '';
  const a = el('a', 'filebtn', `⬇ 작업 zip 내려받기 (${j.zip})`); a.href = `/api/yue2/jobs/${j.zip}`; a.download = j.zip;
  const ask = `JK-COMPOSER 폴더의 yue2-test/인수인계_다른채팅용.md 를 먼저 읽고, 작업 묶음 ${j.zipPath} 를 RunPod 서버에서 실행해서 결과 zip 을 받아 줘. 서버를 켜기 전에는 꼭 나한테 비용 승인(RTX 4090 약 $0.9/시간, 한 번에 $0.1~0.4)을 받고, 끝나면 결과를 받아서 검증한 뒤 서버를 꺼 줘. 받은 결과는 이 앱의 🤖 AI 곡 → ① 에서 가져올 거야.`;
  const cp = el('button', 'accent', '📋 Claude Code 에 줄 말 복사'); cp.addEventListener('click', async () => toast((await copyText(ask)) ? '복사했어요. Claude Code 채팅에 붙여넣으세요.' : '복사하지 못했어요', { ms: 3000 }));
  const row = el('div', 'row'); row.append(a, cp); out.appendChild(row);
  out.appendChild(el('p', 'dim', `조건 ${j.conditions.length}개: ${j.conditions.join(' · ')}  (파일: ${j.zipPath})`));
  out.appendChild(el('p', 'dim', '서버 실행은 비용이 들어서 Claude Code 에 맡겨요(승인 후 실행 → 결과 zip 을 받아 ①에서 가져오기).'));
}

// ───────── ③ 패키지 만들기
function fillPackSelects(set, cond, prefill) {
  const sets = runs.filter((s) => s.items.some((i) => i.score));
  const ss = $('pk-set'); const keep = set || ss.value || curSet;
  ss.innerHTML = ''; for (const s of sets) { const o = el('option', '', s.set); o.value = s.set; ss.appendChild(o); }
  if (sets.some((s) => s.set === keep)) ss.value = keep;
  const s = sets.find((x) => x.set === ss.value), cs = $('pk-cond'); cs.innerHTML = '';
  for (const i of s ? s.items.filter((x) => x.score) : []) { const o = el('option', '', `${i.cond} (${mmss(i.seconds)}${i.full ? ' · 전체' : ''})`); o.value = i.cond; cs.appendChild(o); }
  if (cond) cs.value = cond;
  if (prefill) { const slug = `${ss.value}-${cs.value}`.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40); $('pk-id').value = slug; $('pk-title').value = $('pk-title').value || ''; }
}
async function loadLyricList() {
  const { j } = await J('/api/yue2/lyrics'); const sel = $('pk-lyr');
  sel.innerHTML = '<option value="">(직접 붙여넣기)</option>'; for (const n of Array.isArray(j) ? j : []) { const o = el('option', '', n); o.value = n; sel.appendChild(o); }
}
async function packGo(overwrite = false) {
  const msg = $('pk-msg'), log = $('pk-log'); log.hidden = true;
  const body = { set: $('pk-set').value, cond: $('pk-cond').value, id: $('pk-id').value.trim(), title: $('pk-title').value.trim(), subtitle: $('pk-sub').value.trim(), lyrics: $('pk-text').value, overwrite };
  if (!body.set || !body.cond) { msg.textContent = '⚠ 묶음과 조건을 고르세요'; return; }
  if (!body.title) { msg.textContent = '⚠ 제목을 써 주세요'; return; }
  msg.textContent = '만드는 중… (악보·음원 맞추는 데 10~40초)'; $('pk-go').disabled = true;
  try {
    const { r, j } = await J('/api/yue2/pack', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (r.status === 409 && j && j.exists) { msg.textContent = ''; if (confirm(`"${body.id}" 패키지가 이미 있어요. 덮어쓸까요?`)) return await packGo(true); return; }
    if (!r.ok || !j || !j.ok) { msg.textContent = '⚠ ' + ((j && j.error) || r.status); return; }
    msg.textContent = '';
    log.hidden = false; log.textContent = j.log;
    toast(`패키지 "${body.id}" 를 만들었어요. 영상 창 → 영상 소스 → 🎤 AI 곡 에서 고르세요.`, { kind: 'ok', ms: 8000, actions: [{ label: '✍️ 가사 확인', fn: openLyrics }] });
  } finally { $('pk-go').disabled = false; }
}

// ───────── 시작
export async function openAiPanel(tab = 'listen') {
  $('modal-ai').hidden = false;
  showTab(tab);
  await loadRuns(curSet);
  loadLyricList();
}

export function initAiPanel() {
  $('btn-ai').addEventListener('click', () => openAiPanel());
  document.querySelectorAll('[data-aitab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.aitab)));
  $('ai-set').addEventListener('change', async (e) => { curSet = e.target.value; playing = null; audio().pause(); await loadNotes(); renderList(); });
  $('ai-zip').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; importZip(f); });
  audio().addEventListener('play', renderList); audio().addEventListener('pause', renderList);
  new MutationObserver(() => { if ($('modal-ai').hidden) audio().pause(); }).observe($('modal-ai'), { attributes: true, attributeFilter: ['hidden'] });
  $('rq-fill').addEventListener('click', () => fillReq(COTTON));
  $('rq-go').addEventListener('click', makeRequest);
  fillReq({ ...COTTON, id: 'mysong', title: 'My Song', bpm: 124, key: 'A minor', sections: 'intro 4\nverse 8\nchorus 8\nverse 8\nchorus 8\nbridge 8\nchorus 8\noutro 4', base: '', voice: '', voiceE: '', voiceF: '', seeds: '2031,2032,2033,2034' });
  $('pk-set').addEventListener('change', () => fillPackSelects($('pk-set').value));
  $('pk-lyr').addEventListener('change', async (e) => { if (!e.target.value) return; const r = await fetch('/api/yue2/lyrics/' + encodeURIComponent(e.target.value)); if (r.ok) $('pk-text').value = await r.text(); });
  $('pk-go').addEventListener('click', () => packGo(false));
  $('pk-edit').addEventListener('click', () => openLyrics());
}
