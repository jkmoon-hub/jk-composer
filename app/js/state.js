// 앱 전체 상태와 간단한 이벤트 버스, 되돌리기(undo)
import { emptySong, normalizeSong, syncProgram, setBpm } from './score.js';
import { CONCEPTS_BY_ID, DEFAULT_FX, roleSetting } from './concepts.js';

export const S = {
  song: emptySong(),
  selTrack: 0,
  sel: new Set(), // 선택된 음표 객체
  mode: 'draw',
  snap: 0.25,
  lastLen: 0.5,
  pxBeat: 80,
  follow: true,
  loop: false,
  showScale: true,
  pos: 0,
  playing: false,
  userFx: { space: 1, master: 1 },
  rev: 0,
};

const listeners = {};
export const on = (ev, fn) => { (listeners[ev] ||= []).push(fn); };
export const emit = (ev, d) => { for (const f of listeners[ev] || []) f(d); };

const undoStack = [];
const redoStack = [];
const snapshot = () => JSON.stringify(S.song);

export const curTrack = () => S.song.tracks[S.selTrack] || null;

/** 곡을 바꾸기 직전에 부른다 (되돌리기 지점 저장) */
export function checkpoint() {
  undoStack.push(snapshot());
  if (undoStack.length > 150) undoStack.shift();
  redoStack.length = 0;
}

/** kind: 'notes'(음표만) | 'tracks'(트랙 구조·악기·이름 등 헤더도 다시 그림) */
export function changed(kind = 'notes') {
  S.rev++;
  if (kind === 'tracks') emit('tracks');
  emit('song');
}

function restore(json) {
  S.song = JSON.parse(json);
  S.sel.clear();
  S.selTrack = Math.min(S.selTrack, Math.max(0, S.song.tracks.length - 1));
  S.rev++;
  emit('tracks'); emit('select'); emit('song'); emit('titlechange');
}
export function undo() { if (!undoStack.length) return false; redoStack.push(snapshot()); restore(undoStack.pop()); return true; }
export function redo() { if (!redoStack.length) return false; undoStack.push(snapshot()); restore(redoStack.pop()); return true; }
export const canUndo = () => undoStack.length > 0;
export const canRedo = () => redoStack.length > 0;

/** 새 곡을 통째로 불러오기 */
export function loadSong(song, { keepHistory = true } = {}) {
  if (keepHistory) checkpoint(); else { undoStack.length = 0; redoStack.length = 0; }
  S.song = song;
  S.sel.clear();
  S.selTrack = Math.max(0, song.tracks.findIndex((t) => t.role === 'melody'));
  if (S.selTrack < 0) S.selTrack = 0;
  S.rev++;
  emit('tracks'); emit('select'); emit('song'); emit('titlechange'); emit('loaded');
}

export function selectTrack(i) {
  if (i === S.selTrack) return;
  S.selTrack = i; S.sel.clear();
  emit('select');
}

/** 컨셉 적용: 모든 트랙의 악기·음량·공간감을 역할에 맞춰 일괄 변경 */
export function applyConcept(id, { withTempo = false } = {}) {
  const c = CONCEPTS_BY_ID[id];
  if (!c) return;
  checkpoint();
  const song = S.song;
  song.concept = id;
  song.fx = { ...DEFAULT_FX, ...c.fx };
  const seen = {};
  for (const tr of song.tracks) {
    const rs = roleSetting(c, tr.role);
    tr.patch = rs.patch;
    tr.vol = rs.vol;
    const n = (seen[tr.role] = (seen[tr.role] || 0) + 1);
    tr.pan = n === 1 ? rs.pan : Math.max(-0.7, Math.min(0.7, rs.pan + (n % 2 ? -0.3 : 0.3)));
    tr.rev = rs.rev;
    tr.cho = rs.cho ?? 0;
    tr.chs = rs.chs ?? 0.35;
    tr.hp = rs.hp ?? 0; tr.cmp = rs.cmp ?? 0; tr.duck = rs.duck ?? 0;
    syncProgram(tr);
  }
  if (withTempo) setBpm(song, c.bpm);
  changed('tracks');
  emit('titlechange');
}

export { normalizeSong };
