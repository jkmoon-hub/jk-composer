// "축하합니다, 팀장님!" — 올해 상위 고객만족 점수를 받은 서비스센터 지원팀장님께 드리는 짧은 축하곡
// G major, 124 BPM, 16마디(약 31초): 팡파르 2 · 메인 테마 8 · "축하합니다" 후렴 4 · 마무리 2
import { fileURLToPath } from 'node:url';
import { Composer, D, drumBar, voiceLead, parseChord, humanize } from '../compose-lib.mjs';

const c = new Composer({ title: '축하합니다, 팀장님!', bpm: 124, key: 'G major', concept: 'pop',
  brief: '서비스센터 지원팀장님 상위 점수 축하곡. 짧고 경쾌하게, 마지막은 크게 터지게.' });
const bpb = c.beatsPerBar;
const melody = c.track('멜로디', 'melody');
const counter = c.track('팡파르·하모니', 'counter', { patch: 'brass' });
const chords = c.track('코드 반주', 'chords');
const arp = c.track('반짝 벨', 'arp', { patch: 'musicbox' });
const pad = c.track('패드', 'pad');
const bass = c.track('베이스', 'bass');
const drums = c.track('드럼', 'drums');

const PROG = ['G', 'D', 'G', 'D', 'Em', 'C', 'G', 'D', 'C', 'D', 'C', 'D', 'Em', 'C', 'D', 'G'];
const sec = (b) => (b <= 2 ? 'fan' : b <= 10 ? 'main' : b <= 14 ? 'cho' : 'end');

let prev = null;
PROG.forEach((sym, i) => {
  const b = i + 1, t = c.bar(b), s = sec(b), cho = s === 'cho' || b >= 15;
  const v = voiceLead(prev, sym, { low: 55, high: 74 }); prev = v;
  const ch = parseChord(sym), broot = 36 + ch.root;
  // 코드 반주
  const hit = (o, d, vel) => v.forEach((p, k) => chords.add(t + o, d, p, vel - (k ? 3 : 0)));
  if (b === 16) hit(0, 4, 92);
  else if (s === 'fan') [[0, 1], [2, 1.5]].forEach(([o, d], k) => hit(o, d, 84 - k * 6));
  else if (cho) { const V = [94, 64, 80, 64, 90, 64, 80, 72]; for (let k = 0; k < 8; k++) hit(k * 0.5, 0.42, V[k]); }
  else [[0, 0.75, 78], [1.5, 0.5, 64], [2.5, 0.5, 72], [3.5, 0.5, 62]].forEach(([o, d, vv]) => hit(o, d, vv));
  // 패드
  v.forEach((p) => pad.add(t, b === 16 ? 4 : 3.95, p - 12, cho ? 64 : 50));
  // 반짝 벨 (8분 아르페지오)
  if (b >= 3 && b <= 14) {
    const ps = [...v.map((p) => p + 12), v[0] + 24], pat = [0, 1, 2, 3, 2, 1, 2, 3];
    for (let k = 0; k < 8; k++) arp.add(t + k * 0.5, 0.4, ps[pat[k] % ps.length], (cho ? 66 : 54) + (k % 2 ? -6 : 4));
  }
  // 베이스
  if (b === 16) bass.add(t, 4, broot, 96);
  else if (s === 'fan') { bass.add(t, 1.5, broot, 92); bass.add(t + 2, 2, broot, 86); }
  else [[0, 0.5, 0, 94], [1, 0.5, 0, 74], [1.5, 0.5, 12, 80], [2.5, 0.5, 7, 74], [3, 0.5, 0, 84]].forEach(([o, d, st, vv]) => bass.add(t + o, d, broot + st, vv + (cho ? 6 : 0)));
  // 드럼
  if (b === 1) { drums.add(t, 2, D.CRASH, 112); drumBar(drums, t, { KICK: 'x...x...', SNARE: '........x.x.x.x.'.replace(/x/g, 'o') }); }
  else if (b === 2) drumBar(drums, t, { KICK: 'x.......x.......', SNARE: '........oooxxxxx', TOM_MID: '....o.o.........' });
  else if (s === 'main') drumBar(drums, t, { KICK: 'x.....x.x.......', SNARE: '....x.......x...', HAT: 'x.o.x.o.x.o.x.o.' });
  else if (b <= 14) {
    drumBar(drums, t, { KICK: 'x.....x.x.....x.', SNARE: '....x.......x...', CLAP: '....o.......o...', HAT: 'x.o.x.o.x.o.x.o.', HAT_OPEN: '..............o.', TAMB: 'o.o.o.o.o.o.o.o.' }, { normal: 66 });
    if (b === 11) drums.add(t, 2, D.CRASH, 110);
  } else if (b === 15) drumBar(drums, t, { KICK: 'x...x...x...x...', SNARE: 'oooooooooxxxxxxx' });
  else { drums.add(t, 4, D.CRASH, 118); drums.add(t, 1, D.KICK, 112); drums.add(t, 1, D.SNARE, 100); }
  if (b === 10) { drums.notes = drums.notes.filter((n) => !(n[0] >= t + 3 && n[0] < t + 4)); for (let k = 0; k < 4; k++) drums.add(t + 3 + k * 0.25, 0.25, k < 2 ? D.SNARE : D.TOM_MID - (k - 2) * 4, 92 + k * 6); }
});

// 팡파르 (브라스) — 트럼펫 팡파르처럼 "빰빰빰 빠~밤!"
counter.seq(c.bar(1), 'G4:.5 G4:.5 G4:.5 B4:.5 D5:2 | A4:.5 A4:.5 A4:.5 C#5:.5 D5:2', 96, { legato: 0.94 });
// 메인 테마 (밝고 또렷하게, 강박은 코드톤)
const M = (bar, text, v, leg = 0.93) => melody.seq(c.bar(bar), text, v, { accent: 6, legato: leg });
M(3, 'G4:.5 B4:.5 D5:1 B4:.5 G4:.5 B4:1 | A4:.5 C#5:.5 D5:1 C#5:.5 A4:.5 F#4:1 | E5:1 D5:.5 B4:.5 G4:1 B4:1 | C5:.5 E5:.5 G5:1 E5:.5 C5:.5 D5:1', 84);
M(7, 'G4:.5 B4:.5 D5:1 G5:1.5 F#5:.5 | E5:.5 D5:.5 C#5:.5 D5:.5 A5:2 | G5:1 E5:.5 C5:.5 E5:1 G5:1 | F#5:1 A5:1 D5:1.5 r:.5', 92);
// "축-하-합-니-다!" 후렴 모티프 (8분음표 3연타 + 도약)
M(11, 'G5:.5 G5:.5 G5:.5 E5:.5 C5:.5 E5:.5 G5:1 | F#5:.5 F#5:.5 F#5:.5 D5:.5 A4:.5 D5:.5 F#5:1 | G5:.5 G5:.5 G5:.5 E5:.5 B4:.5 E5:.5 G5:1 | E5:.5 E5:.5 D5:.5 C5:.5 D5:2', 104);
M(15, 'A5:.5 A5:.5 F#5:.5 D5:.5 F#5:1 A5:1 | G5:4', 108, 1);
// 후렴 하모니 (3도 아래) + 마지막 장식
counter.seq(c.bar(11), 'E5:.5 E5:.5 E5:.5 C5:.5 G4:.5 C5:.5 E5:1 | D5:.5 D5:.5 D5:.5 A4:.5 F#4:.5 A4:.5 D5:1 | E5:.5 E5:.5 E5:.5 B4:.5 G4:.5 B4:.5 E5:1 | C5:.5 C5:.5 B4:.5 G4:.5 B4:2', 80, { legato: 0.93 });
counter.seq(c.bar(15), 'F#5:.5 F#5:.5 D5:.5 A4:.5 D5:1 F#5:1 | B4:4', 84, { legato: 1 });

[melody, counter, chords, arp, pad, bass, drums].forEach((tr, i) => humanize(tr, { time: tr === drums ? 0.005 : 0.01, vel: tr === drums ? 4 : 5, seed: 31 + i }));
const out = fileURLToPath(new URL('../../songs/congrats-team-leader', import.meta.url));
const song = c.save(out);
console.log(`저장 완료: ${out}.json / .mid (트랙 ${song.tracks.length}개)`);
