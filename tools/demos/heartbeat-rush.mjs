// "Heartbeat Rush" — 밝고 통통 튀는 걸그룹 댄스팝 오리지널. A major → 마지막 코러스에서 B major로 전조, 126 BPM, 32마디
// 구성: 인트로4 · 벌스8 · 프리4(빌드업) · 코러스8 · 댄스 브레이크4 · 파이널 코러스4(키 업)
// 악기는 GM 표준 번호만 사용 → 어떤 GM 사운드폰트에서도 의도대로 연주됨
//   81 Saw Lead · 10 Music Box · 27 Clean Guitar · 98 Crystal · 48 Strings · 38 Synth Bass 1 · 61 Brass Section · 드럼 킷 24(Electronic)
import { fileURLToPath } from 'node:url';
import { Composer, D, drumBar, voiceLead, parseChord, parsePitch, humanize } from '../compose-lib.mjs';

const c = new Composer({ title: 'Heartbeat Rush', bpm: 126, key: 'A major', concept: 'pop',
  brief: '밝고 통통 튀는 걸그룹 댄스팝. 코러스 훅이 귀에 남게, 마지막 코러스는 한 음 올려(전조) 확 터지게.' });
const bpb = c.beatsPerBar;
const melody = c.track('리드 보컬 훅', 'melody', { patch: 'lead-saw' });
const bells = c.track('벨 반짝임', 'counter', { patch: 'musicbox' });
const hits = c.track('브라스 히트', 'counter', { patch: 'brass' });
const chords = c.track('펑키 기타', 'chords', { patch: 'guitar-clean' });
const arp = c.track('크리스탈 아르페지오', 'arp', { patch: 'pluck' });
const pad = c.track('스트링 패드', 'pad', { patch: 'strings' });
const bass = c.track('신스 베이스', 'bass', { patch: 'bass-synth' });
const drums = c.track('드럼', 'drums', { patch: 'kit-house' });

const PROG = [
  'A', 'E', 'F#m', 'D',                                        // 1-4 인트로
  'A', 'E', 'F#m', 'D', 'A', 'E', 'D', 'E',                    // 5-12 벌스
  'F#m', 'D', 'E', 'E',                                        // 13-16 프리코러스
  'A', 'E', 'F#m', 'D', 'A', 'E', 'D', 'E',                    // 17-24 코러스
  'F#m', 'D', 'A', 'E',                                        // 25-28 댄스 브레이크
  'B', 'F#', 'E', 'B',                                         // 29-32 파이널 코러스 (B major, 한 음 올림)
];
const sec = (b) => (b <= 4 ? 'intro' : b <= 12 ? 'verse' : b <= 16 ? 'pre' : b <= 24 ? 'cho' : b <= 28 ? 'brk' : 'fin');

let prev = null;
PROG.forEach((sym, i) => {
  const b = i + 1, t = c.bar(b), s = sec(b), big = s === 'cho' || s === 'fin';
  const v = voiceLead(prev, sym, { low: 55, high: 74 }); prev = v;
  const root = 36 + parseChord(sym).root;
  // 펑키 기타: 16분 오프비트 스트럼(짧게 끊기)
  const strum = (o, d, vel) => v.forEach((p, k) => chords.add(t + o, d, p, vel - (k ? 3 : 0)));
  if (b === 32) strum(0, 4, 90);
  else if (s === 'intro') [[0, 0.5, 64], [1.5, 0.25, 58], [2, 0.5, 64], [3.5, 0.25, 58]].forEach(([o, d, vv]) => strum(o, d, vv));
  else [[0, 0.25, 92], [0.75, 0.25, 66], [1, 0.25, 80], [1.75, 0.25, 64], [2.5, 0.25, 84], [3, 0.25, 70], [3.5, 0.25, 78]].forEach(([o, d, vv]) => strum(o, d, vv - (s === 'verse' ? 8 : 0)));
  // 스트링 패드: 프리·코러스·파이널·인트로 뒷부분
  if (s === 'pre' || big || (s === 'intro' && b >= 3) || s === 'brk') v.forEach((p) => pad.add(t, b === 32 ? 4 : 3.95, p - 12, big ? 58 : 48));
  // 크리스탈 아르페지오 (8분 스타카토)
  if (s !== 'brk' && b !== 32) {
    const ps = [...v.map((p) => p + 12), v[0] + 24], pat = [0, 1, 2, 3, 2, 1, 2, 3];
    for (let k = 0; k < 8; k++) arp.add(t + k * 0.5, 0.25, ps[pat[k] % ps.length], (big ? 66 : 54) + (k % 2 ? -6 : 4));
  }
  // 베이스: 통통 튀는 오프비트
  if (b <= 2) { /* 인트로 앞부분은 베이스 없이 */ }
  else if (s === 'intro') bass.add(t, 3.95, root, 78);
  else if (b === 32) bass.add(t, 4, root, 96);
  else if (s === 'brk') [[0, 1, 0], [1.5, 0.5, 0], [2, 1, 0], [3.5, 0.5, 7]].forEach(([o, d, st]) => bass.add(t + o, d, root + st, 84));
  else [[0, 0.75, 0, 96], [0.75, 0.25, 0, 76], [1.5, 0.5, 12, 82], [2, 0.5, 0, 90], [2.75, 0.25, 0, 72], [3.25, 0.25, 7, 70], [3.5, 0.5, 0, 82]].forEach(([o, d, st, vv]) => bass.add(t + o, d, root + st + 0, vv + (big ? 6 : 0)));
  // 브라스 히트: 코러스·브레이크·파이널의 "빵! 빵!"
  if ((big || s === 'brk') && b !== 32) [[0, 0.4, 96], [1.5, 0.3, 80], [3.25, 0.4, 86]].forEach(([o, d, vv]) => v.forEach((p, k) => hits.add(t + o, d, p, vv - (k ? 4 : 0))));
  if (b === 32) v.forEach((p) => hits.add(t, 4, p, 92));
  // 드럼
  if (s === 'intro' && b >= 3) drumBar(drums, t, { HAT: 'x.o.x.o.x.o.x.o.', CLAP: '....o.......o...' }, { normal: 66 });
  else if (s === 'verse') {
    drumBar(drums, t, { KICK: 'x...x...x...x...', RIM: '....x.......x...', HAT: 'x.o.x.o.x.o.x.o.', SHAKER: 'gggggggggggggggg' }, { normal: 66, ghost: 40 });
    if (b === 12) { drums.notes = drums.notes.filter((n) => !(n[0] >= t + 3)); for (let k = 0; k < 4; k++) drums.add(t + 3 + k * 0.25, 0.25, 38, 80 + k * 10); }
  } else if (s === 'pre') {
    if (b < 16) drumBar(drums, t, { KICK: 'x...x...x...x...', SNARE: b === 15 ? '....x...x.x.xxxx' : '....x.......x...', CLAP: '....o.......o...', HAT: 'x.x.x.x.x.x.x.x.' });
    else drumBar(drums, t, { SNARE: 'oooooooooooo....', KICK: 'x.......' });                // 마지막 박 비워서 코러스 직전 정적
  } else if (big && b !== 32) {
    drumBar(drums, t, { KICK: 'x...x...x...x...', SNARE: '....o.......o...', CLAP: '....x.......x...', HAT: 'xoxoxoxoxoxoxoxo', HAT_OPEN: '..o...o...o...o.', TAMB: 'o.o.o.o.o.o.o.o.' }, { normal: 60, accent: 98 });
    if (b === 17 || b === 29) drums.add(t, 2, D.CRASH, 112);
  } else if (s === 'brk') {
    if (b === 28) drumBar(drums, t, { KICK: 'x.......', SNARE: 'oooooooooooooxxx' });
    else drumBar(drums, t, { KICK: 'x.......x.......', SNARE: '........x.......', HAT: 'xoxoxoxoxoxoxoxo', COWBELL: '..o...o...o...o.' }, { normal: 58 });
  } else if (b === 32) { drums.add(t, 4, D.CRASH, 118); drums.add(t, 1, D.KICK, 112); }
  if (b === 24) { drums.notes = drums.notes.filter((n) => !(n[0] >= t + 3)); for (let k = 0; k < 4; k++) drums.add(t + 3 + k * 0.25, 0.25, k < 2 ? 38 : D.TOM_MID - (k - 2) * 4, 86 + k * 8); }
});

// ── 멜로디: 강박은 코드톤, 위로 솟았다 내려오는 훅 (A major) / 파이널은 B major
const M = (bar, text, v, leg = 0.9) => melody.seq(c.bar(bar), text, v, { accent: 6, legato: leg });
M(3, 'r:2 E5:.5 A5:.5 C#6:1 | B5:1 A5:1 E5:2', 72, 1);
M(5, [
  'r:.5 E4:.5 A4:.5 A4:.5 C#5:1 B4:.5 A4:.5',
  'G#4:.5 G#4:.5 B4:.5 B4:.5 E5:1 D5:.5 B4:.5',
  'C#5:.5 C#5:.5 A4:.5 F#4:.5 A4:1 C#5:.5 r:.5',
  'D5:.5 D5:.5 A4:.5 F#4:.5 A4:1 B4:.5 A4:.5',
  'r:.5 A4:.5 C#5:.5 E5:.5 E5:1 C#5:.5 A4:.5',
  'B4:.5 B4:.5 G#4:.5 B4:.5 E5:1 B4:1',
  'A4:.5 D5:.5 F#5:1 E5:.5 D5:.5 A4:1',
  'G#4:.5 B4:.5 E5:1 r:.5 B4:.25 B4:.25 E5:1',
].join(' | '), 82);
M(13, [
  'A4:.5 A4:.5 C#5:.5 C#5:.5 F#5:1 E5:.5 C#5:.5',
  'A4:.5 A4:.5 D5:.5 D5:.5 F#5:1 E5:.5 D5:.5',
  'B4:.5 B4:.5 E5:.5 E5:.5 G#5:1 F#5:.5 E5:.5',
  'B5:.5 r:.5 B5:.25 B5:.25 B5:.25 B5:.25 B5:1 r:1',
].join(' | '), 90);
M(17, [
  'A5:.5 E5:.5 C#5:.5 E5:.5 A5:1 G#5:.5 E5:.5',
  'G#5:.5 E5:.5 B4:.5 E5:.5 G#5:1 F#5:.5 E5:.5',
  'F#5:.5 C#5:.5 A4:.5 C#5:.5 F#5:1 E5:.5 C#5:.5',
  'D5:.5 F#5:.5 A5:1 F#5:.5 D5:.5 A4:1',
  'A5:.5 E5:.5 C#5:.5 E5:.5 A5:1 B5:1',
  'G#5:.5 E5:.5 B4:.5 E5:.5 B5:1 G#5:1',
  'F#5:1 D5:.5 F#5:.5 A5:1 F#5:1',
  'E5:.5 G#5:.5 B5:1 r:.5 B4:.25 B4:.25 E5:1',
].join(' | '), 100);
M(25, 'C#5:1 C#5:.5 A4:.5 F#4:2 | D5:1 D5:.5 A4:.5 F#4:2 | E5:1 E5:.5 C#5:.5 A4:2 | G#4:.5 B4:.5 E5:1 r:1 F#5:.5 F#5:.5', 80);
M(29, [
  'B5:.5 F#5:.5 D#5:.5 F#5:.5 B5:1 A#5:.5 F#5:.5',
  'A#5:.5 F#5:.5 C#5:.5 F#5:.5 A#5:1 G#5:.5 F#5:.5',
  'E5:.5 G#5:.5 B5:1 G#5:.5 E5:.5 B4:1',
  'D#5:.5 F#5:.5 B5:3',
].join(' | '), 106, 1);

// ── 벨 반짝임: 코러스·파이널에서 멜로디를 한 옥타브 위로 살짝 겹침
for (const n of melody.notes) {
  const bar = Math.floor(n[0] / bpb + 0.01) + 1;
  if ((bar >= 17 && bar <= 24) || bar >= 29) { const p = parsePitch(n[2]) + 12; if (p <= 96) bells.add(n[0], Math.min(n[1], 0.5), p, Math.max(45, n[3] - 30)); }
}

[melody, bells, hits, chords, arp, pad, bass, drums].forEach((tr, i) => humanize(tr, { time: tr === drums ? 0.003 : 0.006, vel: tr === drums ? 4 : 5, seed: 61 + i }));
const out = fileURLToPath(new URL('../../songs/heartbeat-rush', import.meta.url));
const song = c.save(out);
console.log(`저장 완료: ${out}.json / .mid (트랙 ${song.tracks.length}개)`);
