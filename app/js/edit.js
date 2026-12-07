// 음표 편집 동작들 (삭제·이동·복사·박자 맞추기·키에 맞추기 …)
import { S, curTrack, checkpoint, changed, emit } from './state.js';
import { sortNotes } from './score.js';
import { effectiveKey } from './analyze.js';
import { scalePcs } from './theory.js';
import { audition } from './transport.js';

let clip = [];
const targets = () => {
  const tr = curTrack();
  if (!tr) return [];
  return S.sel.size ? [...S.sel] : tr.notes;
};
const r4 = (x) => Math.round(x * 10000) / 10000;

export function deleteSelected() {
  const tr = curTrack();
  if (!tr || !S.sel.size) return;
  checkpoint();
  tr.notes = tr.notes.filter((n) => !S.sel.has(n));
  S.sel.clear();
  changed(); emit('select');
}

export function transpose(semi) {
  const tr = curTrack();
  if (!tr || !S.sel.size || tr.role === 'drums') return;
  checkpoint();
  for (const n of S.sel) n.p = Math.max(0, Math.min(127, n.p + semi));
  changed();
  const first = [...S.sel][0];
  audition(tr, first.p, 0.25, first.v);
}

export function nudge(beats) {
  const tr = curTrack();
  if (!tr || !S.sel.size) return;
  checkpoint();
  for (const n of S.sel) n.t = Math.max(0, r4(n.t + beats));
  sortNotes(tr.notes);
  changed();
}

export function setVelocity(v, { commit = false } = {}) {
  if (!S.sel.size) return;
  if (commit) checkpoint();
  for (const n of S.sel) n.v = Math.max(1, Math.min(127, Math.round(v)));
  changed();
}

export function selectAll() {
  const tr = curTrack();
  if (!tr) return;
  S.sel = new Set(tr.notes);
  emit('select');
}

export function copy(cut = false) {
  const tr = curTrack();
  if (!tr || !S.sel.size) return;
  const arr = [...S.sel];
  const t0 = Math.min(...arr.map((n) => n.t));
  clip = arr.map((n) => ({ t: n.t - t0, d: n.d, p: n.p, v: n.v }));
  if (cut) deleteSelected();
}

export function paste() {
  const tr = curTrack();
  if (!tr || !clip.length) return;
  checkpoint();
  const at = Math.round(S.pos / S.snap) * S.snap;
  S.sel = new Set();
  for (const c of clip) {
    const n = { t: r4(at + c.t), d: c.d, p: c.p, v: c.v };
    tr.notes.push(n); S.sel.add(n);
  }
  sortNotes(tr.notes);
  changed(); emit('select');
}

export function duplicate() {
  const tr = curTrack();
  if (!tr || !S.sel.size) return;
  const arr = [...S.sel];
  const t0 = Math.min(...arr.map((n) => n.t));
  const t1 = Math.max(...arr.map((n) => n.t + n.d));
  const span = Math.max(S.snap, Math.round((t1 - t0) / S.snap) * S.snap);
  checkpoint();
  S.sel = new Set();
  for (const n of arr) {
    const c = { t: r4(n.t + span), d: n.d, p: n.p, v: n.v };
    tr.notes.push(c); S.sel.add(c);
  }
  sortNotes(tr.notes);
  changed(); emit('select');
}

/** 박자 맞추기: 시작 시각과 길이를 격자에 맞춘다 */
export function quantize() {
  const tr = curTrack();
  const ns = targets();
  if (!tr || !ns.length) return 0;
  checkpoint();
  const g = S.snap;
  for (const n of ns) {
    n.t = r4(Math.max(0, Math.round(n.t / g) * g));
    n.d = r4(Math.max(g, Math.round(n.d / g) * g));
  }
  sortNotes(tr.notes);
  changed();
  return ns.length;
}

/** 키에 맞추기: 조성 밖의 음을 가장 가까운 스케일 음으로 */
export function fitToKey() {
  const tr = curTrack();
  const ns = targets();
  const key = effectiveKey(S.song);
  if (!tr || !ns.length || !key || tr.role === 'drums') return -1;
  const pcs = scalePcs(key);
  let moved = 0;
  checkpoint();
  for (const n of ns) {
    if (pcs.has(n.p % 12)) continue;
    for (const d of [-1, 1, -2, 2]) { if (pcs.has((((n.p + d) % 12) + 12) % 12)) { n.p += d; moved++; break; } }
  }
  changed();
  return moved;
}

/** 사람처럼: 박자·세기를 아주 조금씩 흩뜨림 */
export function humanize() {
  const tr = curTrack();
  const ns = targets();
  if (!tr || !ns.length) return 0;
  checkpoint();
  const timeJit = tr.role === 'drums' ? 0.008 : 0.015;
  for (const n of ns) {
    n.t = r4(Math.max(0, n.t + (Math.random() - 0.5) * 2 * timeJit));
    n.v = Math.max(1, Math.min(127, Math.round(n.v + (Math.random() - 0.5) * 14)));
  }
  sortNotes(tr.notes);
  changed();
  return ns.length;
}
