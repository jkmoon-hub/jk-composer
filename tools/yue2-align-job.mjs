// 가사 정렬용 서버 작업 zip 만들기 — 곡 음원(작은 mp3 로 줄임) + 가사 + 서버 스크립트를 하나로 묶는다.
//   node tools/yue2-align-job.mjs --audio yue2-out/<…>/audio.flac --lyrics lyrics/가사.txt [--out yue2-jobs]
// 서버(RunPod)에서: cd /workspace && python -m zipfile -e <zip> . && (nohup bash yue2-server/run_align.sh > run_align.log 2>&1 &)
// 결과 /workspace/yue2_align_out.zip → 이 PC 에서 tools/ai-song-lyric-timing.mjs 로 줄별 시각을 만든다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { writeZip } from './zip-lite.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d = '') => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const audio = opt('audio'), lyrics = opt('lyrics'), outDir = path.resolve(opt('out', path.join(ROOT, 'yue2-jobs')));
if (!audio || !lyrics) { console.error('사용법: node tools/yue2-align-job.mjs --audio 음원.flac --lyrics 가사.txt'); process.exit(1); }
const mp3 = execFileSync('ffmpeg', ['-v', 'error', '-i', path.resolve(audio), '-ac', '2', '-ar', '44100', '-b:a', '128k', '-f', 'mp3', '-'], { maxBuffer: 1 << 28 });
const entries = [];
for (const f of ['align_lyrics.py', 'run_align.sh']) {
  const text = Buffer.from(fs.readFileSync(path.join(ROOT, 'yue2-server', f), 'utf8').replace(/\r\n/g, '\n'));
  entries.push({ name: 'yue2-server/' + f, data: text, mode: 0o755 });
}
entries.push({ name: 'align/audio.mp3', data: mp3 });
entries.push({ name: 'align/lyrics.txt', data: Buffer.from(fs.readFileSync(path.resolve(lyrics), 'utf8').replace(/\r\n/g, '\n')) });
fs.mkdirSync(outDir, { recursive: true });
const d = new Date(), p2 = (n) => String(n).padStart(2, '0');
const name = `yue2_align_${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.zip`;
const file = path.join(outDir, name);
fs.writeFileSync(file, writeZip(entries));
console.log(`가사 정렬 작업 묶음: ${file}  (${(fs.statSync(file).size / 1048576).toFixed(1)}MB, 음원 mp3 ${(mp3.length / 1048576).toFixed(1)}MB)`);
