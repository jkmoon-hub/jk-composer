// 곡 분석 — 조성 추정, 코드 감지, 역할 추정, 점검(lint), 텍스트 설명.
// 앱 화면(코드 띠)과 Claude용 describe 도구가 같은 코드를 쓴다.
import { NOTE_NAMES, noteName, pcName, parseKey, usesFlats, scalePcs, chordLabel, romanNumeral, GM_DRUMS } from './theory.js';

const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

export const beatsPerBar = (song) => (song.timeSig[0] * 4) / song.timeSig[1];
// 사람 느낌으로 살짝 일찍 친 음(−0.04박 이내)도 그 마디의 첫 박으로 본다
const BAR_TOL = 0.04;
export const isDrumTrack = (t) => t.role === 'drums';
export const pitchedTracks = (song) => song.tracks.filter((t) => !isDrumTrack(t));

export function songEndBeat(song) {
  let end = 0;
  for (const t of song.tracks) for (const n of t.notes) end = Math.max(end, n.t + n.d);
  return end;
}
export function songBars(song) {
  const bpb = beatsPerBar(song);
  const fromNotes = Math.ceil((songEndBeat(song) - 0.05) / bpb);
  return Math.max(1, song.bars ? Math.max(song.bars, fromNotes) : fromNotes);
}

// ── 조성 추정 (Krumhansl-Schmuckler)
export function estimateKey(song) {
  const h = new Array(12).fill(0);
  for (const t of pitchedTracks(song)) for (const n of t.notes) h[n.p % 12] += n.d * (0.4 + n.v / 200);
  const total = h.reduce((a, b) => a + b, 0);
  if (total <= 0) return null;
  let best = null;
  for (let tonic = 0; tonic < 12; tonic++) {
    for (const [mode, prof] of [['major', MAJOR_PROFILE], ['minor', MINOR_PROFILE]]) {
      const rot = h.map((_, i) => h[(i + tonic) % 12]);
      const score = correlation(rot, prof);
      if (!best || score > best.score) best = { tonic, mode, score };
    }
  }
  return { tonic: best.tonic, mode: best.mode, score: best.score, name: `${pcName(best.tonic, usesFlats(best.tonic, best.mode))} ${best.mode}` };
}
function correlation(a, b) {
  const n = a.length, ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return da && db ? num / Math.sqrt(da * db) : 0;
}
// 지정된 key가 있으면 그것, 없으면 추정값
export function effectiveKey(song) {
  return parseKey(song.key) || estimateKey(song);
}

// ── 코드 감지
const DETECT = [
  { type: '', iv: [0, 4, 7], pen: 0 }, { type: 'm', iv: [0, 3, 7], pen: 0 },
  { type: '7', iv: [0, 4, 7, 10], pen: 0.05 }, { type: 'maj7', iv: [0, 4, 7, 11], pen: 0.05 }, { type: 'm7', iv: [0, 3, 7, 10], pen: 0.04 },
  { type: 'dim', iv: [0, 3, 6], pen: 0.08 }, { type: 'sus4', iv: [0, 5, 7], pen: 0.07 }, { type: 'sus2', iv: [0, 2, 7], pen: 0.07 },
  { type: 'aug', iv: [0, 4, 8], pen: 0.1 }, { type: 'm7b5', iv: [0, 3, 6, 10], pen: 0.08 }, { type: '6', iv: [0, 4, 7, 9], pen: 0.08 },
  { type: 'add9', iv: [0, 2, 4, 7], pen: 0.07 },
];

function detectChord(w, bassPc) {
  const total = w.reduce((a, b) => a + b, 0);
  if (total < 1e-6) return null;
  let best = null;
  for (let root = 0; root < 12; root++) {
    for (const c of DETECT) {
      const tones = new Set(c.iv.map((i) => (root + i) % 12));
      let inW = 0;
      for (let pc = 0; pc < 12; pc++) if (tones.has(pc)) inW += w[pc];
      const outW = total - inW;
      let score = inW / total - 0.75 * (outW / total) - c.pen;
      if (w[root] / total < 0.06) score -= 0.25;
      if (bassPc === root) score += 0.18;
      else if (bassPc !== null && tones.has(bassPc)) score += 0.04;
      if (!best || score > best.score) best = { root, type: c.type, score };
    }
  }
  return best && best.score > 0.25 ? { ...best, bass: bassPc } : null;
}

// 구간별 코드: step 박자마다 계산 후 같은 코드는 병합. [{t, d, root, type, bass, label, roman}]
export function chordTimeline(song, step) {
  const bpb = beatsPerBar(song);
  const st = step || (bpb >= 4 ? 2 : bpb);
  const total = songBars(song) * bpb;
  const key = effectiveKey(song);
  const flat = key ? usesFlats(key.tonic, key.mode) : false;
  const tracks = pitchedTracks(song).filter((t) => t.notes.length);
  const segs = [];
  for (let t0 = 0; t0 < total - 1e-6; t0 += st) {
    const t1 = t0 + st;
    const w = new Array(12).fill(0);
    let lowest = null;
    for (const tr of tracks) {
      for (const n of tr.notes) {
        if (n.t >= t1) break;
        const ov = Math.min(n.t + n.d, t1) - Math.max(n.t, t0);
        if (ov <= 1e-6) continue;
        const weight = ov * (0.3 + n.v / 160) * (n.p < 55 ? 1.4 : 1);
        w[n.p % 12] += weight;
        if (n.p < 62 && (lowest === null || n.p < lowest.p)) lowest = n;
      }
    }
    const ch = detectChord(w, lowest ? lowest.p % 12 : null);
    segs.push({ t: t0, d: st, ch });
  }
  const out = [];
  for (const s of segs) {
    const root = s.ch ? s.ch.root : null;
    const type = s.ch ? s.ch.type : '';
    const prev = out[out.length - 1];
    if (prev && prev.root === root && prev.type === type) { prev.d += s.d; continue; }
    out.push({
      t: s.t, d: s.d, root, type, bass: s.ch ? s.ch.bass : null,
      label: s.ch ? chordLabel(root, type, s.ch.bass !== root ? s.ch.bass : null, flat) : '',
      roman: s.ch ? romanNumeral(root, type, key) : '',
    });
  }
  return out;
}

// ── 역할 추정 (역할이 비어 있는 트랙용)
const NAME_HINTS = [
  [/drum|드럼|perc|kit|타악/i, 'drums'], [/bass|베이스/i, 'bass'], [/pad|패드|atmos|ambient/i, 'pad'], [/arp|아르페/i, 'arp'],
  [/melod|lead|vocal|vox|멜로디|리드|보컬|voice/i, 'melody'], [/counter|harmony|보조|하모니/i, 'counter'],
  [/chord|comp|rhythm|keys|piano|guitar|코드|반주|피아노|기타/i, 'chords'], [/string|strings|현악|violin|cello|flute|horn|brass|sax/i, 'melody'],
];
export function guessRole(track, { isDrum = false } = {}) {
  if (isDrum) return 'drums';
  for (const [re, role] of NAME_HINTS) if (track.name && re.test(track.name)) return role;
  const notes = track.notes || [];
  if (!notes.length) return 'chords';
  let sumP = 0, sumD = 0;
  for (const n of notes) { sumP += n.p * n.d; sumD += n.d; }
  const avg = sumP / (sumD || 1);
  // 평균 동시 발음 수
  let poly = 0;
  const sorted = [...notes].sort((a, b) => a.t - b.t);
  const sample = sorted.filter((_, i) => i % Math.max(1, Math.floor(sorted.length / 80)) === 0);
  for (const s of sample) poly += sorted.filter((n) => n.t <= s.t + 1e-6 && n.t + n.d > s.t + 1e-6).length;
  poly /= sample.length || 1;
  const avgDur = sumD / notes.length;
  if (avg < 50 && poly < 1.6) return 'bass';
  if (poly >= 2.2) return avgDur >= 3 ? 'pad' : 'chords';
  if (poly < 1.6 && avg >= 58) return avgDur <= 0.3 && notes.length > 120 ? 'arp' : 'melody';
  return 'chords';
}

// ── 점검 (Claude가 자기 곡을 스스로 검토할 때 사용)
export function lint(song) {
  const out = [];
  const bpb = beatsPerBar(song);
  const bars = songBars(song);
  const key = effectiveKey(song);
  const pcs = scalePcs(key);
  const pt = pitchedTracks(song).filter((t) => t.notes.length);
  if (!song.tracks.some((t) => t.notes.length)) return [{ level: 'warn', text: '음표가 하나도 없어요.' }];
  if (!song.tracks.some(isDrumTrack)) out.push({ level: 'info', text: '드럼 트랙이 없어요 (의도한 것이라면 괜찮아요).' });
  for (const t of song.tracks) {
    if (!t.notes.length) { out.push({ level: 'info', text: `"${t.name}" 트랙이 비어 있어요.` }); continue; }
    const drum = isDrumTrack(t);
    // 겹침/중복
    let dup = 0;
    const byP = new Map();
    for (const n of t.notes) {
      const arr = byP.get(n.p) || [];
      const last = arr[arr.length - 1];
      if (last && n.t < last.t + last.d - 0.02 && !drum) dup++;
      arr.push(n); byP.set(n.p, arr);
    }
    if (dup) out.push({ level: 'warn', text: `"${t.name}": 같은 높이의 음이 서로 겹치는 곳이 ${dup}곳 있어요.` });
    // 벨로시티 변화
    if (t.notes.length > 16) {
      const vs = t.notes.map((n) => n.v);
      const mean = vs.reduce((a, b) => a + b, 0) / vs.length;
      const sd = Math.sqrt(vs.reduce((a, b) => a + (b - mean) ** 2, 0) / vs.length);
      if (sd < 3) out.push({ level: 'warn', text: `"${t.name}": 세기(velocity)가 거의 일정해서 기계적으로 들려요. 박마다 강약을 주세요.` });
    }
    if (drum) continue;
    // 조성 밖 음
    if (pcs && t.notes.length > 8) {
      const outN = t.notes.filter((n) => !pcs.has(n.p % 12));
      const ratio = outN.length / t.notes.length;
      if (ratio > 0.15) out.push({ level: 'info', text: `"${t.name}": ${key.name} 밖의 음이 ${(ratio * 100).toFixed(0)}% 있어요 (경과음·코드톤이면 괜찮아요).` });
    }
    // 동시 발음 수
    const ev = [];
    for (const n of t.notes) { ev.push([n.t, 1]); ev.push([n.t + n.d, -1]); }
    ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let cur = 0, max = 0;
    for (const [, d] of ev) { cur += d; max = Math.max(max, cur); }
    if (max > 8) out.push({ level: 'warn', text: `"${t.name}": 동시에 ${max}음이 울려요. 탁해질 수 있어요.` });
    // 멜로디 도약
    if (t.role === 'melody') {
      const s = [...t.notes].sort((a, b) => a.t - b.t);
      let leaps = 0;
      for (let i = 1; i < s.length; i++) if (Math.abs(s[i].p - s[i - 1].p) > 12) leaps++;
      if (leaps) out.push({ level: 'info', text: `"${t.name}": 한 옥타브 넘는 도약이 ${leaps}번 있어요.` });
    }
  }
  // 베이스 음역
  for (const t of pt.filter((x) => x.role === 'bass')) {
    const hi = t.notes.filter((n) => n.p > 60).length;
    if (hi / t.notes.length > 0.2) out.push({ level: 'info', text: `"${t.name}": 베이스가 C4보다 높은 음이 많아요 (${hi}개).` });
  }
  // 마디별 밀도 변화
  if (bars >= 8) {
    const counts = new Array(bars).fill(0);
    for (const t of song.tracks) for (const n of t.notes) { const b = Math.floor((n.t + BAR_TOL) / bpb); if (b < bars) counts[b]++; }
    const uniq = new Set(counts).size;
    const mx = Math.max(...counts), mn = Math.min(...counts.filter((c) => c > 0));
    if (uniq <= 2) out.push({ level: 'warn', text: '마디마다 음표 수가 거의 같아요. 인트로·후렴 등 구간별로 악기 수나 밀도를 바꿔 보세요.' });
    else if (mx < mn * 1.5) out.push({ level: 'info', text: '구간별 밀도 차이가 작아요. 후렴은 더 꽉 차게, 도입부는 더 비게 해 보세요.' });
  }
  // 마지막 베이스가 으뜸음으로 끝나는지
  if (key) {
    const last = [...pt.flatMap((t) => t.notes)].sort((a, b) => b.t - a.t)[0];
    const bassT = pt.find((t) => t.role === 'bass');
    const lastBass = bassT ? [...bassT.notes].sort((a, b) => b.t - a.t)[0] : null;
    if (lastBass && lastBass.p % 12 !== key.tonic) out.push({ level: 'info', text: `마지막 베이스 음이 ${pcName(lastBass.p)}이에요 (으뜸음 ${pcName(key.tonic)}로 끝나면 안정적으로 끝나는 느낌).` });
    void last;
  }
  return out;
}

// ── 텍스트 설명 (Claude가 곡을 "읽는" 용도)
const fmtB = (x) => (Math.round(x * 1000) / 1000).toString();
export function describeSong(song, { detail = false, fromBar = 1, toBar = Infinity } = {}) {
  const bpb = beatsPerBar(song);
  const bars = songBars(song);
  const key = effectiveKey(song);
  const secs = (bars * bpb * 60) / song.bpm;
  const L = [];
  L.push(`# ${song.title}`);
  L.push(`${song.bpm} BPM · ${song.timeSig[0]}/${song.timeSig[1]} · key: ${song.key ? song.key + ' (지정)' : key ? key.name + ' (추정)' : '불명'} · ${bars}마디 · 약 ${Math.floor(secs / 60)}분 ${Math.round(secs % 60)}초${song.concept ? ' · concept: ' + song.concept : ''}`);
  if (song.brief) L.push(`\n[사용자 메모] ${song.brief}`);
  L.push('\n## 트랙');
  song.tracks.forEach((t, i) => {
    const info = `${i + 1}. ${t.name} [role=${t.role}, patch=${t.patch}, program=${t.program}] vol=${t.vol} pan=${t.pan}${t.mute ? ' (뮤트)' : ''}`;
    if (!t.notes.length) { L.push(`${info} — 비어 있음`); return; }
    if (isDrumTrack(t)) { L.push(`${info} — 음표 ${t.notes.length}개`); return; }
    const lo = Math.min(...t.notes.map((n) => n.p)), hi = Math.max(...t.notes.map((n) => n.p));
    const mv = Math.round(t.notes.reduce((a, n) => a + n.v, 0) / t.notes.length);
    L.push(`${info} — 음표 ${t.notes.length}개, 음역 ${noteName(lo)}~${noteName(hi)}, 평균 세기 ${mv}`);
  });

  const chords = chordTimeline(song);
  L.push('\n## 코드 진행 (자동 감지, 마디:코드[로마숫자])');
  if (chords.length) {
    const parts = [];
    for (const c of chords) {
      if (!c.label) continue;
      const bar = Math.floor((c.t + BAR_TOL) / bpb) + 1;
      const beat = c.t - (bar - 1) * bpb;
      if (bar < fromBar || bar > toBar) continue;
      parts.push(`${bar}${beat > 0 ? '.' + fmtB(beat + 1) : ''}:${c.label}${c.roman ? '[' + c.roman + ']' : ''}`);
    }
    L.push(parts.join('  '));
  } else L.push('(감지 못함)');

  L.push('\n## 마디별 밀도 (트랙별 음표 수, ▁▂▃▄▅▆▇█)');
  const blocks = '▁▂▃▄▅▆▇█';
  for (const t of song.tracks) {
    if (!t.notes.length) continue;
    const counts = new Array(bars).fill(0);
    for (const n of t.notes) { const b = Math.floor((n.t + BAR_TOL) / bpb); if (b < bars) counts[b]++; }
    const mx = Math.max(...counts) || 1;
    L.push(`${t.name.padEnd(14).slice(0, 14)} ${counts.map((c) => (c ? blocks[Math.min(7, Math.floor((c / mx) * 7.99))] : '·')).join('')}`);
  }

  // 드럼: 한 마디를 16분음표 격자로
  const drums = song.tracks.filter(isDrumTrack);
  if (drums.length) {
    L.push('\n## 드럼 패턴 (16분음표 격자, x=세게 o=보통 .=쉼 / 같은 패턴은 묶음)');
    for (const t of drums) {
      const groups = new Map();
      for (let b = fromBar - 1; b < Math.min(bars, toBar); b++) {
        const g = drumGrid(t, b, bpb);
        const k = JSON.stringify(g);
        if (!groups.has(k)) groups.set(k, { g, bars: [] });
        groups.get(k).bars.push(b + 1);
      }
      for (const { g, bars: bs } of groups.values()) {
        if (!Object.keys(g).length) { L.push(`마디 ${rangeStr(bs)}: (쉼)`); continue; }
        L.push(`마디 ${rangeStr(bs)}:`);
        for (const [name, row] of Object.entries(g)) L.push(`  ${name.padEnd(12)} ${row}`);
      }
    }
  }

  if (detail) {
    L.push('\n## 음표 상세 (박 위치 t:길이 음높이 세기, 마디 단위)');
    for (const t of song.tracks) {
      if (!t.notes.length) continue;
      L.push(`\n### ${t.name}`);
      for (let b = fromBar - 1; b < Math.min(bars, toBar); b++) {
        const ns = t.notes.filter((n) => n.t + BAR_TOL >= b * bpb && n.t + BAR_TOL < (b + 1) * bpb);
        if (!ns.length) continue;
        const nm = isDrumTrack(t) ? (p) => GM_DRUMS[p] || p : (p) => noteName(p);
        L.push(`${b + 1}: ` + ns.map((n) => `${fmtB(n.t - b * bpb)}:${fmtB(n.d)} ${nm(n.p)}@${n.v}`).join(' | '));
      }
    }
  } else {
    L.push('\n## 멜로디 윤곽 (마디별 음 이름)');
    for (const t of song.tracks.filter((x) => x.role === 'melody' || x.role === 'counter')) {
      L.push(`${t.name}:`);
      for (let b = fromBar - 1; b < Math.min(bars, toBar); b++) {
        const ns = t.notes.filter((n) => n.t + BAR_TOL >= b * bpb && n.t + BAR_TOL < (b + 1) * bpb);
        if (ns.length) L.push(`  ${b + 1}: ${ns.map((n) => noteName(n.p)).join(' ')}`);
      }
    }
  }

  const issues = lint(song);
  L.push('\n## 점검 결과');
  if (!issues.length) L.push('특별한 문제를 찾지 못했어요.');
  for (const i of issues) L.push(`${i.level === 'warn' ? '⚠' : '·'} ${i.text}`);
  return L.join('\n');
}

function rangeStr(bs) {
  const parts = [];
  let s = bs[0], p = bs[0];
  for (let i = 1; i <= bs.length; i++) {
    if (bs[i] === p + 1) { p = bs[i]; continue; }
    parts.push(s === p ? `${s}` : `${s}-${p}`);
    s = bs[i]; p = bs[i];
  }
  return parts.join(',');
}

const DRUM_ROWS = [[49, 'Crash'], [57, 'Crash'], [51, 'Ride'], [46, 'HiHat Open'], [42, 'HiHat'], [44, 'HiHat'], [50, 'Tom Hi'], [48, 'Tom Hi'], [47, 'Tom Mid'], [45, 'Tom Mid'], [43, 'Tom Lo'], [41, 'Tom Lo'], [39, 'Clap'], [37, 'Rim'], [38, 'Snare'], [40, 'Snare'], [36, 'Kick'], [35, 'Kick']];
function drumGrid(track, bar, bpb) {
  const steps = Math.round(bpb * 4);
  const rows = {};
  for (const n of track.notes) {
    if (n.t + BAR_TOL < bar * bpb || n.t + BAR_TOL >= (bar + 1) * bpb) continue;
    const name = (DRUM_ROWS.find(([p]) => p === n.p) || [0, GM_DRUMS[n.p] || `note${n.p}`])[1];
    const step = Math.max(0, Math.round((n.t - bar * bpb) * 4));
    if (step >= steps) continue;
    rows[name] = rows[name] || new Array(steps).fill('.');
    rows[name][step] = n.v >= 100 ? 'x' : 'o';
  }
  const ordered = {};
  for (const name of ['Crash', 'Ride', 'HiHat Open', 'HiHat', 'Tom Hi', 'Tom Mid', 'Tom Lo', 'Clap', 'Rim', 'Snare', 'Kick']) if (rows[name]) ordered[name] = rows[name].join('');
  for (const [name, r] of Object.entries(rows)) if (!(name in ordered)) ordered[name] = r.join('');
  return ordered;
}

export { NOTE_NAMES };
