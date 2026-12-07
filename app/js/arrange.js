// 위쪽 트랙 목록: 이름·역할·악기·음량·뮤트/솔로 + 곡 전체 미리보기
import { S, on, emit, checkpoint, changed, selectTrack } from './state.js';
import { PATCHES, KITS, FAMILIES } from './patches.js';
import { ROLES } from './concepts.js';
import { syncProgram, newId } from './score.js';
import { beatsPerBar, songBars } from './analyze.js';
import { colorOf, focusTrack, relayout } from './roll.js';
import { seek } from './transport.js';
import { CONCEPTS_BY_ID, roleSetting } from './concepts.js';

const rowsEl = document.getElementById('arr-rows');
const rulerEl = document.getElementById('arr-ruler');
let previews = [];

function patchOptions(role) {
  const wantKit = role === 'drums';
  const list = wantKit ? KITS : PATCHES;
  const fams = wantKit ? ['타악·드럼'] : FAMILIES.filter((f) => f !== '타악·드럼');
  return fams.map((f) => `<optgroup label="${f}">${list.filter((p) => p.family === f).map((p) => `<option value="${p.id}">${p.name}</option>`).join('')}</optgroup>`).join('');
}
const roleOptions = ROLES.map((r) => `<option value="${r.id}">${r.icon} ${r.name}</option>`).join('');

export function buildRows() {
  rowsEl.innerHTML = '';
  previews = [];
  S.song.tracks.forEach((tr, i) => {
    const el = document.createElement('div');
    el.className = 'trk' + (i === S.selTrack ? ' sel' : '');
    el.style.setProperty('--tc', colorOf(i));
    el.innerHTML = `
      <div class="trk-head">
        <div class="l1">
          <span class="dot"></span>
          <input class="name" spellcheck="false" title="트랙 이름 (클릭해서 바꾸기)">
          <button class="mini mute" title="이 트랙 소리 끄기 (Mute)">M</button>
          <button class="mini solo" title="이 트랙만 듣기 (Solo)">S</button>
          <button class="mini del" title="트랙 삭제">✕</button>
        </div>
        <div class="l2">
          <select class="role" title="트랙의 역할 — 컨셉을 바꿀 때 이 역할에 맞는 악기가 골라져요">${roleOptions}</select>
          <select class="patch" title="악기">${patchOptions(tr.role)}</select>
          <input class="vol" type="range" min="0" max="1" step="0.01" title="음량">
        </div>
        <div class="l3">
          <label title="이 트랙의 공간감(리버브·딜레이 보내는 양)">공간 <input class="rev" type="range" min="0" max="1" step="0.01"></label>
          <label title="코러스 깊이 — 소리를 두툼하고 넓게 (0이면 꺼짐)">코러스 <input class="cho" type="range" min="0" max="1" step="0.01"></label>
          <label title="코러스 속도 — 오른쪽일수록 빠르게 일렁여요">속도 <input class="chs" type="range" min="0" max="1" step="0.01"></label>
        </div>
        <div class="l3">
          <label title="저음 컷(하이패스, Hz) — 패드·코드·멜로디의 웅웅거리는 저음을 정리해 킥·베이스가 들리게 해요. 왼쪽 끝이면 꺼짐">저음컷 <input class="hp" type="range" min="0" max="400" step="10"></label>
          <label title="컴프레서 — 큰 소리를 눌러 소리를 단단하고 고르게. 드럼은 빠르게, 나머지는 부드럽게 동작해요">압축 <input class="cmp" type="range" min="0" max="1" step="0.01"></label>
          <label title="사이드체인 — 킥이 울릴 때마다 이 트랙 소리가 순간 눌렸다 올라와요 (댄스곡의 펌핑). 드럼 트랙 자체엔 소용없어요">펌핑 <input class="duck" type="range" min="0" max="1" step="0.01"></label>
        </div>
      </div>
      <canvas class="trk-prev"></canvas>`;
    const q = (s) => el.querySelector(s);
    q('.name').value = tr.name;
    q('.role').value = tr.role;
    q('.patch').value = tr.patch;
    q('.vol').value = tr.vol;
    q('.rev').value = tr.rev;
    q('.cho').value = tr.cho || 0;
    q('.chs').value = tr.chs ?? 0.35;
    q('.hp').value = tr.hp || 0;
    q('.cmp').value = tr.cmp || 0;
    q('.duck').value = tr.duck || 0;
    q('.mute').classList.toggle('on', tr.mute);
    q('.solo').classList.toggle('on', tr.solo);

    el.addEventListener('pointerdown', (e) => {
      if (e.target.closest('input,select,button')) return;
      pick(i);
    });
    q('.name').addEventListener('focus', () => pick(i));
    q('.name').addEventListener('change', (e) => { checkpoint(); tr.name = e.target.value.trim() || tr.name; changed('tracks'); });
    q('.mute').addEventListener('click', () => { tr.mute = !tr.mute; q('.mute').classList.toggle('on', tr.mute); changed(); });
    q('.solo').addEventListener('click', () => { tr.solo = !tr.solo; q('.solo').classList.toggle('on', tr.solo); changed(); });
    q('.del').addEventListener('click', () => {
      if (tr.notes.length && !confirm(`"${tr.name}" 트랙을 삭제할까요? (Ctrl+Z로 되돌릴 수 있어요)`)) return;
      checkpoint(); S.song.tracks.splice(i, 1);
      S.selTrack = Math.max(0, Math.min(S.selTrack, S.song.tracks.length - 1)); S.sel.clear();
      changed('tracks'); emit('select');
    });
    q('.role').addEventListener('change', (e) => {
      checkpoint(); tr.role = e.target.value;
      const c = CONCEPTS_BY_ID[S.song.concept] || CONCEPTS_BY_ID.pop;
      const rs = roleSetting(c, tr.role);
      tr.patch = rs.patch; tr.vol = rs.vol; tr.pan = rs.pan; tr.rev = rs.rev; tr.cho = rs.cho ?? 0; tr.chs = rs.chs ?? 0.35; tr.hp = rs.hp ?? 0; tr.cmp = rs.cmp ?? 0; tr.duck = rs.duck ?? 0; syncProgram(tr);
      changed('tracks'); emit('select');
    });
    q('.patch').addEventListener('change', (e) => { checkpoint(); tr.patch = e.target.value; syncProgram(tr); changed(); });
    q('.vol').addEventListener('pointerdown', () => checkpoint());
    q('.vol').addEventListener('input', (e) => { tr.vol = +e.target.value; changed(); });
    for (const [cls, key] of [['.rev', 'rev'], ['.cho', 'cho'], ['.chs', 'chs'], ['.hp', 'hp'], ['.cmp', 'cmp'], ['.duck', 'duck']]) {
      q(cls).addEventListener('pointerdown', () => checkpoint());
      q(cls).addEventListener('input', (e) => { tr[key] = +e.target.value; changed(); });
    }
    rowsEl.appendChild(el);
    previews.push({ canvas: q('.trk-prev'), track: tr, index: i, el });
    q('.trk-prev').addEventListener('pointerdown', (e) => {
      pick(i);
      const r = e.currentTarget.getBoundingClientRect();
      const total = songBars(S.song) * beatsPerBar(S.song);
      seek(((e.clientX - r.left) / r.width) * total);
    });
  });
  drawAll();
}

function pick(i) {
  if (i === S.selTrack) return;
  selectTrack(i);
  focusTrack();
}

export function markSelection() {
  previews.forEach((p) => p.el.classList.toggle('sel', p.index === S.selTrack));
}

// ───────── 미리보기 그리기
function fit(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { g, w, h };
}

export function drawAll() {
  const bpb = beatsPerBar(S.song), bars = songBars(S.song), total = bars * bpb;
  // 눈금
  {
    const { g, w, h } = fit(rulerEl);
    g.clearRect(0, 0, w, h); g.fillStyle = '#1b1e26'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#8b93a7'; g.font = '10px sans-serif'; g.textBaseline = 'middle';
    const every = bars > 48 ? 8 : bars > 24 ? 4 : 2;
    for (let b = 0; b < bars; b++) {
      const x = (b / bars) * w;
      if (b % every === 0) { g.fillStyle = '#3a4058'; g.fillRect(x, 14, 1, 10); g.fillStyle = '#8b93a7'; g.fillText(String(b + 1), x + 3, 8); }
      else { g.fillStyle = '#2c3140'; g.fillRect(x, 19, 1, 5); }
    }
    const px = (S.pos / total) * w;
    g.fillStyle = '#ff5d5d'; g.fillRect(px - 4, 0, 9, 3); g.fillRect(px, 0, 1.5, h);
  }
  for (const p of previews) {
    const { g, w, h } = fit(p.canvas);
    const tr = p.track, color = colorOf(p.index);
    g.clearRect(0, 0, w, h); g.fillStyle = p.index === S.selTrack ? '#1d2130' : '#14161c'; g.fillRect(0, 0, w, h);
    for (let b = 0; b < bars; b++) { g.fillStyle = b % 4 === 0 ? '#2c3140' : '#1e222d'; g.fillRect((b / bars) * w, 0, 1, h); }
    if (tr.notes.length) {
      const drum = tr.role === 'drums';
      let lo = 127, hi = 0;
      for (const n of tr.notes) { lo = Math.min(lo, n.p); hi = Math.max(hi, n.p); }
      const span = Math.max(12, hi - lo + 1);
      g.globalAlpha = tr.mute ? 0.25 : 0.9;
      g.fillStyle = color;
      for (const n of tr.notes) {
        const x = (n.t / total) * w, nw = Math.max(1, (n.d / total) * w);
        let y;
        if (drum) y = 4 + ((n.p * 7) % 11) * ((h - 12) / 11);
        else y = 3 + (1 - (n.p - lo) / span) * (h - 9);
        g.fillRect(x, y, nw, drum ? 3 : 3);
      }
      g.globalAlpha = 1;
    }
    const px = (S.pos / total) * w;
    g.fillStyle = '#ff5d5d'; g.fillRect(px, 0, 1.5, h);
  }
}

export function initArrange() {
  document.getElementById('add-role').innerHTML = roleOptions;
  document.getElementById('btn-add-track').addEventListener('click', () => {
    const role = document.getElementById('add-role').value;
    const c = CONCEPTS_BY_ID[S.song.concept] || CONCEPTS_BY_ID.pop;
    const rs = roleSetting(c, role);
    const r = ROLES.find((x) => x.id === role);
    checkpoint();
    const tr = { id: newId(), name: r.name, role, patch: rs.patch, program: 0, vol: rs.vol, pan: rs.pan, rev: rs.rev, cho: rs.cho ?? 0, chs: rs.chs ?? 0.35, hp: rs.hp ?? 0, cmp: rs.cmp ?? 0, duck: rs.duck ?? 0, mute: false, solo: false, notes: [] };
    syncProgram(tr);
    S.song.tracks.push(tr);
    S.selTrack = S.song.tracks.length - 1; S.sel.clear();
    changed('tracks'); emit('select'); focusTrack();
  });
  on('tracks', () => { buildRows(); });
  let queued = false;
  const later = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; drawAll(); }); };
  on('select', () => { markSelection(); later(); });
  on('song', later);
  on('pos', later);
  window.addEventListener('resize', () => { drawAll(); });
  new ResizeObserver(() => drawAll()).observe(rowsEl);
  buildRows();
}
void relayout;
