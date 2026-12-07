// 고른 악보 + 가사로 2단계(cot=melody) 요청을 시드·cfg 만 달리해 여러 개 만든다 — 스타일은 1단계에서 고른 조건의 request.json 에서 그대로 읽는다.
//   node tools/yue2-fit-variants.mjs --abc 악보.abc --lyrics 가사.txt --style-from yue2-out/<묶음>/<조건>/request.json
//        --variants "std_s2043:2043,std_cfg12:2043:1.2,std_s2045:2045" [--id rap-final] [--out yue2-queue-rap2]
// 변형 형식: 이름:시드[:cfg_scale].  음절 수는 tools/yue2-vocal.mjs --abc 로 먼저 점검할 것.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (n, d = '') => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const abcFile = opt('abc'), lyricFile = opt('lyrics'), styleFrom = opt('style-from'), variants = opt('variants'), id = opt('id', 'fit'), outDir = opt('out', 'yue2-queue-fit');
if (!abcFile || !lyricFile || !styleFrom || !variants) { console.error('사용법: node tools/yue2-fit-variants.mjs --abc 악보.abc --lyrics 가사.txt --style-from 요청.json --variants "이름:시드[:cfg],…"'); process.exit(1); }
const abc = fs.readFileSync(abcFile, 'utf8').replace(/\r\n/g, '\n');
const lyrics = fs.readFileSync(lyricFile, 'utf8').replace(/\r\n/g, '\n').trimEnd() + '\n';
const style = JSON.parse(fs.readFileSync(styleFrom, 'utf8')).style;
const bpm = Math.round(+(/Q:\s*1\/4\s*=\s*(\d+)/.exec(abc) || [0, 0])[1]);
const root = path.join(outDir, id);
fs.rmSync(root, { recursive: true, force: true, maxRetries: 15, retryDelay: 300 });
const made = [];
for (const v of variants.split(',')) {
  const [name, seed, cfg] = v.split(':');
  if (!/^[A-Za-z0-9_-]+$/.test(name) || !Number.isInteger(+seed)) { console.error('변형 형식이 올바르지 않아요: ' + v); process.exit(1); }
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'request.json'), JSON.stringify({ style, lyrics, cot: 'melody', seed: +seed, abc, cfg_scale: cfg ? +cfg : null, id: `${id}-${name}` }, null, 2) + '\n');
  made.push(`${name} (시드 ${seed}${cfg ? `, cfg ${cfg}` : ''})`);
}
fs.writeFileSync(path.join(root, 'score.abc'), abc);
fs.writeFileSync(path.join(root, 'lyrics.txt'), lyrics);
console.log(`2단계 요청 ${made.length}개 → ${root}${bpm ? ` · 악보 ${bpm}BPM` : ''}\n  스타일: ${style}\n  ` + made.join('\n  '));
