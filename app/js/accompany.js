// 자동 반주 생성기 — 멜로디(음표)와 조성을 받아 코드 진행을 고르고, 컨셉 스타일대로 반주 트랙을 만든다.
// 결과는 normalizeSong()에 그대로 넣을 수 있는 곡 객체(JSON). 악기는 컨셉이 role에 맞게 채운다.
import { SCALES, pcName, usesFlats, chordLabel } from './theory.js';

// ───────── 1. 코드 진행 고르기 (마디당 1코드, 비터비)
// 라벨: T 으뜸 / S 하속 / D 속 / M 중음 / L 6도 / X 기타
function candidates(key) {
  const t = key.tonic;
  const c = (deg, type, fn) => ({ root: (t + deg) % 12, type, fn });
  return key.mode === 'major'
    ? [c(0, '', 'T'), c(2, 'm', 'S'), c(4, 'm', 'M'), c(5, '', 'S'), c(7, '', 'D'), c(9, 'm', 'L')]
    : [c(0, 'm', 'T'), c(3, '', 'M'), c(5, 'm', 'S'), c(7, '', 'D'), c(8, '', 'L'), c(10, '', 'X')];
}
const TRANS = {
  T: { T: -0.4, S: 0.6, D: 0.5, M: 0.1, L: 0.6, X: 0.2 },
  S: { T: 0.5, S: -0.2, D: 0.8, M: 0, L: 0.2, X: 0.1 },
  D: { T: 1.0, S: 0.1, D: -0.5, M: 0, L: 0.6, X: 0 },
  M: { T: 0.1, S: 0.5, D: 0.2, M: -0.4, L: 0.6, X: 0 },
  L: { T: 0.1, S: 0.7, D: 0.4, M: 0.2, L: -0.4, X: 0.2 },
  X: { T: 0.7, S: 0.2, D: 0.4, M: 0, L: 0.2, X: -0.4 },
};

function barScore(notes, bar, bpb, chord, scale) {
  const tones = new Set((chord.type === 'm' ? [0, 3, 7] : [0, 4, 7]).map((i) => (chord.root + i) % 12));
  let s = 0;
  const lo = bar * bpb, hi = lo + bpb;
  for (const n of notes) {
    const a = Math.max(n.t, lo), b = Math.min(n.t + n.d, hi);
    if (b <= a) continue;
    const pc = n.p % 12;
    const strong = Math.abs(((n.t - lo) % (bpb / 2))) < 1e-6 ? 1.5 : 1; // 마디·반마디 첫 박
    const w = (b - a) * strong;
    if (tones.has(pc)) s += w * (n.t >= lo ? 1.2 : 1);
    else if (scale.has(pc)) s -= w * 0.25;
    else s -= w * 0.7;
  }
  return s;
}

export function chooseProgression(notes, bars, bpb, key, { seed = 1 } = {}) {
  const cands = candidates(key);
  const scale = new Set((key.mode === 'major' ? SCALES.major : SCALES.minor).map((i) => (i + key.tonic) % 12));
  const sc = [];
  for (let b = 0; b < bars; b++) sc.push(cands.map((c) => barScore(notes, b, bpb, c, scale) * 0.45));
  const N = cands.length;
  // best[b][j] = 막대 b에서 코드 j로 끝나는 최고 점수
  const best = [], from = [];
  for (let b = 0; b < bars; b++) {
    best.push(new Array(N).fill(-1e9)); from.push(new Array(N).fill(0));
    for (let j = 0; j < N; j++) {
      let bonus = 0;
      if (b === 0) bonus += cands[j].fn === 'T' ? 0.9 : cands[j].fn === 'S' ? 0.1 : -0.2;
      if (b === bars - 1) bonus += cands[j].fn === 'T' ? 2.5 : -1;               // 마지막은 으뜸화음으로 맺기
      if (b === bars - 2 && bars > 3) bonus += cands[j].fn === 'D' ? 0.7 : cands[j].fn === 'S' ? 0.3 : 0;
      if (b === 0) { best[b][j] = sc[b][j] + bonus; continue; }
      for (let i = 0; i < N; i++) {
        let tr = TRANS[cands[i].fn][cands[j].fn] * 1.6;
        if (i === j) tr -= 0.3;
        if (b >= 2 && from[b - 1][i] === j && i !== j) tr -= 0.7;                 // A-B-A-B 왕복 방지
        if (b >= 2 && from[b - 1][i] === i && i === j) tr -= 0.8;               // 같은 코드 3연속 방지
        const v = best[b - 1][i] + sc[b][j] + tr + bonus;
        if (v > best[b][j]) { best[b][j] = v; from[b][j] = i; }
      }
    }
  }
  let j = 0;
  for (let k = 1; k < N; k++) if (best[bars - 1][k] > best[bars - 1][j]) j = k;
  const out = new Array(bars);
  for (let b = bars - 1; b >= 0; b--) { out[b] = cands[j]; j = from[b][j]; }
  void seed;
  return out;
}

// ───────── 2. 스타일 정의 (컨셉별 반주 패턴)
// bass: root5 | walk | pulse8 | oct8 | sustain | sync / comp: strum | block | stab | charleston | power8 | eighths | sync
const STYLES = {
  pop:       { bass: 'root5', comp: 'strum', pad: true, arp: 'a8', drums: { KICK: 'x.......x.x.....', SNARE: '....x.......x...', HAT: 'x.o.x.o.x.o.x.o.' }, fill: true, crash: true },
  lofi:      { bass: 'sync', comp: 'sync', pad: true, arp: null, drums: { KICK: 'x......o..x.....', SNARE: '....x.......x...', HAT: 'x.g.x.g.x.g.x.g.' }, swing: 0.08, fill: false, crash: false },
  cinema:    { bass: 'sustain', comp: 'block', pad: true, arp: 'a8', drums: { KICK: 'x.......x.......', TOM_LO: '............o...' }, fill: true, crash: true, drumsFromBar: 2 },
  chip:      { bass: 'oct8', comp: 'eighths', pad: false, arp: 'a16', drums: { KICK: 'x.....x.x.....x.', SNARE: '....x.......x...', HAT: 'xoxoxoxoxoxoxoxo' }, fill: true, crash: false },
  jazz:      { bass: 'walk', comp: 'charleston', pad: false, arp: null, drums: { RIDE: 'x...x.o.x...x.o.', HAT_PEDAL: '....x.......x...', KICK: 'x.........g.....', SNARE: 'g.....g...g.....' }, swing: 0.1, fill: false, crash: false },
  rock:      { bass: 'pulse8', comp: 'power8', pad: false, arp: null, drums: { KICK: 'x.......x.x.....', SNARE: '....x.......x...', HAT: 'x.x.x.x.x.x.x.x.' }, fill: true, crash: true },
  synthwave: { bass: 'pulse8', comp: 'block', pad: true, arp: 'a16', drums: { KICK: 'x...x...x...x...', CLAP: '....x.......x...', HAT: 'x.x.x.x.x.x.x.x.', HAT_OPEN: '..o...o...o...o.' }, fill: true, crash: true },
  edm:       { bass: 'oct8', comp: 'stab', pad: true, arp: 'a16', drums: { KICK: 'x...x...x...x...', CLAP: '....x.......x...', HAT_OPEN: '..x...x...x...x.', HAT: 'o.o.o.o.o.o.o.o.' }, fill: true, crash: true },
  ambient:   { bass: 'sustain', comp: 'block', pad: true, arp: 'a8', drums: null },
  classical: { bass: 'sustain', comp: 'a8', pad: false, arp: null, drums: null },
  worship:   { bass: 'sustain', comp: 'block', pad: true, arp: 'a8', drums: { KICK: 'x.......x.......', HAT: 'x...x...x...x...' }, crash: true, drumsFromBar: 4 },
};
const ARP = { a8: { step: 0.5, pat: [0, 1, 2, 3, 2, 1, 2, 1] }, a16: { step: 0.25, pat: [0, 2, 1, 3, 2, 3, 1, 2, 0, 1, 2, 1, 3, 2, 1, 2] } };

// ───────── 3. 보이싱 / 패턴 도우미
const chordPcs = (c) => (c.type === 'm' ? [0, 3, 7] : [0, 4, 7]).map((i) => (c.root + i) % 12);

/** 이전 보이싱과 가장 가까운 3화음 배치 (low~high 안) */
function voice(prev, c, low = 55, high = 74) {
  const pcs = chordPcs(c);
  const cands = [];
  for (let r = low - 12; r <= high; r++) {
    if (((r % 12) + 12) % 12 !== c.root) continue;
    for (const inv of [[0, 1, 2], [1, 2, 0], [2, 0, 1]]) {
      const v = [];
      let cur = -1;
      for (const k of inv) {
        let p = r + ((pcs[k] - c.root + 12) % 12);
        while (p <= cur) p += 12;
        v.push(p); cur = p;
      }
      if (v[0] >= low && v[v.length - 1] <= high) cands.push(v);
    }
  }
  if (!cands.length) return pcs.map((pc, i) => 60 + ((pc - 60 + 1200) % 12) + 0 * i);
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const target = prev ? avg(prev) : (low + high) / 2;
  const cost = (v) => (prev ? v.reduce((s, p) => s + Math.min(...prev.map((q) => Math.abs(p - q))), 0) : 0) + Math.abs(avg(v) - target) * 0.5;
  return cands.sort((a, b) => cost(a) - cost(b))[0];
}

function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) - 0.5; }

/** 메인: 멜로디 + 조성 + 컨셉 → 곡 객체 */
export function accompany({ melody, bpm = 100, timeSig = [4, 4], key, concept = 'pop', title = '허밍 곡', introBars = 0 }) {
  const style = STYLES[concept] || STYLES.pop;
  const bpb = (timeSig[0] * 4) / timeSig[1];
  const end = melody.reduce((m, n) => Math.max(m, n.t + n.d), 0);
  const bars = Math.max(2, Math.ceil((end - 0.05) / bpb));
  const prog = chooseProgression(melody, bars, bpb, key);
  const R = rng(11);
  const total = introBars + bars;
  const fullProg = [...new Array(introBars).fill(null).map((_, i) => prog[i % 2 === 0 ? 0 : Math.min(1, prog.length - 1)]), ...prog];
  // 인트로는 첫 코드 → 다섯째 코드 느낌으로 짧게 반복
  for (let i = 0; i < introBars; i++) fullProg[i] = i % 2 === 0 ? prog[0] : prog[Math.min(bars - 1, 1)] || prog[0];

  const tr = { chords: [], bass: [], drums: [], pad: [], arp: [] };
  const flat = usesFlats(key.tonic, key.mode);
  let prevV = null;
  const labels = [];
  const four = Math.abs(bpb - 4) < 1e-6;
  const bassRoot = (c) => 36 + c.root; // C2~B2

  for (let b = 0; b < total; b++) {
    const c = fullProg[b];
    const t = b * bpb;
    const isIntro = b < introBars;
    const sb = b - introBars;                  // 멜로디 기준 마디 번호
    const lastBar = b === total - 1;
    const v = voice(prevV, c); prevV = v;
    labels.push(chordLabel(c.root, c.type, null, flat));
    const nextC = fullProg[Math.min(total - 1, b + 1)];
    const vel = (base) => Math.max(30, Math.min(120, Math.round(base + R() * 14)));
    // 곡 후반부 약간 커지는 다이내믹
    const lift = total > 8 && sb >= total - introBars - Math.ceil(bars / 3) ? 6 : 0;

    // 패드
    if (style.pad) tr.pad.push(...v.map((p) => [t, lastBar ? bpb : bpb, p - 12, vel(52 + lift)]));
    // 코드 반주
    const comp = lastBar ? 'block' : style.comp;
    if (!isIntro || comp !== 'stab') {
      const hit = (o, d, vv, notes = v) => { for (const p of notes) tr.chords.push([t + o, d, p, vel(vv)]); };
      if (!four && comp !== 'block') hit(0, bpb * 0.95, 68 + lift);
      else if (comp === 'block') hit(0, bpb * (lastBar ? 1 : 0.97), 66 + lift);
      else if (comp === 'strum') [[0, 1.5], [1.5, 0.5], [2, 1.5], [3.5, 0.5]].forEach(([o, d], k) => hit(o, d * 0.95, 76 + lift - (k % 2) * 8));
      else if (comp === 'sync') [[0, 1.25], [1.75, 0.75], [2.5, 1.5]].forEach(([o, d], k) => hit(o + (k ? 0.04 : 0), d * 0.95, [76, 62, 68][k] + lift));
      else if (comp === 'charleston') [[0, 1.5], [2.5, 1]].forEach(([o, d], k) => hit(o, d * 0.9, [74, 60][k] + lift));
      else if (comp === 'stab') [0.5, 1.5, 2.5, 3.5].forEach((o, k) => hit(o, 0.3, (k % 2 ? 64 : 80) + lift));
      else if (comp === 'eighths') for (let k = 0; k < 8; k++) hit(k * 0.5, 0.4, 64 + lift + (k % 2 ? -8 : 0));
      else if (comp === 'power8') for (let k = 0; k < 8; k++) hit(k * 0.5, 0.45, 86 + lift - (k % 2 ? 14 : 0), [v[0] - 12 + 0, v[0] - 12 + 7, v[0]]);
      else if (comp === 'a8') { const A = ARP.a8; const ps = [...v, v[0] + 12]; for (let k = 0; k < Math.round(bpb / A.step); k++) tr.chords.push([t + k * A.step, A.step * 0.95, ps[A.pat[k % A.pat.length] % ps.length], vel(70 + lift - (k % 2 ? 6 : 0))]); }
    }
    // 아르페지오
    if (style.arp && !lastBar) {
      const A = ARP[style.arp]; const ps = [...v.map((p) => p + 12), v[0] + 24];
      for (let k = 0; k < Math.round(bpb / A.step); k++) tr.arp.push([t + k * A.step, A.step * 0.9, ps[A.pat[k % A.pat.length] % ps.length], vel(60 + lift + (k % 2 ? -6 : 4))]);
    }
    // 베이스 (인트로에서는 쉬고 첫 코드부터 등장)
    if (!isIntro || introBars === 0) {
      const r0 = bassRoot(c);
      const fifth = r0 + 7 > 52 ? r0 - 5 : r0 + 7;
      const nr = bassRoot(nextC);
      const bv = (x) => vel(x + lift);
      const B = lastBar ? 'sustain' : style.bass;
      if (B === 'sustain') tr.bass.push([t, bpb * 0.97, r0, bv(84)]);
      else if (!four) { tr.bass.push([t, bpb * 0.5, r0, bv(90)]); }
      else if (B === 'root5') { tr.bass.push([t, 1.5, r0, bv(92)], [t + 2, 1, r0, bv(80)], [t + 3, 0.5, fifth, bv(70)], [t + 3.5, 0.5, r0, bv(76)]); }
      else if (B === 'sync') { tr.bass.push([t, 1.5, r0, bv(90)], [t + 2.25, 0.75, r0, bv(76)], [t + 3, 0.5, fifth, bv(68)]); }
      else if (B === 'pulse8') for (let k = 0; k < 8; k++) tr.bass.push([t + k * 0.5, 0.45, r0, bv(k === 0 ? 100 : k % 2 ? 66 : 82)]);
      else if (B === 'oct8') for (let k = 0; k < 8; k++) tr.bass.push([t + k * 0.5, 0.45, k % 2 ? r0 + 12 : r0, bv(k % 2 ? 70 : 92)]);
      else if (B === 'walk') {
        const third = r0 + (c.type === 'm' ? 3 : 4);
        const approach = nr > r0 ? nr - 1 : nr + 1;
        tr.bass.push([t, 1, r0, bv(88)], [t + 1, 1, third, bv(74)], [t + 2, 1, fifth, bv(78)], [t + 3, 1, approach, bv(72)]);
      }
    }
    // 드럼
    if (style.drums && b >= (style.drumsFromBar || 0) && !isIntro) {
      const rows = style.drums;
      const gridStep = 0.25;
      for (const [name, pat] of Object.entries(rows)) {
        const pitch = { KICK: 36, SNARE: 38, CLAP: 39, HAT: 42, HAT_OPEN: 46, HAT_PEDAL: 44, RIDE: 51, TOM_LO: 41 }[name];
        for (let k = 0; k < pat.length && k * gridStep < bpb; k++) {
          const ch = pat[k]; if (ch === '.') continue;
          const sw = k % 2 === 1 && style.swing ? style.swing : 0;
          tr.drums.push([t + k * gridStep + sw, 0.25, pitch, vel((ch === 'x' ? 104 : ch === 'g' ? 46 : 74) + lift)]);
        }
      }
      if (lastBar) { tr.drums = tr.drums.filter((n) => n[0] < t); tr.drums.push([t, 1, 36, 105], [t, 2, 49, 100]); }
      else if (style.fill && sb % 4 === 3 && sb < bars - 1) { tr.drums = tr.drums.filter((n) => !(n[0] >= t + 3 && n[2] !== 36)); for (let k = 0; k < 4; k++) tr.drums.push([t + 3 + k * 0.25, 0.25, k < 2 ? 38 : 45 - k, vel(88 + k * 6)]); }
      if (style.crash && !lastBar && (sb === 0 || (sb > 0 && sb % 8 === 0))) tr.drums.push([t, 2, 49, 100]);
    }
  }

  const trk = (name, role, notes) => (notes.length ? { name, role, notes } : null);
  const melodyShifted = melody.map((n) => [n.t + introBars * bpb, n.d, n.p, n.v ?? 92]);
  const tracks = [
    trk('멜로디 (허밍)', 'melody', melodyShifted),
    trk('코드 반주', 'chords', tr.chords),
    trk('패드', 'pad', tr.pad),
    trk('아르페지오', 'arp', tr.arp),
    trk('베이스', 'bass', tr.bass),
    style.drums ? trk('드럼', 'drums', tr.drums) : null,
  ].filter(Boolean);
  return {
    title, bpm, timeSig, key: `${pcName(key.tonic, flat)} ${key.mode}`, concept, tracks,
    brief: `허밍으로 만든 멜로디 + 자동 반주(코드: ${labels.join(' ')}). 멜로디는 그대로 두고 반주를 더 풍성하게 편곡해 주세요.`,
    meta: { chords: labels, bars: total, introBars },
  };
}

STYLES.kpop = STYLES.edm;   // K-팝 댄스 컨셉의 허밍 반주는 EDM 스타일(킥 4분·클랩·스탭)을 쓴다
export { STYLES };
