// Claude(또는 사람)가 곡을 코드로 쓸 때 쓰는 작곡 도우미.
// 사용 예는 tools/demos/*.mjs 참고. 결과는 songs/ 폴더에 .json + .mid 로 저장되어 앱에서 바로 열린다.
import fs from 'node:fs';
import path from 'node:path';
import { parsePitch, parseChord, chordPitches, GM_DRUMS, noteName } from '../app/js/theory.js';
import { normalizeSong, stringifySong, sortNotes } from '../app/js/score.js';
import { writeMidi } from '../app/js/midi.js';

export { parsePitch, parseChord, chordPitches, noteName };

// GM 드럼 번호
export const D = { KICK: 36, KICK2: 35, SNARE: 38, RIM: 37, CLAP: 39, HAT: 42, HAT_PEDAL: 44, HAT_OPEN: 46, TOM_LO: 41, TOM_MID: 45, TOM_HI: 48, CRASH: 49, RIDE: 51, COWBELL: 56, TAMB: 54, SHAKER: 70 };

export class Track {
  constructor(song, name, role, opts = {}) {
    this.name = name; this.role = role; this.notes = [];
    Object.assign(this, opts); // patch, vol, pan, rev
    this.song = song;
  }
  /** 음 하나. pitch는 숫자 또는 "C4". */
  add(t, d, pitch, v = 90) { this.notes.push([+t.toFixed(4), +d.toFixed(4), pitch, Math.round(v)]); return this; }
  /** 코드 한 번 치기. sym은 "Am7" 같은 기호 또는 음 배열. */
  chord(t, d, sym, v = 85, { octave = 3, voicing = null, strum = 0 } = {}) {
    const ps = voicing || (typeof sym === 'string' ? chordPitches(sym, octave) : sym.map(parsePitch));
    ps.forEach((p, i) => this.add(t + i * strum, d - i * strum, p, v - (i === 0 ? 0 : 3)));
    return this;
  }
  /** "E4:1 G4:.5 r:.5 C5:2 | ..." 문자열을 읽어 이어 붙인다. r=쉼표. 끝난 박 위치를 돌려준다. */
  seq(t, text, v = 90, { accent = 0, legato = 1 } = {}) {
    let pos = t, i = 0;
    for (const tok of text.replace(/\|/g, ' ').trim().split(/\s+/)) {
      if (!tok) continue;
      const [name, dur] = tok.split(':');
      const d = parseFloat(dur ?? '1');
      if (name.toLowerCase() !== 'r') this.add(pos, d * legato, name, v + (i % 2 === 0 ? accent : 0));
      pos += d; i++;
    }
    return pos;
  }
}

export class Composer {
  constructor({ title = 'Untitled', bpm = 100, timeSig = [4, 4], key = 'C major', concept = 'pop', brief = '', fx } = {}) {
    Object.assign(this, { title, bpm, timeSig, key, concept, brief, fx });
    this.tracks = [];
  }
  get beatsPerBar() { return (this.timeSig[0] * 4) / this.timeSig[1]; }
  bar(n) { return (n - 1) * this.beatsPerBar; } // 1부터 시작하는 마디 번호 → 박
  track(name, role, opts) { const t = new Track(this, name, role, opts); this.tracks.push(t); return t; }
  toSong() {
    const raw = {
      title: this.title, bpm: this.bpm, timeSig: this.timeSig, key: this.key, concept: this.concept, brief: this.brief,
      fx: this.fx,
      tracks: this.tracks.map((t) => ({ name: t.name, role: t.role, patch: t.patch, vol: t.vol, pan: t.pan, rev: t.rev, cho: t.cho, chs: t.chs, hp: t.hp, cmp: t.cmp, duck: t.duck, notes: t.notes })),
    };
    return normalizeSong(raw);
  }
  /** songs/이름.json 과 songs/이름.mid 로 저장 */
  save(basePath) {
    const song = this.toSong();
    fs.mkdirSync(path.dirname(basePath), { recursive: true });
    fs.writeFileSync(basePath + '.json', stringifySong(song) + '\n');
    fs.writeFileSync(basePath + '.mid', writeMidi(song));
    return song;
  }
}

/** 16분음표 격자로 드럼을 쓴다. rows: {KICK:'x...o...', HAT:'x.o.x.o.'} (x=세게 o=보통 .=쉼, 공백 무시) */
export function drumBar(track, startBeat, rows, { step = 0.25, accent = 112, normal = 80, ghost = 52, swing = 0 } = {}) {
  for (const [name, pattern] of Object.entries(rows)) {
    const pitch = typeof name === 'number' ? name : D[name] ?? parsePitch(name);
    const cells = pattern.replace(/\s+/g, '');
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (c === '.' || c === '-') continue;
      const v = c === 'x' ? accent : c === 'g' ? ghost : normal;
      const sw = i % 2 === 1 ? swing * step : 0;
      track.add(startBeat + i * step + sw, step, pitch, v);
    }
  }
}

/** 코드 음들을 패턴 순서대로 아르페지오로. pattern은 음 인덱스 배열(예: [0,1,2,3,2,1]). */
export function arpeggio(track, startBeat, totalBeats, pitches, pattern, step = 0.5, v = 78) {
  const n = Math.round(totalBeats / step);
  for (let i = 0; i < n; i++) {
    const idx = pattern[i % pattern.length];
    const oct = Math.floor(idx / pitches.length);
    const p = pitches[((idx % pitches.length) + pitches.length) % pitches.length] + 12 * oct;
    track.add(startBeat + i * step, step * 0.95, p, v + (i % 2 === 0 ? 6 : -4));
  }
}

/** 이전 보이싱에서 가장 적게 움직이는 코드 배치(보이스 리딩). low~high 안에서 sym의 음을 고른다. */
export function voiceLead(prev, sym, { low = 52, high = 76 } = {}) {
  const c = typeof sym === 'string' ? parseChord(sym) : sym;
  const pcs = [...new Set(c.iv.map((i) => (c.root + i) % 12))];
  const cands = [];
  // 가능한 모든 반전·옥타브 조합 후보
  for (let base = low - 12; base <= high; base++) {
    if (base % 12 !== c.root && !pcs.includes(((base % 12) + 12) % 12)) continue;
    const v = [];
    let cur = base;
    // base부터 위로 쌓으며 코드 구성음을 한 번씩 포함
    const need = new Set(pcs);
    for (let p = base; p <= base + 12 && need.size; p++) if (need.has(((p % 12) + 12) % 12)) { v.push(p); need.delete(((p % 12) + 12) % 12); cur = p; }
    void cur;
    if (v.length === pcs.length && v[0] >= low && v[v.length - 1] <= high) cands.push(v);
  }
  if (!cands.length) return chordPitches(c, 3);
  if (!prev) return cands.sort((a, b) => Math.abs(avg(a) - (low + high) / 2) - Math.abs(avg(b) - (low + high) / 2))[0];
  const cost = (v) => { let s = 0; for (const p of v) s += Math.min(...prev.map((q) => Math.abs(p - q))); return s + Math.abs(avg(v) - avg(prev)) * 0.5; };
  return cands.sort((a, b) => cost(a) - cost(b))[0];
}
const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;

/** 유클리드 리듬: n칸 중 k개를 고르게 배치 → 'x..x..x.' 문자열 */
export function euclid(k, n, rotate = 0) {
  const out = [];
  let bucket = 0;
  for (let i = 0; i < n; i++) { bucket += k; if (bucket >= n) { bucket -= n; out.push('x'); } else out.push('.'); }
  const r = ((rotate % n) + n) % n;
  return [...out.slice(r), ...out.slice(0, r)].join('');
}

/** 세기에 사람 느낌의 흔들림을 준다(결정적 난수 — 같은 입력이면 같은 결과). */
export function humanize(track, { time = 0.012, vel = 6, seed = 1 } = {}) {
  let s = seed >>> 0 || 1;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) - 0.5;
  for (const n of track.notes) {
    n[0] = Math.max(0, +(n[0] + rnd() * 2 * time).toFixed(4));
    n[3] = Math.max(1, Math.min(127, Math.round(n[3] + rnd() * 2 * vel)));
  }
  return track;
}

// 결정적 난수(같은 seed → 같은 결과). 0~1
function lcg(seed) { let s = (seed >>> 0) || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

/**
 * 연타(롤): start박부터 beats박 동안 박당 div번(2=8분, 3=셋잇단, 4=16분, 6, 8=32분) 친다.
 * 세기를 from→to로 키우거나 줄이고(크레센도), accel=true면 뒤로 갈수록 두 배씩 촘촘해진다(스네어 빌드업).
 */
export function hatRoll(track, start, beats, { div = 4, from = 60, to = 100, pitch = D.HAT, seed = 1, jitter = 5, accel = false } = {}) {
  const rnd = lcg(seed + Math.round(start * 100));
  const hits = [];
  if (accel) {
    // 앞 절반 div, 그다음 사분의 일 2·div, 마지막 사분의 일 4·div
    const segs = [[0, beats * 0.5, div], [beats * 0.5, beats * 0.75, div * 2], [beats * 0.75, beats, div * 4]];
    for (const [a, b, d] of segs) for (let t = a; t < b - 1e-6; t += 1 / d) hits.push([t, 1 / d]);
  } else {
    const n = Math.round(beats * div);
    for (let i = 0; i < n; i++) hits.push([i / div, 1 / div]);
  }
  hits.forEach(([t, d], i) => {
    const v = from + (to - from) * (hits.length > 1 ? i / (hits.length - 1) : 1) + (rnd() - 0.5) * 2 * jitter;
    track.add(start + t, d * 0.9, pitch, Math.max(1, Math.min(127, v)));
  });
  return track;
}

/**
 * 트랩식 하이햇 한 마디를 자동으로 만든다. 8분(또는 16분) 기본 박에 세기 강약을 주고,
 * 확률적으로 박 단위 롤(셋잇단·16분·32분 크레센도)과 쉼, 열린 하이햇을 섞는다. 마디 끝으로 갈수록 롤이 잘 나온다.
 * opts: { beats(마디 길이, 기본 4), base: 'eighth'|'sixteenth', roll(롤 확률 0~1), rest(쉼 확률), open(열린 하이햇 확률), seed, vel:[강,약] }
 */
export function trapHats(track, startBeat, { beats = 4, base = 'eighth', roll = 0.3, rest = 0.12, open = 0.2, seed = 1, vel = [92, 58] } = {}) {
  const rnd = lcg(seed * 7919 + Math.round(startBeat * 100));
  for (let b = 0; b < beats; b++) {
    const t0 = startBeat + b;
    const endBoost = b === beats - 1 ? 0.4 : 0;
    if (rnd() < roll + endBoost) {
      const div = [3, 4, 6, 8][Math.floor(rnd() * 4)];
      const up = rnd() < 0.7;
      hatRoll(track, t0, 1, { div, from: up ? vel[1] - 10 : vel[0], to: up ? vel[0] + 8 : vel[1] - 6, seed: seed + b });
      continue;
    }
    const sub = base === 'sixteenth' ? 4 : 2;
    for (let k = 0; k < sub; k++) {
      const t = t0 + k / sub;
      const strong = k === 0;
      if (!strong && rnd() < rest) continue;
      const isOpen = !strong && k === sub - 1 && rnd() < open;
      const v = (strong ? vel[0] : vel[1]) + (rnd() - 0.5) * 12;
      track.add(t, isOpen ? 0.4 : 1 / sub * 0.9, isOpen ? D.HAT_OPEN : D.HAT, Math.max(1, Math.min(127, v)));
    }
  }
  return track;
}

/**
 * 전조: fromBar 마디(1부터)부터 끝까지 음이 있는 트랙(드럼 제외)을 semis 반음 올린다. 모든 트랙을 다 쓴 뒤에 부른다.
 * 곡의 key 필드는 처음 조성 그대로 둔다. 마지막 코러스를 한 음(+2)이나 반음(+1) 올리면 K-팝 특유의 마지막 고조가 된다.
 */
export function keyChange(composer, fromBar, semis = 2) {
  const from = composer.bar(fromBar);
  for (const t of composer.tracks) {
    if (t.role === 'drums') continue;
    for (const n of t.notes) if (n[0] >= from - 1e-6) n[2] = parsePitch(n[2]) + semis;
  }
  return composer;
}

export { GM_DRUMS, sortNotes };
