// AI 곡 영상의 순수 계산 부분 (브라우저·Node 공용): 악보 → 곡 구조, 어긋남 보정표.
const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** 코드 기호("F#m", "Bm7", "Asus4"…) → 화음 음높이(루트 C3~B3 위에 3·5·7도). 알 수 없으면 빈 배열 */
export function chordPitches(sym) {
  const m = /^([A-G])([#b]?)(.*)$/.exec((sym || '').trim()); if (!m) return [];
  const root = 48 + ((PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12), q = m[3].replace(/\/.*$/, '');
  const minor = /^m(?!aj)/.test(q) || /^min/.test(q), dim = /^dim|^m7b5/.test(q), sus2 = /^sus2/.test(q), sus4 = /^sus4?/.test(q) && !sus2;
  const third = sus2 ? 2 : sus4 ? 5 : minor || dim ? 3 : 4, fifth = dim ? 6 : /\+|aug/.test(q) ? 8 : 7;
  const out = [root, root + third, root + fifth];
  if (/maj7|M7/.test(q)) out.push(root + 11); else if (/7/.test(q) && !/sus/.test(q)) out.push(root + 10);
  return out;
}

/**
 * 악보 → 앱의 곡 구조 (영상용): 가수 멜로디 + 반주 멜로디, 그리고 chords=true 면 악보의 코드 기호를 화음으로 보여 주는 "코드" 트랙.
 * 코드 트랙은 악보에 적힌 화음이지 음원의 실제 연주가 아니다.
 */
export function abcToSong(abc, { title, subtitle = '', chords = false }) {
  const upb = abc.unitsPerBeat;
  const mk = (name, role, notes, vel) => ({ name, role, patch: 'piano', vol: 0.8, pan: 0, rev: 0.2, mute: false, solo: false, notes: notes.map((n) => ({ t: n.s / upb, d: n.du / upb, p: n.p, v: vel })) });
  const tracks = [];
  if ((abc.voices.Vocal || []).length) tracks.push(mk('보컬 멜로디', 'melody', abc.voices.Vocal, 96));
  if ((abc.voices.Ins || []).length) tracks.push(mk('반주 멜로디', 'counter', abc.voices.Ins, 80));
  const syms = [];
  for (const c of abc.chords) { const t = c.u / upb; if (c.sym && (!syms.length || syms[syms.length - 1].label !== c.sym)) syms.push({ t, d: 0, label: c.sym }); }
  const end = abc.bars * (abc.barUnits / upb);
  syms.forEach((c, i) => { c.d = (i + 1 < syms.length ? syms[i + 1].t : end) - c.t; });
  if (chords) {
    const notes = [];
    for (const c of syms) for (const p of chordPitches(c.label)) notes.push({ t: c.t, d: c.d, p, v: 70 });
    if (notes.length) tracks.push({ name: '코드 (악보 기호)', role: 'chords', patch: 'piano', vol: 0.7, pan: 0, rev: 0.2, mute: false, solo: false, notes });
  }
  const key = (abc.key || '').trim();
  return {
    title, subtitle, bpm: abc.bpm, timeSig: abc.timeSig, key: key ? `${key}${/m$/.test(key) ? '' : ' major'}`.replace(/^([A-G][#b]?)m major$/, '$1 minor') : '',
    bars: abc.bars, tracks, abcChords: syms, fx: {},
    // 유튜브 설명에 넣을 출처 문구: YuE2 는 출처 표기를 "강력히 권장"(의무 아님)하며 #YuE2 를 제안한다
    credit: 'Music: AI-generated with YuE2 (m-a-p/YuE2-3B) #YuE2', aiTags: '#YuE2 #AI음악 #AIMusic #폭포수',
  };
}

/** sync 점들 [{t,off}] → 시간 대응표. fwd: 악보 초 → 음원 시각, inv: 음원 시각 → 악보 초 */
export function makeWarp(points) {
  const P = (points && points.length ? points : [{ t: 0, off: 0 }]).slice().sort((a, b) => a.t - b.t);
  const off = (x) => {
    if (x <= P[0].t) return P[0].off;
    if (x >= P[P.length - 1].t) return P[P.length - 1].off;
    let k = 1; while (P[k].t < x) k++;
    const a = P[k - 1], b = P[k], w = b.t === a.t ? 0 : (x - a.t) / (b.t - a.t);
    return a.off + (b.off - a.off) * w;
  };
  const fwd = (x) => x + off(x);
  const inv = (y) => {                                  // fwd 는 증가 함수라 이분법으로 되돌린다
    let lo = -30, hi = 1e5;
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (fwd(m) < y) lo = m; else hi = m; }
    return (lo + hi) / 2;
  };
  return { fwd, inv, off };
}
