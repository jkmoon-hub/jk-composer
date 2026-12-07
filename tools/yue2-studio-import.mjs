// YuE2 Studio 에서 내보낸 곡 목록(yue2_songs.json, format "yue2-studio-songs/1")을 읽어 우리 서버용 요청 + 작업 zip 으로 바꾼다.
//   node tools/yue2-studio-import.mjs [--file yue2-jobs/yue2_songs.json] [--song stage-lights] [--out yue2-queue-studio] [--style "스타일 문장"] [--count 곡수] [--no-harmony] [--no-lora] [--lora id:세기] [--no-zip]
//   하모니·LoRA: Studio 에서 켠 값(requests.studio 의 harmony·adapters)을 그대로 서버 요청에 넣는다(2026-11-14 부터 서버가 적용, yue2-server/yue2_ext.py).
//     --no-harmony / --no-lora 로 끄고, --lora yue2-slider-kpop:0.6 처럼 바꿀 수 있음(작곡 ar 자리 세기).
//   --count: 파일의 variants 대신 이 개수만큼 만든다(최대 26, 시드는 연속).
//   --style: 곡 파일의 스타일 문장 대신 이 문장을 쓴다(파일은 그대로 둠). 실존 가수 이름은 쓰지 말고 분위기를 묘사할 것.
// 곡마다 settings.variants 개의 요청을 만든다(시드 = settings.seed + 0,1,2…, 이름 = <id>-a,b,c,d…). 요청은 곡의 requests.runpod({id,style,lyrics,cot,seed,abc,cfg_scale})를 그대로 쓴다.
// solver 는 우리 엔진 기본값(midpoint)과 같고, output_format·transpose 등 나머지 Studio 설정은 적용하지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d = '') => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
const STYLE = opt('style');
const file = path.resolve(ROOT, opt('file', 'yue2-jobs/yue2_songs.json')), only = opt('song'), outDir = path.resolve(ROOT, opt('out', 'yue2-queue-studio'));
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
if (!/^yue2-studio-songs\//.test(data.format || '')) { console.error('YuE2 Studio 곡 목록 형식이 아니에요: ' + data.format); process.exit(1); }
const songs = data.songs.filter((s) => !only || s.name === only);
if (!songs.length) { console.error('곡을 찾지 못했어요' + (only ? ': ' + only : '')); process.exit(1); }
fs.rmSync(outDir, { recursive: true, force: true, maxRetries: 15, retryDelay: 300 });
const made = [], notes = [];
const CATALOG = JSON.parse(fs.readFileSync(path.join(ROOT, 'yue2-server', 'adapter-catalog.json'), 'utf8')).adapters;
function harmonyOf(s) {
  if (args.includes('--no-harmony')) return null;
  const sh = s.requests && s.requests.studio && s.requests.studio.harmony;
  if (sh) return sh;
  const h = s.settings && s.settings.harmony;
  if (!h || !h.on) return null;
  const { on, ...rest } = h;
  return rest;
}
function adaptersOf(s) {
  if (args.includes('--no-lora')) return [];
  const ov = opt('lora');
  if (ov) { const [id, w] = ov.split(':'); return [{ id, scales: { ar: +(w || 1) } }]; }
  const sa = s.requests && s.requests.studio && s.requests.studio.adapters;
  if (sa) return sa;
  const l = s.settings && s.settings.lora;
  return l && l.on ? [{ id: l.id, scales: { ar: +l.ar || 1 } }] : [];
}
for (const s of songs) {
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(s.name)) { console.error('곡 이름이 올바르지 않아요: ' + s.name); process.exit(1); }
  const rq = (s.requests && s.requests.runpod) || {}, st = s.settings || {};
  const n = Math.max(1, Math.min(26, +opt('count') || +st.variants || 1)), base = Number.isInteger(+rq.seed) ? +rq.seed : +st.seed || 2026;
  for (let i = 0; i < n; i++) {
    const letter = 'abcdefghijklmnopqrstuvwxyz'[i], dir = path.join(outDir, s.name, letter);
    fs.mkdirSync(dir, { recursive: true });
    const req = { style: STYLE || rq.style || s.style, lyrics: rq.lyrics || s.lyrics, cot: rq.cot || st.cot || 'full', seed: base + i, abc: rq.abc || s.abc || null, cfg_scale: rq.cfg_scale ?? st.cfg_scale ?? null, id: `${rq.id ? rq.id.replace(/-[a-z]$/, '') : s.name}-${letter}` };
    const hm = harmonyOf(s), ads = adaptersOf(s);
    if (hm) req.harmony = hm;
    if (ads.length) req.adapters = ads;
    fs.writeFileSync(path.join(dir, 'request.json'), JSON.stringify(req, null, 2) + '\n');
    made.push(`${s.name}/${letter} (시드 ${req.seed}, cot ${req.cot}${req.harmony ? ', 하모니' : ''}${req.adapters ? ', LoRA ' + req.adapters.map((a) => a.id + ' ' + JSON.stringify(a.scales)).join('+') : ''})`);
  }
  const lic = adaptersOf(s).map((a) => { const c = CATALOG.find((x) => x.id === a.id); return !c ? `LoRA ${a.id}: 목록에 없음(서버에서 실패함)` : /NC/i.test(c.license || '') || /slider/.test(c.kind) ? `LoRA ${a.id}: 라이선스 ${c.license || 'CC-BY-NC-4.0(제작자 페이지)'} — 비상업 전용` : ''; }).filter(Boolean);
  notes.push(`${s.title || s.name}${STYLE ? ' (스타일 문장을 바꿔 씀)' : ''}: 아이디어 "${s.idea || ''}" · 프리셋 ${s.preset || '-'}${lic.length ? ' · ⚠ ' + lic.join(', ') : ''}`);
}
fs.writeFileSync(path.join(outDir, '조건표.md'), '# Studio 곡 → 서버 요청\n\n' + made.map((m, i) => `${i + 1}. ${m}`).join('\n') + '\n\n' + notes.join('\n') + '\n');
console.log(`Studio 곡 ${songs.length}개 → 요청 ${made.length}개 (${outDir})\n  ` + made.join('\n  ') + '\n' + notes.map((x) => '  ※ ' + x).join('\n'));
if (!args.includes('--no-zip')) console.log(execFileSync(process.execPath, [path.join(ROOT, 'tools', 'yue2-job.mjs'), '--queue', outDir], { encoding: 'utf8' }).split('\n').slice(0, 8).join('\n'));
