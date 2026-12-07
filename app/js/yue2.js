// YuE2 요청 만들기 — 곡 하나로 "편곡 3종" 요청(request.json)을 만든다. (브라우저·Node 공용)
//   편곡1 "노편곡"   : 곡의 멜로디·코드(ABC)를 그대로 주고, 스타일은 곡의 컨셉·악기 그대로 → 소리만 입힘
//   편곡2 "재편곡"   : 멜로디(ABC)는 유지하고 스타일을 다른 장르·악기로 → 악기·리듬·분위기를 YuE2가 다시 짬 (시드도 다름)
//   편곡3 "완전자유" : ABC 없이 스타일(컨셉) 문장만 → 멜로디까지 YuE2가 작곡
// request.json 형식: {style, lyrics, cot, seed, abc, cfg_scale, id}  (YUE2_연동_계획.md §3)
// 가사가 없는 곡(연주곡)은 구간 태그만 두고 스타일에 "Instrumental, no vocals"를 넣는다. 가사를 입힌 노래 버전은 lyrics를 넘기고 vocal:true.
// cot: 악보(ABC)를 주는 노편곡·재편곡은 기본 'melody'(모델 카드가 커버에 권장, 서버 시험에서 'full'보다 소리가 밝고 큼 — 들어 보고 사용자가 고름),
//      악보 없는 완전자유는 'full'. opts.cot 를 주면 세 요청 모두 그 값으로 한다.
// ※ 편곡2·3의 스타일 문장은 아직 서버에서 비교해 보지 않았다.

import { songToAbc, lyricsTemplate } from './abc.js';

const INSTRUMENT = {
  piano: 'acoustic piano', epiano: 'electric piano', organ: 'organ', musicbox: 'music box', vibes: 'vibraphone',
  'guitar-ac': 'acoustic guitar', 'guitar-clean': 'clean electric guitar', 'guitar-dist': 'distorted electric guitar',
  'bass-finger': 'fingerstyle bass', 'bass-upright': 'upright bass', 'bass-synth': 'synth bass', 'bass-sub': 'sub bass', 'bass-chip': 'chiptune bass', 'bass-808': '808 bass',
  strings: 'strings', violin: 'violin', cello: 'cello', pizz: 'pizzicato strings', choir: 'choir pads',
  brass: 'brass section', horn: 'french horn', trumpet: 'trumpet', flute: 'flute', clarinet: 'clarinet',
  'lead-saw': 'saw synth lead', 'lead-chip': 'chiptune lead', 'pulse-chip': 'chiptune chords', 'pad-warm': 'warm synth pad', 'pad-air': 'airy synth pad',
  supersaw: 'supersaw synth', pluck: 'synth pluck', stab: 'synth stabs',
  'kit-acoustic': 'drums', 'kit-rock': 'rock drums', 'kit-jazz': 'brush drums', 'kit-lofi': 'lo-fi drums', 'kit-808': '808 drum machine', 'kit-house': 'house beat',
  'kit-8bit': 'chiptune drums', 'kit-cinema': 'cinematic percussion', 'kit-kpop': 'dance beat', 'kit-trap': 'trap drums',
};
const GENRE = {
  pop: 'pop', lofi: 'lo-fi hip hop', cinema: 'cinematic orchestral', chip: '8-bit chiptune game music', jazz: 'jazz lounge', rock: 'rock band',
  synthwave: '80s synthwave', edm: 'EDM house', ambient: 'ambient', classical: 'classical chamber music', worship: 'contemporary worship', kpop: 'K-pop dance',
};
// 편곡2용 대체 스타일 (멜로디는 유지하고 악기·리듬·분위기를 바꾼다)
export const ALT_STYLES = {
  lofi: 'lo-fi chill, mellow electric piano, dusty drums, warm vinyl texture, relaxed',
  orchestral: 'cinematic orchestral, lush strings, soft piano, emotional and sweeping',
  folk: 'acoustic folk, fingerpicked acoustic guitar, light percussion, intimate and warm',
  synth: 'dreamy synth pop, soft synth pads, gentle drum machine, airy and glowing',
  jazz: 'jazz ballad, piano trio, upright bass, brushed drums, smooth and late-night',
};
const ALT_ORDER = Object.keys(ALT_STYLES);

/** 곡의 컨셉·악기·템포로 영어 스타일 문장을 만든다. 쉼표로 구분한 YuE2 스타일 태그 형식. */
export function styleFromSong(song, { vocal = false, mood = '', extra = '' } = {}) {
  const parts = [];
  parts.push(vocal ? '' : 'Instrumental, no vocals');
  let genre = GENRE[song.concept] || 'pop';
  if (genre === 'pop' && song.bpm <= 90) genre = 'pop ballad';
  parts.push(genre);
  if (mood) parts.push(mood);
  const seen = new Set(), inst = [];
  for (const t of song.tracks) {
    const w = INSTRUMENT[t.patch]; if (!w || seen.has(w)) continue; seen.add(w);
    inst.push(t.role === 'melody' && inst.length === 0 ? `${w} lead melody` : w);
  }
  parts.push(...inst);
  if (extra) parts.push(extra);
  parts.push(tempoWord(song.bpm));
  return parts.filter(Boolean).join(', ');
}

const tempoWord = (bpm) => (bpm <= 72 ? 'slow and gentle' : bpm <= 90 ? 'slow tempo' : bpm <= 110 ? 'mid-tempo' : bpm <= 130 ? 'upbeat' : 'fast and energetic');
const slug = (s) => String(s || 'song').normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'song';

/**
 * 3종 요청을 만든다.
 * opts: { seed(기본 2026), mood(영어 분위기 문구), alt(편곡2 스타일 이름 또는 직접 쓴 문장), cot('full'|'melody'|'off', 기본: 악보 있는 요청 melody·없는 요청 full),
 *         id(기본: 곡 제목), abcOptions(ABC 변환 옵션: melody, keySig …), cfgScale }
 * 돌려주는 값: [{ variant:'noarr'|'rearr'|'free', label, request, abc, report, notes:[] }]
 */
export function buildRequests(song, opts = {}) {
  const seed = Number.isFinite(+opts.seed) ? +opts.seed : 2026;
  const cotAbc = opts.cot || 'melody', cotFree = opts.cot || 'full';
  const base = opts.id ? slug(opts.id) : 'song';
  const { abc, report } = songToAbc(song, { mode: 'instrumental', ...(opts.abcOptions || {}) });
  const lyrics = lyricsTemplate(report.sections.map((s) => ({ name: s.name })));
  const cfg = opts.cfgScale ?? null;
  const own = styleFromSong(song, { mood: opts.mood || '' });
  const altKey = opts.alt && ALT_STYLES[opts.alt] ? opts.alt : opts.alt ? null : ALT_ORDER[seed % ALT_ORDER.length];
  const altText = altKey ? ALT_STYLES[altKey] : String(opts.alt);
  const rearr = ['Instrumental, no vocals', altText, opts.mood || '', tempoWord(song.bpm)].filter(Boolean).join(', ');
  const genre = GENRE[song.concept] || 'pop';
  const free = ['Instrumental, no vocals', song.bpm <= 90 && genre === 'pop' ? 'pop ballad' : genre, opts.mood || '', tempoWord(song.bpm), 'catchy memorable melody'].filter(Boolean).join(', ');
  const mk = (variant, label, style, seedX, withAbc, notes) => ({
    variant, label, abc: withAbc ? abc : null, report, notes,
    request: { style, lyrics, cot: withAbc ? cotAbc : cotFree, seed: seedX, abc: withAbc ? abc : null, cfg_scale: cfg, id: `${base}-${variant}` },
  });
  return [
    mk('noarr', '편곡1 노편곡 — 멜로디·코드 그대로, 소리만 입힘', own, seed, true, ['abc+원래 악기 스타일. cot 기본은 melody(서버 시험에서 full보다 소리가 밝고 큼).']),
    mk('rearr', `편곡2 재편곡 — 멜로디 유지, 스타일 변경(${altKey || '직접 입력'})`, rearr, seed + 1, true, ['abc는 같고 스타일·시드만 다름. 결과가 멜로디를 얼마나 지키는지 들어 보고 판단.']),
    mk('free', '편곡3 완전자유 — 컨셉만 주고 멜로디까지 작곡', free, seed + 2, false, ['abc 없음: 곡의 구간 구조(가사 태그)만 따르고 멜로디·코드는 YuE2가 정함.']),
  ];
}
