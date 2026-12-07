// 표준 MIDI 파일(SMF) 읽기/쓰기 — 브라우저와 Node 공용
import { normalizeSong, syncProgram } from './score.js';
import { parseKey, pcName } from './theory.js';
import { PATCHES_BY_ID } from './patches.js';
import { GM_NAMES } from './gmnames.js';

const PPQ_OUT = 480;

// ───────────────────────── 읽기
export function parseMidi(input) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  let p = 0;
  const u32 = () => ((b[p++] << 24) | (b[p++] << 16) | (b[p++] << 8) | b[p++]) >>> 0;
  const u16 = () => (b[p++] << 8) | b[p++];
  const str = (n) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(b[p++]); return s; };
  const vlq = () => { let v = 0, c; do { c = b[p++]; v = (v << 7) | (c & 0x7f); } while (c & 0x80 && p < b.length); return v; };

  // RIFF 래핑(.rmi) 건너뛰기
  if (str(4) === 'RIFF') { p = 20; } else p = 0;
  if (str(4) !== 'MThd') throw new Error('MIDI 파일이 아니에요 (MThd 헤더 없음)');
  const hlen = u32();
  const format = u16(), ntrks = u16(), division = u16();
  p += Math.max(0, hlen - 6);
  const ppq = division & 0x8000 ? 480 : division || 480;

  const tracks = [];
  for (let k = 0; k < ntrks && p + 8 <= b.length; k++) {
    const id = str(4), len = u32();
    const end = Math.min(b.length, p + len);
    if (id !== 'MTrk') { p = end; k--; continue; }
    const events = [];
    let tick = 0, status = 0, name = '';
    while (p < end) {
      tick += vlq();
      let s = b[p];
      if (s === undefined) break;
      if (s < 0x80) { if (!status) break; s = status; } else { p++; if (s < 0xf0) status = s; }
      if (s === 0xff) {
        const type = b[p++], len2 = vlq(), data = b.subarray(p, p + len2);
        p += len2; status = 0;
        if (type === 0x03 && !name) name = new TextDecoder('utf-8').decode(data).replace(/[\x00-\x1f]/g, '');
        else if (type === 0x01) { const tx = new TextDecoder('utf-8').decode(data); if (tx.startsWith('JK ')) events.push({ tick, type: 'jk', text: tx }); }
        else if (type === 0x51 && len2 === 3) events.push({ tick, type: 'tempo', usPerBeat: (data[0] << 16) | (data[1] << 8) | data[2] });
        else if (type === 0x58 && len2 >= 2) events.push({ tick, type: 'timesig', num: data[0], den: 2 ** data[1] });
        else if (type === 0x59 && len2 >= 2) events.push({ tick, type: 'key', sf: (data[0] << 24) >> 24, minor: data[1] === 1 });
        else if (type === 0x2f) break;
      } else if (s === 0xf0 || s === 0xf7) { const l = vlq(); p += l; status = 0; }
      else {
        const hi = s & 0xf0, ch = s & 0x0f;
        const d1 = b[p++];
        const d2 = hi === 0xc0 || hi === 0xd0 ? 0 : b[p++];
        if (hi === 0x90 && d2 > 0) events.push({ tick, type: 'on', ch, p: d1, v: d2 });
        else if (hi === 0x80 || hi === 0x90) events.push({ tick, type: 'off', ch, p: d1 });
        else if (hi === 0xc0) events.push({ tick, type: 'prog', ch, prog: d1 });
        else if (hi === 0xb0) events.push({ tick, type: 'cc', ch, cc: d1, val: d2 });
      }
    }
    p = end;
    tracks.push({ name, events });
  }
  return { format, ppq, tracks };
}

const r4 = (x) => Math.round(x * 10000) / 10000;

// 어떤 MIDI 파일은 음표 세기(벨로시티)가 거의 다 1로 잠겨 있다(보호·가이드용 데이터, 일부 변환 도구). 그대로 재생하면 거의 안 들린다.
// 한 트랙(채널)의 음표 절반 이상이 세기 3 이하이면 그 음표들의 세기를 자연스러운 값으로 복원한다.
//   · 표현(CC11)이 곡 중에 변하는 채널은 그 값을 따라 강약을 만들고, 아니면 그 트랙의 실제 세기(있으면) 또는 84를 쓴다.
//   · 드럼은 악기별 기본 세기(킥·스네어는 세게, 하이햇은 약하게).
// 보정한 내용은 midiToSong.report 에 남겨서 불러온 뒤 안내할 수 있게 한다. 정상적인 파일은 건드리지 않는다.
const DRUM_VEL = { 35: 108, 36: 108, 37: 85, 38: 100, 40: 100, 39: 92, 42: 70, 44: 60, 46: 78, 41: 92, 43: 92, 45: 92, 47: 92, 48: 92, 50: 92, 49: 92, 57: 92, 51: 74, 59: 74, 53: 70, 54: 70, 56: 80, 70: 62, 82: 62 };
function repairVelocity(c, isDrum, ppq, ch, report) {
  const low = c.notes.filter((n) => n.v <= 3);
  if (c.notes.length < 6 || low.length / c.notes.length < 0.5) return;
  const real = c.notes.filter((n) => n.v > 3).map((n) => n.v).sort((a, b) => a - b);
  const base = real.length >= 5 ? real[Math.floor(real.length / 2)] : 84;
  const expr = c.expr.slice().sort((a, b) => a[0] - b[0]);
  const varies = expr.length > 1 && Math.min(...expr.map((x) => x[1])) < Math.max(...expr.map((x) => x[1])) - 20;
  const exprAt = (tick) => { let lo = 0, hi = expr.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (expr[mid][0] <= tick) lo = mid + 1; else hi = mid; } return lo ? expr[lo - 1][1] : 127; };
  for (const n of low) {
    if (isDrum) n.v = DRUM_VEL[n.p] ?? 80;
    else if (varies) n.v = Math.max(24, Math.min(118, Math.round(30 + 82 * (exprAt(Math.round(n.t * ppq)) / 127))));
    else n.v = base;
  }
  report.push({ channel: ch, fixed: low.length, total: c.notes.length, drum: isDrum, byExpression: !isDrum && varies });
}

export function midiToSong(input, fileName = '불러온 곡') {
  const report = [];
  midiToSong.report = report;
  const m = parseMidi(input);
  const tempos = [], sigs = [];
  let keySig = null;
  for (const t of m.tracks) {
    for (const e of t.events) {
      if (e.type === 'tempo') tempos.push({ t: e.tick / m.ppq, bpm: 60000000 / e.usPerBeat });
      else if (e.type === 'timesig') sigs.push(e);
      else if (e.type === 'key' && !keySig) keySig = e;
    }
  }
  tempos.sort((a, b) => a.t - b.t);
  const dedup = [];
  for (const t of tempos) {
    if (dedup.length && Math.abs(dedup[dedup.length - 1].bpm - t.bpm) < 0.01) continue;
    if (dedup.length && dedup[dedup.length - 1].t === t.t) dedup.pop();
    dedup.push({ t: r4(t.t), bpm: Math.round(t.bpm * 100) / 100 });
  }
  const bpm = dedup.length ? dedup[0].bpm : 120;

  const tracks = [];
  m.tracks.forEach((mt, ti) => {
    const byCh = new Map();
    const chInfo = (ch) => {
      if (!byCh.has(ch)) byCh.set(ch, { notes: [], open: new Map(), prog: null, vol: null, pan: null, expr: [] });
      return byCh.get(ch);
    };
    let lastTick = 0;
    const jk = {};
    for (const e of mt.events) {
      lastTick = Math.max(lastTick, e.tick);
      if (e.type === 'jk') for (const m of e.text.matchAll(/(\w+)=(\S+)/g)) jk[m[1]] = m[2];
      if (e.type === 'prog') { const c = chInfo(e.ch); if (c.notes.length === 0 || c.prog === null) c.prog = e.prog; }
      else if (e.type === 'cc') { const c = chInfo(e.ch); if (e.cc === 7 && c.vol === null) c.vol = e.val / 127; if (e.cc === 10 && c.pan === null) c.pan = (e.val - 64) / 64; if (e.cc === 11) c.expr.push([e.tick, e.val]); }
      else if (e.type === 'on') { const c = chInfo(e.ch); const k = e.p; const arr = c.open.get(k) || []; arr.push(e); c.open.set(k, arr); }
      else if (e.type === 'off') {
        const c = chInfo(e.ch); const arr = c.open.get(e.p);
        if (arr && arr.length) { const on = arr.shift(); c.notes.push({ t: on.tick / m.ppq, d: Math.max(0.02, (e.tick - on.tick) / m.ppq), p: on.p, v: on.v }); }
      }
    }
    for (const [ch, c] of byCh) {
      for (const arr of c.open.values()) for (const on of arr) c.notes.push({ t: on.tick / m.ppq, d: Math.max(0.1, (lastTick - on.tick) / m.ppq), p: on.p, v: on.v });
      if (!c.notes.length) continue;
      const isDrum = ch === 9;
      repairVelocity(c, isDrum, m.ppq, ch, report);
      const base = (mt.name || '').trim();
      const gmName = c.prog !== null ? GM_NAMES[c.prog] : null;
      tracks.push({
        name: isDrum ? (base || 'Drums') : base || gmName || `트랙 ${tracks.length + 1}`,
        role: isDrum ? 'drums' : jk.role,
        patch: isDrum ? (jk.patch && jk.patch.startsWith('kit-') ? jk.patch : undefined) : jk.patch,
        rev: jk.rev !== undefined ? +jk.rev : undefined, cho: jk.cho !== undefined ? +jk.cho : undefined, chs: jk.chs !== undefined ? +jk.chs : undefined,
        hp: jk.hp !== undefined ? +jk.hp : undefined, cmp: jk.cmp !== undefined ? +jk.cmp : undefined, duck: jk.duck !== undefined ? +jk.duck : undefined,
        isDrum, program: c.prog ?? 0, channel: ch,
        vol: c.vol ?? 0.8, pan: c.pan ?? 0,
        notes: c.notes.map((n) => ({ ...n, t: r4(n.t), d: r4(n.d) })),
      });
    }
  });

  let key = null;
  if (keySig) {
    const MAJ = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
    const MIN = ['Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'G#', 'D#', 'A#'];
    const i = Math.max(-7, Math.min(7, keySig.sf)) + 7;
    key = keySig.minor ? MIN[i] + ' minor' : MAJ[i] + ' major';
  }
  const title = fileName.replace(/\.(mid|midi|rmi)$/i, '');
  const song = normalizeSong({
    title, bpm, tempos: dedup.length > 1 ? dedup : undefined,
    timeSig: sigs.length ? [sigs[0].num, sigs[0].den] : [4, 4],
    key: key && parseKey(key) ? key : null,
    tracks,
  });
  // 형식 0 파일은 모든 채널이 같은 이름(곡 제목)이라 구분이 안 된다 → 같은 이름이 여럿이면 악기 이름과 채널 번호를 붙인다
  const seen = new Map();
  for (const t of song.tracks) seen.set(t.name, (seen.get(t.name) || 0) + 1);
  song.tracks.forEach((t, i) => {
    if (seen.get(t.name) > 1) { const p = PATCHES_BY_ID[t.patch]; t.name = `${p ? p.name : t.name} (${tracks[i] && tracks[i].channel !== undefined ? 'ch' + (tracks[i].channel + 1) : i + 1})`; }
  });
  return song;
}

// ───────────────────────── 쓰기
const vlqBytes = (v) => {
  const out = [v & 0x7f];
  while ((v >>= 7)) out.unshift((v & 0x7f) | 0x80);
  return out;
};
const text = (s) => Array.from(new TextEncoder().encode(s));
const chunk = (id, bytes) => {
  const len = bytes.length;
  return [...text(id), (len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255, ...bytes];
};

export function writeMidi(song) {
  const tick = (beat) => Math.round(beat * PPQ_OUT);
  const trackChunks = [];

  // 컨덕터 트랙: 곡 제목, 박자, 템포, 조성
  const add = (events, absTick, bytes) => events.push({ tick: absTick, order: 1, bytes });
  const condEv = [];
  add(condEv, 0, [0xff, 0x03, ...vlqBytes(text(song.title).length), ...text(song.title)]);
  const den = Math.round(Math.log2(song.timeSig[1]));
  add(condEv, 0, [0xff, 0x58, 4, song.timeSig[0], den, 24, 8]);
  const tempos = song.tempos && song.tempos.length ? song.tempos : [{ t: 0, bpm: song.bpm }];
  for (const t of tempos) {
    const us = Math.round(60000000 / t.bpm);
    add(condEv, tick(t.t), [0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255]);
  }
  const key = parseKey(song.key);
  if (key) {
    const MAJ_SF = { 0: 0, 7: 1, 2: 2, 9: 3, 4: 4, 11: 5, 6: 6, 5: -1, 10: -2, 3: -3, 8: -4, 1: -5 };
    const rel = key.mode === 'minor' ? (key.tonic + 3) % 12 : key.tonic; // 평행 장조의 으뜸음
    const sf = MAJ_SF[rel] ?? 0;
    add(condEv, 0, [0xff, 0x59, 2, sf & 255, key.mode === 'minor' ? 1 : 0]);
  }
  trackChunks.push(chunk('MTrk', serialize(condEv)));

  // 채널 배정: 드럼은 10번(인덱스 9), 나머지는 9를 건너뛰며 순서대로
  let nextCh = 0;
  const chOf = (t) => {
    if (t.role === 'drums') return 9;
    let c = nextCh++;
    if (c >= 9) c++;
    return c % 16;
  };
  for (const t of song.tracks) {
    if (!t.notes.length) continue;
    const ch = chOf(t);
    const ev = [];
    add(ev, 0, [0xff, 0x03, ...vlqBytes(text(t.name).length), ...text(t.name)]);
    const jkText = text(`JK role=${t.role} patch=${t.patch} rev=${(t.rev ?? 0.15).toFixed(2)} cho=${(t.cho ?? 0).toFixed(2)} chs=${(t.chs ?? 0.35).toFixed(2)} hp=${Math.round(t.hp ?? 0)} cmp=${(t.cmp ?? 0).toFixed(2)} duck=${(t.duck ?? 0).toFixed(2)}`);
    add(ev, 0, [0xff, 0x01, ...vlqBytes(jkText.length), ...jkText]);
    const prog = t.role === 'drums' ? 0 : PATCHES_BY_ID[t.patch] ? PATCHES_BY_ID[t.patch].gm : t.program || 0;
    if (t.role !== 'drums') ev.push({ tick: 0, order: 1, bytes: [0xc0 | ch, prog] });
    ev.push({ tick: 0, order: 1, bytes: [0xb0 | ch, 7, Math.round(Math.max(0, Math.min(1, t.vol)) * 127)] });
    ev.push({ tick: 0, order: 1, bytes: [0xb0 | ch, 10, Math.round(64 + Math.max(-1, Math.min(1, t.pan)) * 63)] });
    for (const n of t.notes) {
      const on = tick(n.t), off = Math.max(on + 1, tick(n.t + n.d));
      ev.push({ tick: on, order: 2, bytes: [0x90 | ch, n.p, n.v] });
      ev.push({ tick: off, order: 0, bytes: [0x80 | ch, n.p, 0] });
    }
    trackChunks.push(chunk('MTrk', serialize(ev)));
  }

  const header = chunk('MThd', [0, 1, (trackChunks.length >> 8) & 255, trackChunks.length & 255, (PPQ_OUT >> 8) & 255, PPQ_OUT & 255]);
  return new Uint8Array([...header, ...trackChunks.flat()]);
}

function serialize(events) {
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const out = [];
  let last = 0;
  for (const e of events) {
    out.push(...vlqBytes(e.tick - last), ...e.bytes);
    last = e.tick;
  }
  out.push(...vlqBytes(0), 0xff, 0x2f, 0);
  return out;
}

export { pcName, syncProgram };
