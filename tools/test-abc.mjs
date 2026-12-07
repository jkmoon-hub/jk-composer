// ABC 변환기 시험: node tools/test-abc.mjs
//  1) 이전에 수작업으로 만든 가을곡 ABC(yue2-test)와 비교  2) 코드·구간 자동 추정 정확도  3) ABC를 표준 규칙으로 다시 읽어 원래 음과 같은지(여러 조성)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSong } from './song-io.mjs';
import { normalizeSong } from '../app/js/score.js';
import { songToAbc, toMonophonic, keyInfo } from '../app/js/abc.js';
import { parseKey } from '../app/js/theory.js';
import { beatsPerBar, songBars } from '../app/js/analyze.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let fail = 0;
const ok = (cond, msg) => { console.log((cond ? '  ✔ ' : '  ✘ ') + msg); if (!cond) fail++; };

// ── 독립 ABC 읽기 (표준 규칙: 조표 + 마디 안 임시표 유지). 내보내기 코드와 별개로 짜서 서로 검증한다.
const SHARPS = ['F', 'C', 'G', 'D', 'A', 'E', 'B'], FLATS = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];
const MAJ = { C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, 'F#': 6, 'C#': 7, F: -1, Bb: -2, Eb: -3, Ab: -4, Db: -5, Gb: -6 };
const MIN = { A: 0, E: 1, B: 2, 'F#': 3, 'C#': 4, 'G#': 5, 'D#': 6, D: -1, G: -2, C: -3, F: -4, Bb: -5, Eb: -6 };
function sigOf(k) {
  const m = /^([A-G][#b]?)(m?)$/.exec(k); const n = (m[2] ? MIN : MAJ)[m[1]];
  if (n === undefined) throw new Error('K: 를 모르겠어요: ' + k);
  const s = {}; if (n > 0) SHARPS.slice(0, n).forEach((l) => (s[l] = 1)); else FLATS.slice(0, -n).forEach((l) => (s[l] = -1));
  return s;
}
const NATP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function parseAbc(abc, voice) {
  const lines = abc.split('\n'); const kline = lines.find((l) => l.startsWith('K:')).slice(2).trim(); const sig = sigOf(kline);
  const BAR = (() => { const m = /M:(\d+)\/(\d+)/.exec(abc); return (+m[1] * 32) / +m[2]; })();
  let cur = null, pos = 0; const raw = []; const barSums = []; const chordsSeen = [];
  for (const l of lines) {
    if (l.startsWith('V:')) { const nm = l.slice(2).trim().split(/\s+/)[0]; cur = nm; continue; }
    if (!cur || l.startsWith('%') || /^[A-Z]:/.test(l)) continue;
    for (const bar of l.split('|').filter((x) => x.trim().length)) {
      if (cur === voice) {
        const st = new Map(); let sum = 0; const re = /"([^"]*)"|(\^{1,2}|_{1,2}|=)?([A-Ga-g])([,']*)(\d*)(-?)|z(\d*)/g; let m;
        while ((m = re.exec(bar))) {
          if (m[1] !== undefined) { chordsSeen.push(m[1]); continue; }
          if (m[7] !== undefined || m[0][0] === 'z') { const d = m[7] ? +m[7] : 1; pos += d; sum += d; continue; }
          const acc = m[2], L = m[3], up = L === L.toLowerCase(); let oct = up ? 5 : 4;
          for (const c of m[4]) oct += c === "'" ? 1 : -1;
          const key = L.toUpperCase() + oct;
          let a = st.has(key) ? st.get(key) : sig[L.toUpperCase()] || 0;
          if (acc) { a = acc === '=' ? 0 : acc[0] === '^' ? acc.length : -acc.length; st.set(key, a); }
          const d = m[5] ? +m[5] : 1, p = (oct + 1) * 12 + NATP[L.toUpperCase()] + a;
          raw.push({ s: pos, du: d, p, tie: !!m[6] }); pos += d; sum += d;
        }
        barSums.push(sum);
      } else { /* 다른 보이스는 건너뜀 */ }
    }
  }
  const out = [];
  for (const e of raw) { const last = out[out.length - 1]; if (last && last.tie && last.p === e.p && last.s + last.du === e.s) { last.du += e.du; last.tie = e.tie; } else out.push({ ...e }); }
  return { notes: out.map((e) => ({ s: e.s, du: e.du, p: e.p })), barSums, BAR, chordsSeen };
}
const same = (a, b) => a.length === b.length && a.every((x, i) => x.s === b[i].s && x.du === b[i].du && x.p === b[i].p);

// ── 1) 수작업 ABC와 비교
console.log('\n[1] 가을곡 v3: 수작업 코드표·구간표를 넣고 이전 수작업 ABC와 비교');
const v3 = loadSong(path.join(ROOT, 'songs', '가을_품에_안기듯_v3.json'));
const MANUAL = { 1: 'C', 2: 'F', 3: 'C', 4: 'Em7', 5: 'F', 6: 'G', 7: 'C', 8: 'Am7', 9: 'Dm7', 10: 'G7', 11: 'Am7', 12: 'E7', 13: 'Dm7', 14: 'G7', 15: 'F', 16: 'G', 17: 'Em7', 18: 'Am7', 19: 'Dm7', 20: 'G7', 21: 'C', 22: 'F G7', 23: 'F', 24: 'G', 25: 'Em7', 26: 'Am7', 27: 'Dm7', 28: 'G7', 29: 'C', 30: 'F Fm', 31: 'C', 32: 'C' };
const manualChords = Array.from({ length: 32 }, (_, i) => MANUAL[i + 1]);
const manualSections = [['intro', 2], ['verse', 4], ['verse', 4], ['pre-chorus', 4], ['chorus', 8], ['chorus', 8], ['outro', 2]].map(([name, bars]) => ({ name, bars }));
const song1 = normalizeSong({ ...JSON.parse(JSON.stringify({ title: v3.title, bpm: v3.bpm, timeSig: v3.timeSig, key: v3.key, tracks: v3.tracks.map((t) => ({ ...t })) })), chords: manualChords, sections: manualSections });
const refAbc = fs.readFileSync(path.join(ROOT, 'yue2-test', 'ref', 'autumn_v3.abc'), 'utf8');
const r1 = songToAbc(song1, { mode: 'instrumental' });
const refLines = refAbc.trim().split('\n'), myLines = r1.abc.trim().split('\n');
ok(refLines.length === myLines.length, `줄 수 같음 (${refLines.length} / ${myLines.length})`);
let diffs = 0; const shown = [];
for (let i = 0; i < Math.max(refLines.length, myLines.length); i++) if (refLines[i] !== myLines[i]) { diffs++; if (shown.length < 6) shown.push(`  줄 ${i + 1}\n    수작업: ${refLines[i]}\n    변환기: ${myLines[i]}`); }
ok(diffs === 0, `수작업 ABC와 같은 줄 ${refLines.length - diffs}/${refLines.length}`);
if (diffs) console.log('  (차이 예시)\n' + shown.join('\n'));

// ── 2) 자동 추정 정확도
console.log('\n[2] 코드표·구간표를 안 줬을 때의 자동 추정');
const auto = songToAbc(normalizeSong({ ...JSON.parse(JSON.stringify({ title: v3.title, bpm: v3.bpm, timeSig: v3.timeSig, key: v3.key, tracks: v3.tracks.map((t) => ({ ...t })) })) }), { mode: 'instrumental' });
const norm = (s) => s.replace(/\s+/g, ' ');
let hit = 0; const miss = [];
manualChords.forEach((m, i) => { const a = auto.report.chords[i]; const m1 = norm(m).split(' ')[0]; const a1 = norm(a).split(' ')[0]; if (m1 === a1) hit++; else miss.push(`${i + 1}마디 ${m1}→${a1}`); });
console.log(`  마디 첫 코드 일치 ${hit}/32` + (miss.length ? '  (불일치: ' + miss.join(', ') + ')' : ''));
ok(hit >= 22, '첫 코드 일치율 69% 이상 (추정은 참고용)');
console.log('  자동 구간: ' + auto.report.sections.map((s) => `${s.name}(${s.start}~${s.start + s.bars - 1})`).join(' '));
console.log('  수작업 구간: intro(1~2) verse(3~6) verse(7~10) pre-chorus(11~14) chorus(15~22) chorus(23~30) outro(31~32)');

// ── 3) 역변환 시험: 여러 조성으로 옮겨 ABC → 다시 읽기
console.log('\n[3] 여러 조성에서 ABC를 다시 읽어 원래 음과 비교 (조표·임시표·붙임줄·마디 합계)');
const shifts = [0, 2, 3, 5, 6, -1, -2, -3, -4, 1, 7, -6];
for (const mode of ['instrumental', 'vocal']) for (const keySig of ['auto', 'C']) {
  let allOk = true, nSongs = 0, bad = '';
  for (const sh of shifts) {
    const kk = parseKey(v3.key); const newTonic = (kk.tonic + sh + 120) % 12;
    const tr = v3.tracks.map((t) => ({ ...t, notes: t.role === 'drums' ? [] : t.notes.map((n) => ({ ...n, p: n.p + sh })) }));
    const s = normalizeSong({ title: 't', bpm: v3.bpm, timeSig: v3.timeSig, key: parseKey(parseKey(v3.key).name) && `${['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'][newTonic]} major`, tracks: tr.map((t) => ({ name: t.name, role: t.role, patch: t.patch, notes: t.notes })) });
    const r = songToAbc(s, { mode, keySig, fill: false });
    const mel = s.tracks.find((t) => t.role === 'melody');
    const want = toMonophonic(mel.notes);
    const got = parseAbc(r.abc, mode === 'vocal' ? 'Vocal' : 'Ins');
    const sumsOk = got.barSums.every((x) => x === got.BAR);
    const eq = same(got.notes, want);
    nSongs++; if (!(sumsOk && eq)) { allOk = false; bad += ` ${sh}(K:${r.report.keyHeader}${sumsOk ? '' : ' 마디합계'}${eq ? '' : ' 음불일치 ' + got.notes.length + '/' + want.length})`; }
  }
  ok(allOk, `${mode} / 조표 ${keySig}: ${nSongs}개 조성 모두 일치` + (bad ? ' — 실패:' + bad : ''));
}
// 반음계 음이 많은 곡: 조성 밖 음·같은 마디의 샵/내추럴 반복
console.log('\n[4] 반음계·임시표 규칙 (같은 마디에서 A♭ 다음 A, 붙임줄로 마디를 넘는 A♭ 등)');
const tricky = normalizeSong({ title: 't', bpm: 100, key: 'C major', tracks: [{ name: 'm', role: 'melody', patch: 'piano', notes: [
  [0, 1, 'Ab4', 80], [1, 1, 'A4', 80], [2, 1, 'Ab4', 80], [3, 1, 'G#5', 80],       // 1마디: Ab → A(내추럴) → Ab → G#5
  [4, 6, 'Bb4', 80], [10, 1, 'B4', 80], [11, 1, 'F#4', 80], [12, 2, 'F4', 80], [14, 2, 'C#5', 80],   // Bb가 마디(4박)를 넘어 이어짐
  [16, 2, 'Eb4', 80], [18, 2, 'E4', 80], [20, 4, 'D#4', 80] ] }] });
for (const keySig of ['auto', 'C']) {
  const r = songToAbc(tricky, { mode: 'instrumental', keySig, fill: false });
  const got = parseAbc(r.abc, 'Ins'); const want = toMonophonic(tricky.tracks[0].notes);
  ok(same(got.notes, want) && got.barSums.every((x) => x === got.BAR), `반음계 곡 / 조표 ${keySig} — 음 ${got.notes.length}/${want.length}개 일치`);
}
const tr = songToAbc(tricky, { mode: 'instrumental', fill: false }); console.log('  예: ' + tr.abc.split('\n').filter((l) => /^[A-Za-z_^=]/.test(l) && !/^[VXTMLQK]:/.test(l)).slice(0, 3).join(' / '));

// ── 5) YuE2 요청 3종
console.log('\n[5] YuE2 요청 3종 (수작업 요청과 비교)');
const { buildRequests } = await import('../app/js/yue2.js');
const refReq = JSON.parse(fs.readFileSync(path.join(ROOT, 'yue2-test', 'ref', 'request_autumn_v3.json'), 'utf8'));
const reqs = buildRequests(song1, { seed: 2026, mood: 'warm and nostalgic autumn mood', id: 'autumn_v3' });
ok(reqs.length === 3 && reqs.map((r) => r.variant).join() === 'noarr,rearr,free', '3종: 노편곡·재편곡·완전자유');
ok(reqs[0].request.lyrics === refReq.lyrics, '가사 틀(구간 태그)이 수작업 요청과 같음');
ok(reqs[0].request.abc === refReq.abc, 'ABC가 수작업 요청의 ABC와 같음');
ok(reqs[0].request.cot === 'melody' && reqs[1].request.cot === 'melody' && reqs[2].request.cot === 'full' && reqs[0].request.seed === 2026 && reqs[0].request.cfg_scale === null, '기본 cot: 악보 있는 요청 melody · 완전자유 full, seed=2026, cfg_scale=null');
ok(buildRequests(song1, { cot: 'full', id: 'x' }).every((r) => r.request.cot === 'full'), 'opts.cot 를 주면 세 요청 모두 그 값');
ok(reqs[2].request.abc === null && reqs[1].request.abc === reqs[0].request.abc, '완전자유는 abc 없음, 재편곡은 같은 abc');
ok(new Set(reqs.map((r) => r.request.seed)).size === 3 && new Set(reqs.map((r) => r.request.id)).size === 3, '시드·id가 서로 다름');
ok(reqs.every((r) => /^Instrumental, no vocals/.test(r.request.style)), '가사 없는 곡은 스타일이 "Instrumental, no vocals"로 시작');
ok(new Set(reqs.map((r) => r.request.style)).size === 3, '스타일 문장 3종이 서로 다름');
console.log('  노편곡 스타일: ' + reqs[0].request.style);

// ── 6) 가사 입히기: 마디별 음절 슬롯 + 가사 검사 도구
console.log('\n[6] 가사 입히기 (음절 슬롯·가사 검사)');
const { slotCounts } = await import('../app/js/abc.js');
const { spawnSync } = await import('node:child_process');
const slots = slotCounts(song1);
ok(JSON.stringify(slots) === JSON.stringify([0, 0, 4, 3, 4, 4, 4, 4, 4, 3, 4, 4, 4, 3, 4, 4, 4, 3, 4, 4, 3, 3, 4, 4, 4, 3, 4, 4, 3, 3, 2, 1]), `마디별 음절 슬롯 32마디 (합계 ${slots.reduce((a, b) => a + b, 0)}음)`);
const tmpd = fs.mkdtempSync(path.join((await import('node:os')).tmpdir(), 'vocal-'));
const goodLy = fs.readFileSync(path.join(ROOT, 'lyrics', '가을_v3_ko_doc1_원문.txt'), 'utf8');
fs.writeFileSync(path.join(tmpd, 'good.txt'), goodLy);
fs.writeFileSync(path.join(tmpd, 'bad.txt'), goodLy.replace('이른 아침 바람결', '이른 아침 바람결이'));   // 7음절 줄을 8음절로
const runTool = (...a) => spawnSync('node', ['tools/yue2-vocal.mjs', 'songs/가을_품에_안기듯_v3.json', ...a, '--out', path.join(tmpd, 'q')], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
let rr = runTool('--lyrics', path.join(tmpd, 'good.txt'), '--names', 'g', '--id', 't');
ok(rr.status === 0 && /✔ 모든 줄/.test(rr.stdout) && !/⚠/.test(rr.stdout), '맞는 가사는 경고 없이 통과');
const rq = JSON.parse(fs.readFileSync(path.join(tmpd, 'q', 't', 'g', 'request.json'), 'utf8'));
ok(rq.cot === 'melody' && /^female vocal/.test(rq.style) && !/Instrumental/.test(rq.style) && rq.abc && /V: Vocal/.test(rq.abc) && /"C"z4G8E4G12A4/.test(rq.abc) && rq.lyrics.startsWith('[Intro]'), '요청: 보컬 스타일(연주곡 문구 없음)·가수 파트에 멜로디가 있는 악보·cot=melody');
rr = runTool('--lyrics', path.join(tmpd, 'bad.txt'), '--names', 'b', '--id', 't2');
ok(/⚠ 1건/.test(rr.stdout) && /8음절 \/ 멜로디 7음/.test(rr.stdout), '음절 수가 틀린 줄을 정확히 짚어 줌');
fs.rmSync(tmpd, { recursive: true, force: true });

console.log('\n' + (fail ? `❌ 실패 ${fail}건` : '✅ 모두 통과'));
process.exit(fail ? 1 : 0);
