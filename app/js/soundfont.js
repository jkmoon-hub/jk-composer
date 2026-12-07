// 사운드폰트(.sf2) 상태 관리 + 브라우저에 저장(IndexedDB) + 불러오기 화면
import { S, on, emit } from './state.js';
import { parseSf2 } from './sf2.js';
import * as T from './transport.js';
import { GM_NAMES } from './gmnames.js';
import { PATCHES_BY_ID, isKit } from './patches.js';
import { KIT_PRESET } from './sf2.js';
import { toast } from './ui.js';
import { REAL } from './realistic.js';

export const SF = { font: null, name: '', size: 0, on: false, thick: true, synthDrums: true };
try { SF.thick = localStorage.getItem('jk-sf-thick') !== '0'; SF.synthDrums = localStorage.getItem('jk-sf-synthdrums') !== '0'; } catch { /* ignore */ }
// 사운드폰트 음량 보정(dB). 사운드폰트 샘플은 내장 신스보다 작게 녹음돼 있어서 기본으로 키워 준다. 사운드폰트마다 다르니 🎼 창에서 조절.
export const SF_GAIN_DEFAULT = 8;   // 같은 곡에서 내장 신스와 평균 음량이 1dB 안쪽(GeneralUser GS 기준)
SF.gainDb = SF_GAIN_DEFAULT;
try { const g = parseFloat(localStorage.getItem('jk-sf-gain')); if (Number.isFinite(g)) SF.gainDb = Math.max(0, Math.min(18, g)); } catch { /* ignore */ }
export const sfGainLin = () => Math.pow(10, SF.gainDb / 20);
const sfOpts = () => ({ thick: SF.thick, synthDrums: SF.synthDrums, gain: sfGainLin() });
export function setSfGain(db) {
  SF.gainDb = Math.max(0, Math.min(18, +db || 0));
  try { localStorage.setItem('jk-sf-gain', String(SF.gainDb)); } catch { /* ignore */ }
  T.setSoundfont(SF.on ? SF.font : null, sfOpts());
  emit('sf');
}
const $ = (id) => document.getElementById(id);
export const activeFont = () => (SF.on ? SF.font : null);
try { REAL.on = localStorage.getItem('jk-real-on') !== '0'; } catch { /* ignore */ }
export function setReal(on) {
  REAL.on = !!on;
  try { localStorage.setItem('jk-real-on', REAL.on ? '1' : '0'); } catch { /* ignore */ }
  emit('sf');
}

// ───────── 저장소 (큰 파일이라 localStorage 대신 IndexedDB)
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('jk-composer', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbPut(key, val) { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction('files', 'readwrite'); t.objectStore('files').put(val, key); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
async function idbGet(key) { const db = await idb(); return new Promise((res, rej) => { const q = db.transaction('files').objectStore('files').get(key); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); }
async function idbDel(key) { const db = await idb(); return new Promise((res) => { const t = db.transaction('files', 'readwrite'); t.objectStore('files').delete(key); t.oncomplete = res; }); }

const mb = (n) => (n / 1048576).toFixed(n > 10485760 ? 0 : 1) + 'MB';

export function setThick(on) {
  SF.thick = !!on;
  try { localStorage.setItem('jk-sf-thick', SF.thick ? '1' : '0'); } catch { /* ignore */ }
  T.setSoundfont(SF.on ? SF.font : null, sfOpts());
  emit('sf');
}

export function setSynthDrums(on) {
  SF.synthDrums = !!on;
  try { localStorage.setItem('jk-sf-synthdrums', SF.synthDrums ? '1' : '0'); } catch { /* ignore */ }
  T.setSoundfont(SF.on ? SF.font : null, sfOpts());
  emit('sf');
}

export function setEnabled(onOff) {
  SF.on = !!onOff && !!SF.font;
  T.setSoundfont(SF.on ? SF.font : null, sfOpts());
  try { localStorage.setItem('jk-sf-on', SF.on ? '1' : '0'); } catch { /* ignore */ }
  emit('sf');
}

export async function loadBuffer(buf, name, { remember = true } = {}) {
  const font = parseSf2(buf);                // 형식이 잘못되면 여기서 예외 → 호출한 쪽이 안내
  SF.font = font; SF.name = name; SF.size = buf.byteLength;
  setEnabled(true);
  if (remember) { try { await idbPut('soundfont', { name, buf }); } catch { toast('파일이 커서 브라우저에 저장하지 못했어요. 다음에 열 때 다시 불러와야 해요.', { ms: 5000 }); } }
}

export function unload() {
  SF.font = null; SF.name = ''; SF.size = 0;
  setEnabled(false);
  idbDel('soundfont').catch(() => {});
}

export async function restore() {
  try {
    const saved = await idbGet('soundfont');
    if (!saved) return;
    SF.font = parseSf2(saved.buf); SF.name = saved.name; SF.size = saved.buf.byteLength;
    setEnabled(localStorage.getItem('jk-sf-on') === '1');
  } catch { /* 저장된 파일이 깨졌으면 무시 */ }
}

// ───────── 화면
function gmName(p) { return GM_NAMES[p] || `프로그램 ${p}`; }

function mapRows() {
  if (!SF.font) return '';
  const f = SF.font;
  const rows = S.song.tracks.map((t) => {
    const patch = PATCHES_BY_ID[t.patch];
    let label, preset;
    if (t.role === 'drums' || (patch && isKit(patch.id))) {
      const kp = KIT_PRESET[t.patch] ?? 0;
      const use = f.hasPreset(128, kp) ? kp : f.hasPreset(128, 0) ? 0 : -1;
      label = '드럼 키트'; preset = use >= 0 ? f.presets.find((p) => p.bank === 128 && p.preset === use)?.name : null;
    } else {
      const prog = Number.isFinite(t.program) ? t.program : patch ? patch.gm : 0;
      label = gmName(prog); preset = f.hasPreset(0, prog) ? f.presets.find((p) => p.bank === 0 && p.preset === prog)?.name : null;
    }
    return `<div class="it"><span title="${t.name}">${t.name}</span><small>${label} →</small><b class="${preset ? '' : 'miss'}">${preset || '없음 → 내장 신스'}</b></div>`;
  });
  return rows.join('');
}

function refresh() {
  const st = $('sf-status');
  if (!SF.font) {
    st.innerHTML = '불러온 사운드폰트가 없어요. 지금은 <b>내장 신스</b>로 연주해요.';
    $('sf-on').disabled = true; $('sf-unload').hidden = true;
  } else {
    st.innerHTML = `<b>${SF.name}</b> · ${mb(SF.size)} · 프리셋 ${SF.font.presets.length}개 · 샘플 ${SF.font.sampleCount}개<br>지금 연주: <b>${SF.on ? '사운드폰트' : '내장 신스'}</b>`;
    $('sf-on').disabled = false; $('sf-unload').hidden = false;
  }
  $('sf-thick').checked = SF.thick;
  $('sf-synthdrums').checked = SF.synthDrums;
  $('real-on').checked = REAL.on;
  $('sf-gain').value = SF.gainDb; $('sf-gain-v').textContent = '+' + SF.gainDb;
  $('sf-on').classList.toggle('on', SF.on);
  $('sf-off').classList.toggle('on', !SF.on);
  $('btn-sf').textContent = SF.on ? '🎼 사운드 ●' : '🎼 사운드';
  $('sf-map').innerHTML = SF.font ? `<div class="small">이 곡의 트랙이 사운드폰트의 어떤 악기로 연주되는지:</div>${mapRows()}` : '';
}

async function refreshServerList() {
  const box = $('sf-list');
  try {
    const r = await fetch('/api/soundfonts');
    const items = r.ok ? await r.json() : [];
    box.innerHTML = '';
    if (!items.length) { box.innerHTML = '<div class="small"><code>soundfonts</code> 폴더에 .sf2 파일을 넣으면 여기에 나타나요.</div>'; return; }
    for (const it of items) {
      const row = document.createElement('div'); row.className = 'it';
      const sf3 = /\.sf3$/i.test(it.name);
      row.innerHTML = `<span title="${it.name}">🎼 ${it.name}</span><small>${mb(it.size)}</small>`;
      const b = document.createElement('button'); b.className = 'mini'; b.textContent = sf3 ? 'SF3 미지원' : '불러오기'; b.disabled = sf3;
      b.addEventListener('click', async () => {
        const prog = $('sf-progress'); prog.hidden = false; prog.textContent = `"${it.name}" 읽는 중… (${mb(it.size)})`;
        try {
          const buf = await (await fetch('/api/soundfonts/' + encodeURIComponent(it.name))).arrayBuffer();
          await loadBuffer(buf, it.name);
          prog.hidden = true; toast(`🎼 "${it.name}" 불러왔어요. 이제 이 소리로 연주돼요.`, { kind: 'ok' });
        } catch (e) { prog.textContent = '⚠ ' + e.message; }
      });
      row.appendChild(b); box.appendChild(row);
    }
  } catch { box.innerHTML = '<div class="small">서버에 연결할 수 없어요. 아래 "파일 선택"으로 불러오세요.</div>'; }
}

function soundCheck() {
  const tr = S.song.tracks[S.selTrack];
  if (!tr) return;
  const T2 = T;
  if (tr.role === 'drums') [[36, 0], [42, 250], [38, 500], [42, 750], [36, 1000], [38, 1250], [49, 1500]].forEach(([p, ms]) => setTimeout(() => T2.audition(tr, p, 0.3, 105), ms));
  else [[60, 0], [64, 260], [67, 520], [72, 780], [67, 1040]].forEach(([p, ms]) => setTimeout(() => T2.audition(tr, p, 0.7, 95), ms));
}

export function initSoundfontUI() {
  $('btn-sf').addEventListener('click', () => { refresh(); refreshServerList(); $('modal-sf').hidden = false; });
  $('sf-on').addEventListener('click', () => setEnabled(true));
  $('sf-off').addEventListener('click', () => setEnabled(false));
  $('sf-unload').addEventListener('click', () => { unload(); toast('사운드폰트를 내렸어요. 내장 신스로 연주해요.', { ms: 2500 }); });
  $('sf-test').addEventListener('click', soundCheck);
  $('sf-thick').addEventListener('change', (e) => setThick(e.target.checked));
  $('sf-synthdrums').addEventListener('change', (e) => setSynthDrums(e.target.checked));
  $('real-on').addEventListener('change', (e) => setReal(e.target.checked));
  $('sf-gain').addEventListener('input', (e) => { $('sf-gain-v').textContent = '+' + e.target.value; });
  $('sf-gain').addEventListener('change', (e) => setSfGain(e.target.value));
  $('sf-file').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    const prog = $('sf-progress'); prog.hidden = false; prog.textContent = `"${f.name}" 읽는 중… (${mb(f.size)})`;
    try { await loadBuffer(await f.arrayBuffer(), f.name); prog.hidden = true; toast(`🎼 "${f.name}" 불러왔어요. 이제 이 소리로 연주돼요.`, { kind: 'ok' }); }
    catch (err) { prog.textContent = '⚠ ' + err.message; }
  });
  on('sf', refresh);
  on('tracks', () => { if (!$('modal-sf').hidden) refresh(); });
  on('loaded', () => { if (!$('modal-sf').hidden) refresh(); });
  restore().then(refresh);
}
