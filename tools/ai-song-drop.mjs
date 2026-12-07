// 완성된 믹스 위에 "빌드업 → (끊김) → 드롭"을 추가한다 — 보컬을 다시 분리하지 않고 소리만 얹는다.
//   node tools/ai-song-drop.mjs --in 믹스.flac --abc 악보.abc --events "lift@22:2,drop@78:4:1" --offset -0.05 --out 새믹스 [--level 1]
// 이벤트(쉼표로 여러 개): 종류@목표마디:빌드마디수[:끊는박수]
//   lift@22:2    — 22마디(후렴1 첫 마디) 직전 2마디 동안 라이저(올라가는 노이즈)만, 끊지 않고 22마디에 작은 크래시
//   drop@78:4:1  — 78마디 직전 4마디 라이저+스네어 롤, 마지막 1박은 소리를 끊고(브레이크), 78마디 첫 박에 서브 임팩트+크래시
// 마디 시각은 악보 기준, --offset 은 (음원 시각 − 악보 시각) 초(측정값, 기본 0).
// 한계: 소리를 못 들어서 레벨은 믹스의 평균 세기에 맞춘 값(--level 로 전체 세기 조절). 어울리는지는 귀로 확인.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { parseAbc } from '../app/js/abcnotes.js';

const args = process.argv.slice(2);
const opt = (n, d = '') => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const inFile = opt('in'), abcFile = opt('abc'), outBase = opt('out');
if (!inFile || !abcFile || !outBase) { console.error('사용법: node tools/ai-song-drop.mjs --in 믹스.flac --abc 악보.abc --events "drop@78:4:1" --out 새믹스'); process.exit(1); }
const SR = 48000, OFFSET = +opt('offset', 0), LEVEL = +opt('level', 1);
const abc = parseAbc(fs.readFileSync(abcFile, 'utf8'));
const beat = 60 / abc.bpm, barSec = beat * 4;
const events = opt('events', 'drop@78:4:1').split(',').map((s) => { const m = /^(lift|drop)@(\d+):(\d+)(?::(\d+))?$/.exec(s.trim()); if (!m) throw new Error('이벤트 형식: ' + s); return { kind: m[1], bar: +m[2], build: +m[3], gap: +(m[4] || 0) }; });

const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', inFile, '-f', 'f32le', '-ac', '2', '-ar', String(SR), '-'], { maxBuffer: 1 << 30 });
const x = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
const out = Float32Array.from(x), nS = x.length / 2;
let ss = 0, cnt = 0; for (let i = 0; i < x.length; i += 2) { const v = Math.abs(x[i]); if (v > 0.01) { ss += v * v; cnt++; } }
const RMS = Math.sqrt(ss / Math.max(1, cnt));                 // 믹스의 평균 세기(소리 있는 구간)
const A = RMS * LEVEL;
let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
const addAt = (t0, len, fn) => { const i0 = Math.round(t0 * SR); for (let j = 0; j < len; j++) { const i = i0 + j; if (i < 0 || i >= nS) continue; const [l, r] = fn(j / SR, j); out[i * 2] += l; out[i * 2 + 1] += r; } };

for (const ev of events) {
  const tDrop = (ev.bar - 1) * barSec + OFFSET, tBuild = tDrop - ev.build * barSec;
  const lenB = Math.round(ev.build * barSec * SR);
  // 라이저: 하이패스 노이즈(컷오프 600→9000Hz로 올라감) + 소리 크기가 점점 커짐, 좌우 따로 노이즈
  let yl = 0, yr = 0, pl = 0, pr = 0; const total = ev.build * barSec;
  addAt(tBuild, lenB, (t) => {
    const p = t / total, fc = 600 * Math.pow(15, p), a = 1 / (1 + 2 * Math.PI * fc / SR);
    const xl = rnd(), xr = rnd(); yl = a * (yl + xl - pl); yr = a * (yr + xr - pr); pl = xl; pr = xr;
    const g = A * (ev.kind === 'drop' ? 1.8 : 1.0) * Math.pow(p, 2.2);
    return [yl * g, yr * g];
  });
  if (ev.kind === 'drop') {
    // 스네어 롤: 마지막 2마디 — 앞 1마디는 8분음표, 뒤 1마디는 16분음표(점점 커짐)
    const hits = []; for (let k = 0; k < 8; k++) hits.push(tDrop - 2 * barSec + k * beat / 2); for (let k = 0; k < 16; k++) hits.push(tDrop - barSec + k * beat / 4);
    hits.forEach((th, k) => { const g = A * (0.25 + 0.75 * k / (hits.length - 1)); let y = 0, pv = 0; addAt(th, Math.round(0.13 * SR), (t) => { const e = Math.exp(-t / 0.035), xn = rnd(); y = 0.6 * (y + xn - pv); pv = xn; const tone = Math.sin(2 * Math.PI * 190 * t) * e * 0.5; const v = (y * e + tone) * g; return [v, v]; }); });
    // 끊김: 드롭 직전 gap 박만큼 믹스와 라이저를 뺀다(20ms 페이드)
    if (ev.gap > 0) { const g0 = tDrop - ev.gap * beat, i0 = Math.round(g0 * SR), i1 = Math.round(tDrop * SR), f = Math.round(0.02 * SR); for (let i = i0; i < i1 && i < nS; i++) { const k = Math.min(1, (i - i0) / f); const g = 1 - k; out[i * 2] = x[i * 2] * g; out[i * 2 + 1] = x[i * 2 + 1] * g; } }
    // 임팩트: 서브 사인(150→73.4Hz D2 로 내려가며 1.4초 감쇠) + 크래시(하이패스 노이즈 1.6초) + 킥 클릭
    let ph = 0; addAt(tDrop, Math.round(1.6 * SR), (t) => { const f = 73.4 + (150 - 73.4) * Math.exp(-t / 0.08); ph += 2 * Math.PI * f / SR; const v = (Math.sin(ph) * Math.exp(-t / 0.7) * 0.9 + (t < 0.01 ? 0.8 : 0)) * A * 1.6; return [v, v]; });
    let cl = 0, cr = 0, pcl = 0, pcr = 0; addAt(tDrop, Math.round(1.6 * SR), (t) => { const xl = rnd(), xr = rnd(); cl = 0.8 * (cl + xl - pcl); cr = 0.8 * (cr + xr - pcr); pcl = xl; pcr = xr; const e = Math.exp(-t / 0.45) * A * 0.7; return [cl * e, cr * e]; });
  } else {
    // 작은 크래시만(후렴 진입 표시)
    let cl = 0, cr = 0, pcl = 0, pcr = 0; addAt(tDrop, Math.round(1.2 * SR), (t) => { const xl = rnd(), xr = rnd(); cl = 0.8 * (cl + xl - pcl); cr = 0.8 * (cr + xr - pcr); pcl = xl; pcr = xr; const e = Math.exp(-t / 0.3) * A * 0.5; return [cl * e, cr * e]; });
  }
}
let peak = 0; for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
const sc = peak > 0.97 ? 0.97 / peak : 1; if (sc < 1) for (let i = 0; i < out.length; i++) out[i] *= sc;
const input = Buffer.from(out.buffer, out.byteOffset, out.byteLength);
fs.mkdirSync(path.dirname(outBase), { recursive: true });
for (const [ext, codec] of [['flac', ['-c:a', 'flac']], ['mp3', ['-c:a', 'libmp3lame', '-b:a', '192k']]]) {
  const r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', '-', ...codec, `${outBase}.${ext}`], { input, maxBuffer: 1 << 28 });
  if (r.status) { console.error(String(r.stderr)); process.exit(1); }
}
console.log(`이벤트 ${events.map((e) => `${e.kind}@${e.bar}(빌드${e.build}마디${e.gap ? `·끊김${e.gap}박` : ''}, ${((e.bar - 1) * barSec + OFFSET).toFixed(2)}초)`).join(', ')} · 믹스 평균 세기 ${RMS.toFixed(3)} · 최고 ${peak.toFixed(2)}${sc < 1 ? ` → ${(20 * Math.log10(sc)).toFixed(1)}dB 낮춤` : ''}`);
console.log('저장: ' + outBase + '.flac (+ .mp3)');
