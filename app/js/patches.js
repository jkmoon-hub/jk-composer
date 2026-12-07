// 악기(패치) 정의 — 순수 데이터. synth.js가 이 설명대로 소리를 만든다.
// 각 악기는 GM(General MIDI) 프로그램 번호를 가지고 있어서 MIDI로 내보낼 때 그대로 쓰인다.
//
// osc : [{w:파형('sine'|'square'|'sawtooth'|'triangle'|'wave:이름'), d:디튠(cent), g:음량, o:옥타브 이동}]
// amp : {a:어택초, d:감쇠초, s:서스테인비율, r:릴리즈초}
// filt: {type, f:기본 컷오프(Hz), q, env:필터 엔벨로프 양(Hz), ea:어택, ed:감쇠, kt:키 트래킹}
// fm  : {ratio, idx, decay}  첫 번째 오실레이터를 변조
// noise: {g, f, d, q}  발음 시 노이즈(숨소리·피크 소리)
// vib : {rate, depth(cent), delay}
// drive: 0~1 왜곡량
// glide: {from(반음), t(초)}  음이 시작할 때 from 반음 위에서 미끄러져 내려옴 (808 베이스)
// noSf : true  사운드폰트를 켜도 항상 내장 합성으로 연주 (808처럼 샘플보다 합성이 나은 소리)

export const WAVES = {
  piano: [1, 0.62, 0.38, 0.22, 0.14, 0.09, 0.05, 0.03],
  organ: [1, 0.9, 0.55, 0.4, 0.3, 0.25, 0.15, 0.1],
  strings: [1, 0.5, 0.33, 0.25, 0.2, 0.16, 0.14, 0.12, 0.1, 0.08, 0.06, 0.05],
  flute: [1, 0.18, 0.08, 0.03],
  clar: [1, 0, 0.45, 0, 0.28, 0, 0.16, 0, 0.09],
  brass: [1, 0.9, 0.8, 0.66, 0.5, 0.4, 0.3, 0.22, 0.15, 0.1],
  choir: [1, 0.6, 0.22, 0.38, 0.1, 0.12, 0.06, 0.03],
  pulse25: [0.9, 0.64, 0.3, 0, 0.18, 0.21, 0.13, 0, 0.1, 0.13, 0.08],
};

export const FAMILIES = ['건반', '기타', '베이스', '현악·합창', '관악', '신스', '타악·드럼'];

const P = (id, name, family, gm, spec) => ({ id, name, family, gm, spec });

export const PATCHES = [
  // ── 건반
  P('piano', '그랜드 피아노', '건반', 0, {
    osc: [{ w: 'wave:piano', g: 1 }, { w: 'triangle', g: 0.22, o: 1 }],
    amp: { a: 0.003, d: 2.2, s: 0.05, r: 0.28 }, filt: { type: 'lowpass', f: 3200, q: 0.4, env: 3500, ed: 0.8, kt: 0.6 },
  }),
  P('epiano', '일렉트릭 피아노', '건반', 4, {
    osc: [{ w: 'sine', g: 1 }, { w: 'triangle', g: 0.18, o: 1 }],
    fm: { ratio: 1, idx: 1.7, decay: 0.55 },
    amp: { a: 0.004, d: 1.6, s: 0.12, r: 0.3 }, filt: { type: 'lowpass', f: 4200, q: 0.3, env: 0, kt: 0.5 },
  }),
  P('organ', '오르간', '건반', 16, {
    osc: [{ w: 'wave:organ', g: 1 }, { w: 'sine', g: 0.5, o: -1 }],
    amp: { a: 0.008, d: 0.1, s: 1, r: 0.09 }, filt: { type: 'lowpass', f: 5000, q: 0.2, env: 0 },
    vib: { rate: 6.2, depth: 5, delay: 0.1 },
  }),
  P('musicbox', '뮤직박스·벨', '건반', 10, {
    osc: [{ w: 'sine', g: 1 }], fm: { ratio: 3.51, idx: 2.4, decay: 0.9 },
    amp: { a: 0.002, d: 2.4, s: 0, r: 0.5 }, filt: { type: 'lowpass', f: 9000, q: 0.2, env: 0 },
  }),
  P('vibes', '비브라폰·마림바', '건반', 11, {
    osc: [{ w: 'sine', g: 1 }], fm: { ratio: 4, idx: 1.1, decay: 0.25 },
    amp: { a: 0.002, d: 1.5, s: 0, r: 0.35 }, filt: { type: 'lowpass', f: 7000, q: 0.2, env: 0 },
    vib: { rate: 4.5, depth: 6, delay: 0.05 },
  }),
  // ── 기타
  P('guitar-ac', '어쿠스틱 기타', '기타', 25, {
    osc: [{ w: 'sawtooth', g: 1 }, { w: 'wave:piano', g: 0.35 }],
    amp: { a: 0.002, d: 1.0, s: 0.04, r: 0.16 }, filt: { type: 'lowpass', f: 1300, q: 1, env: 3600, ed: 0.28, kt: 0.7 },
    noise: { g: 0.12, f: 3200, d: 0.02, q: 1 },
  }),
  P('guitar-clean', '클린 일렉기타', '기타', 27, {
    osc: [{ w: 'triangle', g: 1 }, { w: 'sawtooth', g: 0.45 }],
    amp: { a: 0.003, d: 1.3, s: 0.12, r: 0.18 }, filt: { type: 'lowpass', f: 2400, q: 0.8, env: 2200, ed: 0.4, kt: 0.6 },
    noise: { g: 0.06, f: 3500, d: 0.02, q: 1 },
  }),
  P('guitar-dist', '디스토션 기타', '기타', 30, {
    osc: [{ w: 'sawtooth', g: 1, d: -6 }, { w: 'sawtooth', g: 1, d: 6 }],
    amp: { a: 0.004, d: 0.6, s: 0.75, r: 0.1 }, filt: { type: 'lowpass', f: 3400, q: 0.7, env: 0, kt: 0.5 },
    drive: 0.85,
  }),
  // ── 베이스
  P('bass-finger', '핑거 베이스', '베이스', 33, {
    osc: [{ w: 'triangle', g: 1 }, { w: 'sawtooth', g: 0.28 }],
    amp: { a: 0.006, d: 0.8, s: 0.45, r: 0.1 }, filt: { type: 'lowpass', f: 520, q: 0.8, env: 900, ed: 0.16, kt: 0.6 },
  }),
  P('bass-upright', '업라이트 베이스', '베이스', 32, {
    osc: [{ w: 'triangle', g: 1 }, { w: 'sawtooth', g: 0.18 }],
    amp: { a: 0.01, d: 0.6, s: 0.18, r: 0.12 }, filt: { type: 'lowpass', f: 480, q: 0.6, env: 500, ed: 0.1, kt: 0.5 },
    noise: { g: 0.1, f: 900, d: 0.03, q: 1 },
  }),
  P('bass-synth', '신스 베이스', '베이스', 38, {
    osc: [{ w: 'sawtooth', g: 1 }, { w: 'square', g: 0.55, o: -1 }],
    amp: { a: 0.004, d: 0.4, s: 0.65, r: 0.08 }, filt: { type: 'lowpass', f: 260, q: 7, env: 2600, ed: 0.22, kt: 0.5 },
  }),
  P('bass-sub', '서브 베이스', '베이스', 39, {
    osc: [{ w: 'sine', g: 1 }, { w: 'triangle', g: 0.15, o: 1 }],
    amp: { a: 0.012, d: 0.4, s: 0.92, r: 0.09 }, filt: { type: 'lowpass', f: 900, q: 0.3, env: 0 },
  }),
  P('bass-chip', '8비트 베이스', '베이스', 38, {
    osc: [{ w: 'triangle', g: 1 }],
    amp: { a: 0.002, d: 0.05, s: 0.9, r: 0.03 }, filt: { type: 'lowpass', f: 3000, q: 0.1, env: 0 },
  }),
  P('bass-808', '808 서브 베이스', '베이스', 38, {
    osc: [{ w: 'sine', g: 1 }, { w: 'sine', g: 0.22, o: 1 }],
    glide: { from: 7, t: 0.045 },
    amp: { a: 0.002, d: 1.3, s: 0.55, r: 0.14 }, filt: { type: 'lowpass', f: 900, q: 0.6, env: 0, kt: 0.2 },
    drive: 0.1, noise: { g: 0.1, f: 2200, d: 0.012, q: 1 }, noSf: true,
  }),
  // ── 현악·합창
  P('strings', '스트링 앙상블', '현악·합창', 48, {
    osc: [{ w: 'wave:strings', g: 1, d: -9 }, { w: 'wave:strings', g: 1, d: 9 }, { w: 'sawtooth', g: 0.25 }],
    amp: { a: 0.28, d: 0.3, s: 0.9, r: 0.45 }, filt: { type: 'lowpass', f: 2600, q: 0.4, env: 0, kt: 0.4 },
    vib: { rate: 5.2, depth: 6, delay: 0.3 },
  }),
  P('violin', '바이올린', '현악·합창', 40, {
    osc: [{ w: 'wave:strings', g: 1 }, { w: 'sawtooth', g: 0.3, d: 4 }],
    amp: { a: 0.09, d: 0.2, s: 0.92, r: 0.18 }, filt: { type: 'lowpass', f: 3800, q: 0.5, env: 0, kt: 0.5 },
    vib: { rate: 5.6, depth: 13, delay: 0.15 },
  }),
  P('cello', '첼로', '현악·합창', 42, {
    osc: [{ w: 'wave:strings', g: 1 }, { w: 'sawtooth', g: 0.2, d: -5 }],
    amp: { a: 0.12, d: 0.25, s: 0.9, r: 0.28 }, filt: { type: 'lowpass', f: 1700, q: 0.5, env: 0, kt: 0.5 },
    vib: { rate: 5, depth: 9, delay: 0.2 },
  }),
  P('pizz', '피치카토', '현악·합창', 45, {
    osc: [{ w: 'sawtooth', g: 1 }, { w: 'triangle', g: 0.4 }],
    amp: { a: 0.002, d: 0.3, s: 0, r: 0.08 }, filt: { type: 'lowpass', f: 700, q: 1, env: 3200, ed: 0.1, kt: 0.6 },
  }),
  P('choir', '합창 (우~)', '현악·합창', 52, {
    osc: [{ w: 'wave:choir', g: 1, d: -10 }, { w: 'wave:choir', g: 1, d: 10 }, { w: 'wave:choir', g: 0.6, o: 1 }],
    amp: { a: 0.35, d: 0.3, s: 0.85, r: 0.6 }, filt: { type: 'lowpass', f: 1900, q: 0.6, env: 0, kt: 0.5 },
    vib: { rate: 4.8, depth: 8, delay: 0.35 },
  }),
  // ── 관악
  P('brass', '브라스 섹션', '관악', 61, {
    osc: [{ w: 'sawtooth', g: 1, d: -6 }, { w: 'sawtooth', g: 1, d: 6 }],
    amp: { a: 0.05, d: 0.2, s: 0.8, r: 0.15 }, filt: { type: 'lowpass', f: 800, q: 0.7, env: 3200, ea: 0.07, ed: 0.35, kt: 0.5 },
  }),
  P('horn', '프렌치 호른', '관악', 60, {
    osc: [{ w: 'wave:brass', g: 1 }, { w: 'sine', g: 0.4, o: -1 }],
    amp: { a: 0.1, d: 0.2, s: 0.85, r: 0.22 }, filt: { type: 'lowpass', f: 1000, q: 0.5, env: 1100, ea: 0.1, ed: 0.4, kt: 0.5 },
    vib: { rate: 5, depth: 5, delay: 0.4 },
  }),
  P('trumpet', '트럼펫', '관악', 56, {
    osc: [{ w: 'sawtooth', g: 1 }, { w: 'square', g: 0.35 }],
    amp: { a: 0.035, d: 0.15, s: 0.85, r: 0.1 }, filt: { type: 'lowpass', f: 1600, q: 1, env: 3400, ea: 0.04, ed: 0.25, kt: 0.5 },
    vib: { rate: 5.5, depth: 8, delay: 0.35 },
  }),
  P('flute', '플루트', '관악', 73, {
    osc: [{ w: 'sine', g: 1 }, { w: 'wave:flute', g: 0.5 }],
    amp: { a: 0.05, d: 0.2, s: 0.9, r: 0.12 }, filt: { type: 'lowpass', f: 5000, q: 0.3, env: 0 },
    noise: { g: 0.1, f: 4500, d: 0.12, q: 1.5 },
    vib: { rate: 5, depth: 9, delay: 0.25 },
  }),
  P('clarinet', '클라리넷', '관악', 71, {
    osc: [{ w: 'wave:clar', g: 1 }],
    amp: { a: 0.05, d: 0.2, s: 0.88, r: 0.1 }, filt: { type: 'lowpass', f: 2800, q: 0.5, env: 0 },
    vib: { rate: 5, depth: 6, delay: 0.3 },
  }),
  // ── 신스
  P('lead-saw', '톱니파 리드', '신스', 81, {
    osc: [{ w: 'sawtooth', g: 1, d: -10 }, { w: 'sawtooth', g: 1, d: 10 }],
    amp: { a: 0.01, d: 0.2, s: 0.8, r: 0.14 }, filt: { type: 'lowpass', f: 2200, q: 1.5, env: 3000, ea: 0.01, ed: 0.25, kt: 0.7 },
    vib: { rate: 5.5, depth: 8, delay: 0.25 },
  }),
  P('lead-chip', '8비트 리드', '신스', 80, {
    osc: [{ w: 'square', g: 1 }],
    amp: { a: 0.003, d: 0.06, s: 0.8, r: 0.04 }, filt: { type: 'lowpass', f: 12000, q: 0.1, env: 0 },
    vib: { rate: 6, depth: 10, delay: 0.2 },
  }),
  P('pulse-chip', '8비트 코드', '신스', 80, {
    osc: [{ w: 'wave:pulse25', g: 1 }],
    amp: { a: 0.003, d: 0.08, s: 0.7, r: 0.04 }, filt: { type: 'lowpass', f: 12000, q: 0.1, env: 0 },
  }),
  P('pad-warm', '따뜻한 패드', '신스', 89, {
    osc: [{ w: 'sawtooth', g: 1, d: -12 }, { w: 'sawtooth', g: 1, d: 0 }, { w: 'sawtooth', g: 1, d: 12 }],
    amp: { a: 0.7, d: 0.5, s: 0.82, r: 1.0 }, filt: { type: 'lowpass', f: 700, q: 0.5, env: 700, ea: 0.9, ed: 1.5, kt: 0.4 },
  }),
  P('pad-air', '공기 패드', '신스', 94, {
    osc: [{ w: 'triangle', g: 1, d: -8 }, { w: 'triangle', g: 1, d: 8 }, { w: 'sine', g: 0.5, o: 1 }],
    amp: { a: 1.0, d: 0.5, s: 0.85, r: 1.5 }, filt: { type: 'lowpass', f: 3500, q: 0.3, env: 0 },
    vib: { rate: 0.4, depth: 6, delay: 0 },
  }),
  P('supersaw', '슈퍼쏘', '신스', 90, {
    osc: [{ w: 'sawtooth', g: 1, d: -16 }, { w: 'sawtooth', g: 1, d: 0 }, { w: 'sawtooth', g: 1, d: 16 }],
    amp: { a: 0.012, d: 0.2, s: 0.85, r: 0.22 }, filt: { type: 'lowpass', f: 3500, q: 0.8, env: 2500, ed: 0.3, kt: 0.8 },
  }),
  P('pluck', '신스 플럭 (아르페지오)', '신스', 98, {
    osc: [{ w: 'sawtooth', g: 1 }, { w: 'square', g: 0.5, d: 7 }],
    amp: { a: 0.002, d: 0.35, s: 0, r: 0.1 }, filt: { type: 'lowpass', f: 450, q: 3, env: 4600, ed: 0.2, kt: 0.8 },
  }),
  P('stab', '신스 브라스 스탭', '신스', 62, {
    osc: [{ w: 'sawtooth', g: 1, d: -8 }, { w: 'sawtooth', g: 1, d: 8 }],
    amp: { a: 0.008, d: 0.3, s: 0.5, r: 0.12 }, filt: { type: 'lowpass', f: 900, q: 1.2, env: 4200, ed: 0.25, kt: 0.7 },
  }),
];

// ── 드럼 키트 (GM 채널 10). 숫자는 synth.js의 드럼 합성 파라미터
// ksub: 킥 아래에 깔리는 서브 사인파 양 / clapLayer: 스네어에 클랩을 겹치는 양 (없으면 겹치지 않음)
export const KITS = [
  P('kit-acoustic', '어쿠스틱 드럼', '타악·드럼', 0, { kf0: 150, kf1: 52, kd: 0.34, click: 0.5, kw: 'sine', sf: 2200, sd: 0.2, sbody: 0.7, sbf: 190, hf: 7500, hd: 0.045, hod: 0.3, tf: 1, td: 0.3, crd: 1.3, gain: 1 }),
  P('kit-rock', '록 드럼', '타악·드럼', 0, { kf0: 140, kf1: 48, kd: 0.4, click: 0.6, kw: 'sine', sf: 1700, sd: 0.28, sbody: 0.9, sbf: 175, hf: 7000, hd: 0.06, hod: 0.4, tf: 0.9, td: 0.38, crd: 1.8, gain: 1.05 }),
  P('kit-jazz', '재즈 브러시', '타악·드럼', 0, { kf0: 120, kf1: 55, kd: 0.22, click: 0.1, kw: 'sine', sf: 3500, sd: 0.22, sbody: 0.25, sbf: 200, hf: 8500, hd: 0.07, hod: 0.35, tf: 1.1, td: 0.25, crd: 1.0, soft: 1, gain: 0.85 }),
  P('kit-lofi', '로파이 드럼', '타악·드럼', 0, { kf0: 110, kf1: 45, kd: 0.3, click: 0.15, kw: 'sine', sf: 1500, sd: 0.16, sbody: 0.8, sbf: 170, hf: 6000, hd: 0.05, hod: 0.2, tf: 0.9, td: 0.25, crd: 0.8, lp: 4800, gain: 0.95 }),
  P('kit-808', '808 드럼머신', '타악·드럼', 0, { kf0: 125, kf1: 42, kd: 0.9, click: 0.2, kw: 'sine', sf: 2500, sd: 0.2, sbody: 0.95, sbf: 185, hf: 9000, hd: 0.035, hod: 0.25, tf: 0.8, td: 0.45, crd: 1.1, gain: 1 }),
  P('kit-house', '하우스 킥&클랩', '타악·드럼', 0, { kf0: 160, kf1: 46, kd: 0.28, click: 0.55, kw: 'sine', sf: 2200, sd: 0.18, sbody: 0.35, sbf: 200, hf: 9500, hd: 0.04, hod: 0.18, tf: 1, td: 0.2, crd: 1.4, gain: 1 }),
  P('kit-8bit', '8비트 드럼', '타악·드럼', 0, { kf0: 120, kf1: 40, kd: 0.14, click: 0, kw: 'square', sf: 4000, sd: 0.1, sbody: 0.1, sbf: 200, hf: 9000, hd: 0.03, hod: 0.14, tf: 1.2, td: 0.12, crd: 0.5, crush: 1, gain: 0.8 }),
  P('kit-cinema', '시네마틱 타악기', '타악·드럼', 0, { kf0: 95, kf1: 36, kd: 1.0, click: 0.2, kw: 'sine', sf: 1200, sd: 0.5, sbody: 1.0, sbf: 120, hf: 6000, hd: 0.08, hod: 0.5, tf: 0.55, td: 0.9, crd: 3.0, gain: 1.1 }),
  P('kit-kpop', 'K-팝 댄스 킷 (레이어)', '타악·드럼', 0, { kf0: 165, kf1: 46, kd: 0.3, click: 0.6, kw: 'sine', ksub: 0.8, sf: 2600, sd: 0.17, sbody: 0.5, sbf: 200, clapLayer: 0.85, hf: 9500, hd: 0.038, hod: 0.2, tf: 0.9, td: 0.35, crd: 1.5, gain: 1 }),
  P('kit-trap', '트랩 킷 (808 킥)', '타악·드럼', 0, { kf0: 120, kf1: 40, kd: 0.8, click: 0.35, kw: 'sine', ksub: 0.55, sf: 2800, sd: 0.14, sbody: 0.35, sbf: 210, clapLayer: 0.9, hf: 10000, hd: 0.026, hod: 0.14, tf: 0.8, td: 0.4, crd: 1.2, gain: 0.72 }),
];

export const PATCHES_BY_ID = Object.fromEntries([...PATCHES, ...KITS].map((p) => [p.id, p]));
export const isKit = (id) => !!PATCHES_BY_ID[id] && id.startsWith('kit-');

// GM 프로그램 번호(0~127) → 가장 어울리는 패치
function buildGmMap() {
  const m = new Array(128).fill('piano');
  const set = (from, to, id) => { for (let i = from; i <= to; i++) m[i] = id; };
  set(0, 3, 'piano'); set(4, 5, 'epiano'); set(6, 6, 'pluck'); set(7, 7, 'epiano');
  set(8, 9, 'musicbox'); set(10, 10, 'musicbox'); set(11, 13, 'vibes'); set(14, 15, 'musicbox');
  set(16, 23, 'organ');
  set(24, 25, 'guitar-ac'); set(26, 28, 'guitar-clean'); set(29, 31, 'guitar-dist');
  set(32, 32, 'bass-upright'); set(33, 37, 'bass-finger'); set(38, 39, 'bass-synth');
  set(40, 41, 'violin'); set(42, 43, 'cello'); set(44, 44, 'strings'); set(45, 45, 'pizz'); set(46, 46, 'musicbox'); set(47, 47, 'strings');
  set(48, 51, 'strings'); set(52, 54, 'choir'); set(55, 55, 'brass');
  set(56, 56, 'trumpet'); set(57, 59, 'horn'); set(60, 60, 'horn'); set(61, 63, 'brass');
  set(64, 71, 'clarinet'); set(72, 79, 'flute');
  set(80, 80, 'lead-chip'); set(81, 87, 'lead-saw');
  set(88, 89, 'pad-warm'); set(90, 90, 'supersaw'); set(91, 91, 'choir'); set(92, 95, 'pad-air'); set(96, 103, 'pad-air');
  set(104, 111, 'pluck'); set(112, 119, 'vibes'); set(120, 127, 'pad-air');
  return m;
}
export const GM_TO_PATCH = buildGmMap();
export const patchForProgram = (prog) => GM_TO_PATCH[Math.max(0, Math.min(127, prog | 0))] || 'piano';
