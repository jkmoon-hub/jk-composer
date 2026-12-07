// 재생 제어 — 오디오 시계 기준의 선행 예약(lookahead) 스케줄러
import { S, emit } from './state.js';
import { createEngine, scheduleRange } from './synth.js';
import { tempoMap } from './score.js';
import { REAL, prepareSong as prepareReal } from './realistic.js';
import { songBars, beatsPerBar } from './analyze.js';

let ctx = null, engine = null, timer = null, tm = null;
let currentFont = null, currentSfOpts = {};
let b0 = 0, t0 = 0, sched = 0, wrapped = false;
const LOOKAHEAD = 0.28;

export function ensureAudio() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    engine = createEngine(ctx);
    engine.setSoundfont(currentFont, currentSfOpts);
  }
  return ctx;
}
export const audioReady = () => !!ctx;
export const endBeat = () => songBars(S.song) * beatsPerBar(S.song);
const timeOf = (b) => t0 + tm.beatToSec(b) - tm.beatToSec(b0);
const beatNow = (now) => tm.secToBeat(tm.beatToSec(b0) + now - t0);

/** 곡 상태(볼륨·악기·이펙트)를 오디오에 반영 */
export function refresh() {
  if (!engine) return;
  engine.sync(S.song, S.userFx);
  if (S.playing) {
    const now = ctx.currentTime;
    const cur = Math.max(b0, beatNow(now));
    tm = tempoMap(S.song);
    b0 = cur; t0 = now;
  } else tm = tempoMap(S.song);
}

export async function play() {
  ensureAudio();
  await ctx.resume();
  if (REAL.on) await prepareReal(S.song, ctx.sampleRate);   // 현실감 음원: 곡에 쓰이는 음을 미리 계산(처음 한 번만 몇 초 이내)
  if (timer) clearInterval(timer);
  tm = tempoMap(S.song);
  engine.sync(S.song, S.userFx);
  if (S.pos >= endBeat() - 0.01) S.pos = 0;
  b0 = S.pos; t0 = ctx.currentTime + 0.06; sched = b0; wrapped = false;
  S.playing = true;
  timer = setInterval(tick, 25);
  tick();
  emit('transport');
}

export function pause() {
  if (!S.playing) return;
  clearInterval(timer); timer = null;
  S.playing = false;
  engine.stopAll();
  emit('transport');
}

export function stop() {
  const was = S.playing;
  pause();
  S.pos = 0;
  if (!was) emit('transport');
  emit('pos');
}

export function toggle() { return S.playing ? pause() : play(); }

export function seek(beat) {
  S.pos = Math.max(0, beat);
  if (S.playing) {
    engine.stopAll();
    tm = tempoMap(S.song);
    b0 = S.pos; t0 = ctx.currentTime + 0.05; sched = b0; wrapped = false;
  }
  emit('pos');
}

function tick() {
  const now = ctx.currentTime;
  const end = endBeat();
  const horizon = beatNow(now + LOOKAHEAD);
  const to = Math.min(horizon, end);
  if (to > sched) {
    scheduleRange(engine, S.song, tm, sched, to, timeOf);
    sched = to;
    engine.prune();
  }
  let cur = beatNow(now);
  if (now < t0) cur = wrapped ? end : b0;
  if (horizon >= end && sched >= end - 1e-6) {
    if (S.loop) { const wt = timeOf(end); b0 = 0; t0 = wt; sched = 0; wrapped = true; }
    else if (cur >= end + 1.2) { stop(); return; }
  }
  if (wrapped && now >= t0) wrapped = false;
  S.pos = Math.max(0, Math.min(cur, end));
  emit('pos');
}

/** 건반을 눌렀을 때 소리 미리듣기 */
export function audition(track, pitch, dur = 0.4, vel = 100) {
  ensureAudio();
  if (ctx.state !== 'running') ctx.resume();
  engine.sync(S.song, S.userFx);
  engine.playNote(track, pitch, ctx.currentTime + 0.01, dur, vel);
}

/** 사운드폰트 사용 설정 (null이면 내장 신스) */
export function setSoundfont(font, opts = {}) {
  currentFont = font || null;
  currentSfOpts = opts;
  if (engine) engine.setSoundfont(currentFont, currentSfOpts);
}
