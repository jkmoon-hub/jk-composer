// AI 곡 영상 기능 시험 (Node): node tools/test-aisong.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAbc } from '../app/js/abcnotes.js';
import { parseLyricSections, buildLyricLines, lineSyllables, lineTokens, lyricPlan, linesToText, textToLines, lineStatus, lyricBrief, setEngOverride, loadEngOverrides } from '../app/js/lyrics.js';
import { abcToSong, makeWarp, chordPitches } from '../app/js/aisong-core.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let fail = 0;
const ok = (c, m) => { console.log((c ? '  ✔ ' : '  ✘ ') + m); if (!c) fail++; };
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

console.log('[1] 악보 읽기');
const abc = parseAbc(rd('yue2-test/ref/free_song_score.abc'));
ok(abc.bars === 130 && abc.bpm === 70 && abc.barUnits === 8 && abc.unitsPerBeat === 4, `130마디·♩70·마디 8단위 (${abc.bars}·${abc.bpm}·${abc.barUnits})`);
ok(abc.voices.Vocal.length === 405, `가수 음 405개 (${abc.voices.Vocal.length}) — 붙임줄은 한 음으로 합침`);
ok(abc.sections.map((s) => s.name).join() === 'intro,verse,pre-chorus,chorus,interlude,verse,pre-chorus,chorus,outro', '구간 9개 순서');
ok(abc.slots.reduce((a2, b) => a2 + b, 0) === 405 && abc.slots.length === 130, '마디별 음 수 합 405');
const tie = parseAbc('X:1\nM:4/4\nL:1/8\nQ:1/4=120\nK:C\nV: Vocal\nc4-c4|d8|\n');
ok(tie.voices.Vocal.length === 2 && tie.voices.Vocal[0].du === 8 && tie.slots.join() === '1,1', '붙임줄(마디 안·같은 높이)이 한 음으로 합쳐짐');
const multi = parseAbc('X:1\nM:2/4\nL:1/16\nK:C\n% a\nV: Vocal\nZ4|c8|\nV: Ins\nZ4|c8|\n');
ok(multi.bars === 5 && multi.slots.join() === '0,0,0,0,1', 'Z4 = 4마디 쉼');
const acc = parseAbc('X:1\nM:4/4\nL:1/8\nK:A\nV: Vocal\nc2 ^c2 c2 =c2|c8|\n');
ok(acc.voices.Vocal.map((n) => n.p).join() === '73,73,73,72,73', 'A장조 조표(C♯)·마디 안 임시표 적용');

console.log('[2] 가사 배치');
const lyr = rd('lyrics/free_en_v2.txt');
const lines = buildLyricLines(abc, parseLyricSections(lyr));
ok(lines.length === 52 && lines.reduce((a2, l) => a2 + l.starts.length, 0) === 405, '영어 가사 52줄이 가수 음 405개를 빠짐없이 덮음');
ok(lines.every((l) => lineSyllables(l.text) === l.starts.length), '모든 줄의 음절 수 = 음 수');
ok(lines.every((l, i) => i === 0 || l.s >= lines[i - 1].s), '줄이 시간 순서');
const kabc = parseAbc(rd('yue2-out/autumn_doc1/std/score.abc'));
const klines = buildLyricLines(kabc, parseLyricSections(rd('lyrics/가을_v3_ko_doc1_원문.txt')));
ok(klines.length === 15 && klines.every((l) => lineSyllables(l.text) === l.starts.length), '한글 가사 15줄 음절 수 일치');
const tk = lineTokens('가을 품에 안겨 들어');
ok(tk.length === 8 && tk.every((t) => t.w === 1), '한글은 글자마다 1음절 토큰');
ok(lineTokens("Oh my heart's wide open, oh").map((t) => t.w).join() === '1,1,1,1,2,1', '영어는 낱말마다 음절 어림');

console.log('[3] 곡 구조·시간 대응표');
const song = abcToSong(abc, { title: 'Wild Heart', subtitle: 'AI 작곡' });
ok(song.tracks.length === 2 && song.tracks[0].notes.length === 405 && song.bars === 130, '보컬·반주 두 트랙, 130마디');
ok(song.timeSig[0] === 2 && song.timeSig[1] === 4 && song.abcChords.length > 10 && song.abcChords[0].label === 'A', '박자 2/4, 코드 기호 그대로');
const w = makeWarp([{ t: 0, off: -0.5 }, { t: 100, off: -1 }, { t: 200, off: -1 }]);
ok(Math.abs(w.fwd(50) - 49.25) < 1e-9 && Math.abs(w.fwd(300) - 299) < 1e-9, 'fwd: 점 사이는 직선, 바깥은 끝값');
ok([0, 12.3, 77.7, 150, 250].every((x) => Math.abs(w.inv(w.fwd(x)) - x) < 1e-6), 'inv(fwd(x)) = x');

console.log('[5] 가사 편집 로직');
const plan = lyricPlan(abc);
ok(plan.map((s) => s.lines.length).join() === '0,8,7,8,3,8,7,11,0' && plan.map((s) => s.rests).join() === '5,0,1,0,1,0,1,1,4', '구간별 노래하는 줄 수(쉬는 2마디는 줄에서 뺌)');
ok(plan[2].lines.map((l) => l.slots).join() === '6,6,6,5,7,7,5', '프리코러스 줄별 음절 수 6·6·6·5·7·7·5');
const parsed = textToLines(plan, lyr);
ok(parsed.extra === 0 && linesToText(plan, parsed.rows).trim() === lyr.trim(), '가사 파일 → 줄 → 글 왕복이 똑같음');
const blank = parsed.rows.map((r) => r.slice()); blank[1][2] = '';
const bt = linesToText(plan, blank), back = textToLines(plan, bt).rows;
ok(bt.includes('?') && back[1][2] === '' && back[1][3] === parsed.rows[1][3], '가운데 빈 줄은 ? 로 적고 읽을 땐 빈 줄로 — 뒤 줄이 밀리지 않음');
const flat = textToLines(plan, 'one two' + String.fromCharCode(10) + 'three');
ok(flat.rows[1][0] === 'one two' && flat.rows[1][1] === 'three', '태그 없이 붙여넣은 줄은 노래하는 줄 자리에 순서대로');
const tagged = textToLines(plan, '[Chorus]' + String.fromCharCode(10) + 'hello');
ok(tagged.rows[3][0] === 'hello' && tagged.rows[1][0] === '', '일부 구간만 있으면 태그가 같은 구간을 찾아 채움');
ok(lineStatus('', 5).st === 0 && lineStatus("Hold my hand, I'm free", 5).st === 1 && lineStatus('Hold my hand', 5).st === 2, '줄 상태: 비어 있음·맞음·틀림');
setEngOverride('free', 2); ok(lineSyllables('free') === 2, '낱말 음절 수 고침이 적용됨'); loadEngOverrides({}); ok(lineSyllables('free') === 1, '고침 해제');
const br = lyricBrief(plan, { title: 'Wild Heart', key: 'A', bpm: 70, lang: 'en' });
ok(br.includes('| `[Verse]` 16마디 | 8 | 9 · 11 · 11 · 10 · 11 · 9 · 11 · 10 |') && br.includes('가사 없음'), '의뢰문에 줄별 음절 수 표가 들어감');

console.log('[3b] 코드 화음·추정 악기');
ok(chordPitches('A').join() === '57,61,64' && chordPitches('F#m').join() === '54,57,61' && chordPitches('Bm7').join() === '59,62,66,69' && chordPitches('Cmaj7').join() === '48,52,55,59' && chordPitches('Esus4').join() === '52,57,59', '코드 기호 → 화음 (A·F#m·Bm7·Cmaj7·Esus4)');
const rich = abcToSong(abc, { title: 'x', chords: true });
ok(rich.tracks.length === 3 && rich.tracks[2].notes.length > 100 && abcToSong(abc, { title: 'x' }).tracks.length === 2, '코드 트랙은 chords=true 일 때만 추가');
console.log('[3c] 한영 혼합 가사(Velvet Signal)');
{
  const vabc = parseAbc(songToAbcText());
  function songToAbcText() { return fs.readFileSync(path.join(ROOT, 'ai-songs', '..', 'yue2-queue-velvet', 'velvet', 'ko_orig', 'score.abc'), 'utf8'); }
  const vplan = lyricPlan(vabc);
  ok(vplan.map((x) => x.tag).join() === 'Intro,Verse,Pre-Chorus,Chorus,Interlude,Verse,Pre-Chorus,Chorus,Bridge,Pre-Chorus,Chorus,Outro', '구간 12개 순서(곡 파일의 sections)');
  for (const f of ['velvet_ko_mix_원문.txt', 'velvet_ko_mix_가창.txt', 'velvet_en.txt']) {
    const rows = textToLines(vplan, rd('lyrics/' + f)).rows;
    const bad = vplan.flatMap((x, i) => x.lines.map((l, k) => [rows[i][k], l.slots])).filter(([t, n]) => lineSyllables(t) !== n);
    ok(bad.length === 0 && rows.flat().every(Boolean), `${f}: 모든 줄 음절 수 일치`);
  }
  ok(lineSyllables('Velvet signal, velvet signal, 느껴지지 너도') === 14 && lineTokens("Don't be shy, 내게 네 신호를 줘").map((t) => t.w).join() === '1,1,1,1,1,1,1,1,1,1', '한영 혼합 줄 음절 수·토큰');
}
console.log('[4] 패키지');
for (const id of ['wild-heart', 'autumn-std', 'autumn-sing']) {
  const dir = path.join(ROOT, 'ai-songs', id);
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')), sync = JSON.parse(fs.readFileSync(path.join(dir, 'sync.json'), 'utf8'));
  ok(fs.existsSync(path.join(ROOT, meta.audio)) && sync.stats.top1 >= 0.8 && sync.points.length >= 3, `${id}: 음원 있음 · 맞춤 점검 1위 ${(sync.stats.top1 * 100).toFixed(0)}% (≥80%)`);
  const ex = JSON.parse(fs.readFileSync(path.join(dir, 'extras.json'), 'utf8'));
  ok(ex.drums.length > 50 && ex.bass.length > 50 && ex.stats.use.bass && ex.bass.every((n) => n.e > n.s && n.p >= 28 && n.p <= 55), `${id}: 추정 악기 있음 (드럼 ${ex.drums.length}·베이스 ${ex.bass.length}, 베이스 뿌리음 일치 ${(ex.stats.bassRootMatch.rate * 100).toFixed(0)}%)`);
}
console.log('[6] 5인조 멤버 배분·믹스');
{
  const asg = JSON.parse(rd('lyrics/velvet5_멤버배분.json'));
  const cabc = parseAbc(rd('yue2-out/velvet-compose/c_girl_s2028/score.abc'));
  const cplan = lyricPlan(cabc);
  ok(asg.sections.length === cplan.length && asg.sections.every((x, i) => x.lines.length === cplan[i].lines.length), '배분표의 구간·줄 수가 악보의 노래 줄과 같음 (50줄)');
  const ids = new Set(asg.members.map((m) => m.id));
  ok(asg.sections.every((x) => x.lines.every((l) => ids.has(l.lead) && (l.with || []).every((w) => ids.has(w)))), '모든 줄의 주인공·겹침 멤버가 정의된 멤버');
  const lead = {}; asg.sections.forEach((x) => x.lines.forEach((l) => { lead[l.lead] = (lead[l.lead] || 0) + 1; }));
  ok(['M', 'S1', 'S2', 'B', 'R'].every((k) => lead[k] > 0), `다섯 멤버 모두 주인공인 줄이 있음 (${JSON.stringify(lead)})`);
  const meta = JSON.parse(rd('ai-songs/velvet5/meta.json')), mem = JSON.parse(rd('ai-songs/velvet5/members.json'));
  ok(meta.lines === 50 && mem.members.length === 5 && fs.existsSync(path.join(ROOT, meta.audio)), '패키지 velvet5: 줄 50개·멤버 5명·믹스 음원 있음');
  const rep = JSON.parse(rd('yue2-out/velvet5-mix/mix_report.json'));
  ok(rep.lines === 50 && rep.segments.length >= 20 && rep.segments.every((g) => Math.abs(g.offsetBacking) < 1.5 && Math.abs(g.offsetMember) < 1.5), `믹스 보고: 줄 50·보컬 구간 ${rep.segments.length}개·어긋남 보정값 정상 범위`);
}
console.log(fail ? `\n❌ ${fail}건 실패` : '\n✅ 모두 통과');
process.exit(fail ? 1 : 0);
