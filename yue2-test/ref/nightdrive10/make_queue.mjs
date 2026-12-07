// 깊은 밤 드라이브 시티팝 10곡 → YuE2 서버 요청 대기열
//   node yue2-test/ref/nightdrive10/make_queue.mjs <requests 폴더> <variants(1|2)> <out 대기열>
// 받은 요청은 10곡 모두 스타일 문장이 같아서(강변 드라이브) 곡마다 장면·악기·빠르기를 다르게 다듬는다.
// 공통 바탕(시티팝·로즈 피아노·슬랩 베이스·여성 보컬)은 Stage Lights f 가 좋았던 조합을 유지. 실존 가수 이름은 넣지 않음.
// 가사는 받은 그대로(공백·빈 줄만 정리). cot=full(모델이 직접 가락을 지음).
import fs from 'node:fs';
import path from 'node:path';

const [src, nv = '2', out] = process.argv.slice(2);
const BASE = 'Korean, Japanese city pop inspired';
const TAIL = 'smooth female vocal with soft stacked harmonies, glossy retro 80s production';
const STYLE = {
  '01-midnight-river': `${BASE}, autumn night drive along the river, warm Rhodes electric piano, groovy slap bass, clean funky guitar cutting chords, lush analog synth pads, mellow nostalgic urban night mood, ${TAIL}, 108 BPM`,
  '02-ocean-line': `${BASE}, dawn coastal highway by the sea, airy Rhodes electric piano, smooth fretless bass, bright clean guitar arpeggios, shimmering synth strings, gentle ocean breeze mood, open and free, ${TAIL}, 104 BPM`,
  '03-rainy-wiper': `${BASE}, rainy night drive with wipers, soft Rhodes electric piano, warm round bass, muted funky guitar, dreamy chorus synth pads, steady laid-back drum groove, wistful romantic rainy mood, ${TAIL}, 98 BPM`,
  '04-tune-in': `${BASE}, late night radio in the car, vintage Rhodes electric piano, groovy bass, clean funky guitar, warm analog synth pads, soft saxophone fills, intimate cozy late night mood, ${TAIL}, 100 BPM`,
  '05-golden-tunnel': `${BASE}, driving through an orange-lit tunnel, punchy Rhodes electric piano, driving slap bass, funky guitar cutting chords, bright brass stabs, sparkling synth arpeggios, uplifting energetic mood, ${TAIL}, 114 BPM`,
  '06-freeway': `${BASE}, driving alone on an empty freeway before dawn, Rhodes electric piano, tight groovy bass, clean guitar, wide analog synth pads, gated drums, free and confident solo drive mood, ${TAIL}, 116 BPM`,
  '07-goodbye-road': `${BASE}, bittersweet farewell drive, gentle Rhodes electric piano, soft fretless bass, clean guitar, warm string pads, slow groove, tender nostalgic and healing mood, ${TAIL}, 90 BPM`,
  '08-lovely-first-drive': `${BASE}, first date night drive, bright Rhodes electric piano, bouncy slap bass, cheerful funky guitar, sparkling bell synth, light brass, sweet fluttering romantic mood, ${TAIL}, 112 BPM`,
  '09-skyline': `${BASE}, hilltop view of the city night skyline, lush Rhodes electric piano, groovy bass, clean guitar, grand shimmering synth pads, soft strings, dreamy wonder and awe mood, ${TAIL}, 104 BPM`,
  '10-daybreak': `${BASE}, early morning drive home at daybreak, soft Rhodes electric piano, mellow bass, gentle clean guitar, airy synth pads, relaxed calm and hopeful mood, ${TAIL}, 96 BPM`,
};
const tidy = (t) => t.replace(/\r\n/g, '\n').split('\n').map((l) => l.trim().replace(/\s{2,}/g, ' ')).join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';

fs.rmSync(out, { recursive: true, force: true });
const rows = [];
for (const f of fs.readdirSync(src).filter((x) => x.endsWith('.json')).sort()) {
  const r = JSON.parse(fs.readFileSync(path.join(src, f), 'utf8'));
  const id = r.id;
  if (!STYLE[id]) throw new Error('스타일 없음: ' + id);
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) throw new Error('이름 오류: ' + id);
  for (let i = 0; i < +nv; i++) {
    const letter = 'ab'[i];
    const req = { style: STYLE[id], lyrics: tidy(r.lyrics), cot: 'full', seed: r.seed + i * 1000, abc: null, cfg_scale: null, id: `${id}-${letter}` };
    const dir = path.join(out, id, letter);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'request.json'), JSON.stringify(req, null, 2) + '\n');
    const lines = req.lyrics.split('\n').filter((l) => l && !l.startsWith('[')).length;
    rows.push(`| ${id}/${letter} | ${req.seed} | ${STYLE[id].match(/(\d+) BPM/)[1]} | ${lines} | ${STYLE[id].split(', ')[2]} |`);
  }
}
fs.writeFileSync(path.join(out, '조건표.md'), '# 깊은 밤 드라이브 10곡 → 서버 요청 (cot=full)\n\n| 요청 | 시드 | BPM | 가사 줄 | 장면 |\n|---|---|---|---|---|\n' + rows.join('\n') + '\n');
console.log(`요청 ${rows.length}개 → ${out}`);
