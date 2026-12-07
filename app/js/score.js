// 곡 데이터 모델 — Claude가 쓰는 JSON과 앱 내부 표현이 같은 형태다.
//
// song  = { title, bpm, tempos?, timeSig:[4,4], key?, concept?, fx, brief?, bars?, sections?:[{name,bars}], chords?:["C","F G7",…](마디별), tracks:[track] }
// track = { id, name, role, patch, program, vol, pan, rev(공간감), cho(코러스 깊이), chs(코러스 속도),
//           hp(저음 컷 Hz, 0=꺼짐), cmp(컴프 0~1), duck(사이드체인 0~1), mute, solo, notes:[{t,d,p,v}] }
// fx    = { size, mix, delay, tone, drive, eqLow(저음 dB), eqHigh(고음 dB), loud(음압 0~1) }  — 없던 옛 곡은 전부 0(변화 없음)
// 음표: t=시작(박, 4분음표=1), d=길이(박), p=MIDI 음높이(60=C4, 드럼은 GM 드럼 번호), v=세기 1~127
// JSON에서는 음표를 [t, d, "C4", v] 배열로 써도 된다. 음높이는 숫자나 "C#4" 문자열 모두 가능.

import { parsePitch, noteName, parseKey } from './theory.js';
import { PATCHES_BY_ID, patchForProgram, isKit } from './patches.js';
import { CONCEPTS_BY_ID, DEFAULT_FX, ROLE_IDS, roleSetting } from './concepts.js';
import { guessRole } from './analyze.js';

let idCounter = 1;
export const newId = () => 't' + Date.now().toString(36) + (idCounter++).toString(36);

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const num = (x, d) => (Number.isFinite(+x) && x !== null && x !== '' ? +x : d);
const r4 = (x) => Math.round(x * 10000) / 10000;

export function emptySong(title = '새 곡') {
  return normalizeSong({ title, bpm: 100, timeSig: [4, 4], key: 'C major', concept: 'pop', tracks: [] });
}

export function normalizeNote(n) {
  let t, d, p, v;
  if (Array.isArray(n)) [t, d, p, v] = n;
  else ({ t, d, p, v } = n || {});
  p = parsePitch(p);
  t = num(t, NaN); d = num(d, NaN);
  if (!Number.isFinite(p) || !Number.isFinite(t) || !Number.isFinite(d)) return null;
  return { t: Math.max(0, r4(t)), d: Math.max(0.01, r4(d)), p: clamp(p, 0, 127), v: clamp(Math.round(num(v, 90)), 1, 127) };
}

export const sortNotes = (notes) => notes.sort((a, b) => a.t - b.t || a.p - b.p);

// 구간표: 곡의 구조(인트로·벌스·프리코러스·코러스…). [{name, bars}] — JSON에서는 [["intro",2],["verse",4]] 또는 "intro:2 verse:4" 로도 쓸 수 있다.
// 가사 입히기·YuE2 연동에서 [Verse] [Chorus] 같은 구간 태그를 만드는 데 쓴다.
const SECTION_ALIAS = { prechorus: 'pre-chorus', 'pre-chorus': 'pre-chorus', hook: 'chorus', refrain: 'chorus', break: 'interlude', instrumental: 'interlude', inst: 'interlude', end: 'outro', ending: 'outro', start: 'intro', 'verse1': 'verse', 'verse2': 'verse' };
export function normalizeSections(raw) {
  let list = raw;
  if (typeof raw === 'string') list = raw.split(/[\s,;]+/).filter(Boolean).map((x) => x.split(':'));
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const it of list) {
    let name, bars;
    if (Array.isArray(it)) [name, bars] = it; else if (it && typeof it === 'object') ({ name, bars } = it);
    name = String(name || '').trim().toLowerCase().replace(/[\s_]+/g, '-').replace(/\d+$/, '');
    bars = Math.round(num(bars, 0));
    if (!name || bars < 1) continue;
    out.push({ name: SECTION_ALIAS[name] || name, bars: Math.min(bars, 512) });
  }
  return out;
}
// 마디별 코드: ["C","F","Am7","F G7"] — 한 마디에 코드가 둘이면 공백으로 구분(앞 절반·뒤 절반). 빈 문자열은 "앞 마디와 같음".
export function normalizeChords(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 2048).map((c) => String(c ?? '').trim().replace(/\s+/g, ' '));
}

// 느슨한 JSON/객체를 앱이 쓰는 완전한 곡으로. opts.applyConcept=true 이면 patch 없는 트랙에 컨셉 악기를 채운다.
export function normalizeSong(raw, opts = {}) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const ts = Array.isArray(s.timeSig) && s.timeSig.length === 2 ? [clamp(Math.round(num(s.timeSig[0], 4)), 1, 32), [1, 2, 4, 8, 16].includes(+s.timeSig[1]) ? +s.timeSig[1] : 4] : [4, 4];
  const bpm = clamp(num(s.bpm, 100), 20, 300);
  const song = {
    title: String(s.title || '제목 없음'),
    bpm,
    timeSig: ts,
    key: s.key && parseKey(s.key) ? parseKey(s.key).name : null,
    concept: s.concept && CONCEPTS_BY_ID[s.concept] ? s.concept : null,
    fx: { ...DEFAULT_FX, ...(s.fx || {}) },
    brief: s.brief ? String(s.brief) : '',
    tracks: [],
  };
  if (Array.isArray(s.tempos) && s.tempos.length > 1) {
    song.tempos = s.tempos.map((x) => ({ t: Math.max(0, num(x.t, 0)), bpm: clamp(num(x.bpm, bpm), 20, 300) })).sort((a, b) => a.t - b.t);
    if (song.tempos[0].t !== 0) song.tempos.unshift({ t: 0, bpm });
    song.bpm = song.tempos[0].bpm;
  }
  if (s.bars) song.bars = Math.max(1, Math.round(num(s.bars, 0))) || undefined;
  const secs = normalizeSections(s.sections); if (secs.length) song.sections = secs;
  const chs = normalizeChords(s.chords); if (chs.some(Boolean)) song.chords = chs;
  if (typeof s.lyrics === 'string' && s.lyrics.trim()) song.lyrics = s.lyrics.slice(0, 20000);   // 가사 편집 창에서 쓴 가사([구간] 태그 형식)
  const concept = CONCEPTS_BY_ID[song.concept];
  if (concept && !s.fx) song.fx = { ...DEFAULT_FX, ...concept.fx };
  song.fx.eqLow = clamp(num(song.fx.eqLow, 0), -12, 12);
  song.fx.eqHigh = clamp(num(song.fx.eqHigh, 0), -12, 12);
  song.fx.loud = clamp(num(song.fx.loud, 0), 0, 1);

  (Array.isArray(s.tracks) ? s.tracks : []).forEach((rt, i) => {
    const bpbBeats = (ts[0] * 4) / ts[1];
    const rawNotes = Array.isArray(rt.notes) ? [...rt.notes] : [];
    // loops: 짧은 패턴을 반복해서 음표를 줄여 쓰는 축약 표기 (드럼·베이스·반주용)
    for (const L of Array.isArray(rt.loops) ? rt.loops : []) {
      const start = (num(L.start, 1) - 1) * bpbBeats, len = Math.max(0.25, num(L.bars, 1) * bpbBeats);
      const times = clamp(Math.round(num(L.times, 1)), 1, 512);
      const shift = Array.isArray(L.transpose) && L.transpose.length ? L.transpose.map((x) => num(x, 0)) : [0];
      const base = (Array.isArray(L.notes) ? L.notes : []).map(normalizeNote).filter(Boolean);
      for (let k = 0; k < times && rawNotes.length < 40000; k++) {
        for (const n of base) rawNotes.push({ ...n, t: r4(start + k * len + n.t), p: clamp(n.p + (rt.role === 'drums' ? 0 : shift[k % shift.length]), 0, 127) });
      }
    }
    const notes = sortNotes(rawNotes.map(normalizeNote).filter(Boolean));
    const isDrum = rt.role === 'drums' || rt.channel === 9 || rt.isDrum === true || (rt.patch && isKit(rt.patch));
    const tr = {
      id: rt.id || newId(),
      name: String(rt.name || `트랙 ${i + 1}`),
      role: ROLE_IDS.includes(rt.role) ? rt.role : null,
      patch: rt.patch && PATCHES_BY_ID[rt.patch] ? rt.patch : null,
      program: Number.isFinite(+rt.program) ? clamp(Math.round(+rt.program), 0, 127) : null,
      vol: clamp(num(rt.vol, 0.8), 0, 1),
      pan: clamp(num(rt.pan, 0), -1, 1),
      rev: clamp(num(rt.rev, 0.15), 0, 1),
      cho: clamp(num(rt.cho, 0), 0, 1),
      chs: clamp(num(rt.chs, 0.35), 0, 1),
      hp: clamp(num(rt.hp, 0), 0, 400),
      cmp: clamp(num(rt.cmp, 0), 0, 1),
      duck: clamp(num(rt.duck, 0), 0, 1),
      mute: !!rt.mute,
      solo: !!rt.solo,
      notes,
    };
    if (!tr.role) tr.role = guessRole(tr, { isDrum });
    // 악기 결정: 명시 patch > 컨셉(applyConcept 또는 곡에 concept 지정 & patch 없음) > GM program
    if (!tr.patch) {
      if (concept && (opts.applyConcept || (rt.patch == null && rt.program == null))) {
        const rs = roleSetting(concept, tr.role);
        tr.patch = rs.patch;
        if (rt.vol == null) tr.vol = rs.vol;
        if (rt.pan == null) tr.pan = rs.pan;
        if (rt.rev == null) tr.rev = rs.rev;
        if (rt.cho == null) tr.cho = rs.cho ?? 0;
        if (rt.chs == null) tr.chs = rs.chs ?? 0.35;
        if (rt.hp == null) tr.hp = rs.hp ?? 0;
        if (rt.cmp == null) tr.cmp = rs.cmp ?? 0;
        if (rt.duck == null) tr.duck = rs.duck ?? 0;
      } else if (tr.role === 'drums') tr.patch = 'kit-acoustic';
      else if (tr.program !== null) tr.patch = patchForProgram(tr.program);
      else tr.patch = 'piano';
    }
    if (tr.role === 'drums' && !isKit(tr.patch)) tr.patch = 'kit-acoustic';
    if (tr.role !== 'drums' && isKit(tr.patch)) tr.patch = 'piano';
    syncProgram(tr);
    song.tracks.push(tr);
  });
  return song;
}

// patch → GM program (MIDI 내보내기용)
export function syncProgram(track) {
  const p = PATCHES_BY_ID[track.patch];
  track.program = track.role === 'drums' ? 0 : p ? p.gm : track.program ?? 0;
}

export function cloneSong(song) {
  return JSON.parse(JSON.stringify(song));
}

// ── 템포 맵: 박 ↔ 초 변환
export function tempoMap(song) {
  const segs = song.tempos && song.tempos.length ? song.tempos : [{ t: 0, bpm: song.bpm }];
  const pts = [];
  let sec = 0;
  for (let i = 0; i < segs.length; i++) {
    if (i > 0) sec += (segs[i].t - segs[i - 1].t) * (60 / segs[i - 1].bpm);
    pts.push({ beat: segs[i].t, sec, spb: 60 / segs[i].bpm });
  }
  const find = (arr, key, v) => { let k = 0; for (let i = 0; i < arr.length; i++) if (arr[i][key] <= v) k = i; return arr[k]; };
  return {
    beatToSec: (b) => { const p = find(pts, 'beat', b); return p.sec + (b - p.beat) * p.spb; },
    secToBeat: (s) => { const p = find(pts, 'sec', s); return p.beat + (s - p.sec) / p.spb; },
  };
}

// BPM 변경 (템포 변화가 있으면 비율로 같이 스케일)
export function setBpm(song, bpm) {
  bpm = clamp(bpm, 20, 300);
  const ratio = bpm / song.bpm;
  if (song.tempos) song.tempos = song.tempos.map((x) => ({ ...x, bpm: clamp(x.bpm * ratio, 20, 300) }));
  song.bpm = bpm;
}

// ── JSON 직렬화: 사람과 Claude가 읽기 쉽게 마디 단위로 줄바꿈
export function stringifySong(song, { names = true } = {}) {
  const bpb = (song.timeSig[0] * 4) / song.timeSig[1];
  const head = { title: song.title, bpm: song.bpm, timeSig: song.timeSig, key: song.key || undefined, concept: song.concept || undefined };
  if (song.tempos) head.tempos = song.tempos;
  if (song.bars) head.bars = song.bars;
  if (song.brief) head.brief = song.brief;
  if (song.sections && song.sections.length) head.sections = song.sections.map((s) => [s.name, s.bars]);
  if (song.chords && song.chords.length) head.chords = song.chords;
  if (song.lyrics) head.lyrics = song.lyrics;
  const lines = ['{'];
  for (const [k, v] of Object.entries(head)) if (v !== undefined) lines.push(`  ${JSON.stringify(k)}: ${JSON.stringify(v)},`);
  lines.push(`  "fx": ${JSON.stringify(song.fx)},`);
  lines.push('  "tracks": [');
  song.tracks.forEach((t, ti) => {
    lines.push('    {');
    lines.push(`      "name": ${JSON.stringify(t.name)}, "role": "${t.role}", "patch": "${t.patch}", "vol": ${r4(t.vol)}, "pan": ${r4(t.pan)}, "rev": ${r4(t.rev)}${t.cho > 0 ? `, "cho": ${r4(t.cho)}, "chs": ${r4(t.chs)}` : ''}${t.hp > 0 ? `, "hp": ${r4(t.hp)}` : ''}${t.cmp > 0 ? `, "cmp": ${r4(t.cmp)}` : ''}${t.duck > 0 ? `, "duck": ${r4(t.duck)}` : ''}${t.mute ? ', "mute": true' : ''}${t.solo ? ', "solo": true' : ''},`);
    lines.push('      "notes": [');
    const byBar = new Map();
    for (const n of t.notes) {
      const b = Math.floor(n.t / bpb + 1e-9);
      if (!byBar.has(b)) byBar.set(b, []);
      byBar.get(b).push(n);
    }
    const bars = [...byBar.keys()].sort((a, b) => a - b);
    bars.forEach((b, bi) => {
      const txt = byBar.get(b).map((n) => `[${r4(n.t)},${r4(n.d)},${names && t.role !== 'drums' ? JSON.stringify(noteName(n.p)) : n.p},${n.v}]`).join(',');
      lines.push(`        ${txt}${bi < bars.length - 1 ? ',' : ''}`);
    });
    lines.push('      ]');
    lines.push(`    }${ti < song.tracks.length - 1 ? ',' : ''}`);
  });
  lines.push('  ]');
  lines.push('}');
  return lines.join('\n');
}

// 모델이 감싼 코드블록/설명 속에서 JSON 객체만 꺼내기
export function extractJson(text) {
  let s = String(text).trim();
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
  if (fence) s = fence[1].trim();
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('JSON을 찾지 못했어요.');
  return JSON.parse(s.slice(a, b + 1));
}
