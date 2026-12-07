// 가사 시각(ai-song-lyric-timing 결과) → 뮤직비디오 페이지용 lyrics_timing.json
//   node tools/mv-lyrics-data.mjs --timing lyric_timing.json --lyrics lyrics.txt --audio audio.mp3 --title "제목" --out lyrics_timing.json
// 결과: { title, duration, lines:[{ s, e, sec, text, syl:[시작 초…], units:[글자…] }] }
//   syl 와 units 는 길이가 같다. 한글은 글자 하나가 한 칸, 영어 낱말은 음절 어림 수만큼 칸을 차지하고
//   첫 칸에 낱말, 나머지 칸은 "" (뮤직비디오 BRIEF 형식에 영어 줄 처리를 더한 것, 2026-11-17).
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { parseLyricSections, engWord } from '../app/js/lyrics.js';

const args = process.argv.slice(2);
const opt = (n, d = '') => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const T = JSON.parse(fs.readFileSync(opt('timing'), 'utf8'));
const secs = parseLyricSections(fs.readFileSync(opt('lyrics'), 'utf8'));
const lyr = []; secs.forEach((s) => s.lines.forEach((t) => lyr.push({ sec: s.tag.toLowerCase(), text: t })));
const duration = +(+execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', opt('audio')], { encoding: 'utf8' }).trim()).toFixed(2);

function units(text) {
  const u = [];
  for (const w of text.trim().split(/\s+/)) {
    if (/[가-힣]/.test(w)) { for (const c of w) if (/[가-힣]/.test(c)) u.push(c); }
    else if (/[A-Za-z]/.test(w)) { const n = Math.max(1, engWord(w.replace(/['’]/g, ''))); u.push(w.replace(/[,.!?]+$/, '')); for (let k = 1; k < n; k++) u.push(''); }
  }
  return u;
}
const r2 = (x) => Math.round(x * 100) / 100;
const lines = T.lines.map((l, i) => {
  const L = lyr[l.src ?? i];   // 순서 모드 결과엔 src 가 없음(줄 번호 = 순서)
  const u = units(L.text);
  let syl = (l.starts || []).map(r2);
  if (syl.length !== u.length) syl = u.map((_, k) => r2(l.s + (l.e - l.s) * k / Math.max(1, u.length)));   // 길이가 다르면 고르게
  for (let k = 1; k < syl.length; k++) if (syl[k] < syl[k - 1]) syl[k] = syl[k - 1];                       // 항상 앞으로만
  return { s: r2(l.s), e: r2(l.e), sec: L.sec, text: L.text, syl, units: u };
});
const out = { title: opt('title'), duration, lines };
fs.writeFileSync(opt('out', 'lyrics_timing.json'), JSON.stringify(out, null, 1));
console.log(opt('title'), duration + '초', lines.length + '줄');
