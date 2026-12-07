// "Hyper Gravity" — 하이퍼팝/EDM 오리지널 (에스파 같은 분위기), GeneralUser GS 사운드폰트에 맞춘 악기 구성
// F minor, 130 BPM, 32마디: 인트로4 · 벌스8(하프타임 랩 훅) · 프리4(빌드업) · 코러스8 · 브레이크4 · 파이널4
// 악기는 GM 번호 기준: 81 Saw Lead · 62 Synth Brass · 90 Polysynth · 80 Square Lead · 89 Warm Pad · 38 Synth Bass 1 · 드럼 킷 25(TR-808, 없으면 표준 킷)
import { fileURLToPath } from 'node:url';
import { Composer, D, drumBar, voiceLead, parseChord, parsePitch, humanize } from '../compose-lib.mjs';

const c = new Composer({ title: 'Hyper Gravity', bpm: 130, key: 'F minor', concept: 'edm',
  brief: '에스파 같은 하이퍼팝. GeneralUser GS 사운드폰트로 연주하기 좋게 GM 악기 중심. 벌스 미니멀(하프타임), 프리코러스 빌드업, 코러스에서 터지게.' });
const bpb = c.beatsPerBar;
const melody = c.track('리드 보컬 훅', 'melody', { patch: 'lead-saw' });          // GM 81 Saw Lead
const counter = c.track('신스 브라스 더블', 'counter', { patch: 'stab' });          // GM 62 Synth Brass 1
const chords = c.track('폴리신스 스탭', 'chords', { patch: 'supersaw' });           // GM 90 Polysynth
const arp = c.track('스퀘어 아르페지오', 'arp', { patch: 'lead-chip' });            // GM 80 Square Lead
const pad = c.track('워엄 패드', 'pad', { patch: 'pad-warm' });                     // GM 89 Warm Pad
const bass = c.track('신스 베이스', 'bass', { patch: 'bass-synth' });                // GM 38 Synth Bass 1
const drums = c.track('드럼', 'drums', { patch: 'kit-808' });                       // 드럼 킷 25 (TR-808)

const PROG = [
  'Fm', 'Fm', 'Db', 'Eb',                                    // 1-4 인트로
  'Fm', 'Fm', 'Db', 'Db', 'Fm', 'Fm', 'Cm', 'C',             // 5-12 벌스
  'Db', 'Eb', 'Fm', 'C',                                     // 13-16 프리코러스
  'Db', 'Eb', 'Fm', 'Fm', 'Db', 'Eb', 'Cm', 'C',             // 17-24 코러스
  'Db', 'Db', 'Eb', 'Eb',                                    // 25-28 브레이크
  'Fm', 'Db', 'Eb', 'Fm',                                    // 29-32 파이널
];
const sec = (b) => (b <= 4 ? 'intro' : b <= 12 ? 'verse' : b <= 16 ? 'pre' : b <= 24 ? 'drop' : b <= 28 ? 'brk' : 'fin');

let prev = null;
PROG.forEach((sym, i) => {
  const b = i + 1, t = c.bar(b), s = sec(b), heavy = s === 'drop' || s === 'fin';
  const v = voiceLead(prev, sym, { low: 55, high: 74 }); prev = v;
  const root = 36 + parseChord(sym).root;
  const hit = (o, d, vel) => v.forEach((p, k) => chords.add(t + o, d, p, vel - (k ? 4 : 0)));
  // 폴리신스 스탭
  if (b === 32) hit(0, 4, 100);
  else if (heavy) [[0, 0.5, 94], [0.75, 0.25, 70], [1.5, 0.5, 86], [2, 0.25, 74], [2.75, 0.25, 70], [3.25, 0.5, 88]].forEach(([o, d, vv]) => hit(o, d, vv));
  else if (s === 'pre') for (let k = 0; k < 8; k++) hit(k * 0.5, 0.35, 62 + (b - 13) * 7 + (k % 2 ? -6 : 4));
  // 패드
  if (s !== 'verse') v.forEach((p) => pad.add(t, b === 32 ? 4 : 3.95, p - 12, heavy ? 56 : s === 'brk' ? 62 : 50));
  // 스퀘어 아르페지오 (16분 스타카토)
  if (s !== 'verse' && b !== 32) {
    const ps = [...v.map((p) => p + 12), v[0] + 24], pat = [0, 2, 1, 3, 2, 3, 1, 2, 0, 1, 2, 1, 3, 2, 1, 3];
    const vel = heavy ? 70 : s === 'pre' ? 66 : s === 'brk' ? 50 : 56;
    for (let k = 0; k < 16; k++) { if (s === 'brk' && k % 2) continue; arp.add(t + k * 0.25, 0.18, ps[pat[k] % ps.length], vel + (k % 4 === 0 ? 8 : k % 2 ? -8 : 0)); }
  }
  // 신스 베이스
  const bv = heavy ? 8 : 0;
  if (b <= 2) { /* 인트로 앞부분은 베이스 없이 */ }
  else if (s === 'intro') bass.add(t, 3.95, root, 80);
  else if (b === 32) bass.add(t, 4, root, 100);
  else if (s === 'brk') bass.add(t, 3.95, root, 78);
  else if (b === 16) [[0, 0.5, 0], [0.5, 0.5, 0], [1, 0.5, 0], [1.5, 0.5, 0], [2, 1.5, 0]].forEach(([o, d, st]) => bass.add(t + o, d, root + st, 96));
  else [[0, 0.75, 0, 98], [0.75, 0.25, 0, 78], [1.5, 0.5, 0, 90], [2, 0.5, 12, 84], [2.5, 0.5, 0, 92], [3, 0.25, 0, 76], [3.25, 0.25, 0, 70], [3.5, 0.5, 7, 82]].forEach(([o, d, st, vv]) => bass.add(t + o, d, root + st, vv + bv));
  // 드럼
  if (b >= 3 && s === 'intro') drumBar(drums, t, { HAT: 'x.x.x.x.x.x.x.x.' }, { normal: 64 });
  else if (s === 'verse') {
    drumBar(drums, t, { KICK: 'x..x..x...x.....', SNARE: '........x.......', CLAP: '........o.......', HAT: 'xoxoxoxoxoxoxoxo' }, { normal: 56, accent: 92 });
    if (b === 12) { drums.notes = drums.notes.filter((n) => !(n[0] >= t + 3)); for (let k = 0; k < 4; k++) drums.add(t + 3 + k * 0.25, 0.25, 38, 80 + k * 10); }
  } else if (s === 'pre') {
    if (b === 13) drumBar(drums, t, { KICK: 'x...x...x...x...', SNARE: '....x.......x...', HAT: 'x.x.x.x.x.x.x.x.' });
    else if (b === 14) drumBar(drums, t, { KICK: 'x...x...x...x...', SNARE: '....x...x...x...', HAT: 'x.x.x.x.x.x.x.x.' });
    else if (b === 15) drumBar(drums, t, { KICK: 'x...x...x...x...', SNARE: '....x.x.x.x.xxxx', HAT: 'xxxxxxxxxxxxxxxx' }, { normal: 70 });
    else drumBar(drums, t, { SNARE: 'oooooooooooo....', KICK: 'x.......' });                 // 마지막 박은 비워 드롭 직전 정적
  } else if (heavy && b !== 32) {
    drumBar(drums, t, { KICK: 'x..x..x.x..x..x.', SNARE: '....x.......x...', CLAP: '....o.......o...', HAT: 'xoxoxoxoxoxoxoxo', HAT_OPEN: '..o...o...o...o.' }, { normal: 60, accent: 96 });
    if (b === 17 || b === 29) drums.add(t, 2, D.CRASH, 112);
    if (b === 24) { drums.notes = drums.notes.filter((n) => !(n[0] >= t + 3)); for (let k = 0; k < 4; k++) drums.add(t + 3 + k * 0.25, 0.25, 38, 84 + k * 8); }
  } else if (s === 'brk') {
    if (b === 28) drumBar(drums, t, { KICK: 'x.......', SNARE: 'oooooooooooooxxx' });
    else drumBar(drums, t, { KICK: 'x.......', SNARE: '........x.......', HAT: '..x...x...x...x.' }, { normal: 60 });
  } else if (b === 32) { drums.add(t, 4, D.CRASH, 118); drums.add(t, 1, D.KICK, 116); }
});

// ── 멜로디 (강박은 코드톤, 벌스는 스타카토 16분 랩 훅, 코러스는 점음표 싱코페이션)
const M = (bar, text, v, leg = 0.82) => melody.seq(c.bar(bar), text, v, { accent: 8, legato: leg });
M(3, 'r:2 C5:.25 C5:.25 F5:.5 Eb5:.5 C5:.5 | Ab4:2 r:2', 70);
M(5, [
  'r:.5 F4:.25 F4:.25 Ab4:.5 C5:.5 Ab4:.5 r:.5 F4:.25 F4:.25 C5:.5',
  'r:.5 C5:.25 C5:.25 Eb5:.5 C5:.5 Ab4:.5 r:.5 Ab4:.25 Ab4:.25 F4:.5',
  'r:.5 Db5:.25 Db5:.25 Ab4:.5 F4:.5 Ab4:.5 r:.5 F4:.25 F4:.25 Ab4:.5',
  'r:.5 F4:.25 F4:.25 Ab4:.5 Db5:.5 Bb4:.5 r:.5 Ab4:.25 Ab4:.25 F4:.5',
  'r:.5 F5:.25 F5:.25 C5:.5 Ab4:.5 C5:.5 r:.5 Eb5:.25 Eb5:.25 C5:.5',
  'r:.5 Ab4:.25 Ab4:.25 C5:.5 F5:.5 Eb5:.5 r:.5 C5:.25 C5:.25 Ab4:.5',
  'r:.5 G4:.25 G4:.25 C5:.5 Eb5:.5 C5:.5 r:.5 G4:.25 G4:.25 Eb4:.5',
  'r:.5 E4:.25 E4:.25 G4:.5 C5:.5 G4:.5 r:1.5',
].join(' | '), 82);
M(13, [
  'Ab4:.5 Ab4:.5 Db5:.5 Db5:.5 F5:1 Eb5:.5 Db5:.5',
  'Bb4:.5 Bb4:.5 Eb5:.5 Eb5:.5 G5:1 F5:.5 Eb5:.5',
  'C5:.5 C5:.5 F5:.5 F5:.5 Ab5:1 G5:.5 F5:.5',
  'E5:.25 E5:.25 E5:.25 E5:.25 G5:.5 r:.5 G5:.25 G5:.25 G5:.25 G5:.25 G5:1',
].join(' | '), 90);
const H = {
  db: 'Ab5:.75 F5:.25 Db5:.5 F5:.5 Ab5:1 Bb5:.5 Ab5:.5',
  eb: 'G5:.75 Eb5:.25 Bb4:.5 Eb5:.5 G5:1 Ab5:.5 G5:.5',
  fm: 'F5:.75 C5:.25 Ab4:.5 C5:.5 F5:1 G5:.5 Ab5:.5',
};
M(17, [
  H.db, H.eb, H.fm, 'C6:1.5 Ab5:.5 F5:1 r:1',
  'Ab5:.75 F5:.25 Db5:.5 F5:.5 Ab5:1 Db6:1', 'G5:.75 Eb5:.25 Bb4:.5 Eb5:.5 Bb5:1 G5:1',
  'C5:.5 Eb5:.5 G5:1 Eb5:.5 C5:.5 G4:1', 'E5:.5 G5:.5 C6:1 r:.5 G5:.25 G5:.25 E5:.5 r:.5',
].join(' | '), 100);
M(25, 'Ab5:2 F5:1 Db5:1 | F5:2 Ab4:2 | Bb5:2 G5:1 Eb5:1 | G5:1 r:.5 G5:.25 G5:.25 Bb5:1 r:1', 80);
M(29, [H.fm, H.db, H.eb, 'C5:.5 C5:.5 F5:3'].join(' | '), 104);

// ── 신스 브라스 더블: 코러스·파이널에서 멜로디를 한 옥타브 아래로 겹침
for (const n of melody.notes) {
  const bar = Math.floor(n[0] / bpb + 0.01) + 1;
  if ((bar >= 17 && bar <= 24) || bar >= 29) counter.add(n[0], n[1], parsePitch(n[2]) - 12, Math.max(50, n[3] - 22));
}

[melody, counter, chords, arp, pad, bass, drums].forEach((tr, i) => humanize(tr, { time: tr === drums ? 0.003 : 0.006, vel: tr === drums ? 4 : 5, seed: 51 + i }));
const out = fileURLToPath(new URL('../../songs/hyper-gravity', import.meta.url));
const song = c.save(out);
console.log(`저장 완료: ${out}.json / .mid (트랙 ${song.tracks.length}개)`);
