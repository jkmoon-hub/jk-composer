// 가사 → 악보의 노래 구간에 배치 (브라우저·Node 공용). 한 줄 = 2마디(통째로 쉬는 2마디는 가사 줄이 없음) — tools/yue2-vocal.mjs 의 검사와 같은 규칙.
import { parseAbc } from './abcnotes.js';
import { sectionTag } from './abc.js';

/** "[Verse]\n줄\n줄" 형식 → [{tag, lines[]}] */
export function parseLyricSections(text) {
  const secs = []; let cur = null;
  for (const l of String(text).replace(/\r\n/g, '\n').split('\n')) {
    const m = /^\[(.+)\]\s*$/.exec(l);
    if (m) { cur = { tag: m[1], lines: [] }; secs.push(cur); } else if (l.trim() && cur) cur.lines.push(l.trim());
  }
  return secs;
}

// 영어 음절 어림 계산: 모음 덩어리 수 − 말끝 묵음 e·-ed·-es 보정, 예외 단어는 목록으로
const EXC = { radio: 3, neon: 2, ooh: 1, oh: 1, ah: 1, aah: 1, being: 2, seeing: 2, fire: 1, hour: 1, our: 1, every: 2, evening: 2, different: 2, heaven: 2, flower: 2, power: 2, tired: 1, real: 1, really: 2, lyrics: 2, quiet: 2, diamond: 2, area: 3, idea: 3, create: 2, beautiful: 3, ocean: 2, stranger: 2, golden: 2, whole: 1, people: 2, tonight: 2, highway: 2, something: 2, everything: 3, anything: 3, nothing: 2 };
// 사용자가 "이 낱말은 N음절"이라고 고쳐 둔 값(편집 창에서 낱말을 눌러 바꾼다). 예외 목록보다 우선한다.
const OVR = Object.create(null);
export const setEngOverride = (word, n) => { const w = String(word).toLowerCase().replace(/[^a-z]/g, ''); if (!w) return; if (n > 0) OVR[w] = n; else delete OVR[w]; };
export const getEngOverrides = () => ({ ...OVR });
export const loadEngOverrides = (obj) => { for (const k of Object.keys(OVR)) delete OVR[k]; for (const [k, v] of Object.entries(obj || {})) if (+v > 0) OVR[k] = +v; };
export function engWord(w) {
  w = w.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (OVR[w] !== undefined) return OVR[w];
  if (EXC[w] !== undefined) return EXC[w];
  let n = (w.replace(/y(?=i)/g, 'y ').match(/[aeiouy]+/g) || []).length;   // flying: y 와 i 는 다른 음절
  if (/[^aeiouy]e$/.test(w) && !/[^aeiouy]le$/.test(w)) n--;           // 말끝 묵음 e (single→le 는 살림)
  if (/[^aeiouy]ed$/.test(w) && !/[td]ed$/.test(w)) n--;               // rolled, danced → 한 음절
  if (/[^aeiouy]es$/.test(w) && !/(s|x|z|ch|sh|c|g)es$/.test(w)) n--;  // makes → 한 음절
  if (/[^aeiouy]y$/.test(w) && w.length > 3 && (w.match(/[aeiouy]+/g) || []).length === 1) n = Math.max(n, 1);
  return Math.max(1, n);
}
export const hangulCount = (s) => (s.match(/[가-힣]/g) || []).length;
export const engCount = (line) => line.split(/\s+/).reduce((a, w) => a + engWord(w.replace(/'/g, '')), 0);
/** 줄의 음절 수: 낱말마다 — 한글 낱말은 글자 수, 영어 낱말은 어림 계산 (한영이 섞인 줄도 센다) */
export const lineSyllables = (line) => String(line).trim().split(/\s+/).reduce((a, w) => a + (/[가-힣]/.test(w) ? hangulCount(w) : engWord(w.replace(/['’]/g, ''))), 0);

/**
 * 줄을 글자 덩어리(토큰)로 나눈다. 가라오케 색칠에 쓴다: 한글은 글자마다 1음절, 영어는 낱말마다 음절 어림(한영 혼합 줄도 낱말 단위로 처리).
 * 돌려주는 값: [{ text, w }] (공백은 앞 토큰 끝에 붙임)
 */
export function lineTokens(line) {
  const out = [];
  for (const part of String(line).split(/(\s+)/)) {
    if (!part) continue;
    if (/^\s+$/.test(part)) { if (out.length) out[out.length - 1].text += part; continue; }
    if (/[가-힣]/.test(part)) {
      const start = out.length;
      for (const ch of part) {
        if (/[가-힣]/.test(ch) || out.length === start) out.push({ text: ch, w: /[가-힣]/.test(ch) ? 1 : 0 });
        else out[out.length - 1].text += ch;                   // 문장부호는 앞 글자에 붙인다
      }
      if (out.length > start && out[start].w === 0 && out.length > start + 1) { out[start + 1].text = out[start].text + out[start + 1].text; out.splice(start, 1); }
    } else out.push({ text: part, w: Math.max(1, engWord(part.replace(/['’]/g, ''))) });
  }
  return out;
}

/**
 * 악보(parseAbc 결과)와 가사 구간들을 짝지어 줄별 시간을 만든다.
 * 돌려주는 값: [{ tag, text, s, e, starts:[각 음절의 시작], ends:[각 음의 끝] }] — 시간은 악보 단위 u(L: 단위). 짝이 안 맞으면 남는 줄은 버린다.
 */
export function buildLyricLines(abc, lyricSections) {
  const vocal = abc.voices.Vocal || [];
  const out = [];
  abc.sections.forEach((sec, si) => {
    const g = lyricSections[si]; if (!g || !g.lines.length) return;
    const pairs = [];
    for (let b = 0; b < sec.bars; b += 2) {
      const u0 = (sec.start - 1 + b) * abc.barUnits, u1 = u0 + 2 * abc.barUnits;
      const ns = vocal.filter((n) => n.s >= u0 && n.s < Math.min(u1, (sec.start - 1 + sec.bars) * abc.barUnits));
      if (ns.length) pairs.push(ns);
    }
    g.lines.forEach((text, k) => {
      const ns = pairs[k]; if (!ns) return;
      out.push({ tag: g.tag, text, s: ns[0].s, e: ns[ns.length - 1].s + ns[ns.length - 1].du, starts: ns.map((n) => n.s), ends: ns.map((n) => n.s + n.du), section: si });
    });
  });
  return out;
}

/** 악보 텍스트 + 가사 텍스트 → 줄 목록 */
export function lyricLinesFromText(abcText, lyricsText) {
  const abc = parseAbc(abcText);
  return { abc, lines: buildLyricLines(abc, parseLyricSections(lyricsText)) };
}

// ───────── 가사 편집용: 계획표·글 ↔ 줄 변환
/**
 * 악보(parseAbc 결과) → 가사 계획표. 구간마다 "노래하는 줄"만 담는다(통째로 쉬는 2마디는 줄이 아님).
 * [{ name, tag, start(1부터), bars, lines:[{ bar0(구간 안 0부터), slots(음절 수) }], rests(쉬는 2마디 수) }]
 */
export function lyricPlan(abc) {
  return abc.sections.map((sec) => {
    const lines = []; let rests = 0;
    for (let b = 0; b < sec.bars; b += 2) {
      const slots = (sec.slots[b] || 0) + (sec.slots[b + 1] || 0);
      if (slots > 0) lines.push({ bar0: b, slots }); else rests++;
    }
    return { name: sec.name, tag: sectionTag(sec.name), start: sec.start, bars: sec.bars, lines, rests };
  });
}

const BLANK = '?';   // 아직 못 쓴 줄(가운데가 비어도 줄 위치가 밀리지 않게 파일에는 ? 로 적는다)
/** 줄 배열(구간별) → "[Tag]" + 줄들 글. 끝쪽의 빈 줄은 뺀다. */
export function linesToText(plan, rows) {
  const NL = String.fromCharCode(10);
  const body = plan.map((sec, i) => {
    const r = (rows[i] || []).map((x) => (x || '').trim());
    while (r.length && !r[r.length - 1]) r.pop();
    return [`[${sec.tag}]`, ...r.map((x) => x || BLANK)].join(NL);
  }).join(NL + NL);
  return body.replace(/\s+$/, '') + NL;
}
/**
 * 글 → 구간별 줄 배열. 구간 수가 같으면 순서대로, 다르면 앞에서부터 태그가 같은 구간을 찾아 짝짓는다.
 * 돌려주는 값: { rows:[[줄…]…], extra:(짝을 못 찾아 버려진 줄 수) }
 */
export function textToLines(plan, text) {
  const got = parseLyricSections(text);
  const rows = plan.map((sec) => sec.lines.map(() => ''));
  let extra = 0;
  const put = (pi, g) => { g.lines.forEach((l, k) => { if (k < rows[pi].length) rows[pi][k] = l === BLANK ? '' : l; else extra++; }); };
  if (!got.length) {                       // [구간] 태그 없이 줄만 붙여넣었으면 노래하는 줄 자리에 순서대로 채운다
    const flat = String(text).replace(/\r\n/g, String.fromCharCode(10)).split(String.fromCharCode(10)).map((l) => l.trim()).filter(Boolean);
    let k = 0;
    for (let pi = 0; pi < plan.length; pi++) for (let li = 0; li < rows[pi].length; li++) rows[pi][li] = k < flat.length ? (flat[k++] === BLANK ? '' : flat[k - 1]) : '';
    extra = Math.max(0, flat.length - k);
  } else if (got.length === plan.length) got.forEach((g, i) => put(i, g));
  else { let pi = 0; for (const g of got) { let k = pi; while (k < plan.length && plan[k].tag !== g.tag) k++; if (k >= plan.length) { extra += g.lines.length; continue; } put(k, g); pi = k + 1; } }
  return { rows, extra };
}
/** 줄 검사: 0 = 비어 있음, 1 = 맞음, 2 = 모자람/넘침 */
export function lineStatus(text, slots) {
  const t = (text || '').trim(); if (!t) return { st: 0, n: 0 };
  const n = lineSyllables(t);
  return { st: n === slots ? 1 : 2, n };
}

/**
 * 가사 담당(다른 채팅·사람)에게 줄 의뢰문(Markdown). 곡 정보 + 구간별 줄 음절 수 표 + 쓰기 규칙.
 * opts: { title, key, bpm, lang:'en'|'ko', mood(곡 분위기 설명), theme(원하는 주제) }
 */
export function lyricBrief(plan, { title = '', key = '', bpm = 0, lang = 'en', mood = '', theme = '' } = {}) {
  const L = [];
  L.push(`# 가사 의뢰: ${title || '(제목 미정)'}`, '');
  L.push(`- 언어: **${lang === 'ko' ? '한국어' : '영어'}**` + (key || bpm ? ` · 조 ${key || '?'} · 템포 ♩=${Math.round(bpm) || '?'}` : ''));
  if (mood) L.push(`- 곡 분위기: ${mood}`);
  if (theme) L.push(`- 주제: ${theme}`);
  L.push('', '## 줄별 음절 수 (한 줄 = 악보 2마디, 숫자와 같은 음절 수로 써 주세요)', '', '| 구간 | 줄 수 | 줄별 음절 수 |', '|---|---|---|');
  for (const s of plan) L.push(s.lines.length ? `| \`[${s.tag}]\` ${s.bars}마디 | ${s.lines.length} | ${s.lines.map((x) => x.slots).join(' · ')} |` : `| \`[${s.tag}]\` ${s.bars}마디 | 0 | 가사 없음 (태그만) |`);
  L.push('', '## 쓰는 규칙',
    '- 구간 태그(`[Verse]` 등)는 위 표의 이름·순서 그대로, 줄은 한 줄에 하나, 줄 끝 설명 금지. 가사 없는 구간은 태그만 둡니다.',
    '- 두 마디가 통째로 쉬는 자리는 줄이 없습니다(표에 이미 뺐음).',
    lang === 'ko'
      ? '- 한글 글자(음절) 수가 표의 숫자와 같아야 합니다. 짧은 음이 연달아 나오는 곳은 받침 없는 음절 위주로, 긴 음에는 열린 모음(아·오·이)을 둡니다.'
      : '- 음절은 사전 기준으로 셉니다(alive=2). 짧은 음이 연달아 나오는 곳은 한 음절 단어와 약하게 읽히는 단어(the, to, I\'m)로, 긴 음(줄 끝)에는 강세 음절 + 열린 모음(high, go, free)을 둡니다. 표준 철자만 쓰고 숫자·약어·괄호 지시문은 쓰지 않습니다.',
    '- 같은 선율이 반복되는 후렴은 같은 문장을 반복해 훅을 만듭니다.',
    '- 실존 가수·곡 이름이나 기존 가사 인용 금지.');
  return L.join(String.fromCharCode(10)) + String.fromCharCode(10);
}
