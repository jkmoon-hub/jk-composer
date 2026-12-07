// 곡 JSON → YuE2식 ABC 악보 변환 (브라우저·Node 공용, DOM 없음)
//
// YuE2에 "이 멜로디·코드로 만들어 줘"라고 알려 주는 악보를 만든다. 형식(방언):
//   X:1 / T: / M:4/4 / L:1/32 / Q:1/4=BPM / V: Vocal … / V: Ins … / K:키
//   음표 길이는 1/32 단위(한 박 = 8, 4/4 한 마디 = 32), `% 구간이름` 주석, 4마디씩 한 줄,
//   V: Vocal 에 코드 기호("Am7")와 가수 멜로디, V: Ins 에 악기 멜로디.
//
// 두 가지 모드
//   instrumental (기본) : 멜로디를 Ins 보이스에 넣고, Vocal은 코드 기호 + 쉼표만 둔다 (가사 없는 곡)
//   vocal               : 멜로디를 Vocal 보이스에 코드와 함께 넣는다 (가사를 입힐 때)
//
// 코드표·구간표는 곡 JSON의 chords·sections 를 우선 쓰고, 없으면 분석해서 추정한다(추정은 참고용 — 확인 권장).

import { effectiveKey, chordTimeline, songBars, beatsPerBar, pitchedTracks } from './analyze.js';
import { usesFlats, pcName, parseChord } from './theory.js';

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const NAT = [0, 2, 4, 5, 7, 9, 11];
const SCALE_MAJOR = [0, 2, 4, 5, 7, 9, 11], SCALE_MINOR = [0, 2, 3, 5, 7, 8, 10];
// 조성 밖 음(반음계 음)을 몇 번째 음의 올림/내림으로 적을지: 단계(0=으뜸음…6=7음)
const CHROMATIC_MAJOR = { 1: 1, 3: 2, 6: 3, 8: 5, 10: 6 };   // ♭2 ♭3 ♯4 ♭6 ♭7
const CHROMATIC_MINOR = { 1: 1, 4: 2, 6: 3, 9: 5, 11: 6 };   // ♭2 ♯3 ♯4 ♯6 ♯7
const STEPS = { 0: 0, 2: 1, 3: 2, 4: 2, 5: 3, 6: 4, 7: 4, 8: 4, 9: 5, 10: 6, 11: 6 };   // 코드 구성음: 반음 간격 → 음이름 몇 칸 위
const UNIT = 8;   // 1박(4분음표) = 8 (L:1/32)

const mod = (a, n) => ((a % n) + n) % n;
const accOf = (pc, li) => { let a = mod(pc - NAT[li], 12); if (a > 6) a -= 12; return a; };   // 음이름 li의 자연음에서 pc까지 반음 수(-6~5)
const num = (n) => (n === 1 ? '' : String(n));

/** 'Eb' → {li:2, acc:-1} 처럼 음이름 글자를 읽는다 */
function letterOf(name) {
  const m = /^([A-Ga-g])([#b♯♭]*)/.exec(name || '');
  if (!m) return null;
  const li = LETTERS.indexOf(m[1].toUpperCase());
  const acc = [...m[2]].reduce((a, c) => a + (c === '#' || c === '♯' ? 1 : -1), 0);
  return { li, acc };
}

/** 조성 정보: 조표, 음 이름 정하기(스펠링) */
export function keyInfo(key) {
  const k = key || { tonic: 0, mode: 'major' };
  const flat = usesFlats(k.tonic, k.mode);
  const tn = letterOf(pcName(k.tonic, flat));
  const scale = k.mode === 'minor' ? SCALE_MINOR : SCALE_MAJOR;
  const sig = new Array(7).fill(0);          // 글자별 조표(+1 샵, -1 플랫)
  const byPc = new Map();                    // 조성 안의 음: pc → {li, acc}
  scale.forEach((iv, d) => {
    const pc = mod(k.tonic + iv, 12), li = mod(tn.li + d, 7);
    sig[li] = accOf(pc, li); byPc.set(pc, { li, acc: sig[li] });
  });
  const chromatic = k.mode === 'minor' ? CHROMATIC_MINOR : CHROMATIC_MAJOR;
  const name = pcName(k.tonic, flat) + (k.mode === 'minor' ? 'm' : '');
  const accidentals = sig.filter((a) => a !== 0).length;
  return {
    key: k, name, sig, accidentals,
    /** pc의 음이름. chordTones(pc→{li,acc})가 있으면 코드 구성음 표기를 먼저 따른다 */
    spell(pc, chordTones) {
      if (chordTones && chordTones.has(pc)) return chordTones.get(pc);
      if (byPc.has(pc)) return byPc.get(pc);
      const off = mod(pc - k.tonic, 12), d = chromatic[off];
      if (d !== undefined) { const li = mod(tn.li + d, 7); return { li, acc: accOf(pc, li) }; }
      const f = letterOf(pcName(pc, flat)); return { li: f.li, acc: f.acc };
    },
  };
}

/** 코드 이름("E7", "F/A") → 구성음 표기 Map(pc → {li, acc}) */
function chordToneSpelling(label) {
  const c = parseChord(label), r = letterOf(label);
  if (!c || !r) return null;
  const tones = new Map();
  for (const iv of c.iv) {
    const semis = iv % 12, li = mod(r.li + (STEPS[semis] ?? 0), 7), pc = mod(c.root + semis, 12);
    tones.set(pc, { li, acc: accOf(pc, li) });
  }
  const bm = /\/([A-Ga-g][#b]?)$/.exec(label);
  if (bm) { const b = letterOf(bm[1]); if (b) tones.set(mod(NAT[b.li] + b.acc, 12), { li: b.li, acc: b.acc }); }
  return tones;
}

// 코드 단순화: YuE2가 익숙한 기본 코드 이름으로 (add9→트라이어드, 6→트라이어드 …)
// 추정한 코드는 melody의 7음 때문에 maj7이 과하게 나오므로 기본 트라이어드로 단순화한다(곡에 직접 적은 코드는 건드리지 않는다)
const SIMPLE = { add9: '', madd9: 'm', 6: '', m6: 'm', 9: '7', m9: 'm7', maj9: '', maj7: '', '7sus4': 'sus4', 5: '', dim7: 'dim' };
export function simplifyChord(label) {
  const m = /^([A-G][#b]?)([^/]*)(\/.*)?$/.exec(label || '');
  if (!m) return label || '';
  const t = m[2] in SIMPLE ? SIMPLE[m[2]] : m[2];
  return m[1] + t + (m[3] || '');
}
const accStr = (a) => (a > 0 ? '#'.repeat(a) : 'b'.repeat(-a));
const nameOf = (sp) => LETTERS[sp.li] + accStr(sp.acc);

// ───────── 멜로디 뽑기
const ptOf = (n) => ({ s: Math.round(n.t * UNIT), du: Math.max(1, Math.round(n.d * UNIT)), p: n.p, v: n.v });

/** 여러 음에서 한 줄(단선율)로: 같은 시각에 여럿이면 가장 높은 음, 겹치면 앞 음을 자른다, 1/32 이하의 틈은 메운다 */
export function toMonophonic(notes, { gap = 1 } = {}) {
  const pts = notes.map(ptOf).sort((a, b) => a.s - b.s || b.p - a.p || b.du - a.du);
  const top = [];
  for (const q of pts) { if (top.length && top[top.length - 1].s === q.s) continue; top.push({ ...q }); }
  for (let i = 0; i < top.length - 1; i++) {
    const e = top[i], nx = top[i + 1], end = e.s + e.du;
    if (end > nx.s) e.du = nx.s - e.s;
    else if (nx.s - end <= gap) e.du = nx.s - e.s;     // 아주 짧은 틈(스타카토 흔적)은 앞 음에 붙인다
  }
  return top.filter((e) => e.du >= 1);
}

// ───────── 마디 그리기
/** 한 보이스(단선율)의 한 마디를 ABC 문자열로. chords: [{off, sym}] (이 마디의 코드 기호 위치, 없으면 기호 없음) */
function renderBar(events, b, BAR, info, chords, spellCtx) {
  const b0 = b * BAR, b1 = b0 + BAR;
  // 1) 이 마디 안의 조각들 (음표는 마디선에서 잘라 붙임줄로 잇는다)
  let pieces = [], pos = 0;
  for (const e of events) {
    const es = e.s, ee = e.s + e.du;
    if (ee <= b0 || es >= b1) continue;
    const s = Math.max(es, b0) - b0, en = Math.min(ee, b1) - b0;
    if (s > pos) pieces.push({ rest: true, off: pos, len: s - pos });
    pieces.push({ off: s, len: en - s, p: e.p, tie: ee > b1, cont: es < b0 });
    pos = en;
  }
  if (pos < BAR) pieces.push({ rest: true, off: pos, len: BAR - pos });
  // 2) 코드 기호가 붙을 자리에서 조각을 나눈다
  const marks = new Map();
  for (const c of chords || []) if (c.sym && !marks.has(c.off)) marks.set(c.off, c.sym);
  for (const off of marks.keys()) {
    const i = pieces.findIndex((x) => x.off < off && x.off + x.len > off);
    if (i < 0) continue;
    const x = pieces[i], a = off - x.off;
    pieces.splice(i, 1, { ...x, len: a, tie: x.rest ? false : true, cont: x.cont }, { ...x, off, len: x.len - a, cont: x.rest ? false : true });
  }
  // 3) 글자로: 마디 안 임시표는 같은 음높이에 계속 적용되는 규칙(ABC)을 따른다
  const state = new Map();
  let out = '';
  const bar = b + 1;
  for (const x of pieces) {
    if (marks.has(x.off)) out += `"${marks.get(x.off)}"`;
    if (x.rest) { out += 'z' + num(x.len); continue; }
    const pc = mod(x.p, 12);
    const sp = info.spell(pc, spellCtx ? spellCtx(bar, x.off) : null);
    const natural = x.p - sp.acc, oct = Math.floor(natural / 12) - 1;
    const sigAcc = info.sig[sp.li], k = sp.li + ':' + oct;
    const cur = state.has(k) ? state.get(k) : sigAcc;
    let acc = '';
    if (sp.acc !== cur || (x.cont && sp.acc !== sigAcc)) acc = sp.acc === 0 ? '=' : sp.acc > 0 ? '^'.repeat(sp.acc) : '_'.repeat(-sp.acc);
    state.set(k, sp.acc);
    const letter = oct >= 5 ? LETTERS[sp.li].toLowerCase() + "'".repeat(oct - 5) : LETTERS[sp.li] + ','.repeat(Math.max(0, 4 - oct));
    out += acc + letter + num(x.len) + (x.tie ? '-' : '');
  }
  return out;
}

// ───────── 코드표
/** 마디별 코드 [{off, sym}] 목록. 곡의 chords → 없으면 분석(chordTimeline)으로 추정 */
function buildChords(song, nBars, bpb, BAR, basic, info) {
  const key = effectiveKey(song);
  const given = Array.isArray(song.chords) ? song.chords : [];
  const detect = given.some(Boolean) ? null : chordTimeline(song);
  const flat = key ? usesFlats(key.tonic, key.mode) : false;
  const tonicChord = key ? pcName(key.tonic, flat) + (key.mode === 'minor' ? 'm' : '') : 'C';
  // 추정 코드의 이름은 조성에 맞게 적는다 (C 장조의 ♭VII 코드는 A#이 아니라 Bb)
  const labelOf = (c) => {
    if (c.root === null || c.root === undefined) return '';
    let s = nameOf(info.spell(c.root, null)) + c.type;
    if (!basic && c.bass !== null && c.bass !== undefined && c.bass !== c.root) s += '/' + nameOf(info.spell(c.bass, null));
    return basic ? simplifyChord(s) : s;
  };
  const at = (t) => { for (const c of detect) if (t >= c.t - 1e-6 && t < c.t + c.d - 1e-6) return labelOf(c); return ''; };
  const half = bpb >= 4 ? Math.round((BAR / 2) / UNIT) * UNIT : null;
  const out = []; let prev = '';
  for (let b = 0; b < nBars; b++) {
    let syms;
    if (!detect) {
      const g = (given[b] || '').trim();
      syms = g ? g.split(' ').slice(0, 2).map((x) => (parseChord(x) ? x : '')) : [prev];
    } else {
      const a = at(b * bpb) || prev;
      const c2 = half !== null ? at(b * bpb + half / UNIT) || a : a;
      syms = a === c2 ? [a] : [a, c2];
    }
    syms = syms.map((s) => s || prev || tonicChord);
    prev = syms[syms.length - 1];
    out.push(syms.length === 2 && half !== null && syms[0] !== syms[1] ? [{ off: 0, sym: syms[0] }, { off: half, sym: syms[1] }] : [{ off: 0, sym: syms[0] }]);
  }
  return out;
}

// ───────── 구간표
const TAG = { intro: 'Intro', verse: 'Verse', 'pre-chorus': 'Pre-Chorus', chorus: 'Chorus', bridge: 'Bridge', interlude: 'Interlude', outro: 'Outro' };
export const sectionTag = (name) => TAG[name] || name.replace(/(^|-)(\w)/g, (_, a, c) => (a ? '-' : '') + c.toUpperCase());
/** 구간표 → YuE2 가사 틀. 가사 없는 곡은 구간 태그만 둔다 ("[Intro]\n\n[Verse]\n\n…") */
export function lyricsTemplate(sections) {
  return sections.map((s) => `[${sectionTag(s.name)}]\n`).join('\n');
}

function fitSections(given, nBars) {
  const out = []; let used = 0;
  for (const s of given) { if (used >= nBars) break; const bars = Math.min(s.bars, nBars - used); out.push({ name: s.name, start: used, bars }); used += bars; }
  if (used < nBars) out.push({ name: 'outro', start: used, bars: nBars - used });
  return out;
}
/** 곡에 구간표가 없을 때의 추정: 멜로디 없는 앞뒤 마디는 인트로·아웃트로, 가운데는 4마디 단위로 멜로디가 되풀이되는 정도로 벌스/코러스를 가른다 */
function autoSections(nBars, melody, BAR) {
  const hasNote = new Array(nBars).fill(false);
  for (const e of melody) for (let b = Math.floor(e.s / BAR); b <= Math.floor((e.s + e.du - 1) / BAR) && b < nBars; b++) hasNote[b] = true;
  let a = hasNote.indexOf(true); if (a < 0) return [{ name: 'verse', start: 0, bars: nBars }];
  let z = hasNote.lastIndexOf(true) + 1;
  const out = [];
  if (a > 0) out.push({ name: 'intro', start: 0, bars: a });
  // 4마디 단위 구절의 모양 비교: 리듬(음이 시작하는 자리)이 같은 정도 + 음이 오르내리는 윤곽이 같은 정도
  const phr = [];
  for (let s = a; s < z; s += 4) {
    const bars = Math.min(4, z - s), rh = new Set(), con = [];
    const ns = melody.filter((e) => e.s >= s * BAR && e.s < (s + bars) * BAR);
    ns.forEach((e, i) => { rh.add(e.s - s * BAR); if (i) con.push(Math.sign(e.p - ns[i - 1].p)); });
    phr.push({ s, bars, rh, con, cl: -1 });
  }
  const jac = (x, y) => { let i = 0; for (const t of x) if (y.has(t)) i++; const u = x.size + y.size - i; return u ? i / u : 0; };
  const contour = (x, y) => { const n = Math.min(x.length, y.length); let m = 0; for (let i = 0; i < n; i++) if (x[i] === y[i]) m++; return Math.max(x.length, y.length) ? m / Math.max(x.length, y.length) : 0; };
  const sim = (x, y) => 0.5 * jac(x.rh, y.rh) + 0.5 * contour(x.con, y.con);
  const cls = [];
  for (const p of phr) {
    let k = cls.findIndex((c) => sim(c.head, p) >= 0.7);
    if (k < 0) { cls.push({ head: p, members: [] }); k = cls.length - 1; }
    p.cl = k; cls[k].members.push(p);
  }
  const repeated = (p) => cls[p.cl].members.length >= 2;          // 곡 안에서 되풀이되는 구절 = 코러스
  const label = phr.map((p) => (repeated(p) ? 'chorus' : 'verse'));
  const first = label.indexOf('chorus');
  if (first > 0 && label[first - 1] === 'verse') label[first - 1] = 'pre-chorus';   // 코러스 바로 앞 구절
  for (let i = 1; i < phr.length; i++) if (label[i] === 'verse' && label[i - 1] === 'chorus' && label.slice(i + 1).includes('chorus')) label[i] = 'bridge';
  const li = phr.length - 1;   // 코러스 뒤에 짧게 남은 마지막 구절은 아웃트로
  if (li > 0 && label[li] === 'verse' && label[li - 1] === 'chorus' && !label.slice(0, li).includes('bridge') && phr[li].bars < 4) label[li] = 'outro';
  // 되풀이되는 코러스 구절끼리는 이어 붙이되(8마디까지) 벌스는 구절마다 따로 둔다
  for (let i = 0; i < phr.length; i++) {
    const last = out[out.length - 1];
    if (last && last.name === label[i] && label[i] === 'chorus' && last.bars + phr[i].bars <= 8 && last.start + last.bars === phr[i].s) last.bars += phr[i].bars;
    else out.push({ name: label[i], start: phr[i].s, bars: phr[i].bars });
  }
  if (z < nBars) out.push({ name: 'outro', start: z, bars: nBars - z });
  return out;
}

// ───────── 가사용: 마디별 음절 슬롯 수
/** 가수 멜로디의 마디별 음 수(= 노래할 음절 수). 마디를 넘어 이어지는 음은 시작한 마디에서 한 번만 센다. */
export function slotCounts(song, opts = {}) {
  const BAR = Math.round(beatsPerBar(song) * UNIT), nBars = songBars(song);
  const mt = pickTrack(song, opts.melody);
  if (!mt) throw new Error('멜로디로 쓸 음이 있는 트랙이 없어요.');
  const counts = new Array(nBars).fill(0);
  for (const e of toMonophonic(mt.notes)) { const b = Math.floor(e.s / BAR); if (b < nBars) counts[b]++; }
  return counts;
}

// ───────── 본체
function pickTrack(song, sel) {
  const tr = pitchedTracks(song).filter((t) => t.notes.length);
  if (sel !== undefined && sel !== null && sel !== '') {
    const byIdx = Number.isInteger(+sel) && String(sel).trim() !== '' ? song.tracks[+sel] : null;
    const hit = byIdx || song.tracks.find((t) => t.name === sel);
    if (hit) return hit;
  }
  return tr.find((t) => t.role === 'melody') || tr[0] || null;
}

/**
 * 곡 → ABC.
 * opts: { mode:'instrumental'|'vocal', melody:트랙 이름·번호, fill:[{track,from,to}] | 'auto' | false (멜로디 시작 전 비는 구간을 채울 악기),
 *         keySig:'auto'|'C' (C면 조표 없이 모든 임시표를 적음), chordStyle:'basic'|'full', sections:[{name,bars}] }
 * 돌려주는 값: { abc, report }
 */
export function songToAbc(song, opts = {}) {
  const mode = opts.mode === 'vocal' ? 'vocal' : 'instrumental';
  const bpb = beatsPerBar(song), BAR = Math.round(bpb * UNIT), nBars = songBars(song);
  const warnings = [];
  const mt = pickTrack(song, opts.melody);
  if (!mt) throw new Error('멜로디로 쓸 음이 있는 트랙이 없어요.');
  const dropped = mt.notes.length;
  const melody = toMonophonic(mt.notes);
  if (melody.length < dropped * 0.9) warnings.push(`멜로디 트랙 "${mt.name}"에 겹치는 음이 있어 한 줄로 줄였어요 (${dropped}개 → ${melody.length}개, 같은 시각엔 가장 높은 음).`);
  let off = 0; for (const n of mt.notes) { const e = Math.abs(n.t * UNIT - Math.round(n.t * UNIT)); if (e > 0.34) off++; }
  if (off) warnings.push(`음표 ${off}개가 1/32 음표 격자와 많이 어긋나 반올림했어요 (셋잇단음표·자유 리듬은 정확히 옮겨지지 않아요).`);
  if (song.tempos && song.tempos.length > 1) warnings.push('곡 중간에 템포가 바뀌지만 ABC에는 첫 BPM만 적어요.');

  // 멜로디 시작 전에 비는 마디를 다른 악기로 채울지 (예: 오르골 인트로)
  let fill = [];
  if (opts.fill === 'auto' || opts.fill === undefined) {
    const firstBar = melody.length ? Math.floor(melody[0].s / BAR) : 0;
    if (firstBar >= 1) {
      let best = null;
      for (const t of pitchedTracks(song)) {
        if (t === mt || t.role === 'bass') continue;
        const ns = t.notes.filter((n) => n.t * UNIT < firstBar * BAR - 1e-6);
        if (ns.length < 2) continue;
        const avgP = ns.reduce((a, n) => a + n.p, 0) / ns.length;
        if (!best || avgP > best.avg) best = { t, avg: avgP };
      }
      if (best) fill = [{ notes: best.t.notes.filter((n) => n.t * UNIT < firstBar * BAR - 1e-6), name: best.t.name, to: firstBar }];
    }
  } else if (Array.isArray(opts.fill)) {
    for (const f of opts.fill) {
      const t = song.tracks.find((x) => x.name === f.track || String(song.tracks.indexOf(x)) === String(f.track));
      if (t) fill.push({ notes: t.notes.filter((n) => n.t >= (f.from ?? 0) - 1e-6 && n.t < (f.to ?? Infinity) - 1e-6), name: t.name, to: f.to });
    }
  }
  const fillNotes = fill.flatMap((f) => f.notes);
  const fillMono = toMonophonic(fillNotes);
  const ins = mode === 'vocal' ? fillMono : toMonophonic([...fillNotes, ...mt.notes]);   // instrumental: 채움음 + 멜로디가 한 줄
  const voc = mode === 'vocal' ? toMonophonic(mt.notes) : [];

  // 조성·코드·구간
  const key = effectiveKey(song);
  let info = keyInfo(key);
  // keySig:'C' 이면 조표 없이(K:C) 조성 밖의 모든 음에 임시표를 직접 적는다. 기본(auto)은 곡의 조성을 K: 에 적고 조표를 따른다.
  if (opts.keySig === 'C') info = { ...info, sig: new Array(7).fill(0), name: 'C', accidentals: 0 };
  const basic = opts.chordStyle !== 'full';
  const chords = buildChords(song, nBars, bpb, BAR, basic, info);
  const chordTonesAt = (bar, off) => { const list = chords[bar - 1] || []; let sym = ''; for (const c of list) if (c.off <= off) sym = c.sym; return sym ? chordToneSpelling(sym) : null; };

  let sections = Array.isArray(opts.sections) && opts.sections.length ? opts.sections : song.sections;
  let secSource = 'JSON';
  if (sections && sections.length) sections = fitSections(sections, nBars);
  else { sections = autoSections(nBars, melody, BAR); secSource = '추정'; warnings.push('곡에 구간표(sections)가 없어서 멜로디 반복으로 추정했어요 — 가사를 입힐 곡이면 sections를 직접 적어 주세요.'); }
  if (!(Array.isArray(song.chords) && song.chords.some(Boolean))) warnings.push('곡에 코드표(chords)가 없어서 음을 분석해 코드를 추정했어요 — 틀린 마디가 있을 수 있어요.');

  // ABC 문자열
  const L = ['X:1', 'T:', `M:${song.timeSig[0]}/${song.timeSig[1]}`, 'L:1/32', `Q:1/4=${Math.round(song.bpm)}`,
    'V: Vocal clef=treble name="Vocal Melody" snm="Vocal"', 'V: Ins clef=treble name="Ins Melody" snm="Inst."', `K:${info.name}`];
  const vocalBar = (b) => renderBar(voc, b, BAR, info, chords[b], chordTonesAt);
  const insBar = (b) => renderBar(ins, b, BAR, info, null, chordTonesAt);
  for (const sec of sections) {
    L.push('% ' + sec.name);
    for (let i = sec.start; i < sec.start + sec.bars; i += 4) {
      const ks = []; for (let x = i; x < Math.min(i + 4, sec.start + sec.bars); x++) ks.push(x);
      L.push('V: Vocal', ks.map(vocalBar).join('|') + '|', 'V: Ins', ks.map(insBar).join('|') + '|');
    }
  }
  const lo = Math.min(...melody.map((e) => e.p)), hi = Math.max(...melody.map((e) => e.p));
  return {
    abc: L.join('\n') + '\n',
    report: {
      mode, bars: nBars, bpm: Math.round(song.bpm), timeSig: song.timeSig.join('/'), keyHeader: info.name, songKey: key ? key.name : null,
      melody: { track: mt.name, notes: melody.length, lowest: lo, highest: hi }, fill: fill.map((f) => ({ track: f.name, notes: f.notes.length, untilBar: f.to })),
      sections: sections.map((s) => ({ name: s.name, start: s.start + 1, bars: s.bars })), sectionSource: secSource,
      chords: chords.map((c) => c.map((x) => x.sym).join(' ')), warnings,
    },
  };
}
