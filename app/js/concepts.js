// 컨셉(분위기) 프리셋 — 누르면 모든 트랙의 악기·음량·공간감·코러스가 역할(role)에 따라 한 번에 바뀐다.
// fx: size=리버브 길이(초), mix=리버브 양, delay=딜레이 양, tone=전체 음색 컷오프(Hz), drive=포화(0~1),
//     eqLow=저음 보강(dB, 110Hz 아래), eqHigh=고음 반짝임(dB, 9kHz 위)
// 역할 항목 R(악기, 음량, 좌우, 공간감, 코러스 깊이, 코러스 속도) — 코러스 값은 0~1
// 후처리(저음컷 hp·압축 cmp·펌핑 duck)는 아래 POST 표에서 역할별로 덧붙인다. fx.loud = 마스터 음압 0~1

export const ROLES = [
  { id: 'melody', name: '멜로디', icon: '🎤' },
  { id: 'counter', name: '보조 멜로디', icon: '🎶' },
  { id: 'chords', name: '코드 반주', icon: '🎹' },
  { id: 'pad', name: '패드(배경)', icon: '☁️' },
  { id: 'arp', name: '아르페지오', icon: '✨' },
  { id: 'bass', name: '베이스', icon: '🎸' },
  { id: 'drums', name: '드럼', icon: '🥁' },
];
export const ROLE_IDS = ROLES.map((r) => r.id);
export const roleInfo = (id) => ROLES.find((r) => r.id === id) || ROLES[2];

const R = (patch, vol, pan = 0, rev = 0.15, cho = 0, chs = 0.35) => ({ patch, vol, pan, rev, cho, chs });

export const CONCEPTS = [
  {
    id: 'pop', emoji: '🎹', name: '어쿠스틱 팝', desc: '피아노·기타·스트링의 밝고 따뜻한 팝',
    bpm: 108, fx: { size: 1.6, mix: 0.22, delay: 0.05, tone: 18000, drive: 0, eqLow: 1.5, eqHigh: 2 },
    roles: { melody: R('piano', 0.9, 0, 0.2, 0.12, 0.3), counter: R('violin', 0.6, 0.2, 0.3, 0.2, 0.3), chords: R('guitar-ac', 0.7, -0.25, 0.15, 0.3, 0.3), pad: R('strings', 0.5, 0, 0.35, 0.35, 0.25), arp: R('guitar-clean', 0.55, 0.3, 0.2, 0.35, 0.4), bass: R('bass-finger', 0.85, 0, 0.03), drums: R('kit-acoustic', 0.8, 0, 0.1) },
  },
  {
    id: 'lofi', emoji: '☕', name: '로파이 힙합', desc: '느긋한 일렉피아노와 먹먹한 드럼, 공부할 때 듣는 느낌',
    bpm: 80, fx: { size: 1.4, mix: 0.28, delay: 0.12, tone: 4200, drive: 0.15, eqLow: 3, eqHigh: -3 },
    roles: { melody: R('guitar-clean', 0.75, 0.1, 0.3, 0.35, 0.25), counter: R('vibes', 0.5, -0.2, 0.35, 0.2, 0.3), chords: R('epiano', 0.85, -0.1, 0.25, 0.55, 0.2), pad: R('pad-warm', 0.4, 0, 0.4, 0.4, 0.15), arp: R('musicbox', 0.45, 0.25, 0.4, 0.3, 0.3), bass: R('bass-sub', 0.9, 0, 0.02), drums: R('kit-lofi', 0.85, 0, 0.12) },
  },
  {
    id: 'cinema', emoji: '🎬', name: '시네마틱 오케스트라', desc: '웅장한 스트링·브라스·합창, 영화 예고편 분위기',
    bpm: 90, fx: { size: 3.2, mix: 0.38, delay: 0.04, tone: 18000, drive: 0, eqLow: 2, eqHigh: 1 },
    roles: { melody: R('violin', 0.9, 0.1, 0.4, 0.2, 0.3), counter: R('horn', 0.75, -0.2, 0.4, 0.15, 0.25), chords: R('strings', 0.8, 0, 0.4, 0.35, 0.2), pad: R('choir', 0.55, 0, 0.5, 0.4, 0.15), arp: R('pizz', 0.6, 0.3, 0.3), bass: R('cello', 0.9, 0, 0.2), drums: R('kit-cinema', 0.85, 0, 0.35) },
  },
  {
    id: 'chip', emoji: '👾', name: '8비트 게임', desc: '패미콤 스타일의 칩튠, 레트로 게임 BGM',
    bpm: 140, fx: { size: 0.4, mix: 0.04, delay: 0, tone: 18000, drive: 0, eqLow: 0, eqHigh: 1 },
    roles: { melody: R('lead-chip', 0.7, 0, 0.02), counter: R('lead-chip', 0.5, 0.25, 0.02), chords: R('pulse-chip', 0.5, -0.25, 0.02), pad: R('pulse-chip', 0.3, 0.2, 0.02), arp: R('pulse-chip', 0.5, 0.15, 0.02), bass: R('bass-chip', 0.95, 0, 0), drums: R('kit-8bit', 0.8, 0, 0) },
  },
  {
    id: 'jazz', emoji: '🎷', name: '재즈 라운지', desc: '피아노 트리오에 섹소폰 대신 트럼펫·비브라폰',
    bpm: 112, fx: { size: 1.2, mix: 0.2, delay: 0.06, tone: 14000, drive: 0, eqLow: 1, eqHigh: 0.5 },
    roles: { melody: R('trumpet', 0.75, 0.1, 0.25), counter: R('vibes', 0.55, -0.2, 0.25, 0.1, 0.25), chords: R('piano', 0.75, -0.15, 0.2, 0.15, 0.25), pad: R('strings', 0.3, 0, 0.3, 0.25, 0.2), arp: R('vibes', 0.5, 0.2, 0.25, 0.1, 0.25), bass: R('bass-upright', 0.95, 0, 0.05), drums: R('kit-jazz', 0.8, 0, 0.15) },
  },
  {
    id: 'rock', emoji: '🎸', name: '록 밴드', desc: '디스토션 기타와 힘찬 드럼, 라이브 무대',
    bpm: 128, fx: { size: 1.0, mix: 0.14, delay: 0.05, tone: 18000, drive: 0.2, eqLow: 2, eqHigh: 2 },
    roles: { melody: R('lead-saw', 0.75, 0.05, 0.15, 0.2, 0.4), counter: R('guitar-clean', 0.6, 0.3, 0.2, 0.3, 0.4), chords: R('guitar-dist', 0.7, -0.35, 0.1, 0.35, 0.3), pad: R('organ', 0.4, 0.25, 0.2, 0.3, 0.5), arp: R('guitar-clean', 0.55, 0.3, 0.2, 0.3, 0.4), bass: R('bass-finger', 0.95, 0, 0.02), drums: R('kit-rock', 0.9, 0, 0.08) },
  },
  {
    id: 'synthwave', emoji: '🌃', name: '신스웨이브 (80s)', desc: '네온 도시의 밤, 80년대 신디사이저',
    bpm: 100, fx: { size: 2.2, mix: 0.3, delay: 0.22, tone: 12000, drive: 0.1, eqLow: 3, eqHigh: 2.5 },
    roles: { melody: R('lead-saw', 0.75, 0.1, 0.3, 0.4, 0.35), counter: R('stab', 0.5, -0.25, 0.25, 0.45, 0.3), chords: R('pad-warm', 0.65, 0, 0.35, 0.55, 0.25), pad: R('pad-air', 0.45, 0, 0.45, 0.6, 0.2), arp: R('pluck', 0.55, 0.25, 0.3, 0.45, 0.45), bass: R('bass-synth', 0.9, 0, 0.02, 0.1, 0.3), drums: R('kit-808', 0.8, 0, 0.2) },
  },
  {
    id: 'edm', emoji: '🎧', name: 'EDM 하우스', desc: '클럽 댄스 — 슈퍼쏘 리드와 킥 4박',
    bpm: 124, fx: { size: 1.4, mix: 0.2, delay: 0.14, tone: 18000, drive: 0.12, eqLow: 4, eqHigh: 3 },
    roles: { melody: R('lead-saw', 0.75, 0, 0.2, 0.3, 0.4), counter: R('supersaw', 0.55, 0.25, 0.25, 0.45, 0.35), chords: R('supersaw', 0.65, -0.2, 0.25, 0.5, 0.3), pad: R('pad-warm', 0.4, 0, 0.35, 0.5, 0.2), arp: R('pluck', 0.6, 0.3, 0.25, 0.4, 0.5), bass: R('bass-synth', 0.95, 0, 0.01), drums: R('kit-house', 0.95, 0, 0.08) },
  },
  {
    id: 'kpop', emoji: '💖', name: 'K-팝 댄스', desc: '808 서브 베이스, 킥에 맞춰 펌핑하는 신스, 레이어드 드럼의 K-팝 댄스곡',
    bpm: 124, fx: { size: 1.5, mix: 0.2, delay: 0.12, tone: 18000, drive: 0.1, eqLow: 2.5, eqHigh: 3, loud: 0.4 },
    roles: { melody: R('lead-saw', 0.78, 0, 0.2, 0.35, 0.4), counter: R('stab', 0.5, -0.25, 0.25, 0.4, 0.3), chords: R('supersaw', 0.6, -0.2, 0.25, 0.5, 0.3), pad: R('pad-warm', 0.42, 0, 0.35, 0.5, 0.2), arp: R('pluck', 0.58, 0.3, 0.25, 0.4, 0.5), bass: R('bass-808', 0.95, 0, 0.0), drums: R('kit-kpop', 0.95, 0, 0.08) },
  },
  {
    id: 'ambient', emoji: '🌌', name: '앰비언트', desc: '넓고 몽환적인 공간, 명상·수면용',
    bpm: 70, fx: { size: 4.0, mix: 0.5, delay: 0.3, tone: 9000, drive: 0, eqLow: 1, eqHigh: 2 },
    roles: { melody: R('musicbox', 0.6, 0.1, 0.6, 0.35, 0.2), counter: R('flute', 0.45, -0.25, 0.6, 0.3, 0.15), chords: R('pad-air', 0.65, 0, 0.55, 0.65, 0.12), pad: R('choir', 0.5, 0, 0.6, 0.6, 0.1), arp: R('vibes', 0.45, 0.25, 0.6, 0.4, 0.2), bass: R('bass-sub', 0.7, 0, 0.1), drums: R('kit-lofi', 0.4, 0, 0.5) },
  },
  {
    id: 'classical', emoji: '🎻', name: '클래시컬 실내악', desc: '피아노·현악 4중주·플루트의 우아한 소리',
    bpm: 96, fx: { size: 2.4, mix: 0.3, delay: 0.02, tone: 18000, drive: 0, eqLow: 0, eqHigh: 1 },
    roles: { melody: R('violin', 0.85, 0.15, 0.35, 0.15, 0.3), counter: R('flute', 0.6, -0.2, 0.35, 0.15, 0.25), chords: R('piano', 0.7, -0.1, 0.3, 0.15, 0.25), pad: R('strings', 0.5, 0, 0.4, 0.25, 0.2), arp: R('piano', 0.5, 0.2, 0.3, 0.1, 0.25), bass: R('cello', 0.85, 0, 0.25), drums: R('kit-cinema', 0.4, 0, 0.35) },
  },
  {
    id: 'worship', emoji: '⛪', name: '찬양·CCM', desc: '잔잔한 피아노와 패드로 시작해 커지는 예배 음악',
    bpm: 72, fx: { size: 2.8, mix: 0.34, delay: 0.12, tone: 16000, drive: 0, eqLow: 1, eqHigh: 1.5 },
    roles: { melody: R('piano', 0.85, 0, 0.3, 0.15, 0.3), counter: R('violin', 0.5, 0.2, 0.4, 0.2, 0.3), chords: R('piano', 0.7, -0.1, 0.3, 0.2, 0.25), pad: R('pad-warm', 0.55, 0, 0.5, 0.45, 0.15), arp: R('guitar-clean', 0.5, 0.3, 0.4, 0.35, 0.3), bass: R('bass-finger', 0.8, 0, 0.1), drums: R('kit-acoustic', 0.65, 0, 0.25) },
  },
];

export const CONCEPTS_BY_ID = Object.fromEntries(CONCEPTS.map((c) => [c.id, c]));
export const DEFAULT_FX = { size: 1.2, mix: 0.18, delay: 0.04, tone: 18000, drive: 0, eqLow: 0, eqHigh: 0, loud: 0 };

// 후처리 표: 역할별 hp(저음 컷 Hz) · cmp(컴프 0~1) · duck(킥에 눌리는 사이드체인 0~1). 없으면 0(꺼짐).
// 원칙: 반주 악기는 저음을 잘라 킥·베이스 자리를 비우고, 드럼·리드는 눌러서 단단하게, 댄스곡은 반주를 킥에 맞춰 펌핑.
// 기존 컨셉은 옛 곡의 소리가 바뀌지 않도록 비워 두었다(곡 JSON이나 트랙 슬라이더로 직접 켠다). 새 'kpop' 컨셉만 처음부터 적용한다.
const POST = {
  kpop: { melody: { hp: 130, cmp: 0.3 }, counter: { hp: 180, cmp: 0.2, duck: 0.3 }, chords: { hp: 150, cmp: 0.2, duck: 0.55 }, pad: { hp: 200, duck: 0.5 }, arp: { hp: 200, duck: 0.4 }, bass: { cmp: 0.4, duck: 0.4 }, drums: { cmp: 0.45 } },
};
for (const [id, post] of Object.entries(POST)) for (const [role, x] of Object.entries(post)) Object.assign(CONCEPTS_BY_ID[id].roles[role], x);

// 역할에 맞는 항목 (없으면 코드 반주로 대체)
export function roleSetting(concept, role) {
  return concept.roles[role] || concept.roles.chords;
}
