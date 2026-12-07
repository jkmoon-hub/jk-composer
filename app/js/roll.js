// 피아노롤 에디터 (캔버스)
import { S, on, emit, curTrack, checkpoint, changed } from './state.js';
import { sortNotes } from './score.js';
import { beatsPerBar, songBars, chordTimeline, effectiveKey } from './analyze.js';
import { NOTE_NAMES, noteName, scalePcs, GM_DRUMS } from './theory.js';
import { audition, seek } from './transport.js';

export const TRACK_COLORS = ['#ff6b6b', '#ffa94d', '#ffd43b', '#69db7c', '#38d9a9', '#4dabf7', '#748ffc', '#da77f2', '#f783ac', '#adb5bd'];
export const colorOf = (i) => TRACK_COLORS[i % TRACK_COLORS.length];

const KEYW = 64, HEAD = 46, RULER = 24;
const RH = 15, RH_DRUM = 24;
const BLACK = new Set([1, 3, 6, 8, 10]);
const DRUM_ORDER = [49, 57, 51, 59, 53, 46, 42, 44, 54, 70, 56, 50, 48, 47, 45, 43, 41, 39, 37, 40, 38, 35, 36];

const scroller = document.getElementById('roll-scroll');
const canvas = document.getElementById('roll');
const sizer = document.getElementById('roll-sizer');
const g = canvas.getContext('2d');
let W = 0, H = 0, dpr = 1;
let rows = [], rowIdx = new Map(), rh = RH;
let chordCache = { rev: -1, list: [] };
let drag = null;
let dirty = true;

export const requestDraw = () => { dirty = true; };

// ───────── 행(음높이) 구성
function buildRows() {
  const tr = curTrack();
  rows = [];
  if (tr && tr.role === 'drums') {
    rh = RH_DRUM;
    const present = new Set(tr.notes.map((n) => n.p));
    const base = [49, 51, 46, 42, 50, 48, 45, 41, 39, 37, 38, 36];
    const all = new Set([...base, ...present]);
    const order = (p) => { const i = DRUM_ORDER.indexOf(p); return i < 0 ? 100 + p : i; };
    [...all].sort((a, b) => order(a) - order(b)).forEach((p) => rows.push({ p, label: GM_DRUMS[p] || `#${p}`, black: false }));
  } else {
    rh = RH;
    for (let p = 108; p >= 21; p--) rows.push({ p, label: noteName(p), black: BLACK.has(p % 12) });
  }
  rowIdx = new Map(rows.map((r, i) => [r.p, i]));
}

function layout() {
  buildRows();
  const bpb = beatsPerBar(S.song);
  const bars = songBars(S.song) + 4;
  sizer.style.width = KEYW + bars * bpb * S.pxBeat + 'px';
  sizer.style.height = HEAD + rows.length * rh + 'px';
  resize();
}
function resize() {
  const r = scroller.getBoundingClientRect();
  dpr = window.devicePixelRatio || 1;
  W = Math.max(100, Math.floor(r.width)); H = Math.max(60, Math.floor(r.height));
  if (canvas.width !== W * dpr || canvas.height !== H * dpr) {
    canvas.width = W * dpr; canvas.height = H * dpr;
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  }
  dirty = true;
}

export function focusTrack() {
  const tr = curTrack();
  if (!tr) return;
  buildRows();
  let center;
  if (tr.role === 'drums') center = 0;
  else if (tr.notes.length) { const ps = tr.notes.map((n) => n.p).sort((a, b) => a - b); center = ps[ps.length >> 1]; } else center = 64;
  const idx = rowIdx.get(center) ?? Math.floor(rows.length / 2);
  scroller.scrollTop = Math.max(0, HEAD + idx * rh - (H - HEAD) / 2);
  dirty = true;
}

const beatX = (b) => KEYW + b * S.pxBeat - scroller.scrollLeft;
const xBeat = (x) => (x - KEYW + scroller.scrollLeft) / S.pxBeat;
const rowY = (i) => HEAD + i * rh - scroller.scrollTop;
const yRow = (y) => Math.floor((y - HEAD + scroller.scrollTop) / rh);
const snapB = (b, floor = false) => { const s = S.snap; return Math.max(0, (floor ? Math.floor(b / s + 1e-6) : Math.round(b / s)) * s); };
const r4 = (x) => Math.round(x * 10000) / 10000;

// ───────── 그리기
function chords() {
  if (chordCache.rev !== S.rev && !drag) chordCache = { rev: S.rev, list: chordTimeline(S.song) };
  return chordCache.list;
}

function draw() {
  dirty = false;
  const tr = curTrack();
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  g.fillStyle = '#14161c'; g.fillRect(0, 0, W, H);
  if (!tr) return;
  const sx = scroller.scrollLeft, sy = scroller.scrollTop;
  const bpb = beatsPerBar(S.song);
  const px = S.pxBeat;
  const color = colorOf(S.selTrack);
  const key = effectiveKey(S.song);
  const pcs = S.showScale && tr.role !== 'drums' ? scalePcs(key) : null;
  const first = Math.max(0, Math.floor(sy / rh) - 1), last = Math.min(rows.length - 1, Math.ceil((sy + H - HEAD) / rh));
  const bx0 = Math.max(0, Math.floor(xBeat(KEYW))), bx1 = Math.ceil(xBeat(W));

  // 행 배경
  g.save();
  g.beginPath(); g.rect(KEYW, HEAD, W - KEYW, H - HEAD); g.clip();
  for (let i = first; i <= last; i++) {
    const r = rows[i], y = rowY(i);
    const inScale = pcs ? pcs.has(r.p % 12) : true;
    const root = key && r.p % 12 === key.tonic && pcs;
    g.fillStyle = r.black ? '#171a22' : '#1a1e27';
    if (pcs && inScale) g.fillStyle = r.black ? '#1e2330' : '#222839';
    if (root) g.fillStyle = '#2a3150';
    if (tr.role === 'drums') g.fillStyle = i % 2 ? '#171a22' : '#1a1e27';
    g.fillRect(KEYW, y, W - KEYW, rh);
    g.fillStyle = '#242836'; g.fillRect(KEYW, y + rh - 1, W - KEYW, 1);
    if (tr.role !== 'drums' && r.p % 12 === 0) { g.fillStyle = '#3a4058'; g.fillRect(KEYW, y + rh - 1, W - KEYW, 1); }
  }
  // 세로 격자
  const sub = Math.min(S.snap, 1);
  const showSub = sub * px >= 7;
  for (let b = Math.floor(bx0 / sub) * sub; b <= bx1; b = r4(b + sub)) {
    const x = Math.round(beatX(b)) + 0.5;
    const onBar = Math.abs(b / bpb - Math.round(b / bpb)) < 1e-6;
    const onBeat = Math.abs(b - Math.round(b)) < 1e-6;
    if (onBar) g.strokeStyle = '#4a5273';
    else if (onBeat) g.strokeStyle = '#2f354a';
    else if (showSub) g.strokeStyle = '#232838';
    else continue;
    g.beginPath(); g.moveTo(x, HEAD); g.lineTo(x, H); g.stroke();
  }
  // 다른 트랙(유령)
  S.song.tracks.forEach((t, ti) => {
    if (ti === S.selTrack || t.role === 'drums' || tr.role === 'drums' || !t.notes.length) return;
    g.fillStyle = colorOf(ti) + '30';
    for (const n of t.notes) {
      if (n.t + n.d < bx0 || n.t > bx1) continue;
      const i = rowIdx.get(n.p); if (i === undefined || i < first || i > last) continue;
      g.fillRect(beatX(n.t), rowY(i) + 3, Math.max(2, n.d * px - 1), rh - 6);
    }
  });
  // 현재 트랙 음표
  for (const n of tr.notes) {
    if (n.t + n.d < bx0 || n.t > bx1) continue;
    const i = rowIdx.get(n.p); if (i === undefined || i < first || i > last) continue;
    const x = beatX(n.t), y = rowY(i), w = Math.max(tr.role === 'drums' ? 7 : 3, n.d * px - 1);
    const sel = S.sel.has(n);
    g.globalAlpha = 0.45 + 0.55 * (n.v / 127);
    g.fillStyle = color;
    if (tr.role === 'drums') {
      g.beginPath(); const cx = x + 4, cy = y + rh / 2; g.moveTo(cx, cy - 8); g.lineTo(cx + 8, cy); g.lineTo(cx, cy + 8); g.lineTo(cx - 8, cy); g.closePath(); g.fill();
      g.globalAlpha = 1;
      if (sel) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); g.lineWidth = 1; }
    } else {
      g.fillRect(x, y + 1, w, rh - 2);
      g.globalAlpha = 1;
      g.strokeStyle = sel ? '#fff' : '#00000066'; g.lineWidth = sel ? 2 : 1;
      g.strokeRect(x + 0.5, y + 1.5, w - 1, rh - 3); g.lineWidth = 1;
      if (w > 26 && rh >= 14) { g.fillStyle = '#0008'; g.font = '10px sans-serif'; g.textBaseline = 'middle'; g.fillText(noteName(n.p), x + 3, y + rh / 2); }
    }
  }
  g.globalAlpha = 1;
  // 고무줄 선택
  if (drag && drag.type === 'band') {
    const x0 = beatX(Math.min(drag.b0, drag.b1)), x1 = beatX(Math.max(drag.b0, drag.b1));
    const y0 = rowY(Math.min(drag.r0, drag.r1)), y1 = rowY(Math.max(drag.r0, drag.r1) + 1);
    g.fillStyle = '#7c6cff30'; g.fillRect(x0, y0, x1 - x0, y1 - y0);
    g.strokeStyle = '#7c6cff'; g.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0, y1 - y0);
  }
  g.restore();

  // 재생 위치
  const ph = beatX(S.pos);
  if (ph >= KEYW && ph <= W) { g.fillStyle = '#ff5d5d'; g.fillRect(Math.round(ph), HEAD, 2, H - HEAD); }

  // 헤더: 눈금 + 코드 띠
  g.fillStyle = '#1b1e26'; g.fillRect(KEYW, 0, W - KEYW, HEAD);
  g.save(); g.beginPath(); g.rect(KEYW, 0, W - KEYW, HEAD); g.clip();
  g.font = '11px sans-serif'; g.textBaseline = 'middle';
  for (let b = Math.floor(bx0 / bpb) * bpb; b <= bx1; b += bpb) {
    const x = Math.round(beatX(b)) + 0.5;
    g.strokeStyle = '#4a5273'; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, HEAD); g.stroke();
    g.fillStyle = '#aab3cf'; g.fillText(String(Math.round(b / bpb) + 1), x + 4, RULER / 2);
    for (let k = 1; k < bpb; k++) { const xb = Math.round(beatX(b + k)) + 0.5; g.strokeStyle = '#2f354a'; g.beginPath(); g.moveTo(xb, RULER - 6); g.lineTo(xb, RULER); g.stroke(); }
  }
  g.fillStyle = '#12141b'; g.fillRect(KEYW, RULER, W - KEYW, HEAD - RULER);
  for (const c of chords()) {
    if (!c.label) continue;
    const x = beatX(c.t), w = c.d * px;
    if (x + w < KEYW || x > W) continue;
    g.fillStyle = '#2a3150'; g.fillRect(x + 1, RULER + 2, w - 2, HEAD - RULER - 4);
    g.fillStyle = '#dfe4ff'; g.font = 'bold 11px sans-serif';
    g.fillText(c.label, x + 5, RULER + 11);
    if (w > 70 && c.roman) { const tw = g.measureText(c.label).width; g.fillStyle = '#8fa0e0'; g.font = '10px sans-serif'; g.fillText(c.roman, x + 9 + tw, RULER + 11); }
  }
  if (ph >= KEYW && ph <= W) { g.fillStyle = '#ff5d5d'; g.fillRect(Math.round(ph) - 4, 0, 10, 4); g.fillRect(Math.round(ph), 0, 2, HEAD); }
  g.restore();
  g.fillStyle = '#2c3140'; g.fillRect(KEYW, HEAD - 1, W - KEYW, 1);

  // 건반(왼쪽)
  g.save(); g.beginPath(); g.rect(0, HEAD, KEYW, H - HEAD); g.clip();
  g.fillStyle = '#10121a'; g.fillRect(0, HEAD, KEYW, H - HEAD);
  for (let i = first; i <= last; i++) {
    const r = rows[i], y = rowY(i);
    if (tr.role === 'drums') {
      g.fillStyle = '#232837'; g.fillRect(0, y, KEYW - 1, rh - 1);
      g.fillStyle = '#c3cadf'; g.font = '10px sans-serif'; g.textBaseline = 'middle'; g.fillText(r.label, 4, y + rh / 2);
    } else {
      const inScale = pcs ? pcs.has(r.p % 12) : true;
      g.fillStyle = r.black ? '#15171f' : inScale ? '#e6e8f0' : '#b6bac8';
      g.fillRect(0, y, r.black ? KEYW * 0.62 : KEYW - 1, rh - 1);
      if (r.black) { g.fillStyle = '#e6e8f0'; g.globalAlpha = 0.07; g.fillRect(KEYW * 0.62, y, KEYW * 0.38, rh - 1); g.globalAlpha = 1; }
      if (r.p % 12 === 0) { g.fillStyle = '#2b3150'; g.font = 'bold 10px sans-serif'; g.textBaseline = 'middle'; g.fillText(noteName(r.p), KEYW - 26, y + rh / 2); }
      else if (key && r.p % 12 === key.tonic && pcs) { g.fillStyle = '#6a77c9'; g.fillRect(KEYW - 6, y + 3, 4, rh - 7); }
    }
  }
  g.restore();
  g.fillStyle = '#10121a'; g.fillRect(0, 0, KEYW, HEAD);
  g.fillStyle = color; g.font = 'bold 11px sans-serif'; g.textBaseline = 'middle';
  g.fillText(tr.name.slice(0, 8), 6, 14);
  g.fillStyle = '#8b93a7'; g.font = '10px sans-serif'; g.fillText(key ? key.name : '', 6, 33);
  g.fillStyle = '#2c3140'; g.fillRect(KEYW - 1, 0, 1, H);
}

// ───────── 입력
function noteAt(x, y) {
  const tr = curTrack();
  if (!tr) return null;
  const idx = yRow(y);
  const b = xBeat(x);
  for (let k = tr.notes.length - 1; k >= 0; k--) {
    const n = tr.notes[k];
    if (rowIdx.get(n.p) !== idx) continue;
    const w = Math.max(tr.role === 'drums' ? 8 : 3, n.d * S.pxBeat);
    const px0 = beatX(n.t) - (tr.role === 'drums' ? 5 : 0);
    if (x >= px0 && x <= px0 + w) return { n, edge: tr.role !== 'drums' && px0 + w - x <= 6 && w > 10 };
  }
  void b;
  return null;
}

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  const tr = curTrack();
  if (!tr) return;
  const r = canvas.getBoundingClientRect();
  const x = e.clientX - r.left, y = e.clientY - r.top;
  canvas.setPointerCapture(e.pointerId);
  if (y < HEAD) { if (x >= KEYW) { drag = { type: 'seek' }; seek(snapB(xBeat(x))); } return; }
  if (x < KEYW) {
    const i = yRow(y);
    if (rows[i]) { audition(tr, rows[i].p, 0.5, 100); drag = { type: 'key' }; }
    return;
  }
  const hit = noteAt(x, y);
  if (e.button === 2) {
    if (hit) { checkpoint(); tr.notes = tr.notes.filter((n) => n !== hit.n); S.sel.delete(hit.n); changed(); emit('select'); }
    return;
  }
  const idx = yRow(y);
  if (hit) {
    if (e.shiftKey) { S.sel.has(hit.n) ? S.sel.delete(hit.n) : S.sel.add(hit.n); }
    else if (!S.sel.has(hit.n)) S.sel = new Set([hit.n]);
    emit('select');
    const orig = [...S.sel].map((n) => ({ n, t: n.t, d: n.d, p: n.p }));
    drag = { type: hit.edge ? 'resize' : 'move', b0: xBeat(x), idx0: idx, orig, grab: hit.n, moved: false, clickedNote: hit.n, shift: e.shiftKey, needCp: true };
    if (!hit.edge) audition(tr, hit.n.p, 0.25, hit.n.v);
    return;
  }
  if (!rows[idx]) return;
  if (S.mode === 'draw' && !e.shiftKey) {
    checkpoint();
    const n = { t: r4(snapB(xBeat(x), true)), d: tr.role === 'drums' ? 0.25 : S.lastLen, p: rows[idx].p, v: 100 };
    tr.notes.push(n); sortNotes(tr.notes);
    S.sel = new Set([n]);
    emit('select');
    audition(tr, n.p, 0.3, n.v);
    drag = { type: 'move', b0: xBeat(x), idx0: idx, orig: [{ n, t: n.t, d: n.d, p: n.p }], grab: n, moved: false, fresh: true };
    changed();
  } else {
    if (!e.shiftKey) S.sel = new Set();
    emit('select');
    drag = { type: 'band', b0: xBeat(x), b1: xBeat(x), r0: idx, r1: idx, base: new Set(S.sel) };
  }
  dirty = true;
});

canvas.addEventListener('pointermove', (e) => {
  const r = canvas.getBoundingClientRect();
  const x = e.clientX - r.left, y = e.clientY - r.top;
  const tr = curTrack();
  if (!drag) {
    if (!tr) return;
    const hit = x > KEYW && y > HEAD ? noteAt(x, y) : null;
    canvas.style.cursor = hit ? (hit.edge ? 'ew-resize' : 'grab') : x < KEYW ? 'pointer' : y < HEAD ? 'pointer' : S.mode === 'draw' ? 'crosshair' : 'default';
    return;
  }
  if (drag.type === 'seek') { seek(snapB(xBeat(Math.max(KEYW, x)))); return; }
  if (!tr) return;
  if (drag.type === 'move') {
    const db = snapB(xBeat(x)) - snapB(drag.b0);
    const di = yRow(y) - drag.idx0;
    if (!drag.moved && (Math.abs(db) > 0 || di !== 0)) { drag.moved = true; if (drag.needCp) { checkpoint(); drag.needCp = false; } }
    let pitchChanged = false;
    for (const o of drag.orig) {
      const nt = r4(Math.max(0, o.t + db));
      const oi = rowIdx.get(o.p) ?? 0;
      const ni = Math.max(0, Math.min(rows.length - 1, oi + di));
      const np = rows[ni].p;
      if (o.n.p !== np) pitchChanged = true;
      o.n.t = nt; o.n.p = np;
    }
    if (pitchChanged) audition(tr, drag.grab.p, 0.2, drag.grab.v);
    sortNotes(tr.notes);
    S.rev++; emit('song');
  } else if (drag.type === 'resize') {
    const db = snapB(xBeat(x)) - snapB(drag.b0);
    if (!drag.moved && db !== 0) { drag.moved = true; if (drag.needCp) { checkpoint(); drag.needCp = false; } }
    for (const o of drag.orig) o.n.d = r4(Math.max(S.snap, o.d + db));
    S.rev++; emit('song');
  } else if (drag.type === 'band') {
    drag.b1 = xBeat(x); drag.r1 = yRow(y);
    const bmin = Math.min(drag.b0, drag.b1), bmax = Math.max(drag.b0, drag.b1);
    const rmin = Math.min(drag.r0, drag.r1), rmax = Math.max(drag.r0, drag.r1);
    S.sel = new Set(drag.base);
    for (const n of tr.notes) { const i = rowIdx.get(n.p); if (i >= rmin && i <= rmax && n.t < bmax && n.t + n.d > bmin) S.sel.add(n); }
    emit('select');
  }
  dirty = true;
});

const endDrag = () => {
  if (!drag) return;
  const d = drag; drag = null;
  const tr = curTrack();
  if (d.type === 'resize' && d.grab) S.lastLen = d.grab.d;
  if (d.type === 'move' && d.fresh) S.lastLen = Math.max(S.lastLen, 0.0625);
  if (d.type === 'move' && !d.moved && !d.fresh && !d.shift && d.clickedNote && S.sel.size > 1) { S.sel = new Set([d.clickedNote]); emit('select'); }
  if (tr && (d.type === 'move' || d.type === 'resize') && d.moved) changed();
  if (tr && d.type === 'move' && !d.moved && !d.fresh) { /* 클릭만 한 경우: 변경 없음 — 불필요한 undo 지점 제거는 생략 */ }
  dirty = true;
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

canvas.addEventListener('wheel', (e) => {
  if (e.ctrlKey || e.metaKey) {
    e.preventDefault();
    zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - canvas.getBoundingClientRect().left);
  }
}, { passive: false });

export function zoom(f, anchorX = W / 2) {
  const beat = xBeat(anchorX);
  S.pxBeat = Math.max(16, Math.min(320, S.pxBeat * f));
  layout();
  scroller.scrollLeft = Math.max(0, beat * S.pxBeat + KEYW - anchorX);
  emit('zoom');
}

// 재생 따라가기: 재생 위치가 화면을 벗어나면 페이지 넘기기
export function followPlayhead() {
  if (!S.playing || !S.follow || drag) return;
  const x = beatX(S.pos);
  if (x > W - 60 || x < KEYW) scroller.scrollLeft = Math.max(0, S.pos * S.pxBeat - 40);
}

scroller.addEventListener('scroll', () => { dirty = true; });
new ResizeObserver(() => resize()).observe(scroller);
on('song', () => { dirty = true; });
on('pos', () => { dirty = true; });
on('select', () => { buildRows(); layout(); dirty = true; });
on('tracks', () => { layout(); });
on('zoom', () => { dirty = true; });
on('loaded', () => { layout(); focusTrack(); scroller.scrollLeft = 0; });
on('song', () => {
  // 곡 길이·드럼 행 수가 바뀔 수 있으니 레이아웃 갱신 (드래그 중에는 건너뜀)
  if (drag) return;
  const w = sizer.style.width;
  const bars = songBars(S.song) + 4;
  const nw = KEYW + bars * beatsPerBar(S.song) * S.pxBeat + 'px';
  const tr = curTrack();
  if (w !== nw || (tr && tr.role === 'drums' && rows.length !== new Set([49, 51, 46, 42, 50, 48, 45, 41, 39, 37, 38, 36, ...tr.notes.map((n) => n.p)]).size)) layout();
});

function frame() {
  followPlayhead();
  if (dirty) draw();
  requestAnimationFrame(frame);
}

export function initRoll() { layout(); focusTrack(); requestAnimationFrame(frame); }
export { layout as relayout };
void NOTE_NAMES;
