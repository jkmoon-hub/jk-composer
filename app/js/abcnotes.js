// ABC 악보 → 음표·구간·코드 (브라우저·Node 공용). YuE2 가 쓴 악보나 이 앱이 내보낸 악보(V: Vocal / V: Ins, "% 구간" 줄, "코드" 기호)를 읽는다.
//   parseAbc(text) → { bpm, timeSig:[n,d], unitsPerBeat, barUnits, bars, key, sections:[{name,start(1부터),bars,slots:[마디별 음 수]}],
//                      slots:[전체 마디별 음 수(가수 파트)], voices:{ Vocal:[{s,du,p}], Ins:[…] }, chords:[{u,sym}] }
// s·du 는 악보의 L: 단위(예: 1/16). 붙임줄(-)로 이어진 음은 한 음으로 합쳐 길이를 더한다(그래서 가수 음 수 = 음절 수).
// 규칙: Z 는 한 마디 쉼, Zn 은 n마디 쉼. 마디 안 임시표는 그 마디가 끝날 때까지 같은 높이(글자+옥타브)에 적용된다.
const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHARPS = ['F', 'C', 'G', 'D', 'A', 'E', 'B'], FLATS = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];
const FIFTHS = { C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, 'F#': 6, 'C#': 7, F: -1, Bb: -2, Eb: -3, Ab: -4, Db: -5, Gb: -6, Cb: -7 };

function keyAcc(k) {
  const m = /^([A-G][#b]?)(m|min|minor)?/.exec((k || 'C').trim());
  let n = FIFTHS[m ? m[1] : 'C'] ?? 0;
  if (m && m[2]) n -= 3;
  const acc = {};
  if (n > 0) SHARPS.slice(0, n).forEach((l) => (acc[l] = 1)); else FLATS.slice(0, -n).forEach((l) => (acc[l] = -1));
  return acc;
}

export function parseAbc(text) {
  const lines = String(text).replace(/\r\n/g, '\n').split('\n');
  const hdr = (k) => { const l = lines.find((x) => x.startsWith(k + ':')); return l ? l.slice(k.length + 1).trim() : ''; };
  const [mn, md] = (hdr('M') || '4/4').split('/').map(Number);
  const [ln, ld] = (hdr('L') || '1/8').split('/').map(Number);
  const barUnits = Math.round((mn / md) / (ln / ld));
  const unitsPerBeat = ld / (4 * ln);
  const acc = keyAcc(hdr('K'));
  const q = /(?:(\d+)\/(\d+)\s*=\s*)?(\d+)\s*$/.exec(hdr('Q'));
  const bpm = q ? (q[1] ? +q[3] * (+q[1] / +q[2]) * 4 : +q[3]) : 100;

  const voices = {}, state = {};            // 보이스별 음표 / 위치 상태
  const sections = [], chords = [];
  let sec = null, cur = null;
  const st = (v) => (state[v] ||= { bar: 0, prevTie: false, count: [] });
  for (const raw of lines) {
    const l = raw.trim();
    if (l.startsWith('% ')) { sec = { name: l.slice(2).trim(), start: st('Vocal').bar + 1, bars: 0, slots: [] }; sections.push(sec); cur = null; continue; }
    const v = /^V:\s*(\S+)/.exec(l);
    if (v) { cur = v[1]; voices[cur] ||= []; st(cur); continue; }
    if (!cur || !l || /^[A-Za-z]:/.test(l) || l.startsWith('%')) continue;
    const S = st(cur), notes = voices[cur];
    for (const seg of l.replace(/\|\]?\s*$/, '').split('|')) {
      const nb = /^\s*Z(\d*)\s*$/.exec(seg);                              // Z / Zn : 통째로 쉬는 마디들
      if (nb) {
        const n = +(nb[1] || 1);
        for (let i = 0; i < n; i++) { S.count.push(0); if (cur === 'Vocal' && sec) { sec.slots.push(0); sec.bars++; } S.bar++; }
        S.prevTie = false; continue;
      }
      const accNow = {}; let pos = 0, c = 0;
      const re = /"([^"]*)"|([\^_=]?)([A-Ga-g])([',]*)(\d*)(?:\/(\d+))?(-?)|([zZ])(\d*)/g;
      let m;
      while ((m = re.exec(seg))) {
        if (m[1] !== undefined) { if (cur === 'Vocal') chords.push({ u: S.bar * barUnits + pos, sym: m[1] }); continue; }
        if (m[8]) { pos += m[8] === 'Z' ? barUnits : +(m[9] || 1); S.prevTie = false; continue; }
        const L = m[3], up = L.toUpperCase();
        const oct = (L === L.toLowerCase() ? 5 : 4) + (m[4].split("'").length - 1) - (m[4].split(',').length - 1);
        if (m[2]) accNow[up + oct] = m[2] === '^' ? 1 : m[2] === '_' ? -1 : 0;
        const p = 12 * (oct + 1) + STEP[up] + (accNow[up + oct] !== undefined ? accNow[up + oct] : acc[up] || 0);
        const du = Math.max(1, Math.round(+(m[5] || 1) / (m[6] ? +m[6] : 1)));
        const last = notes[notes.length - 1];
        if (S.prevTie && last && last.p === p) last.du += du;          // 붙임줄: 앞 음에 합침(새 음절 아님)
        else { notes.push({ s: S.bar * barUnits + pos, du, p }); c++; }
        S.prevTie = !!m[7]; pos += du;
      }
      S.count.push(c); if (cur === 'Vocal' && sec) { sec.slots.push(c); sec.bars++; } S.bar++;
    }
  }
  const bars = st('Vocal').bar;
  return {
    bpm, timeSig: [mn, md], unitsPerBeat, barUnits, bars, key: hdr('K'), title: hdr('T'),
    sections, slots: st('Vocal').count.slice(), voices, chords,
  };
}
