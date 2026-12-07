// "Neon Frequency" — 걸그룹 하이퍼팝/EDM 스타일(에스파 같은 분위기)의 오리지널 곡. A minor, 128 BPM, 32마디
// 구성: 인트로4 · 벌스8(미니멀 랩 같은 스타카토) · 프리코러스4(빌드업) · 드롭 후렴8 · 브레이크4 · 파이널 훅4
import { fileURLToPath } from 'node:url';
import { Composer, D, drumBar, voiceLead, parseChord, parsePitch, humanize } from '../compose-lib.mjs';

const c = new Composer({ title: 'Neon Frequency', bpm: 128, key: 'A minor', concept: 'edm',
  brief: '에스파 같은 분위기의 하이퍼팝. 벌스는 미니멀, 프리코러스에서 빌드업, 드롭에서 묵직하게 터지게.' });
const bpb = c.beatsPerBar;
const melody = c.track('보컬 훅', 'melody');
const counter = c.track('옥타브 더블', 'counter');
const chords = c.track('신스 스탭', 'chords');
const arp = c.track('글리치 아르페지오', 'arp');
const pad = c.track('패드', 'pad');
const bass = c.track('서브 베이스', 'bass');
const drums = c.track('드럼', 'drums', { patch: 'kit-808' });

const PROG = [
  'Am', 'Am', 'F', 'G',                                   // 1-4 인트로
  'Am', 'Am', 'F', 'F', 'Am', 'Am', 'G', 'G',             // 5-12 벌스
  'F', 'G', 'Am', 'E',                                    // 13-16 프리코러스
  'Am', 'F', 'C', 'G', 'Am', 'F', 'G', 'E',               // 17-24 드롭
  'F', 'F', 'G', 'G',                                     // 25-28 브레이크
  'Am', 'F', 'G', 'Am',                                   // 29-32 파이널 훅
];
const sec = (b) => (b <= 4 ? 'intro' : b <= 12 ? 'verse' : b <= 16 ? 'pre' : b <= 24 ? 'drop' : b <= 28 ? 'brk' : 'fin');

let prev = null;
PROG.forEach((sym, i) => {
  const b = i + 1, t = c.bar(b), s = sec(b);
  const heavy = s === 'drop' || s === 'fin';
  const v = voiceLead(prev, sym, { low: 55, high: 74 }); prev = v;
  const root = 36 + parseChord(sym).root;
  // ── 신스 스탭: 드롭에서는 엇박 "팡!", 프리코러스에서는 8분 상승
  const hit = (o, d, vel) => v.forEach((p, k) => chords.add(t + o, d, p, vel - (k ? 4 : 0)));
  if (b === 32) hit(0, 4, 100);
  else if (heavy) [[0, 0.4, 94], [0.75, 0.3, 70], [1.5, 0.4, 86], [2.5, 0.4, 90], [3.25, 0.3, 70]].forEach(([o, d, vv]) => hit(o, d, vv));
  else if (s === 'pre') for (let k = 0; k < 8; k++) hit(k * 0.5, 0.35, 62 + (b - 13) * 7 + (k % 2 ? -6 : 4));
  // ── 패드 (인트로·프리·브레이크·드롭 아래 깔기)
  if (s !== 'verse') v.forEach((p) => pad.add(t, b === 32 ? 4 : 3.95, p - 12, heavy ? 56 : s === 'brk' ? 62 : 50));
  // ── 글리치 아르페지오 (16분음표 핑퐁)
  if (s !== 'verse' && !(b === 32)) {
    const ps = [...v.map((p) => p + 12), v[0] + 24], pat = [0, 2, 1, 3, 2, 3, 1, 2, 0, 1, 2, 1, 3, 2, 1, 3];
    const vel = heavy ? 76 : s === 'pre' ? 72 : s === 'brk' ? 52 : 60;
    for (let k = 0; k < 16; k++) { if (s === 'brk' && k % 2) continue; arp.add(t + k * 0.25, 0.2, ps[pat[k] % ps.length], vel + (k % 4 === 0 ? 8 : k % 2 ? -8 : 0)); }
  }
  // ── 서브 베이스
  const bv = heavy ? 8 : 0;
  if (b <= 2) { /* 인트로 앞부분은 베이스 없이 */ }
  else if (s === 'intro') bass.add(t, 3.95, root, 80);
  else if (b === 32) bass.add(t, 4, root, 100);
  else if (s === 'brk') bass.add(t, 3.95, root, 78);
  else if (s === 'pre' && b === 16) [[0, 0.5, 0], [0.5, 0.5, 0], [1, 0.5, 0], [1.5, 0.5, 0], [2, 1.5, 0]].forEach(([o, d, st]) => bass.add(t + o, d, root + st, 96));
  else if (heavy) [[0, 0.75, 0, 100], [0.75, 0.25, 0, 80], [1, 0.75, 0, 92], [1.75, 0.25, 12, 84], [2, 0.75, 0, 96], [2.75, 0.25, 0, 80], [3, 0.5, 0, 90], [3.5, 0.5, 7, 84]].forEach(([o, d, st, vv]) => bass.add(t + o, d, root + st, vv + bv));
  else [[0, 0.5, 0, 90], [0.75, 0.25, 0, 70], [1.5, 0.5, 0, 82], [2.25, 0.25, 12, 74], [2.5, 0.5, 0, 86], [3.25, 0.25, 0, 70], [3.5, 0.5, 7, 78]].forEach(([o, d, st, vv]) => bass.add(t + o, d, root + st, vv));
  // ── 드럼 (808 킷)
  if (b >= 3 && s === 'intro') drumBar(drums, t, { HAT: 'x.x.x.x.x.x.x.x.' }, { normal: 66 });
  else if (s === 'verse') {
    drumBar(drums, t, { KICK: 'x.......x.x.....', SNARE: '....x.......x...', CLAP: '....o.......o...', HAT: 'x.xxx.xxx.xxx.xx' }, { normal: 62 });
    if (b === 12) { drums.notes = drums.notes.filter((n) => !(n[0] >= t + 3)); for (let k = 0; k < 4; k++) drums.add(t + 3 + k * 0.25, 0.25, 38, 80 + k * 10); }
  } else if (s === 'pre') {
    if (b === 13) drumBar(drums, t, { KICK: 'x...x...x...x...', SNARE: '....x.......x...', HAT: 'x.x.x.x.x.x.x.x.' });
    else if (b === 14) drumBar(drums, t, { KICK: 'x...x...x...x...', SNARE: '....x...x...x...', HAT: 'x.x.x.x.x.x.x.x.' });
    else if (b === 15) drumBar(drums, t, { KICK: 'x...x...x...x...', SNARE: '....x.x.x.x.xxxx', HAT: 'xxxxxxxxxxxxxxxx' }, { normal: 70 });
    else drumBar(drums, t, { SNARE: 'oooooooooooo....', KICK: 'x.......' });                     // 마지막 박은 비워서 드롭 직전 정적
  } else if (heavy && b !== 32) {
    drumBar(drums, t, { KICK: 'x.....x.x.x...x.', SNARE: '....x.......x...', CLAP: '....o.......o...', HAT: 'x.xxx.xxx.xxx.xx', HAT_OPEN: '..o...o...o...o.' }, { normal: 66 });
    if (b === 17 || b === 29) drums.add(t, 2, D.CRASH, 112);
    if (b === 24) { drums.notes = drums.notes.filter((n) => !(n[0] >= t + 3)); for (let k = 0; k < 4; k++) drums.add(t + 3 + k * 0.25, 0.25, 38, 84 + k * 8); }
  } else if (s === 'brk') {
    if (b === 28) drumBar(drums, t, { KICK: 'x.......', SNARE: 'oooooooooooooxxx' });
    else drumBar(drums, t, { KICK: 'x.......x.......', SNARE: '........x.......', HAT: '..x...x...x...x.' }, { normal: 60 });
  } else if (b === 32) { drums.add(t, 4, D.CRASH, 118); drums.add(t, 1, D.KICK, 116); }
});

// ── 보컬 훅 (스타카토 16분 + 쉼표, 강박은 코드톤)
const M = (bar, text, v) => melody.seq(c.bar(bar), text, v, { accent: 8, legato: 0.8 });
M(3, 'r:2 E5:.25 E5:.25 A5:.5 G5:.5 E5:.5 | D5:2 r:2', 70);                                  // 인트로 예고
M(5, [
  'r:.5 A4:.25 A4:.25 C5:.5 A4:.5 E4:.5 r:.5 E4:.25 E4:.25 A4:.5',
  'r:.5 C5:.25 C5:.25 E5:.5 C5:.5 A4:.5 r:.5 A4:.25 A4:.25 E5:.5',
  'r:.5 F4:.25 F4:.25 A4:.5 C5:.5 A4:.5 r:.5 F4:.25 F4:.25 A4:.5',
  'r:.5 A4:.25 A4:.25 C5:.5 E5:.5 C5:.5 r:.5 A4:.25 A4:.25 F4:.5',
  'r:.5 E5:.25 E5:.25 A5:.5 E5:.5 C5:.5 r:.5 C5:.25 C5:.25 E5:.5',
  'r:.5 A5:.25 A5:.25 G5:.5 E5:.5 C5:.5 r:.5 A4:.25 A4:.25 C5:.5',
  'r:.5 D5:.25 D5:.25 G5:.5 D5:.5 B4:.5 r:.5 G4:.25 G4:.25 B4:.5',
  'r:.5 B4:.25 B4:.25 D5:.5 G5:.5 D5:.5 r:1.5',
].join(' | '), 82);
M(13, [
  'A4:.5 A4:.5 C5:.5 C5:.5 F5:1 E5:.5 C5:.5',
  'B4:.5 B4:.5 D5:.5 D5:.5 G5:1 F5:.5 D5:.5',
  'C5:.5 C5:.5 E5:.5 E5:.5 A5:1 G5:.5 E5:.5',
  'G#5:.25 G#5:.25 G#5:.25 G#5:.25 B5:.5 r:.5 B5:.25 B5:.25 B5:.25 B5:.25 B5:1',
].join(' | '), 90);
const HOOK = [
  'E5:.5 E5:.25 E5:.25 r:.25 E5:.25 G5:.5 E5:.5 D5:.5 C5:.5 r:.5',
  'C5:.5 C5:.25 C5:.25 r:.25 C5:.25 F5:.5 E5:.5 C5:.5 A4:.5 r:.5',
  'G5:.5 G5:.25 G5:.25 r:.25 G5:.25 C6:.5 B5:.5 G5:.5 E5:.5 r:.5',
  'D5:.5 D5:.25 D5:.25 r:.25 D5:.25 G5:.5 F5:.5 D5:.5 B4:.5 r:.5',
];
M(17, [...HOOK,
  'E5:.5 E5:.25 E5:.25 r:.25 E5:.25 A5:.5 G5:.5 E5:.5 C5:.5 E5:.5',
  'C5:.5 C5:.25 C5:.25 r:.25 C5:.25 A5:.5 G5:.5 F5:.5 E5:.5 C5:.5',
  'D5:.5 D5:.25 D5:.25 r:.25 D5:.25 B5:.5 A5:.5 G5:.5 D5:.5 B4:.5',
  'G#5:.5 G#5:.5 B5:1 G#5:.5 E5:.5 r:1'].join(' | '), 100);
M(25, 'A5:2 G5:1 F5:1 | E5:2 C5:2 | B5:2 A5:1 G5:1 | D5:1 r:.5 D5:.25 D5:.25 G5:1 r:1', 80);
M(29, [HOOK[0], HOOK[1], HOOK[3], 'E5:.5 E5:.5 A5:3'].join(' | '), 104);

// ── 옥타브 더블 (드롭·파이널에서 멜로디를 한 옥타브 아래로 겹쳐 두툼하게)
for (const n of melody.notes) {
  const bar = Math.floor(n[0] / bpb) + 1;
  if ((bar >= 17 && bar <= 24) || bar >= 29) counter.add(n[0], n[1], parsePitch(n[2]) - 12, Math.max(50, n[3] - 22));
}

[melody, counter, chords, arp, pad, bass, drums].forEach((tr, i) => humanize(tr, { time: tr === drums ? 0.003 : 0.006, vel: tr === drums ? 4 : 5, seed: 41 + i }));
const out = fileURLToPath(new URL('../../songs/neon-frequency', import.meta.url));
const song = c.save(out);
console.log(`저장 완료: ${out}.json / .mid (트랙 ${song.tracks.length}개)`);
