// 5인조 믹서 — 멤버별 곡에서 분리한 보컬(stem)을 줄 배분표대로 구간마다 바꿔 끼우고, 후렴은 겹쳐서 한 곡으로 합친다.
//   node tools/yue2-mix.mjs --abc 공용악보.abc --assign 배분.json --stems yue2-out/velvet5-stems --takes yue2-out/velvet5 --out yue2-out/velvet5-mix
// 입력: 멤버별 보컬 stem(<stem>.vocals.flac), 반주(main_e.backing.flac), 배분표(tools/yue2-assign.mjs), 각 곡의 원본(어긋남 측정용 audio.flac)
// 방법: ① 각 멤버 곡이 공용 악보에 얼마나 어긋났는지(tools/ai-song-align.mjs)를 구간마다 읽어 같은 악보 시각을 맞춘다 — 기준은 반주 곡(main_e).
//       ② 줄(악보 2마디)마다 주인공 보컬을 그대로, 겹침 멤버는 작은 소리로 얹는다. 연속된 줄이 같은 멤버면 이어 붙여 이음매를 줄인다.
//       ③ 멤버마다 목소리 크기를 맞추고(말하는 구간의 평균 세기), 이음매에는 짧은 페이드를 둔다. 좌우 위치: 서브1 왼쪽, 서브2 오른쪽.
// 한계: 분리된 보컬의 잔향·반주 섞임, 이음매에서 들리는 소리 차이는 소리로 확인해야 한다. 반주는 한 곡의 것을 그대로 쓴다.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseAbc } from '../app/js/abcnotes.js';
import { lyricPlan } from '../app/js/lyrics.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d = '') => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const abcFile = opt('abc'), assignFile = opt('assign'), stemsDir = opt('stems'), takesDir = opt('takes'), outDir = opt('out', 'velvet5-mix');
if (!abcFile || !assignFile || !stemsDir || !takesDir) { console.error('사용법: node tools/yue2-mix.mjs --abc 악보.abc --assign 배분.json --stems 폴더 --takes 폴더 --out 폴더'); process.exit(1); }

const SR = 48000, PRE = 0.1, POST = 0.22, FADE_IN = 0.06, FADE_OUT = 0.18;
const NAME = opt('name', 'velvet5_mix');
// --base: 반주(<base>.backing.flac)를 쓰는 곡(take) 이름. 시간 기준도 이 곡. 기본 main_e(Velvet), Cotton Sky 는 main_c.
const BASE = opt('base', 'main_e');
// --gate: 악보의 가수 음 시간표로 멤버 보컬 stem 을 정리 — 음 사이(숨 쉬는 곳·구간 사이)의 소리를 낮춘다. 값은 음 사이 소리 크기 비율(기본 0.1, 1이면 끔).
const GATE = +opt('gate', 0.1);
const abc = parseAbc(fs.readFileSync(abcFile, 'utf8'));
const plan = lyricPlan(abc);
const assign = JSON.parse(fs.readFileSync(assignFile, 'utf8'));
const barSec = (60 / abc.bpm) * ((4 * abc.timeSig[0]) / abc.timeSig[1]);
const members = Object.fromEntries(assign.members.map((m) => [m.id, m]));
const PAN = { M: [1, 1], S1: [1, 0.6], S2: [0.6, 1], B: [0.85, 0.85], R: [0.95, 0.95], W: [0.9, 0.9] };
fs.mkdirSync(outDir, { recursive: true });

// ── 어긋남(음원 시각 − 악보 시각) 곡선
fs.mkdirSync(path.join(stemsDir, 'align'), { recursive: true });
const offCache = {};
function offFn(take) {
  if (offCache[take]) return offCache[take];
  const f = path.join(stemsDir, 'align', take + '.json');
  if (!fs.existsSync(f)) execFileSync(process.execPath, [path.join(ROOT, 'tools', 'ai-song-align.mjs'), '--audio', path.join(takesDir, take, 'audio.flac'), '--abc', abcFile, '--out', f], { stdio: 'pipe' });
  const pts = JSON.parse(fs.readFileSync(f, 'utf8')).points;
  return (offCache[take] = (t) => {
    if (t <= pts[0].t) return pts[0].off;
    for (let i = 1; i < pts.length; i++) if (t <= pts[i].t) { const a = pts[i - 1], b = pts[i], w = b.t === a.t ? 0 : (t - a.t) / (b.t - a.t); return a.off + (b.off - a.off) * w; }
    return pts[pts.length - 1].off;
  });
}

// ── 소리 읽기 (스테레오 float, 48kHz)
const readF32 = (file) => { const b = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', '2', '-ar', String(SR), '-'], { maxBuffer: 1 << 30 }); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const activeRms = (x) => { let s = 0, n = 0; for (let i = 0; i < x.length; i += 2) { const v = (Math.abs(x[i]) + Math.abs(x[i + 1])) / 2; if (v > 0.02) { s += v * v; n++; } } return Math.sqrt(s / Math.max(1, n)); };

const backing = readF32(path.join(stemsDir, BASE + '.backing.flac'));
const out = Float32Array.from(backing);          // 최종 출력(반주 + 보컬)
const vocal = new Float32Array(backing.length);   // 보컬만 따로 쌓는다(반주를 보컬에 맞춰 살짝 낮추기 위해)
const stems = {}, rms = {};
for (const m of assign.members) { stems[m.id] = readF32(path.join(stemsDir, m.stem + '.vocals.flac')); rms[m.id] = activeRms(stems[m.id]); }
const refRms = rms.M;
console.log('목소리 크기(말하는 구간 평균): ' + assign.members.map((m) => `${m.name} ${rms[m.id].toFixed(3)}`).join(' · ') + `  → 메인 기준으로 맞춤`);

// ── 구간 목록 만들기: 멤버별로 (악보 시각 start~end, 소리 크기) , 같은 크기로 이어진 줄은 합침
const per = Object.fromEntries(assign.members.map((m) => [m.id, []]));
// 함께 겹치는 멤버(코러스·화음)의 소리 크기: 주인공 1.0 에 대한 비율. 기본 0.12 (약 −18dB씩, 셋이 겹쳐도 합쳐서 주인공의 약 3분의 1). --layer 로 바꾼다.
const LAYER = +opt('layer', 0.12);       // 0 이면 겹침 없이 주인공만
// --duck: 보컬이 나올 때 반주를 낮추는 정도(0~1, 기본 0.25 ≈ 최대 −2.5dB). 0 이면 끔.
const DUCK = +opt('duck', 0.25);
const GAIN_WITH = { B: LAYER * 1.1, S1: LAYER, S2: LAYER, R: LAYER * 0.8, M: LAYER, W: LAYER * 1.1 };
let nLines = 0;
plan.forEach((sec, si) => {
  const asec = assign.sections[si];
  if (!asec) return;
  sec.lines.forEach((line, li) => {
    const a = asec.lines[li]; if (!a) return;
    nLines++;
    const m0 = (sec.start - 1 + line.bar0) * barSec, m1 = m0 + 2 * barSec;
    const add = (id, g) => { const arr = per[id], last = arr[arr.length - 1]; if (last && Math.abs(last.end - m0) < 1e-6 && last.g === g) last.end = m1; else arr.push({ start: m0, end: m1, g }); };
    add(a.lead, 1.0);
    if (LAYER > 0) for (const w of a.with || []) add(w, GAIN_WITH[w] ?? 0.55);
  });
});

// ── 가수 음 시간표 게이트 (악보 시각 10ms 단위: 음 시작 −0.08초 ~ 끝 +0.25초는 열림, 나머지는 GATE 비율, 부드럽게 여닫음)
const gateStep = 0.01, gateN = Math.ceil((abc.bars * barSec + 2) / gateStep);
const gateArr = new Float32Array(gateN).fill(GATE);
for (const n of abc.voices.Vocal || []) {
  const t0 = (n.s / abc.unitsPerBeat) * (60 / abc.bpm), t1 = ((n.s + n.du) / abc.unitsPerBeat) * (60 / abc.bpm);
  for (let k = Math.max(0, Math.floor((t0 - 0.08) / gateStep)); k <= Math.min(gateN - 1, Math.ceil((t1 + 0.25) / gateStep)); k++) gateArr[k] = 1;
}
{ let sm = gateArr[0]; const up = 1 - Math.exp(-gateStep / 0.02), dn = 1 - Math.exp(-gateStep / 0.12); for (let k = 0; k < gateN; k++) { sm += (gateArr[k] - sm) * (gateArr[k] > sm ? up : dn); gateArr[k] = sm; } }
const gateAt = (mt) => { const x = mt / gateStep, k = Math.floor(x); if (k < 0 || k >= gateN - 1) return GATE; return gateArr[k] * (1 - (x - k)) + gateArr[k + 1] * (x - k); };
let eAll = 0, eGapRaw = 0;   // 점검: 멤버 stem 소리 에너지 중 음 사이에 있던 비율

// ── 섞기
const offB = offFn(BASE);
const report = [];
let nSeg = 0;
for (const m of assign.members) {
  const offM = offFn(m.stem), pan = PAN[m.id] || [1, 1], norm = refRms / rms[m.id], src = stems[m.id];
  for (const seg of per[m.id]) {
    const a = seg.start - PRE, b = seg.end + POST, mid = (a + b) / 2;
    // 출력(반주 곡) 위치는 상수, 멤버 곡에서 읽는 위치는 악보 시각마다 어긋남을 따라 연속으로 움직인다(긴 후렴을 혼자 이끄는 멤버의 서서히 변하는 어긋남도 이음매 없이 맞춘다)
    const len = Math.round((b - a) * SR), ob = Math.round((a + offB(mid)) * SR);
    const nS = src.length / 2;
    let tmPos = 0;
    for (let j = 0; j < len; j++) {
      const io = ob + j;
      if ((j & 255) === 0) tmPos = (a + j / SR + offM(a + j / SR)) * SR - j;     // 이 구간에서 읽는 위치 − j (256샘플마다 갱신)
      const rp = tmPos + j, i0 = Math.floor(rp), fr = rp - i0;
      if (io < 0 || io * 2 + 1 >= out.length || i0 < 0 || i0 + 1 >= nS) continue;
      const t = j / SR, fin = Math.min(1, t / FADE_IN), fout = Math.min(1, (b - a - t) / FADE_OUT), env = Math.max(0, Math.min(fin, fout));
      const mt = a + j / SR, gt = GATE >= 1 ? 1 : gateAt(mt);
      const g0 = seg.g * norm * env, g = g0 * gt;
      { const e2 = (src[i0 * 2] * g0) ** 2; eAll += e2; if (gt < 0.5) eGapRaw += e2; }
      vocal[io * 2] += (src[i0 * 2] * (1 - fr) + src[(i0 + 1) * 2] * fr) * g * pan[0];
      vocal[io * 2 + 1] += (src[i0 * 2 + 1] * (1 - fr) + src[(i0 + 1) * 2 + 1] * fr) * g * pan[1];
    }
    nSeg++;
    report.push({ member: m.name, musicStart: +a.toFixed(2), musicEnd: +b.toFixed(2), gain: seg.g, offsetMember: +offM(mid).toFixed(2), offsetBacking: +offB(mid).toFixed(2) });
  }
}
// 반주 낮추기: 보컬 세기(0.12초 부드럽게)가 클수록 반주를 줄인다 — 가사가 반주에 묻히지 않게
{
  const win = Math.round(0.01 * SR), n = Math.floor(out.length / 2 / win);
  const env = new Float32Array(n);
  for (let k = 0; k < n; k++) { let m = 0; for (let j = k * win * 2; j < (k + 1) * win * 2; j++) m = Math.max(m, Math.abs(vocal[j])); env[k] = m; }
  let sm = 0; const a = 1 - Math.exp(-0.01 / 0.12);                       // 부드럽게 따라가는 필터(약 0.12초)
  for (let k = 0; k < n; k++) { sm += (env[k] - sm) * a; env[k] = Math.min(1, sm / 0.2); }   // 0.2 이상이면 최대로 낮춤
  for (let k = 0; k < n; k++) { const g = 1 - DUCK * env[k]; for (let j = k * win * 2; j < (k + 1) * win * 2; j++) out[j] = backing[j] * g + vocal[j]; }
  for (let j = n * win * 2; j < out.length; j++) out[j] = backing[j] + vocal[j];
}
let peak = 0; for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
const scale = peak > 0.95 ? 0.95 / peak : 1;
if (scale < 1) for (let i = 0; i < out.length; i++) out[i] *= scale;
if (GATE < 1) console.log(`악보 기반 정리: 멤버 보컬 stem 소리 에너지의 ${(eGapRaw / eAll * 100).toFixed(0)}%가 가수 음 사이에 있었음 → ${GATE} 배로 낮춤`);
console.log(`줄 ${nLines}개 · 보컬 구간 ${nSeg}개 · 최고 세기 ${peak.toFixed(2)}${scale < 1 ? ` → ${(20 * Math.log10(scale)).toFixed(1)}dB 낮춤` : ''}`);

const input = Buffer.from(out.buffer, out.byteOffset, out.byteLength);
for (const [ext, codec] of [['flac', ['-c:a', 'flac']], ['mp3', ['-c:a', 'libmp3lame', '-b:a', '192k']]]) {
  const r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', '-', ...codec, path.join(outDir, `${NAME}.${ext}`)], { input, maxBuffer: 1 << 28 });
  if (r.status) { console.error(String(r.stderr)); process.exit(1); }
}
fs.writeFileSync(path.join(outDir, `${NAME === 'velvet5_mix' ? 'mix' : NAME}_report.json`), JSON.stringify({ lines: nLines, segments: report, peak, scale }, null, 1) + '\n');
console.log(`저장: ${path.join(outDir, NAME + '.flac')} (+ .mp3) · 길이 ${(out.length / 2 / SR).toFixed(1)}초`);
