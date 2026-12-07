// 데모 곡: "맑은 날" — C major, 108 BPM, 32마디 (인트로4 · 벌스8 · 코러스8 · 코러스(꽉 찬)8 · 아웃트로4)
// 악기를 지정하지 않고 role + concept만 써서, 앱에서 컨셉을 바꾸면 곡 전체의 분위기가 바뀐다.
import { Composer, D, drumBar, arpeggio, voiceLead, chordPitches, parseChord, humanize } from '../compose-lib.mjs';

const c = new Composer({ title: '맑은 날 (데모)', bpm: 108, key: 'C major', concept: 'pop',
  brief: '' });
const bpb = c.beatsPerBar;

const melody = c.track('멜로디', 'melody');
const counter = c.track('보조 멜로디', 'counter');
const chords = c.track('코드 반주', 'chords');
const arp = c.track('아르페지오', 'arp');
const pad = c.track('패드', 'pad');
const bass = c.track('베이스', 'bass');
const drums = c.track('드럼', 'drums');

// 섹션별 코드 (마디당 1코드)
const INTRO = ['C', 'G/B', 'Am', 'F'];
const VERSE = ['C', 'G/B', 'Am', 'F', 'C', 'G/B', 'Am', 'F'];
const CHORUS = ['F', 'G', 'Em', 'Am', 'F', 'G', 'C', 'C'];
const OUTRO = ['F', 'G', 'C', 'C'];
const form = [
  ['intro', INTRO], ['verse', VERSE], ['chorus', CHORUS], ['chorus2', CHORUS], ['outro', OUTRO],
];

let bar = 1;
let prev = null;
const sections = {};
for (const [name, prog] of form) {
  sections[name] = bar;
  prog.forEach((sym, i) => {
    const t = c.bar(bar + i);
    const ch = parseChord(sym);
    const voic = voiceLead(prev, sym, { low: 55, high: 76 });
    prev = voic;
    const bassNote = ch.bass !== null ? 36 + ((ch.bass - 36 % 12 + 120) % 12) : 36 + ((ch.root + 12) % 12);
    const full = name === 'chorus' || name === 'chorus2';
    const light = name === 'intro';
    const root = bassNote < 36 ? bassNote + 12 : bassNote;

    // 코드 반주: 팝 스트럼 리듬 (인트로는 쉼)
    if (!light) {
      const vel = full ? 88 : 76;
      [[0, 1.5], [1.5, 0.5], [2, 1.5], [3.5, 0.5]].forEach(([o, d], k) => chords.chord(t + o, d * 0.95, null, vel - (k % 2) * 8, { voicing: voic, strum: 0.012 }));
    }
    // 아르페지오: 인트로·벌스 전체, 코러스에서는 8분 → 16분 느낌으로 더 촘촘히
    arpeggio(arp, t, bpb, voic.concat(voic[0] + 12), full ? [0, 2, 1, 3, 2, 3, 1, 2] : [0, 1, 2, 3, 2, 1, 2, 1], 0.5, full ? 74 : 68);
    // 패드: 인트로·코러스·아웃트로
    if (name !== 'verse') pad.chord(t, bpb, null, full ? 62 : 54, { voicing: voic.map((p) => p - 12 + 12) });
    // 베이스
    const bv = full ? 98 : 88;
    if (light) bass.add(t, bpb * 0.95, root, 80);
    else {
      bass.add(t, 1.5, root, bv);
      bass.add(t + 2, 1, root, bv - 10);
      bass.add(t + 3, 0.5, root + 7 > 52 ? root - 5 : root + 7, bv - 20);
      bass.add(t + 3.5, 0.5, root, bv - 14);
    }
  });
  bar += prog.length;
}

// 멜로디 — 벌스(8마디)
let t = c.bar(sections.verse);
t = melody.seq(t, 'E4:1 G4:1 C5:1.5 B4:.5 | D5:1 B4:1 G4:2 | C5:1 B4:.5 A4:.5 E4:1.5 A4:.5 | A4:1 G4:.5 F4:.5 G4:2', 86);
t = melody.seq(t, 'E4:1 G4:1 C5:1 E5:1 | D5:1.5 B4:.5 G4:2 | C5:1 A4:1 E5:2 | F5:1 E5:.5 D5:.5 C5:2', 90);
// 코러스 (두 번)
const chorusMel = 'C5:1 C5:.5 D5:.5 F5:2 | E5:1 D5:1 B4:2 | G4:1 B4:1 E5:1.5 D5:.5 | C5:1.5 B4:.5 A4:2 | C5:1 C5:.5 D5:.5 F5:1 A5:1 | G5:1 F5:.5 E5:.5 D5:2 | E5:2 D5:1 C5:1 | C5:3 r:1';
melody.seq(c.bar(sections.chorus), chorusMel, 96);
melody.seq(c.bar(sections.chorus2), chorusMel, 102);
// 보조 멜로디: 두 번째 코러스에서 3도 아래 하모니
counter.seq(c.bar(sections.chorus2), 'A4:1 A4:.5 B4:.5 D5:2 | C5:1 B4:1 G4:2 | E4:1 G4:1 B4:1.5 B4:.5 | A4:1.5 G4:.5 E4:2 | A4:1 A4:.5 B4:.5 D5:1 F5:1 | E5:1 D5:.5 C5:.5 B4:2 | C5:2 B4:1 G4:1 | E5:3 r:1', 74);
// 인트로·아웃트로 간단 선율
melody.seq(c.bar(sections.intro) + 2 * bpb, 'E5:2 D5:1 C5:1 | B4:2 A4:2', 70);
melody.seq(c.bar(sections.outro), 'A4:1 C5:1 D5:2 | E5:1 D5:1 B4:2 | C5:4 | C5:4', 78);

// 드럼
const kickSnare = { KICK: 'x.......x.x.....', SNARE: '....x.......x...', HAT: 'x.o.x.o.x.o.x.o.' };
const chorusKit = { KICK: 'x.....x.x.....o.', SNARE: '....x.......x...', HAT: 'x.o.x.o.x.o.x.o.', HAT_OPEN: '..............o.' };
const fill = { SNARE: '....g.g.x.x.xxxx', TOM_HI: '..........x.....', TOM_MID: '............x...', TOM_LO: '..............x.', KICK: 'x.......' };
for (let b = 0; b < 32; b++) {
  const tb = c.bar(b + 1);
  const name = b < 4 ? 'intro' : b < 12 ? 'verse' : b < 28 ? 'chorus' : 'outro';
  if (name === 'intro') { if (b >= 2) drumBar(drums, tb, { HAT: 'o...o...o...o...' }); continue; }
  if (name === 'outro') { if (b === 31) { drums.add(tb, 1, D.CRASH, 100); drums.add(tb, 1, D.KICK, 100); } else drumBar(drums, tb, kickSnare); continue; }
  const isFill = (b === 11 || b === 19 || b === 27);
  if (name === 'verse') drumBar(drums, tb, isFill ? { ...kickSnare, SNARE: '....x.......g.g.' } : kickSnare);
  else drumBar(drums, tb, isFill ? { HAT: 'x.o.x.o.' } : chorusKit);
  if (name === 'chorus' && (b === 12 || b === 20)) drums.add(tb, 2, D.CRASH, 105);
  if (isFill) drumBar(drums, tb + 2, { SNARE: 'x.x.xxxx', TOM_HI: '..x.....', TOM_LO: '....x.x.', KICK: 'x.......' });
  if (b === 11 || b === 19) drums.add(tb + 3.75, 0.25, D.SNARE, 112);
}
// 코러스 1이 시작되는 마디 / 코러스 2 시작에 크래시
drums.add(c.bar(sections.chorus), 2, D.CRASH, 110);
drums.add(c.bar(sections.chorus2), 2, D.CRASH, 110);
drums.add(c.bar(sections.outro), 2, D.CRASH, 95);

for (const [i, tr] of [melody, counter, chords, arp, pad, bass, drums].entries()) humanize(tr, { time: tr === drums ? 0.006 : 0.012, vel: tr === drums ? 4 : 5, seed: 7 + i });

const out = new URL('../../songs/demo-sunny-pop', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const song = c.save(decodeURIComponent(out));
console.log(`저장 완료: ${decodeURIComponent(out)}.json / .mid  (트랙 ${song.tracks.length}개)`);
