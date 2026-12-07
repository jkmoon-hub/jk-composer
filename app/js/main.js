// 시작점: 화면 연결, 단축키, 자동 저장
import { S, on, emit, undo, redo, canUndo, canRedo, loadSong, normalizeSong, changed, checkpoint } from './state.js';
import { emptySong, setBpm } from './score.js';
import { effectiveKey, beatsPerBar } from './analyze.js';
import * as T from './transport.js';
import * as E from './edit.js';
import { initRoll, zoom, relayout, focusTrack, requestDraw } from './roll.js';
import { initArrange } from './arrange.js';
import { initPanels, openConcepts, openClaude, openHelp } from './panels.js';
import { initHum } from './humui.js';
import { initSoundfontUI } from './soundfont.js';
import { openFile, saveMidi, saveJson, saveWav, saveToFolder } from './files.js';
import { initVideoUI, openVideo } from './videoexport.js';
import { initLyrics, openLyrics } from './lyriceditor.js';
import { initAiPanel } from './aipanel.js';
import { toast } from './ui.js';

const $ = (id) => document.getElementById(id);
const KEY = 'jk-composer-autosave-v1';

// ───────── 헤더
const titleEl = $('song-title');
function syncHeader() {
  titleEl.value = S.song.title;
  $('bpm').value = Math.round(S.song.bpm);
  $('meta-sig').textContent = `${S.song.timeSig[0]}/${S.song.timeSig[1]}`;
  const k = effectiveKey(S.song);
  $('meta-key').textContent = S.song.key || (k ? k.name + ' (추정)' : '조 미정');
  $('btn-undo').disabled = !canUndo();
  $('btn-redo').disabled = !canRedo();
}
function syncTime() {
  const bpb = beatsPerBar(S.song);
  const bar = Math.floor(S.pos / bpb + 1e-6) + 1;
  const beat = Math.floor(S.pos - (bar - 1) * bpb + 1e-6) + 1;
  $('time').textContent = `${bar} : ${beat}`;
}
let hdrQueued = false;
on('song', () => {
  T.refresh();
  if (hdrQueued) return; hdrQueued = true;
  setTimeout(() => { hdrQueued = false; syncHeader(); }, 120);
});
on('titlechange', syncHeader);
on('pos', syncTime);
on('transport', () => { $('btn-play').textContent = S.playing ? '⏸' : '▶'; });

titleEl.addEventListener('change', () => { checkpoint(); S.song.title = titleEl.value.trim() || '제목 없음'; changed(); });
$('bpm').addEventListener('change', (e) => { checkpoint(); setBpm(S.song, +e.target.value || 100); changed(); });

// 전송 버튼
$('btn-play').addEventListener('click', () => T.toggle());
$('btn-stop').addEventListener('click', () => T.stop());
$('btn-home').addEventListener('click', () => T.seek(0));
$('btn-loop').addEventListener('click', (e) => { S.loop = !S.loop; e.currentTarget.classList.toggle('on', S.loop); });
$('btn-undo').addEventListener('click', () => undo());
$('btn-redo').addEventListener('click', () => redo());
$('btn-concept').addEventListener('click', openConcepts);
$('btn-lyrics').addEventListener('click', openLyrics);
initAiPanel();
$('btn-claude').addEventListener('click', openClaude);
$('btn-help').addEventListener('click', openHelp);

// 파일
$('btn-new').addEventListener('click', () => {
  const s = normalizeSong({ title: '새 곡', bpm: 100, key: 'C major', concept: 'pop', tracks: [
    { name: '멜로디', role: 'melody' }, { name: '코드 반주', role: 'chords' }, { name: '베이스', role: 'bass' }, { name: '드럼', role: 'drums' },
  ] });
  T.stop(); loadSong(s); toast('새 곡이에요. 멜로디 줄이 선택돼 있어요 — 아래 건반 화면의 빈 곳을 클릭해서 음표를 찍어 보세요!', { ms: 5000 });
});
$('btn-open').addEventListener('click', () => $('file-input').click());
$('file-input').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) { T.stop(); openFile(f); } e.target.value = ''; });
const menu = $('save-menu');
$('btn-save').addEventListener('click', (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; });
document.addEventListener('click', () => { menu.hidden = true; });
menu.addEventListener('click', async (e) => {
  const act = e.target.closest('button')?.dataset.act;
  if (!act) return;
  menu.hidden = true;
  if (act === 'mid') saveMidi();
  else if (act === 'json') saveJson();
  else if (act === 'wav') saveWav();
  else if (act === 'video') openVideo();
  else if (act === 'folder') {
    try { const b = await saveToFolder(); toast(`songs/${b}.json · .mid 저장 완료`, { kind: 'ok' }); } catch (err) { toast(err.message, { kind: 'err' }); }
  }
});

// 드래그&드롭
let dragDepth = 0;
window.addEventListener('dragenter', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { dragDepth++; $('dropzone').hidden = false; } });
window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('dropzone').hidden = true; });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault(); dragDepth = 0; $('dropzone').hidden = true;
  const f = e.dataTransfer?.files?.[0];
  if (f) { T.stop(); openFile(f); }
});

// ───────── 에디터 도구
document.querySelectorAll('#mode-seg button').forEach((b) => b.addEventListener('click', () => {
  S.mode = b.dataset.mode;
  document.querySelectorAll('#mode-seg button').forEach((x) => x.classList.toggle('on', x === b));
}));
$('snap').addEventListener('change', (e) => { S.snap = +e.target.value; requestDraw(); });
$('zoom-in').addEventListener('click', () => zoom(1.25));
$('zoom-out').addEventListener('click', () => zoom(0.8));
$('n-up').addEventListener('click', () => E.transpose(1));
$('n-down').addEventListener('click', () => E.transpose(-1));
$('n-oct-up').addEventListener('click', () => E.transpose(12));
$('n-oct-dn').addEventListener('click', () => E.transpose(-12));
$('n-del').addEventListener('click', () => E.deleteSelected());
const velEl = $('n-vel');
velEl.addEventListener('pointerdown', () => { if (S.sel.size) checkpoint(); });
velEl.addEventListener('input', () => E.setVelocity(+velEl.value));
on('select', () => { if (S.sel.size) velEl.value = [...S.sel][0].v; });
$('op-quant').addEventListener('click', () => { const n = E.quantize(); toast(n ? `${n}개 음표를 격자에 맞췄어요` : '맞출 음표가 없어요', { ms: 2000 }); });
$('op-scale').addEventListener('click', () => {
  const n = E.fitToKey();
  toast(n < 0 ? '조를 알 수 없거나 드럼 트랙이에요' : n ? `${n}개 음표를 키에 맞는 음으로 옮겼어요` : '이미 모두 키에 맞아요 👍', { ms: 2500 });
});
$('op-human').addEventListener('click', () => { const n = E.humanize(); toast(n ? `${n}개 음표를 사람처럼 살짝 흩뜨렸어요` : '대상이 없어요', { ms: 2000 }); });
$('chk-scale').addEventListener('change', (e) => { S.showScale = e.target.checked; requestDraw(); });
$('chk-follow').addEventListener('change', (e) => { S.follow = e.target.checked; });
$('space').addEventListener('input', (e) => { S.userFx.space = +e.target.value; T.refresh(); });
// 마스터 EQ: 곡(song.fx)에 저장돼서 곡 파일·WAV 내보내기에 그대로 따라간다
for (const [id, key] of [['eq-low', 'eqLow'], ['eq-high', 'eqHigh'], ['loud', 'loud']]) {
  const el = $(id), out = $(id + '-v');
  el.addEventListener('pointerdown', () => checkpoint());
  el.addEventListener('input', () => { S.song.fx[key] = +el.value; out.textContent = (+el.value > 0 && key !== 'loud' ? '+' : '') + el.value; changed(); });
}
const syncEq = () => {
  for (const [id, key] of [['eq-low', 'eqLow'], ['eq-high', 'eqHigh'], ['loud', 'loud']]) {
    const v = S.song.fx?.[key] ?? 0;
    $(id).value = v; $(id + '-v').textContent = (v > 0 && key !== 'loud' ? '+' : '') + v;
  }
};
on('titlechange', syncEq);
on('loaded', syncEq);

// 위/아래 경계선 끌기
{
  const split = $('split');
  let on_ = false;
  split.addEventListener('pointerdown', (e) => { on_ = true; split.setPointerCapture(e.pointerId); });
  split.addEventListener('pointermove', (e) => {
    if (!on_) return;
    const top = $('main').getBoundingClientRect().top;
    const h = Math.max(90, Math.min(window.innerHeight - 300, e.clientY - top));
    document.documentElement.style.setProperty('--arr-h', h + 'px');
  });
  split.addEventListener('pointerup', () => { on_ = false; relayout(); emit('song'); });
}

// ───────── 단축키
document.addEventListener('keydown', (e) => {
  const tag = e.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') { if (!(tag === 'INPUT' && e.target.type === 'range')) return; }
  if (document.querySelector('.modal:not([hidden])')) { if (e.key === 'Escape') document.querySelectorAll('.modal').forEach((m) => (m.hidden = true)); return; }
  const ctrl = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  if (e.code === 'Space') { e.preventDefault(); T.toggle(); return; }
  if (ctrl && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (ctrl && k === 'y') { e.preventDefault(); redo(); return; }
  if (ctrl && k === 'a') { e.preventDefault(); E.selectAll(); return; }
  if (ctrl && k === 'c') { E.copy(false); return; }
  if (ctrl && k === 'x') { E.copy(true); return; }
  if (ctrl && k === 'v') { E.paste(); return; }
  if (ctrl && k === 'd') { e.preventDefault(); E.duplicate(); return; }
  if (ctrl && k === 's') { e.preventDefault(); saveMidi(); return; }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); E.deleteSelected(); return; }
  if (e.key === 'Escape') { S.sel.clear(); emit('select'); return; }
  if (e.key === 'Home') { T.seek(0); return; }
  if (e.key === 'ArrowUp') { e.preventDefault(); E.transpose(e.shiftKey ? 12 : 1); return; }
  if (e.key === 'ArrowDown') { e.preventDefault(); E.transpose(e.shiftKey ? -12 : -1); return; }
  if (e.key === 'ArrowLeft') { e.preventDefault(); E.nudge(-S.snap); return; }
  if (e.key === 'ArrowRight') { e.preventDefault(); E.nudge(S.snap); return; }
});

// ───────── 자동 저장
let saveTimer = null;
on('song', () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(S.song)); } catch { /* 용량 초과 등 무시 */ } }, 800);
});

// ───────── 시작
async function boot() {
  initArrange();
  initRoll();
  await initPanels();
  initHum();
  initSoundfontUI();
  initVideoUI();
  initLyrics();
  let song = null;
  try { const raw = localStorage.getItem(KEY); if (raw) song = normalizeSong(JSON.parse(raw)); } catch { /* ignore */ }
  const demo = !song || !song.tracks.some((t) => t.notes.length);
  if (demo) {
    try {
      const r = await fetch('/api/songs/demo-sunny-pop.json');
      if (r.ok) { const { extractJson } = await import('./score.js'); song = normalizeSong(extractJson(await r.text())); }
    } catch { /* 서버 없음 */ }
  }
  loadSong(song || emptySong(), { keepHistory: false });
  syncHeader(); syncTime(); syncEq();
  focusTrack();
  if (!localStorage.getItem('jk-seen-help')) { try { localStorage.setItem('jk-seen-help', '1'); } catch { /* ignore */ } openHelp(); }
}
boot();

// 디버깅·검증용 훅
window.__jk = { S, T, E, emit };
