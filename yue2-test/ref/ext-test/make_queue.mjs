// 하모니·LoRA 비교 시험 대기열 — 예전에 만든 곡과 '같은 요청·같은 시드'에 기능만 더해서 차이를 본다.
//   node yue2-test/ref/ext-test/make_queue.mjs   → yue2-queue-ext/
import fs from 'node:fs';
import path from 'node:path';

const OUT = 'yue2-queue-ext';
const ND = 'yue2-out/nightdrive';
const rd = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const base = (p) => { const r = rd(p); return { style: r.style, lyrics: r.lyrics, cot: r.cot || 'full', seed: r.seed, abc: null, cfg_scale: null }; };
// Studio 내보내기에 들어 있던 시티팝 곡(friday-dusk·stage-lights)의 하모니 값
const H_CITY = { follow_lyrics: true, strength: 8, section_strength: 6, outside_bonus: 3 };
const jobs = [];
const add = (name, req, note) => jobs.push({ name, req: { ...req, id: name.replace(/\//g, '-') }, note });

// 1) 하모니: 예전에 악보에서 프리코러스를 빠뜨린 곡들
for (const s of ['02-ocean-line/a', '06-freeway/b', '10-daybreak/a', '07-goodbye-road/b'])
  add(`harmony/${s.replace('/', '-')}`, { ...base(`${ND}/${s}/request.json`), harmony: H_CITY }, `${s} 와 같은 요청·시드 + 하모니(구간 순서 강제·코드 다양성)`);
// 대조군: 기능 없이 똑같이 → 예전 결과와 악보가 똑같이 나오면, 다른 곡들의 차이는 기능 때문임이 확인됨
add('control/02-ocean-line-a', base(`${ND}/02-ocean-line/a/request.json`), '02-ocean-line/a 를 그대로 다시(재현성 확인)');
// 2) 코드 진행 지정(F#m 곡): 후렴·벌스 진행을 정해 줌
add('progression/01-midnight-river-a', { ...base(`${ND}/01-midnight-river/a/request.json`), harmony: { follow_lyrics: true, progressions: { chorus: ['Dmaj7', 'C#m7', 'Bm7', 'C#7'], verse: ['F#m7', 'Bm7', 'Dmaj7', 'C#7'] } } }, '01-midnight-river/a + 코드 진행 지정');
// 3) LoRA
const shine = base('yue2-out/shine/shine/a/request.json');
add('lora/shine-kpop', { ...shine, adapters: [{ id: 'yue2-slider-kpop', scales: { ar: 0.6 } }] }, 'Shine a(예전, 기능 없음)와 같은 요청·시드 + K-pop 슬라이더 0.6 (비상업 라이선스)');
add('lora/shine-studio', { ...shine, adapters: [{ id: 'yue2-slider-kpop', scales: { ar: 0.6 } }], harmony: { follow_lyrics: true, strength: 6, section_strength: 6 } }, 'Shine 을 Studio 설정 그대로(K-pop 0.6 + 하모니 6/6 + 구간 순서)');
const mr = base(`${ND}/01-midnight-river/a/request.json`);
add('lora/01-midnight-river-italo', { ...mr, style: 'italodisco, ' + mr.style, adapters: [{ id: 'yue2-1980s-italo-disco', scales: { nar: 1 } }] }, '01-midnight-river/a + 80년대 이탈로 디스코 음향 LoRA(소리만 바뀜, CC0) — 스타일 앞에 italodisco');

fs.rmSync(OUT, { recursive: true, force: true });
for (const j of jobs) {
  const d = path.join(OUT, j.name);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'request.json'), JSON.stringify(j.req, null, 2) + '\n');
}
fs.writeFileSync(path.join(OUT, '조건표.md'), '# 하모니·LoRA 비교 시험\n\n' + jobs.map((j, i) => `${i + 1}. ${j.name} (시드 ${j.req.seed}) — ${j.note}`).join('\n') + '\n');
console.log(jobs.map((j) => j.name).join('\n'));
