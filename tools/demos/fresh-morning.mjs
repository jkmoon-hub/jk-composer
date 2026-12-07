// "톡톡 튀는 아침" — 팡팡 튀면서 나긋나긋한 상쾌한 팝. D major, 112 BPM, 32마디
// 구성: 인트로4 · 벌스8 · 프리코러스4 · 코러스8 · 코러스(보조멜로디)4 · 아웃트로4
import { fileURLToPath } from 'node:url';
import { Composer, D, drumBar, voiceLead, parseChord, humanize } from '../compose-lib.mjs';

const c = new Composer({ title: '톡톡 튀는 아침', bpm: 112, key: 'D major', concept: 'pop' });
const bpb = c.beatsPerBar;
const melody = c.track('멜로디', 'melody');
const counter = c.track('보조 멜로디', 'counter');
const chords = c.track('코드 반주', 'chords');
const arp = c.track('아르페지오', 'arp');
const pad = c.track('패드', 'pad');
const bass = c.track('베이스', 'bass');
const drums = c.track('드럼', 'drums');

const PROG = [
  ['D'], ['A'], ['Bm7'], ['G'],                                                     // 1-4 인트로
  ['D'], ['A/C#'], ['Bm7'], ['G'], ['D'], ['A/C#'], ['Bm7'], ['Em7', 'A'],          // 5-12 벌스
  ['G'], ['A'], ['Bm7'], ['A'],                                                     // 13-16 프리코러스
  ['G'], ['A'], ['F#m7'], ['Bm7'], ['G'], ['A'], ['D'], ['D'],                       // 17-24 코러스
  ['G'], ['A'], ['F#m7'], ['Bm7'],                                                  // 25-28 코러스(확장)
  ['G'], ['A'], ['D'], ['D'],                                                       // 29-32 아웃트로
];
const sec = (b) => (b <= 4 ? 'intro' : b <= 12 ? 'verse' : b <= 16 ? 'pre' : b <= 24 ? 'chorus' : b <= 28 ? 'chorus2' : 'outro');

let prev = null;
for (let b = 1; b <= 32; b++) {
  const s = sec(b), t = c.bar(b), segs = PROG[b - 1], segD = bpb / segs.length;
  const big = s === 'chorus' || s === 'chorus2' || (s === 'outro' && b < 32);
  segs.forEach((sym, k) => {
    const t0 = t + k * segD;
    const v = voiceLead(prev, sym, { low: 55, high: 74 }); prev = v;
    const ch = parseChord(sym);
    const broot = 36 + (ch.bass ?? ch.root);
    // ── 코드 반주
    const hit = (o, d, vel) => v.forEach((p, i) => chords.add(t0 + o, d, p, vel - (i ? 3 : 0)));
    if (b === 32) hit(0, 4, 82);
    else if (s === 'intro') [[0, 0.75], [2, 0.75]].forEach(([o, d], i) => hit(o, d, 58 + i * 4));
    else if (s === 'pre') for (let i = 0; i < 8; i++) hit(i * 0.5, 0.4, 64 + (b - 13) * 6 + (i % 2 ? -8 : 4));
    else if (big) { const V = [92, 62, 76, 62, 88, 62, 76, 70]; for (let i = 0; i < segD * 2; i++) hit(i * 0.5, 0.42, V[i % 8]); }
    else if (segs.length === 1) [[0, 0.75, 76], [1.5, 0.5, 62], [2.5, 0.5, 70], [3.5, 0.5, 60]].forEach(([o, d, vv]) => hit(o, d, vv));
    else [[0, 0.75, 76], [1.5, 0.4, 62]].forEach(([o, d, vv]) => hit(o, d, vv));
    // ── 패드
    const padVel = s === 'pre' ? 52 : big ? 58 : s === 'outro' ? 50 : 48;
    if (b >= 3 && s !== 'verse') v.forEach((p) => pad.add(t0, segD * 0.99, p - 12, padVel));
    // ── 아르페지오
    if (s === 'intro' || s === 'verse' || s === 'chorus2') {
      const ps = [...v, v[0] + 12]; const pat = [0, 1, 2, 3, 2, 1, 2, 3];
      const vel = s === 'chorus2' ? 62 : s === 'intro' ? 58 : 50;
      for (let i = 0; i < segD * 2; i++) arp.add(t0 + i * 0.5, 0.42, ps[pat[i % 8] % ps.length], vel + (i % 2 ? -6 : 4));
    }
    // ── 베이스 (톡톡 튀는 그루브: 뿌리음 · 옥타브 점프 · 5도)
    const bv = big ? 6 : 0;
    if (b <= 2) { /* 인트로 앞부분은 베이스 없음 */ }
    else if (s === 'intro') bass.add(t0, segD * 0.95, broot, 78);
    else if (b === 32) bass.add(t0, 4, broot, 90);
    else if (segs.length === 1) [[0, 0.5, 0, 92], [1, 0.5, 0, 72], [1.5, 0.5, 12, 78], [2.5, 0.5, 7, 72], [3, 0.5, 0, 82]].forEach(([o, d, st, vv]) => bass.add(t0 + o, d, broot + st, vv + bv));
    else [[0, 0.5, 0, 92], [1, 0.5, 0, 72], [1.5, 0.5, 12, 78]].forEach(([o, d, st, vv]) => bass.add(t0 + o, d, broot + st, vv + bv));
  });
  // ── 드럼
  if (b >= 3) {
    if (s === 'intro') drumBar(drums, t, { HAT: 'x.o.x.o.x.o.x.o.', RIM: '....x.......x...' });
    else if (s === 'verse') drumBar(drums, t, { KICK: 'x.....x...x.....', RIM: '....x.......x...', HAT: 'x.o.x.o.x.o.x.o.', SHAKER: 'gggggggggggggggg' }, { ghost: 40 });
    else if (s === 'pre') {
      if (b < 16) drumBar(drums, t, { KICK: 'x...x...x...x...', SNARE: b === 15 ? '....x...x...x.x.' : '....x.......x...', HAT: 'x.o.x.o.x.o.x.o.' });
      else drumBar(drums, t, { KICK: 'x...x...', SNARE: 'oooooooooxxxxxxx' }); // 마지막 마디: 스네어 롤로 코러스 진입
    } else if (s === 'chorus' || s === 'chorus2' || (s === 'outro' && b < 31)) {
      drumBar(drums, t, { KICK: 'x.....x.x.....x.', SNARE: '....x.......x...', CLAP: '....o.......o...', HAT: 'x.o.x.o.x.o.x.o.', HAT_OPEN: '..............o.' });
      if (b === 17 || b === 25 || b === 29) drums.add(t, 2, D.CRASH, 108);
    } else if (b === 31) drumBar(drums, t, { KICK: 'x.......x.......', RIM: '....x.......x...', HAT: 'x.o.x.o.x.o.x.o.' });
    else { drums.add(t, 3, D.CRASH, 100); drums.add(t, 1, D.KICK, 100); }
    // 8마디 끝 필: 마지막 박을 스네어 16분 + 탐 하강으로 교체
    if (b === 24 || b === 28) {
      drums.notes = drums.notes.filter((n) => !(n[0] >= t + 3 && n[0] < t + 4));
      for (let i = 0; i < 4; i++) drums.add(t + 3 + i * 0.25, 0.25, i < 2 ? D.SNARE : D.TOM_MID - (i - 2) * 4, 92 + i * 6);
    }
  }
}

// ── 멜로디: 모든 강박은 그 마디 코드의 구성음, 경과음은 약박에
const M = (bar, text, v, leg = 0.92) => melody.seq(c.bar(bar), text, v, { accent: 6, legato: leg });
M(3, 'r:2 D5:.5 F#5:.5 A5:1 | G5:.5 F#5:.5 E5:.5 D5:.5 B4:2', 70, 1);                // 인트로 훅
M(5, 'r:.5 F#4:.5 A4:.5 A4:.5 B4:1 A4:.5 F#4:.5 | E4:.5 E4:.5 F#4:1 E4:.5 C#4:.5 r:1 | D4:.5 D4:.5 F#4:.5 A4:1.5 F#4:.5 r:.5 | B4:.5 B4:.5 A4:.5 G4:.5 F#4:1 r:1', 80);
M(9, 'r:.5 F#4:.5 A4:.5 A4:.5 B4:1 D5:.5 B4:.5 | A4:.5 A4:.5 B4:1 A4:.5 E4:.5 r:1 | D5:.5 D5:.5 C#5:.5 B4:1.5 A4:.5 r:.5 | G4:.5 B4:.5 D5:1 C#5:.5 E5:.5 r:1', 82);
M(13, 'B4:.5 B4:.5 D5:.5 D5:.5 E5:1 D5:.5 B4:.5 | C#5:.5 C#5:.5 E5:.5 E5:.5 F#5:1 E5:.5 C#5:.5 | D5:.5 D5:.5 F#5:.5 F#5:.5 A5:1 F#5:1 | E5:1.5 r:.5 E5:.5 E5:.5 E5:1', 88);
const CHORUS_A = 'D5:.5 D5:.5 B4:.5 D5:.5 G5:1.5 r:.5 | E5:.5 E5:.5 C#5:.5 E5:.5 A5:1.5 r:.5 | F#5:.5 F#5:.5 E5:.5 C#5:.5 A4:1 C#5:1 | B4:1 D5:.5 F#5:.5 E5:1 D5:1';
M(17, CHORUS_A + ' | D5:.5 D5:.5 B4:.5 D5:.5 G5:1 A5:1 | E5:.5 E5:.5 C#5:.5 E5:.5 A5:2 | F#5:1 D5:1 A4:1 D5:1 | D5:1.5 r:.5 A4:.5 B4:.5 C#5:1', 98);
M(25, CHORUS_A, 100);
M(29, 'B4:1 D5:1 G5:2 | A5:1.5 E5:.5 C#5:1 E5:1 | F#5:1 D5:1 A4:2 | D5:4', 88, 1);
// 보조 멜로디: 두 번째 코러스에서 3도 아래 화음, 아웃트로에서 길게 받쳐 줌
counter.seq(c.bar(25), 'B4:.5 B4:.5 G4:.5 B4:.5 D5:1.5 r:.5 | C#5:.5 C#5:.5 A4:.5 C#5:.5 E5:1.5 r:.5 | D5:.5 D5:.5 C#5:.5 A4:.5 F#4:1 A4:1 | F#4:1 B4:.5 D5:.5 C#5:1 B4:1', 76, { legato: 0.92 });
counter.seq(c.bar(29), 'D5:1 B4:1 B4:2 | C#5:1.5 C#5:.5 A4:1 C#5:1 | A4:1 F#4:1 F#4:2 | F#4:4', 70, { legato: 1 });

[melody, counter, chords, arp, pad, bass, drums].forEach((tr, i) => humanize(tr, { time: tr === drums ? 0.005 : 0.01, vel: tr === drums ? 4 : 5, seed: 21 + i }));
const out = fileURLToPath(new URL('../../songs/fresh-morning', import.meta.url));
const song = c.save(out);
console.log(`저장 완료: ${out}.json / .mid (트랙 ${song.tracks.length}개)`);
