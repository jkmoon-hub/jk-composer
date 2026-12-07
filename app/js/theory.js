// 음악 이론 도우미 — 브라우저와 Node 양쪽에서 쓰는 순수 모듈 (DOM 의존 없음)

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const LETTER = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export const pcName = (pc, flat = false) => (flat ? FLAT_NAMES : NOTE_NAMES)[((pc % 12) + 12) % 12];
export const noteName = (p, flat = false) => pcName(p, flat) + (Math.floor(p / 12) - 1);

// 60 = C4. 숫자 또는 "C#4", "Bb3" 같은 문자열을 받는다. 실패하면 NaN.
export function parsePitch(x) {
  if (typeof x === 'number') return Math.round(x);
  const m = /^([A-Ga-g])([#b♯♭]?)(-?\d+)$/.exec(String(x).trim());
  if (!m) return NaN;
  let pc = LETTER[m[1].toUpperCase()];
  if (m[2] === '#' || m[2] === '♯') pc++;
  else if (m[2] === 'b' || m[2] === '♭') pc--;
  return (parseInt(m[3], 10) + 1) * 12 + pc;
}

export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
  pentMajor: [0, 2, 4, 7, 9],
  pentMinor: [0, 3, 5, 7, 10],
  blues: [0, 3, 5, 6, 7, 10],
};

// "C", "C major", "Am", "A minor", "F#m", "Bb" → {tonic, mode, name}
export function parseKey(str) {
  if (!str) return null;
  const m = /^\s*([A-Ga-g])([#b♯♭]?)\s*(major|maj|minor|min|m|M|장조|단조)?\s*$/.exec(String(str));
  if (!m) return null;
  let tonic = LETTER[m[1].toUpperCase()];
  if (m[2] === '#' || m[2] === '♯') tonic++;
  else if (m[2] === 'b' || m[2] === '♭') tonic--;
  tonic = (tonic + 12) % 12;
  const q = m[3] || '';
  const minor = /^(m|min|minor|단조)$/.test(q);
  const mode = minor ? 'minor' : 'major';
  return { tonic, mode, name: `${pcName(tonic, usesFlats(tonic, mode))} ${mode}` };
}

// 조성에 따라 샤프/플랫 표기 선택
export function usesFlats(tonic, mode) {
  const flatMajor = [5, 10, 3, 8, 1, 6]; // F Bb Eb Ab Db Gb
  const flatMinor = [2, 7, 0, 5, 10, 3]; // Dm Gm Cm Fm Bbm Ebm
  return (mode === 'minor' ? flatMinor : flatMajor).includes(tonic);
}

export function scalePcs(key) {
  if (!key) return null;
  const iv = key.mode === 'minor' ? SCALES.minor : SCALES.major;
  return new Set(iv.map((i) => (i + key.tonic) % 12));
}

// 코드 종류: 기호 → 구성음(루트 기준 반음)
export const CHORD_TYPES = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
  sus4: [0, 5, 7],
  sus2: [0, 2, 7],
  '5': [0, 7],
  '6': [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  '7': [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  m7b5: [0, 3, 6, 10],
  dim7: [0, 3, 6, 9],
  '7sus4': [0, 5, 7, 10],
  add9: [0, 4, 7, 14],
  madd9: [0, 3, 7, 14],
  '9': [0, 4, 7, 10, 14],
  m9: [0, 3, 7, 10, 14],
  maj9: [0, 4, 7, 11, 14],
};
const ALIASES = {
  M: '', maj: '', major: '', min: 'm', '-': 'm', minor: 'm', '°': 'dim', o: 'dim', '+': 'aug', sus: 'sus4',
  M7: 'maj7', '△7': 'maj7', '△': 'maj7', Δ7: 'maj7', Δ: 'maj7', min7: 'm7', '-7': 'm7', 'ø': 'm7b5', ø7: 'm7b5',
  '°7': 'dim7', M9: 'maj9', min9: 'm9', 'm(add9)': 'madd9', '2': 'add9', 'add2': 'add9',
};

// "Am7", "F/A", "Bbmaj7", "C#m" → {root, bass, type, iv, symbol}
export function parseChord(sym) {
  const m = /^([A-Ga-g])([#b♯♭]?)([^/]*)(?:\/([A-Ga-g][#b♯♭]?))?$/.exec(String(sym).trim());
  if (!m) return null;
  let root = LETTER[m[1].toUpperCase()];
  if (m[2] === '#' || m[2] === '♯') root++;
  else if (m[2] === 'b' || m[2] === '♭') root--;
  root = (root + 12) % 12;
  let type = m[3] ?? '';
  if (!(type in CHORD_TYPES)) type = type in ALIASES ? ALIASES[type] : null;
  if (type === null || !(type in CHORD_TYPES)) return null;
  let bass = null;
  if (m[4]) {
    const bp = parsePitch(m[4] + '4');
    if (!Number.isNaN(bp)) bass = ((bp % 12) + 12) % 12;
  }
  return { root, bass, type, iv: CHORD_TYPES[type], symbol: String(sym).trim() };
}

// 코드 이름 만들기 (분석 결과 표기용)
export function chordLabel(root, type, bass = null, flat = false) {
  let s = pcName(root, flat) + type;
  if (bass !== null && bass !== root) s += '/' + pcName(bass, flat);
  return s;
}

// 코드 → MIDI 음 목록. root 위치는 octave 기준(기본 3 → C3=48), 슬래시 베이스는 포함하지 않음
export function chordPitches(sym, octave = 3) {
  const c = typeof sym === 'string' ? parseChord(sym) : sym;
  if (!c) throw new Error(`코드를 읽을 수 없어요: ${sym}`);
  const base = (octave + 1) * 12 + c.root;
  return c.iv.map((i) => base + i);
}

// 로마숫자 표기 (조성 기준)
const ROMAN = ['I', '♭II', 'II', '♭III', 'III', 'IV', '♯IV', 'V', '♭VI', 'VI', '♭VII', 'VII'];
export function romanNumeral(root, type, key) {
  if (!key) return '';
  let r = ROMAN[(root - key.tonic + 12) % 12];
  const minorish = /^(m|dim|m7|m6|m9|m7b5|dim7|madd9)$/.test(type);
  if (minorish) r = r.toLowerCase();
  if (type === 'dim' || type === 'dim7') r += '°';
  else if (type === 'aug') r += '+';
  else if (type === '7' || type === '9') r += '7';
  else if (type === 'maj7' || type === 'maj9') r += 'Δ7';
  else if (type === 'm7' || type === 'm7b5') r += '7';
  return r;
}

export const GM_DRUMS = {
  35: 'Kick 2', 36: 'Kick', 37: 'Rim', 38: 'Snare', 39: 'Clap', 40: 'Snare 2', 41: 'Tom Lo', 42: 'HiHat', 43: 'Tom Lo 2',
  44: 'HiHat Pedal', 45: 'Tom Mid', 46: 'HiHat Open', 47: 'Tom Mid 2', 48: 'Tom Hi', 49: 'Crash', 50: 'Tom Hi 2',
  51: 'Ride', 53: 'Ride Bell', 54: 'Tambourine', 56: 'Cowbell', 57: 'Crash 2', 59: 'Ride 2', 70: 'Shaker',
};
export const DRUM_NAMES = Object.fromEntries(Object.entries(GM_DRUMS).map(([k, v]) => [v, +k]));
