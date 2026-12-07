// K-팝 댄스 데모 — 새 'kpop' 컨셉(808 베이스·킥에 펌핑하는 신스·레이어 드럼)과 compose-lib의 trapHats / hatRoll / keyChange 사용 예.
// 실행: JK-COMPOSER 폴더에서  node tools/demos/kpop-pulse.mjs   → songs/kpop-pulse-demo.json + .mid
import { Composer, D, drumBar, arpeggio, chordPitches, parseChord, humanize, hatRoll, trapHats, keyChange } from '../compose-lib.mjs';

const c = new Composer({ title: 'K-Pop Pulse (데모)', bpm: 124, key: 'A minor', concept: 'kpop',
  brief: '인트로4 · 벌스8 · 프리코러스4(마지막 박 비움) · 코러스8 · 브레이크2 · 마지막 코러스8(+2 전조) · 아웃트로2' });
const mel = c.track('멜로디', 'melody');
const ctr = c.track('스탭', 'counter');
const chd = c.track('코드', 'chords');
const pad = c.track('패드', 'pad');
const arp = c.track('아르페지오', 'arp');
const bas = c.track('808 베이스', 'bass');
const drm = c.track('드럼', 'drums');

const VERSE = ['Am', 'F', 'C', 'G'];
const PRE = ['Dm', 'Em', 'F', 'G'];
const CHORUS = ['F', 'G', 'Am', 'C', 'F', 'G', 'Am', 'Am'];
// 섹션: [시작 마디, 코드 진행]
const sections = [
  ['intro', 1, [...VERSE]], ['verse', 5, [...VERSE, ...VERSE]], ['pre', 13, PRE], ['chorus', 17, CHORUS],
  ['break', 25, ['Am', 'Am']], ['chorus2', 27, CHORUS], ['outro', 35, ['F', 'Am']],
];

const rootNote = (sym) => { let p = parseChord(sym).root + 24; if (p < 33) p += 12; return p; };
const vel = (strong, weak) => (i) => (i % 2 === 0 ? strong : weak);

for (const [name, bar0, prog] of sections) {
  prog.forEach((sym, i) => {
    const t = c.bar(bar0 + i);
    const tones = chordPitches(sym, 3);
    const hi = chordPitches(sym, 4);
    const loud = name === 'chorus' || name === 'chorus2';
    // 패드: 마디 전체 화음
    if (name !== 'break') chordPitches(sym, 3).forEach((p) => pad.add(t, 4, p, name === 'intro' ? 56 : 62));
    // 코드: 코러스는 엇박 스탭, 벌스·프리는 성긴 두 번
    if (loud) for (const b of [0.5, 1.5, 2.5, 3.5]) hi.forEach((p) => chd.add(t + b, 0.4, p, 82));
    else if (name === 'verse' || name === 'pre') for (const b of [0, 2.5]) tones.forEach((p) => chd.add(t + b, b === 0 ? 2 : 1.2, p, 66));
    // 아르페지오: 8분 (벌스부터)
    if (name !== 'break' && name !== 'outro') arpeggio(arp, t, 4, hi, [0, 1, 2, 1, 2, 3, 2, 1], 0.5, loud ? 74 : 62);
    // 808 베이스: 인트로 앞 2마디·브레이크 제외하고 킥 패턴에 맞춰
    const rp = rootNote(sym);
    if (name === 'intro' && i < 2) { /* 베이스 없음 */ }
    else if (name === 'break') { bas.add(t, 2, rp, 105); bas.add(t + 2.5, 1.5, rp, 95); }
    else {
      bas.add(t, 1.25, rp, 108); bas.add(t + 1.5, 0.5, rp, 92); bas.add(t + 2, 1, rp, 100);
      bas.add(t + 3.25, 0.5, rp + (loud ? 12 : 0), 90);
    }
  });
}

// ── 멜로디 (한 마디마다 코드 구성음이 강박에 오도록)
const V = ['E5:1 E5:.5 D5:.5 C5:1 r:1', 'C5:1 C5:.5 D5:.5 E5:1.5 r:.5', 'G5:1 E5:.5 E5:.5 D5:1 C5:1', 'D5:1.5 B4:.5 D5:1 r:1'];
const V2 = [...V.slice(0, 3), 'D5:1 E5:1 G5:2'];
const PR = ['D5:1 F5:1 A5:1 F5:1', 'E5:1 G5:1 B5:1 G5:1', 'F5:1 A5:1 C6:1 A5:1', 'D6:1 B5:1 G5:1 r:1'];
const CH = ['A5:1.5 A5:.5 G5:.5 A5:.5 C6:1', 'B5:1.5 B5:.5 A5:.5 B5:.5 D6:1', 'C6:1.5 C6:.5 B5:.5 C6:.5 E6:1', 'G5:1 E5:.5 G5:.5 C6:2'];
const CH_A = [...CH, ...CH.slice(0, 2), 'C6:1 B5:.5 A5:.5 E5:2', 'A5:2 r:2'];
let t = c.bar(5);
for (const m of [...V, ...V2]) t = mel.seq(t, m, 90, { accent: 6, legato: 0.92 });
t = c.bar(13);
for (const m of PR) t = mel.seq(t, m, 88, { accent: 5, legato: 0.95 });
t = c.bar(17);
for (const m of CH_A) t = mel.seq(t, m, 98, { accent: 6, legato: 0.92 });
t = c.bar(27);
for (const m of CH_A) t = mel.seq(t, m, 100, { accent: 6, legato: 0.92 });
mel.seq(c.bar(35), 'A5:4 | r:4', 90);
// 코러스 후반 보조(스탭): 마디 끝 두 번
for (const bar0 of [17, 27]) for (let i = 0; i < 8; i++) { const sym = CHORUS[i]; const p = chordPitches(sym, 4); ctr.add(c.bar(bar0 + i) + 3, 0.4, p[2], 80); ctr.add(c.bar(bar0 + i) + 3.5, 0.4, p[1], 76); }

// ── 드럼
const kickFour = 'x...x...x...x...', kickVerse = 'x.....x.x.....x.', backbeat = '....x.......x...';
for (const [name, bar0, prog] of sections) {
  prog.forEach((_, i) => {
    const bar = bar0 + i, t0 = c.bar(bar);
    const loud = name === 'chorus' || name === 'chorus2';
    if (name === 'intro') {
      if (i >= 2) trapHats(drm, t0, { base: 'eighth', roll: 0.1, rest: 0.05, seed: bar, vel: [78, 50] });
      if (i === 3) drumBar(drm, t0, { KICK: 'x...x...x.x.x.x.' });
    } else if (name === 'verse') {
      drumBar(drm, t0, { KICK: kickVerse, SNARE: backbeat, CLAP: backbeat });
      trapHats(drm, t0, { base: 'eighth', roll: 0.25, rest: 0.12, seed: bar });
    } else if (name === 'pre') {
      if (i < 3) { drumBar(drm, t0, { KICK: kickFour, SNARE: backbeat, CLAP: backbeat }); trapHats(drm, t0, { base: 'sixteenth', roll: 0.3, seed: bar }); }
      else { hatRoll(drm, t0, 3, { pitch: D.SNARE, div: 4, from: 50, to: 118, accel: true, seed: bar }); } // 마지막 박은 비운다(롤이 3박까지만)
    } else if (loud) {
      drumBar(drm, t0, { KICK: kickFour, SNARE: backbeat, CLAP: backbeat });
      trapHats(drm, t0, { base: 'sixteenth', roll: 0.25, rest: 0.1, open: 0.35, seed: bar });
      if (i === 0) drm.add(t0, 2, D.CRASH, 108);
    } else if (name === 'break') {
      drumBar(drm, t0, { KICK: 'x.......x.......' });
      if (i === 1) hatRoll(drm, t0 + 2, 2, { pitch: D.SNARE, div: 4, from: 60, to: 120, accel: true, seed: bar });
    } else if (name === 'outro') {
      if (i === 0) { drumBar(drm, t0, { KICK: kickFour, SNARE: backbeat }); drm.add(t0, 2, D.CRASH, 105); } else drm.add(t0, 4, D.CRASH, 95);
    }
  });
}
for (const [tr, seed] of [[mel, 1], [ctr, 2], [chd, 3], [arp, 4]]) humanize(tr, { time: 0.006, vel: 4, seed });

// 마지막 코러스부터 +2 반음 전조 (드럼 제외)
keyChange(c, 27, 2);

const song = c.save('songs/kpop-pulse-demo');
console.log(`저장: songs/kpop-pulse-demo.json / .mid  (${song.tracks.length}트랙, 음표 ${song.tracks.reduce((a, t) => a + t.notes.length, 0)}개)`);
