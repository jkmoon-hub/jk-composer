// 현실감 음원 비교용 곡 — 악기마다 짧은 프레이즈를 차례로 연주한다.
// 앱의 🎼 사운드 창에서 "현실감 모드"를 껐다 켜며 같은 곡을 들어 비교하세요.
// 실행: JK-COMPOSER 폴더에서  node tools/demos/realistic-showcase.mjs  → songs/realistic-showcase.json + .mid
import { Composer, D, chordPitches, drumBar } from '../compose-lib.mjs';

const c = new Composer({ title: '현실감 음원 쇼케이스', bpm: 96, key: 'C major', concept: 'pop',
  brief: '악기마다 4마디씩: 피아노 · 전자피아노 · 어쿠스틱 기타 · 클린 기타 · 핑거베이스 · 업라이트 · 바이올린 · 첼로 · 스트링 · 플루트 · 클라리넷 · 트럼펫 · 호른 · 합창 · 오르간 · 비브라폰 · 오르골 · 드럼' });
const BAR = 4;
let bar = 1;
const next = (n = 4) => { const t = c.bar(bar); bar += n; return t; };

// 한 프레이즈: 느린 선율 + 마지막에 세게 친 음 (세기에 따른 음색 변화를 듣기 위해)
const MEL = (p0) => `${p0}:1 ${p0 + 4}:1 ${p0 + 7}:1.5 ${p0 + 5}:.5 | ${p0 + 4}:1 ${p0 + 2}:1 ${p0}:2 | ${p0 + 7}:.5 ${p0 + 9}:.5 ${p0 + 7}:1 ${p0 + 4}:1 ${p0 + 5}:1 | ${p0 + 4}:1 ${p0 + 2}:1 ${p0}:2`;
function phrase(track, patchName, role, p0, v = 78, { legato = 0.95 } = {}) {
  const t = next();
  const toks = MEL(p0).replace(/\|/g, ' ').split(/\s+/).filter(Boolean).map((s) => { const [p, d] = s.split(':'); return [+p, +d]; });
  let pos = t, i = 0;
  for (const [p, d] of toks) { track.add(pos, d * legato, p, v + (i === toks.length - 3 ? 22 : i % 3 === 0 ? 6 : 0)); pos += d; i++; }
}
function chords(track, p0, v = 70) {   // 4마디 화음 C Am F G
  const t = next();
  [['C', 0], ['Am', 1], ['F', 2], ['G', 3]].forEach(([sym, i]) => chordPitches(sym, 3).forEach((p) => track.add(t + i * 4, 3.9, p, v)));
}

const inst = [
  ['피아노', 'melody', 'piano', 60], ['전자피아노', 'melody', 'epiano', 60], ['어쿠스틱 기타', 'melody', 'guitar-ac', 55], ['클린 기타', 'melody', 'guitar-clean', 55],
  ['핑거 베이스', 'bass', 'bass-finger', 36], ['업라이트 베이스', 'bass', 'bass-upright', 36], ['바이올린', 'melody', 'violin', 67], ['첼로', 'melody', 'cello', 48],
  ['플루트', 'melody', 'flute', 72], ['클라리넷', 'melody', 'clarinet', 60], ['트럼펫', 'melody', 'trumpet', 64], ['호른', 'melody', 'horn', 55],
  ['비브라폰', 'melody', 'vibes', 60], ['오르골', 'melody', 'musicbox', 72],
];
for (const [name, role, patch, p0] of inst) { const tr = c.track(name, role, { patch, vol: 0.8 }); phrase(tr, patch, role, p0); }
// 화음 악기
for (const [name, role, patch] of [['스트링 앙상블', 'pad', 'strings'], ['합창', 'pad', 'choir'], ['오르간', 'chords', 'organ'], ['피아노 화음', 'chords', 'piano']]) {
  const tr = c.track(name, role, { patch, vol: 0.75 }); chords(tr, 0);
}
// 드럼: 킷마다 4마디 (킥·스네어·하이햇 + 마지막 마디 탐 필과 크래시)
for (const [name, kit] of [['드럼 (어쿠스틱)', 'kit-acoustic'], ['드럼 (록)', 'kit-rock'], ['드럼 (재즈 브러시)', 'kit-jazz'], ['드럼 (로파이)', 'kit-lofi']]) {
  const drm = c.track(name, 'drums', { patch: kit, vol: 0.75 });
  let t = next();
  for (let b = 0; b < 4; b++) {
    drumBar(drm, t, { KICK: 'x..o..x...o.x...', SNARE: '....x.......x...', HAT: 'x.x.x.x.x.x.x.x.' }, { accent: 110, normal: 78 });
    if (b === 3) { drm.add(t + 2, 0.25, 48, 90); drm.add(t + 2.5, 0.25, 45, 95); drm.add(t + 3, 0.25, 43, 100); drm.add(t + 3.5, 0.25, 41, 110); drm.add(t + 4, 1, D.CRASH, 105); }
    t += 4;
  }
}
const song = c.save('songs/realistic-showcase');
console.log(`저장: songs/realistic-showcase.json / .mid  (${song.tracks.length}트랙, 음표 ${song.tracks.reduce((a, x) => a + x.notes.length, 0)}개, ${bar + 3}마디)`);
