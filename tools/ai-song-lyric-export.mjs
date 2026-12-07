// 가사 + 가사 타이밍 자료를 따로 내보낸다 — 사람이 보는 표(md/csv), 자막(srt), 노래방 가사(lrc), 가사 글(txt).
//   node tools/ai-song-lyric-export.mjs --timing lyric_timing.json --lyrics 가사.txt --out 폴더 [--name stage-lights-f] [--title "Stage Lights"] [--lead 2.2]
// 시간은 두 가지로 낸다: 음원 기준(mp3·flac 에 맞춤) / 영상 기준(앞에 제목 화면 --lead 초가 붙은 폭포수 영상에 맞춤, 기본 2.2초).
import fs from 'node:fs';
import path from 'node:path';
import { parseLyricSections } from '../app/js/lyrics.js';

const args = process.argv.slice(2);
const opt = (n, d = '') => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const timingFile = opt('timing'), lyricFile = opt('lyrics'), outDir = opt('out'), name = opt('name', 'song'), title = opt('title', name), lead = +opt('lead', '2.2');
if (!timingFile || !lyricFile || !outDir) { console.error('사용법: node tools/ai-song-lyric-export.mjs --timing lyric_timing.json --lyrics 가사.txt --out 폴더 [--name 이름] [--title 제목] [--lead 2.2]'); process.exit(1); }

const T = JSON.parse(fs.readFileSync(timingFile, 'utf8'));
const secs = parseLyricSections(fs.readFileSync(lyricFile, 'utf8'));
// 가사 줄 목록(앱과 같은 순서): src = 0부터 센 가사 줄 번호
const lyr = []; secs.forEach((s) => s.lines.forEach((t) => lyr.push({ tag: s.tag, text: t })));
const rows = T.lines.map((l, i) => {
  const src = l.src ?? i;   // 순서 모드 결과엔 src 가 없음(줄 번호 = 순서, 2026-11-17)
  const L = lyr[src] || { tag: '', text: '' };
  return { src, tag: L.tag, text: L.text, s: l.s, e: l.e, ratio: l.ratio, starts: l.starts || [], ends: l.ends || [] };
});

const pad = (n, w = 2) => String(n).padStart(w, '0');
const mmss = (t) => `${pad(Math.floor(t / 60))}:${(t % 60).toFixed(2).padStart(5, '0')}`;
const lrcT = (t) => `[${pad(Math.floor(t / 60))}:${(t % 60).toFixed(2).padStart(5, '0')}]`;
const srtT = (t) => { const ms = Math.round(t * 1000); return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`; };

fs.mkdirSync(outDir, { recursive: true });
const w = (f, t) => fs.writeFileSync(path.join(outDir, f), t);

// 1) 가사 글(구간 표시 포함, 타이밍 없음)
w(`${name}_가사.txt`, `${title}\n\n` + secs.map((s) => `[${s.tag}]\n${s.lines.join('\n')}`).join('\n\n').replace(/\n{3,}/g, '\n\n') + '\n');

// 2) 타이밍 표(md) — 음원 기준 + 영상 기준
let md = `# ${title} — 가사 타이밍\n\n- 음원 시각 = 음원 파일(flac·mp3) 안에서의 시각, 영상 시각 = 폭포수 영상(앞에 제목 화면 ${lead}초)에서의 시각(= 음원 시각 + ${lead}).\n- 시각은 음성 인식(Whisper)으로 재서 줄 단위로 맞춘 값이라 ±0.3초 정도 오차가 있을 수 있어요.\n- 인식과 맞은 정도: 낮은 줄(80% 미만)은 소리와 글자가 조금 달라 시각이 덜 정확할 수 있어요.\n\n| # | 구간 | 가사 | 음원 시작 | 음원 끝 | 영상 시작 | 영상 끝 | 맞은 정도 |\n|---|---|---|---|---|---|---|---|\n`;
rows.forEach((r, i) => { md += `| ${i + 1} | ${r.tag} | ${r.text} | ${mmss(r.s)} | ${mmss(r.e)} | ${mmss(r.s + lead)} | ${mmss(r.e + lead)} | ${r.ratio != null ? Math.round(r.ratio * 100) + '%' : '-'} |\n`; });
w(`${name}_가사타이밍표.md`, md);

// 3) CSV (엑셀용, BOM)
const q = (v) => `"${String(v).replace(/"/g, '""')}"`;
w(`${name}_가사타이밍표.csv`, '﻿' + ['번호,구간,가사,음원시작(초),음원끝(초),영상시작(초),영상끝(초)', ...rows.map((r, i) => [i + 1, q(r.tag), q(r.text), r.s.toFixed(2), r.e.toFixed(2), (r.s + lead).toFixed(2), (r.e + lead).toFixed(2)].join(','))].join('\r\n') + '\r\n');

// 4) 자막(srt) — 음원용 / 영상용. 줄이 끝난 뒤 다음 줄 시작까지 화면에 남기지 않고 줄 구간만 보임
const srt = (off) => rows.map((r, i) => `${i + 1}\n${srtT(r.s + off)} --> ${srtT(r.e + off)}\n${r.text}\n`).join('\n');
w(`${name}_음원기준.srt`, srt(0));
w(`${name}_영상기준.srt`, srt(lead));

// 5) 노래방 가사(lrc) — 줄 단위, 음원 기준
w(`${name}_음원기준.lrc`, `[ti:${title}]\n[by:AI 작곡]\n` + rows.map((r) => `${lrcT(r.s)}${r.text}`).join('\n') + '\n');

// 6) 낱말 단위(글자) 시각 — 편집 프로그램·노래방 효과용 JSON
w(`${name}_글자시각.json`, JSON.stringify({ title, lead, note: 'starts/ends = 한글 음절마다 시작·끝(음원 기준 초). 영어 낱말은 음절 어림만큼 칸이 있음', lines: rows.map((r, i) => ({ no: i + 1, section: r.tag, text: r.text, start: +r.s.toFixed(2), end: +r.e.toFixed(2), starts: r.starts.map((x) => +x.toFixed(2)), ends: r.ends.map((x) => +x.toFixed(2)) })) }, null, 1) + '\n');

console.log(`내보냄: ${outDir}\n  줄 ${rows.length}개 · ${rows[0] ? mmss(rows[0].s) : '-'} ~ ${rows.length ? mmss(rows[rows.length - 1].e) : '-'} (음원 기준)`);
