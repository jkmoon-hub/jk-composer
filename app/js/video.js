// 연주 영상 그리기 — 곡 데이터와 시간(초)만으로 한 장면을 그린다. 같은 시각이면 언제나 같은 그림이라
// 미리보기와 영상 내보내기가 똑같이 나온다. 스타일 두 가지: 'fall'(폭포수: 음표가 건반으로 떨어짐), 'roll'(피아노롤: 옆으로 흐름)
import { tempoMap } from './score.js';
import { beatsPerBar, songBars, chordTimeline } from './analyze.js';
import { noteName } from './theory.js';
import { CONCEPTS_BY_ID } from './concepts.js';
import { colorOf } from './roll.js';
import { lineTokens } from './lyrics.js';
import { drawStory } from './story.js';
import './story-night.js';        // 시티팝·밤 분위기 장면 모음(스토리 스타일에 장면을 더함)

export const VIDEO_STYLES = [
  { id: 'fall', name: '폭포수', desc: '음표가 위에서 떨어져 건반에 닿아요 (유튜브 연주 영상 스타일)' },
  { id: 'roll', name: '피아노롤', desc: '작곡 화면처럼 음표가 옆으로 흘러가요' },
  { id: 'story', name: '스토리(애니메이션)', desc: '가사 줄마다 그 내용에 맞는 그림이 움직이는 가로 영상 — 스토리보드(story.json)가 있는 AI 곡용 (없으면 폭포수로 대체)' },
  { id: 'shorts', name: '쇼츠(세로)', desc: '세로 9:16 — 가사를 크게 보여 주고 위·아래에 광고 표기 문구를 띄워요 (유튜브 쇼츠용, 구간 자르기 가능)' },
];

const FONT = "'Pretendard','Malgun Gothic','Apple SD Gothic Neo','Noto Sans KR',sans-serif";
const DRUM_PADS = [
  { name: '킥', color: '#ff6b6b', ps: [35, 36] },
  { name: '스네어', color: '#ffd43b', ps: [37, 38, 39, 40] },
  { name: '하이햇', color: '#38d9a9', ps: [42, 44, 46, 54, 56, 69, 70, 80, 81] },
  { name: '탐', color: '#4dabf7', ps: [41, 43, 45, 47, 48, 50] },
  { name: '심벌', color: '#da77f2', ps: [49, 51, 52, 53, 55, 57, 59] },
];
const padOf = (p) => { const i = DRUM_PADS.findIndex((d) => d.ps.includes(p)); return i < 0 ? 2 : i; };
const BLACK = new Set([1, 3, 6, 8, 10]);
const LOOK = 3.0;     // 폭포수: 음표가 떨어지기 시작해서 건반에 닿기까지 (초)
const ROLL_SEC = 9;   // 피아노롤: 화면 가로가 보여주는 시간 (초)
const ROLL_BEFORE = 0.2;

// ───────── 장면 준비 (곡 → 초 단위 음표 목록)
// opts: lead/tail(앞뒤 여유 초),
//   warp  : { fwd(악보 초)→음원 시각 초, inv } — 음원이 악보와 어긋나 있을 때(AI 곡). 없으면 그대로.
//   lyrics: [{ text, tag, s, e, starts[], ends[] }] (박 단위) — 영상에 가라오케식으로 보여 줄 가사 줄
//   audioSec: 음원 길이(초) — 주면 곡 길이를 이것으로 한다
//   extras: [{ name, drum, notes|hits }] — 음원에서 추정한 베이스 음표·드럼 타격(음원 시각 초)
//   members: [{id,name,color}] — 가사 줄의 who({lead,with[]})를 색·이름으로 보여 줄 때(멤버별 보컬)
//   story : { badge?, lines:[{scene, v?}] } — 스토리(애니메이션) 스타일의 줄별 장면표(story.json)
//   shorts: { badge, footer } — 쇼츠(세로) 스타일에서 위쪽 표시(예: "광고 · 추천 링크 포함")와 아래쪽 안내 문구
export function makeScene(song, { lead = 2.2, tail = 2.5, warp = null, lyrics = null, audioSec = 0, extras = null, members = null, shorts = null, story = null } = {}) {
  const tm = tempoMap(song);
  const f = warp ? warp.fwd : (x) => x;
  const bpb = beatsPerBar(song);
  const bars = songBars(song);
  const anySolo = song.tracks.some((t) => t.solo);
  const notes = [], hits = [], legend = [];
  song.tracks.forEach((tr, ti) => {
    if (!(anySolo ? tr.solo : !tr.mute) || !tr.notes.length) return;
    legend.push({ ti, name: tr.name, drum: tr.role === 'drums' });
    for (const n of tr.notes) {
      const s = lead + f(tm.beatToSec(n.t)), e = lead + f(tm.beatToSec(n.t + n.d));
      if (tr.role === 'drums') hits.push({ s, pad: padOf(n.p), v: n.v, ti });
      else notes.push({ s, e, p: n.p, v: n.v, ti });
    }
  });
  // 음원에서 추정한 악기(드럼·베이스): 시간은 이미 음원 기준 초라서 warp 를 거치지 않는다. {name, drum, notes:[{s,e,p,v}] | hits:[{t,pad,v}]}
  (extras || []).forEach((x, k) => {
    const ti = song.tracks.length + k;
    legend.push({ ti, name: x.name, drum: !!x.drum });
    if (x.drum) for (const h of x.hits) hits.push({ s: lead + h.t, pad: h.pad, v: h.v, ti });
    else for (const n of x.notes) notes.push({ s: lead + n.s, e: lead + n.e, p: n.p, v: n.v || 90, ti });
  });
  notes.sort((a, b) => a.s - b.s);
  hits.sort((a, b) => a.s - b.s);
  const maxDur = notes.reduce((m, n) => Math.max(m, n.e - n.s), 0);

  let lo = 127, hi = 0;
  for (const n of notes) { if (n.p < lo) lo = n.p; if (n.p > hi) hi = n.p; }
  if (lo > hi) { lo = 55; hi = 76; }
  // 건반 범위: 옥타브 단위(C~B)로 넓히고 최소 3옥타브
  let kLo = Math.max(21, Math.floor(lo / 12) * 12), kHi = Math.min(108, Math.floor(hi / 12) * 12 + 11);
  let flip = false;
  while (kHi - kLo + 1 < 36) { if (flip ? kHi + 12 <= 108 : kLo - 12 >= 21) { if (flip) kHi += 12; else kLo -= 12; } else if (kHi + 12 <= 108) kHi += 12; else if (kLo - 12 >= 21) kLo -= 12; else break; flip = !flip; }
  // 피아노롤 범위: 실제 음역에 여유를 두고 최소 24반음
  let rLo = lo - 2, rHi = hi + 2;
  while (rHi - rLo + 1 < 24) { if (rLo > 21) rLo--; if (rHi - rLo + 1 < 24 && rHi < 108) rHi++; if (rLo <= 21 && rHi >= 108) break; }

  const musicEnd = audioSec > 0 ? lead + audioSec : lead + f(tm.beatToSec(bars * bpb));
  // 코드: 곡에 코드 기호가 적혀 있으면(song.abcChords, 박 단위) 그대로, 없으면 음에서 감지
  const chords = (song.abcChords
    ? song.abcChords.map((c) => ({ s: lead + f(tm.beatToSec(c.t)), e: lead + f(tm.beatToSec(c.t + c.d)), label: c.label, roman: '' }))
    : chordTimeline(song).filter((c) => c.label).map((c) => ({ s: lead + f(tm.beatToSec(c.t)), e: lead + f(tm.beatToSec(c.t + c.d)), label: c.label, roman: c.roman || '' })));
  const sec = (b) => lead + f(tm.beatToSec(b));
  // 줄 시각: 악보 박 → 음원 초(기본), 또는 abs(소리에서 잰 음원 초: {s,e,starts[],ends[]})가 있으면 그대로(lead 만 더함). src 는 원래 가사 줄 번호.
  const lyr = (lyrics || []).map((l) => (l.abs
    ? { text: l.text, tag: l.tag, who: l.who || null, src: l.src, tokens: lineTokens(l.text), s: lead + l.abs.s, e: lead + l.abs.e, starts: l.abs.starts.map((x) => lead + x), ends: l.abs.ends.map((x) => lead + x) }
    : { text: l.text, tag: l.tag, who: l.who || null, src: l.src, tokens: lineTokens(l.text), s: sec(l.s), e: sec(l.e), starts: l.starts.map(sec), ends: l.ends.map(sec) }));
  const concept = CONCEPTS_BY_ID[song.concept];
  const inv = warp ? warp.inv : (x) => x;
  return {
    song, tm, bpb, bars, lead, tail, notes, hits, legend, maxDur, kLo, kHi, rLo, rHi, chords, musicEnd, lyrics: lyr, members: members || [], shorts: shorts || {}, story: story || null,
    duration: musicEnd + tail,
    hasDrums: hits.length > 0,
    concept: song.subtitle || (concept ? `${concept.emoji} ${concept.name}` : ''),
    keyText: song.key || '',
    /** 영상 시간 중 곡 시작 이후 mt(초)에서의 박 위치 (어긋남 보정 포함) */
    beatOf: (mt) => tm.secToBeat(inv(mt)),
  };
}

// ───────── 작은 도우미
const colCache = new Map();
function rgb(hex) {
  let c = colCache.get(hex);
  if (!c) { const n = parseInt(hex.slice(1), 16); c = [(n >> 16) & 255, (n >> 8) & 255, n & 255]; colCache.set(hex, c); }
  return c;
}
const rgba = (hex, a) => { const [r, g, b] = rgb(hex); return `rgba(${r},${g},${b},${a})`; };
const mix = (hex, w, a = 1) => { const [r, g, b] = rgb(hex); return `rgba(${Math.round(r + (255 - r) * w)},${Math.round(g + (255 - g) * w)},${Math.round(b + (255 - b) * w)},${a})`; };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const rnd = (a, b) => { const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return x - Math.floor(x); };
function rr(g, x, y, w, h, r) {
  g.beginPath();
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  if (g.roundRect) g.roundRect(x, y, w, h, rad);
  else { g.moveTo(x + rad, y); g.arcTo(x + w, y, x + w, y + h, rad); g.arcTo(x + w, y + h, x, y + h, rad); g.arcTo(x, y + h, x, y, rad); g.arcTo(x, y, x + w, y, rad); g.closePath(); }
}
function fitFont(g, text, maxW, size, weight) {
  let s = size;
  g.font = `${weight} ${s}px ${FONT}`;
  while (g.measureText(text).width > maxW && s > size * 0.45) { s -= 2; g.font = `${weight} ${s}px ${FONT}`; }
  return s;
}
function lowerBound(arr, x) { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m].s < x) lo = m + 1; else hi = m; } return lo; }

// 지금 소리 나고 있는 음 (음높이 → 가장 최근에 시작한 음)
function activeNotes(sc, t) {
  const act = new Map(), byTrack = new Set();
  for (let i = lowerBound(sc.notes, t - sc.maxDur - 0.01); i < sc.notes.length; i++) {
    const n = sc.notes[i];
    if (n.s > t) break;
    if (t < n.e) { act.set(n.p, n); byTrack.add(n.ti); }
  }
  return { act, byTrack };
}
function activeHits(sc, t, win = 0.2) {
  const pads = new Array(DRUM_PADS.length).fill(0), tracks = new Set();
  for (let i = lowerBound(sc.hits, t - win); i < sc.hits.length; i++) {
    const h = sc.hits[i];
    if (h.s > t) break;
    const k = (1 - (t - h.s) / win) * (0.4 + 0.6 * (h.v / 127));
    if (k > pads[h.pad]) pads[h.pad] = k;
    tracks.add(h.ti);
  }
  return { pads, tracks };
}

// ───────── 한 장면
export function drawFrame(g, W, H, sc, t, style = 'fall') {
  if (style === 'shorts') return drawShorts(g, W, H, sc, t);
  if (style === 'story' && sc.story) return drawStory(g, W, H, sc, t, { ah: activeHits(sc, t), wrapTokens, FONT, LYR_PRE, LYR_HOLD });
  const u = H / 1080;
  const ah = activeHits(sc, t);
  const an = activeNotes(sc, t);
  background(g, W, H, u, ah.pads[0]);
  if (style === 'roll') drawRoll(g, W, H, u, sc, t, an, ah); else drawFall(g, W, H, u, sc, t, an, ah);
  header(g, W, H, u, sc, t, new Set([...an.byTrack, ...ah.tracks]));
  if (sc.lyrics.length) drawLyrics(g, W, H, u, sc, t);
  overlays(g, W, H, u, sc, t);
}

// ───────── 쇼츠(세로 9:16): 가사 중심. 위: 광고 표기 + 제목, 가운데: 지금 줄(여러 줄로 나눠 크게, 부르는 만큼 색이 참), 아래: 다음 줄 + 안내 문구.
//   킥·스네어 박자에 맞춰 배경 빛이 움직인다(음원에서 추정한 드럼이 있을 때).
function wrapTokens(g, tokens, maxW) {
  // 낱말(띄어쓰기) 단위로 줄바꿈 — 글자 토큰들을 낱말로 묶고(공백은 앞 토큰 끝에 붙어 있음), 낱말 중간에서는 끊지 않는다.
  // 돌려주는 값: [{ items:[{tk, w, ti}], width }]
  const words = []; let cur = [];
  tokens.forEach((tk, ti) => { cur.push({ tk, w: g.measureText(tk.text).width, ti }); if (/\s$/.test(tk.text)) { words.push(cur); cur = []; } });
  if (cur.length) words.push(cur);
  const rows = []; let row = { items: [], width: 0 };
  for (const wd of words) {
    const ww = wd.reduce((a, it) => a + it.w, 0), trail = g.measureText(wd[wd.length - 1].tk.text.match(/\s*$/)[0]).width;   // 줄 끝 공백은 폭에서 뺀다
    if (row.items.length && row.width + ww - trail > maxW) { rows.push(row); row = { items: [], width: 0 }; }
    row.items.push(...wd); row.width += ww;
  }
  if (row.items.length) rows.push(row);
  rows.forEach((r) => { const last = r.items[r.items.length - 1]; r.width -= g.measureText(last.tk.text.match(/\s*$/)[0]).width; });   // 가운데 맞춤이 어긋나지 않게 끝 공백 제외
  return rows;
}
function drawShorts(g, W, H, sc, t) {
  const u = W / 1080;
  const ah = activeHits(sc, t);
  const kick = ah.pads[0] || 0, snare = ah.pads[1] || 0;
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0b0d18'); bg.addColorStop(0.6, '#181d36'); bg.addColorStop(1, '#2a1a40');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W / 2, H * 0.78, 0, W / 2, H * 0.78, W * (0.7 + 0.25 * kick));
  glow.addColorStop(0, `rgba(232,71,139,${0.16 + 0.3 * kick})`); glow.addColorStop(1, 'rgba(232,71,139,0)');
  g.fillStyle = glow; g.fillRect(0, 0, W, H);
  const glow2 = g.createRadialGradient(W / 2, H * 0.22, 0, W / 2, H * 0.22, W * (0.6 + 0.2 * snare));
  glow2.addColorStop(0, `rgba(108,123,255,${0.12 + 0.28 * snare})`); glow2.addColorStop(1, 'rgba(108,123,255,0)');
  g.fillStyle = glow2; g.fillRect(0, 0, W, H);
  const pad = 56 * u, sh = sc.shorts || {};
  g.textBaseline = 'alphabetic';
  // 위: 광고 표기 칩 + 제목
  let y = 120 * u;
  if (sh.badge) {
    g.font = `800 ${34 * u}px ${FONT}`; g.textAlign = 'left';
    const bw = g.measureText(sh.badge).width + 44 * u;
    rr(g, pad, y - 40 * u, bw, 60 * u, 30 * u); g.fillStyle = 'rgba(255,214,102,0.95)'; g.fill();
    g.fillStyle = '#241800'; g.fillText(sh.badge, pad + 22 * u, y);
    y += 96 * u;
  }
  g.fillStyle = '#fff'; g.textAlign = 'left';
  fitFont(g, sc.song.title, W - pad * 2, 64 * u, 800);
  g.fillText(sc.song.title, pad, y);
  g.fillStyle = '#9aa3c0'; g.font = `500 ${28 * u}px ${FONT}`;
  g.fillText(sc.song.subtitle ? sc.song.subtitle : [`♩ ${Math.round(sc.song.bpm)}`, sc.keyText].filter(Boolean).join(' · '), pad, y + 46 * u);
  // 가운데: 가사
  const L = sc.lyrics;
  let i = -1;
  for (let k = 0; k < L.length; k++) { if (L[k].s - LYR_PRE <= t) i = k; else break; }
  if (i >= 0) {
    const cur = L[i], next = L[i + 1];
    const gone = t - (cur.e + Math.min(LYR_HOLD, next ? Math.max(0, next.s - LYR_PRE - cur.e) : LYR_HOLD));
    if (gone <= 0.4) {
      const a = clamp((t - (cur.s - LYR_PRE)) / 0.25, 0, 1) * clamp(1 - gone / 0.4, 0, 1);
      g.save(); g.globalAlpha = a;
      const maxW = W - pad * 2;
      let size = 84 * u, rows;
      for (;;) { g.font = `800 ${size}px ${FONT}`; rows = wrapTokens(g, cur.tokens, maxW); if (rows.length <= 3 || size < 48 * u) break; size -= 4 * u; }
      const lh = size * 1.32, blockH = rows.length * lh, top = H * 0.5 - blockH / 2 + size * 0.35;
      // 뒤판
      g.globalAlpha = a * 0.55; rr(g, pad - 24 * u, top - size * 1.0, maxW + 48 * u, blockH + size * 0.55, 34 * u); g.fillStyle = '#070912'; g.fill(); g.globalAlpha = a;
      // 구간 이름
      g.fillStyle = 'rgba(154,163,192,0.9)'; g.font = `700 ${24 * u}px ${FONT}`; g.textAlign = 'center';
      g.fillText(String(cur.tag || '').toUpperCase().split('').join(' '), W / 2, top - size * 1.0 - 18 * u);
      // 노래가 어디까지 왔나
      let k = 0; while (k < cur.starts.length && cur.starts[k] <= t) k++;
      const pos = k === 0 ? 0 : (k - 1) + clamp((t - cur.starts[k - 1]) / Math.max(0.08, cur.ends[k - 1] - cur.starts[k - 1]), 0, 1);
      const sumW = cur.tokens.reduce((x2, tk) => x2 + tk.w, 0) || 1, scale = cur.starts.length / sumW;
      const bounds = []; { let acc = 0; cur.tokens.forEach((tk) => { bounds.push([acc * scale, (acc + tk.w) * scale]); acc += tk.w; }); }
      g.font = `800 ${size}px ${FONT}`; g.textAlign = 'left';
      rows.forEach((row, ri) => {
        let x = (W - row.width) / 2; const yy = top + ri * lh;
        for (const it of row.items) {
          g.fillStyle = 'rgba(255,255,255,0.6)'; g.fillText(it.tk.text, x, yy);
          const [a0, b0] = bounds[it.ti], fill = it.tk.w > 0 ? clamp((pos - a0) / (b0 - a0), 0, 1) : 0;
          if (fill > 0) { g.save(); g.beginPath(); g.rect(x - 2 * u, yy - size * 1.05, (it.w + 4 * u) * fill, size * 1.5); g.clip(); g.fillStyle = '#ffd86b'; g.shadowColor = '#ffd86b'; g.shadowBlur = 18 * u; g.fillText(it.tk.text, x, yy); g.restore(); }
          x += it.w;
        }
      });
      g.restore();
      // 다음 줄(작게)
      if (next && next.s - t < 6) {
        g.save(); g.textAlign = 'center'; g.globalAlpha = 0.7 * clamp((t - (cur.s + 0.3)) / 0.5, 0, 1);
        g.font = `600 ${36 * u}px ${FONT}`; g.fillStyle = 'rgba(190,198,225,0.9)';
        g.font = `600 ${fitFont(g, next.text.trim(), W - pad * 2, 36 * u, 600)}px ${FONT}`;
        g.fillText(next.text.trim(), W / 2, H * 0.5 + blockH / 2 + size * 1.15 + 20 * u);
        g.restore();
      }
    }
  }
  // 아래: 안내 문구
  if (sh.footer) {
    g.textAlign = 'center'; g.fillStyle = 'rgba(255,255,255,0.92)'; g.font = `700 ${34 * u}px ${FONT}`;
    const lines = String(sh.footer).split('\n');
    lines.forEach((ln, li) => { fitFont(g, ln, W - pad * 2, 34 * u, 700); g.fillText(ln, W / 2, H - 150 * u + li * 46 * u); });
  }
  // 진행 막대
  const p = clamp((t - sc.lead) / (sc.musicEnd - sc.lead), 0, 1);
  g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(0, H - 10 * u, W, 10 * u);
  const pg = g.createLinearGradient(0, 0, W, 0); pg.addColorStop(0, '#6c7bff'); pg.addColorStop(1, '#e8478b');
  g.fillStyle = pg; g.fillRect(0, H - 10 * u, W * p, 10 * u);
}

function background(g, W, H, u, kick) {
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0a0c13'); bg.addColorStop(1, '#151b2e');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W / 2, H * 0.95, 0, W / 2, H * 0.95, W * 0.6);
  glow.addColorStop(0, `rgba(110,125,255,${0.1 + 0.2 * kick})`); glow.addColorStop(1, 'rgba(110,125,255,0)');
  g.fillStyle = glow; g.fillRect(0, 0, W, H);
}

const TOP = 160;
function header(g, W, H, u, sc, t, activeTracks) {
  const pad = 48 * u;
  g.textBaseline = 'alphabetic';
  // 제목·분위기
  g.fillStyle = '#fff'; g.textAlign = 'left';
  const ts = fitFont(g, sc.song.title, W * 0.52, 46 * u, 800);
  g.fillText(sc.song.title, pad, 62 * u);
  g.fillStyle = '#9aa3c0'; g.font = `500 ${24 * u}px ${FONT}`;
  g.fillText([sc.concept, `♩ ${Math.round(sc.song.bpm)}`, sc.keyText].filter(Boolean).join('  ·  '), pad, 62 * u + ts * 0.2 + 34 * u);
  // 코드·마디
  const mt = t - sc.lead;
  const ch = sc.chords.find((c) => t >= c.s && t < c.e);
  g.textAlign = 'right';
  if (ch && mt >= 0) {
    g.fillStyle = '#fff'; g.font = `800 ${60 * u}px ${FONT}`;
    g.fillText(ch.label, W - pad, 70 * u);
  }
  const beat = sc.beatOf(Math.max(0, mt));
  const bar = clamp(Math.floor(beat / sc.bpb + 1e-6) + 1, 1, sc.bars);
  g.fillStyle = '#9aa3c0'; g.font = `500 ${24 * u}px ${FONT}`;
  g.fillText(`${ch && ch.roman && mt >= 0 ? ch.roman + '   ' : ''}마디 ${bar} / ${sc.bars}`, W - pad, 106 * u);
  // 트랙 범례
  let x = pad;
  const y = 134 * u, ph = 30 * u;
  g.textAlign = 'left'; g.font = `600 ${19 * u}px ${FONT}`;
  for (const l of sc.legend) {
    const w = g.measureText(l.name).width + 44 * u;
    if (x + w > W - pad) break;
    const on = activeTracks.has(l.ti), c = colorOf(l.ti);
    rr(g, x, y - ph + 8 * u, w, ph, ph / 2);
    g.fillStyle = on ? rgba(c, 0.28) : 'rgba(255,255,255,0.05)'; g.fill();
    g.fillStyle = on ? c : rgba(c, 0.5);
    g.beginPath(); g.arc(x + 15 * u, y - ph / 2 + 8 * u, 6 * u, 0, Math.PI * 2); g.fill();
    g.fillStyle = on ? '#fff' : '#8991ad';
    g.fillText(l.name, x + 29 * u, y);
    x += w + 10 * u;
  }
}

// ───────── 가사 (가라오케식: 부르는 만큼 색이 차오른다)
const LYR_PRE = 0.7, LYR_HOLD = 1.8;
function drawLyrics(g, W, H, u, sc, t) {
  const L = sc.lyrics;
  let i = -1;
  for (let k = 0; k < L.length; k++) { if (L[k].s - LYR_PRE <= t) i = k; else break; }
  if (i < 0) return;
  const cur = L[i], next = L[i + 1];
  const gone = t - (cur.e + Math.min(LYR_HOLD, next ? Math.max(0, next.s - LYR_PRE - cur.e) : LYR_HOLD));
  if (gone > 0.4) return;
  const a = clamp((t - (cur.s - LYR_PRE)) / 0.3, 0, 1) * clamp(1 - gone / 0.4, 0, 1);
  const cy = (TOP + 150) * u;                       // 글자 기준선(건반 위쪽 빈 공간)
  g.save();
  g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  // 뒤판: 떨어지는 음표 위에서도 글자가 읽히게
  g.globalAlpha = a * 0.62;
  rr(g, W * 0.06, cy - 92 * u, W * 0.88, 196 * u, 26 * u);
  g.fillStyle = '#080a12'; g.fill();
  g.globalAlpha = a;
  // 구간 이름
  g.fillStyle = 'rgba(154,163,192,0.9)'; g.font = `700 ${21 * u}px ${FONT}`; g.textAlign = 'center';
  const tagText = String(cur.tag || '').toUpperCase().split('').join(' ');
  g.fillText(tagText, W / 2, cy - 62 * u);
  // 부르는 멤버: 주인공 이름(색 점) + 함께 겹치는 멤버 점. 4명 이상이면 "전원".
  let leadColor = '#ffd86b';
  if (cur.who && sc.members.length) {
    const byId = Object.fromEntries(sc.members.map((m) => [m.id, m]));
    const lead = byId[cur.who.lead], withs = (cur.who.with || []).map((id) => byId[id]).filter(Boolean);
    if (lead) leadColor = lead.color;
    const all = withs.length >= 4;
    let x = W / 2 + g.measureText(tagText).width / 2 + 28 * u;
    g.textAlign = 'left'; g.font = `800 ${24 * u}px ${FONT}`;
    const chip = (name, color, r) => { g.fillStyle = color; g.beginPath(); g.arc(x + r, cy - 68 * u, r, 0, Math.PI * 2); g.fill(); x += r * 2 + 8 * u; if (name) { g.fillStyle = '#fff'; g.fillText(name, x, cy - 60 * u); x += g.measureText(name).width + 14 * u; } };
    if (all) chip('전원', '#ffd86b', 9 * u);
    else { if (lead) chip(lead.name, lead.color, 9 * u); for (const w of withs) chip('', w.color, 6 * u); }
    g.textAlign = 'center';
  }
  // 지금 줄
  const size = fitFont(g, cur.text.trim(), W * 0.82, 66 * u, 800);
  g.font = `800 ${size}px ${FONT}`;
  const widths = cur.tokens.map((tk) => g.measureText(tk.text).width);
  const total = widths.reduce((x, y) => x + y, 0);
  let x = (W - total) / 2;
  // 노래가 어디까지 왔나 (음절 단위, 지금 부르는 음은 소리 길이만큼 서서히)
  let k = 0; while (k < cur.starts.length && cur.starts[k] <= t) k++;
  const pos = k === 0 ? 0 : (k - 1) + clamp((t - cur.starts[k - 1]) / Math.max(0.08, cur.ends[k - 1] - cur.starts[k - 1]), 0, 1);
  const sumW = cur.tokens.reduce((x2, tk) => x2 + tk.w, 0) || 1, scale = cur.starts.length / sumW;
  let acc = 0;
  g.textAlign = 'left';
  cur.tokens.forEach((tk, ti) => {
    const w = widths[ti], a0 = acc * scale, b0 = (acc + tk.w) * scale; acc += tk.w;
    g.fillStyle = 'rgba(255,255,255,0.62)'; g.fillText(tk.text, x, cy + 20 * u);
    const fill = tk.w > 0 ? clamp((pos - a0) / (b0 - a0), 0, 1) : 0;
    if (fill > 0) {
      g.save(); g.beginPath(); g.rect(x - 2 * u, cy - 70 * u, (w + 4 * u) * fill, 140 * u); g.clip();
      g.fillStyle = leadColor; g.shadowColor = leadColor; g.shadowBlur = 14 * u;
      g.fillText(tk.text, x, cy + 20 * u); g.restore();
    }
    x += w;
  });
  // 다음 줄 (작게)
  if (next && next.s - t < 9) {
    g.textAlign = 'center'; g.shadowBlur = 0;
    const ns = fitFont(g, next.text.trim(), W * 0.78, 36 * u, 600);
    g.font = `600 ${ns}px ${FONT}`; g.fillStyle = 'rgba(190,198,225,0.62)';
    g.fillText(next.text.trim(), W / 2, cy + 82 * u);
  }
  g.restore();
}

function overlays(g, W, H, u, sc, t) {
  // 진행 막대
  const p = clamp((t - sc.lead) / (sc.musicEnd - sc.lead), 0, 1);
  g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(0, H - 8 * u, W, 8 * u);
  const pg = g.createLinearGradient(0, 0, W, 0); pg.addColorStop(0, '#6c7bff'); pg.addColorStop(1, '#e8478b');
  g.fillStyle = pg; g.fillRect(0, H - 8 * u, W * p, 8 * u);
  // 시작 제목 카드
  const a = Math.min(clamp(t / 0.35, 0, 1), clamp((sc.lead - 0.2 - t) / 0.45, 0, 1));
  if (a > 0.001) {
    g.fillStyle = `rgba(8,10,18,${0.86 * a})`; g.fillRect(0, 0, W, H);
    g.globalAlpha = a; g.textAlign = 'center'; g.fillStyle = '#fff';
    fitFont(g, sc.song.title, W * 0.8, 92 * u, 800);
    g.fillText(sc.song.title, W / 2, H / 2 - 4 * u);
    g.fillStyle = '#aab3d4'; g.font = `500 ${34 * u}px ${FONT}`;
    g.fillText([sc.concept, `♩ ${Math.round(sc.song.bpm)}`, sc.keyText].filter(Boolean).join('   ·   '), W / 2, H / 2 + 56 * u);
    g.globalAlpha = 1;
  }
  // 끝 페이드아웃
  const fo = clamp((t - (sc.duration - 1.0)) / 1.0, 0, 1);
  if (fo > 0) { g.fillStyle = `rgba(0,0,0,${fo})`; g.fillRect(0, 0, W, H); }
}

// ───────── 폭포수
function drawFall(g, W, H, u, sc, t, an, ah) {
  const progH = 8 * u, gap = 10 * u, padH = 70 * u, kbH = 180 * u;
  const bottom = H - progH - gap;
  const padsTop = sc.hasDrums ? bottom - padH : bottom;
  const kbBottom = sc.hasDrums ? padsTop - gap : bottom;
  const kbTop = kbBottom - kbH, fallTop = TOP * u, fallH = kbTop - fallTop;
  const speed = fallH / LOOK;

  // 건반 배치
  const keys = new Map();
  let nWhite = 0;
  for (let p = sc.kLo; p <= sc.kHi; p++) if (!BLACK.has(p % 12)) nWhite++;
  const kw = Math.min(64 * u, (W - 96 * u) / nWhite), x0 = (W - kw * nWhite) / 2;
  let wi = 0;
  for (let p = sc.kLo; p <= sc.kHi; p++) {
    if (!BLACK.has(p % 12)) { keys.set(p, { x: x0 + wi * kw, w: kw, white: true }); wi++; }
    else { const bw = kw * 0.62; keys.set(p, { x: x0 + wi * kw - bw / 2, w: bw, white: false }); }
  }

  // 떨어지는 음표
  g.save();
  g.beginPath(); g.rect(0, fallTop, W, fallH); g.clip();
  for (let p = sc.kLo; p <= sc.kHi; p++) {
    const k = keys.get(p);
    if (!k.white) continue;
    if (p % 12 === 0) { g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(k.x, fallTop, 1.5 * u, fallH); }
    else if (p % 12 === 5) { g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(k.x, fallTop, 1 * u, fallH); }
  }
  const first = lowerBound(sc.notes, t - sc.maxDur - 0.01);
  for (const pass of [true, false]) {
    for (let i = first; i < sc.notes.length; i++) {
      const n = sc.notes[i];
      if (n.s > t + LOOK) break;
      if (n.e < t) continue;
      const k = keys.get(n.p);
      if (!k || k.white !== pass) continue;
      const yBot = kbTop - (n.s - t) * speed, yTop = kbTop - (n.e - t) * speed;
      const h = Math.max(yBot - yTop - 4 * u, 12 * u), y = yBot - 2 * u - h;   // 같은 음이 이어질 때 마디가 구분되게 살짝 띄움
      const on = n.s <= t;
      const c = colorOf(n.ti);
      const fade = clamp((yBot - fallTop) / (110 * u), 0.15, 1);
      g.globalAlpha = fade;
      rr(g, k.x + 2 * u, y, k.w - 4 * u, h, 7 * u);
      g.fillStyle = on ? mix(c, 0.3) : c; g.fill();
      g.lineWidth = 2 * u; g.strokeStyle = on ? 'rgba(255,255,255,0.85)' : mix(c, 0.55, 0.7); g.stroke();
    }
  }
  g.globalAlpha = 1;
  g.restore();

  // 건반
  const whiteH = kbH, blackH = kbH * 0.62;
  g.fillStyle = '#2b3150'; g.fillRect(x0 - 4 * u, kbTop - 5 * u, kw * nWhite + 8 * u, 5 * u);
  for (let p = sc.kLo; p <= sc.kHi; p++) {
    const k = keys.get(p);
    if (!k.white) continue;
    const a = an.act.get(p);
    rr(g, k.x + 1 * u, kbTop, k.w - 2 * u, whiteH, 7 * u);
    if (a) { const c = colorOf(a.ti); const gr = g.createLinearGradient(0, kbTop, 0, kbTop + whiteH); gr.addColorStop(0, c); gr.addColorStop(1, mix(c, 0.7)); g.fillStyle = gr; }
    else g.fillStyle = '#eef0f8';
    g.fill();
    if (p % 12 === 0) { g.fillStyle = a ? '#fff' : '#8b93ad'; g.font = `600 ${15 * u}px ${FONT}`; g.textAlign = 'center'; g.fillText(noteName(p), k.x + k.w / 2, kbTop + whiteH - 10 * u); }
  }
  for (let p = sc.kLo; p <= sc.kHi; p++) {
    const k = keys.get(p);
    if (k.white) continue;
    const a = an.act.get(p);
    rr(g, k.x, kbTop, k.w, blackH, 5 * u);
    g.fillStyle = a ? colorOf(a.ti) : '#181b28'; g.fill();
    g.strokeStyle = a ? 'rgba(255,255,255,0.8)' : '#000'; g.lineWidth = 1.5 * u; g.stroke();
  }

  // 막 시작한 음: 건반에서 퍼지는 빛과 불꽃
  g.globalCompositeOperation = 'lighter';
  for (let i = lowerBound(sc.notes, t - 0.5); i < sc.notes.length; i++) {
    const n = sc.notes[i];
    if (n.s > t) break;
    const k = keys.get(n.p);
    if (!k) continue;
    const a = (t - n.s) / 0.5, cx = k.x + k.w / 2, c = colorOf(n.ti);
    const rad = (22 + 70 * a) * u;
    const gr = g.createRadialGradient(cx, kbTop, 0, cx, kbTop, rad);
    gr.addColorStop(0, rgba(c, 0.55 * (1 - a))); gr.addColorStop(1, rgba(c, 0));
    g.fillStyle = gr; g.fillRect(cx - rad, kbTop - rad, rad * 2, rad * 2);
    g.fillStyle = mix(c, 0.5, 0.9 * (1 - a));
    for (let j = 0; j < 5; j++) {
      const ang = -Math.PI * (0.12 + 0.76 * rnd(n.p + j, n.s)), d = a * (40 + 70 * rnd(j, n.p)) * u;
      g.beginPath(); g.arc(cx + Math.cos(ang) * d, kbTop + Math.sin(ang) * d, 3.5 * u * (1 - a), 0, Math.PI * 2); g.fill();
    }
  }
  g.globalCompositeOperation = 'source-over';

  if (sc.hasDrums) drumPads(g, W, u, padsTop, padH, ah.pads);
}

function drumPads(g, W, u, y, h, pads) {
  const pad = 48 * u, gap = 12 * u, n = DRUM_PADS.length;
  const w = (W - pad * 2 - gap * (n - 1)) / n;
  DRUM_PADS.forEach((d, i) => {
    const x = pad + i * (w + gap), k = pads[i];
    rr(g, x, y, w, h, 12 * u);
    g.fillStyle = k > 0.01 ? rgba(d.color, 0.14 + 0.78 * k) : 'rgba(255,255,255,0.05)'; g.fill();
    g.strokeStyle = k > 0.01 ? rgba(d.color, 0.5 + 0.5 * k) : 'rgba(255,255,255,0.1)'; g.lineWidth = 2 * u; g.stroke();
    g.fillStyle = k > 0.25 ? '#fff' : '#8991ad'; g.font = `700 ${24 * u}px ${FONT}`; g.textAlign = 'center';
    g.fillText(d.name, x + w / 2, y + h / 2 + 8 * u);
  });
}

// ───────── 피아노롤
function drawRoll(g, W, H, u, sc, t, an, ah) {
  const progH = 8 * u, gap = 10 * u;
  const leftW = 150 * u, areaTop = TOP * u;
  const laneRow = 22 * u, laneH = sc.hasDrums ? DRUM_PADS.length * laneRow : 0;
  const areaBottom = H - progH - gap - laneH - (sc.hasDrums ? gap : 0);
  const nRows = sc.rHi - sc.rLo + 1;
  const rowH = Math.min(30 * u, (areaBottom - areaTop) / nRows);
  const top0 = areaTop + ((areaBottom - areaTop) - rowH * nRows) / 2;
  const yOf = (p) => top0 + (sc.rHi - p) * rowH;
  const pps = (W - leftW) / ROLL_SEC, playX = leftW + ROLL_BEFORE * (W - leftW);
  const xOf = (s) => playX + (s - t) * pps;

  g.save();
  g.beginPath(); g.rect(leftW, areaTop, W - leftW, areaBottom - areaTop); g.clip();
  for (let p = sc.rLo; p <= sc.rHi; p++) {
    g.fillStyle = BLACK.has(p % 12) ? 'rgba(255,255,255,0.025)' : 'rgba(255,255,255,0.06)';
    g.fillRect(leftW, yOf(p), W - leftW, rowH);
    if (p % 12 === 0) { g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(leftW, yOf(p) + rowH - 1, W - leftW, 1.5 * u); }
  }
  // 박·마디 줄
  const mt = t - sc.lead;
  const b0 = Math.max(0, Math.floor(sc.tm.secToBeat(Math.max(0, mt - ROLL_BEFORE * ROLL_SEC)))), b1 = Math.ceil(sc.tm.secToBeat(Math.max(0, mt + ROLL_SEC)));
  g.font = `600 ${18 * u}px ${FONT}`; g.textAlign = 'left';
  for (let b = b0; b <= b1; b++) {
    const x = xOf(sc.lead + sc.tm.beatToSec(b));
    const bar = b % sc.bpb === 0;
    g.fillStyle = bar ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.07)';
    g.fillRect(x, areaTop, bar ? 2 * u : 1 * u, areaBottom - areaTop);
    if (bar && b / sc.bpb < sc.bars) { g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillText(String(b / sc.bpb + 1), x + 6 * u, areaTop + 20 * u); }
  }
  // 음표
  for (let i = lowerBound(sc.notes, t - ROLL_BEFORE * ROLL_SEC - sc.maxDur - 0.01); i < sc.notes.length; i++) {
    const n = sc.notes[i];
    if (n.s > t + ROLL_SEC) break;
    if (n.e < t - ROLL_BEFORE * ROLL_SEC || n.p < sc.rLo || n.p > sc.rHi) continue;
    const x1 = xOf(n.s), x2 = xOf(n.e), c = colorOf(n.ti);
    const on = n.s <= t && t < n.e, past = n.e <= t;
    rr(g, x1, yOf(n.p) + 2 * u, Math.max(x2 - x1, 7 * u), Math.max(rowH - 4 * u, 6 * u), 5 * u);
    g.globalAlpha = past ? 0.42 : 1;
    g.fillStyle = on ? mix(c, 0.35) : c; g.fill();
    if (on) { g.lineWidth = 2 * u; g.strokeStyle = '#fff'; g.stroke(); }
    g.globalAlpha = 1;
  }
  // 재생선
  const pl = g.createLinearGradient(playX - 26 * u, 0, playX + 26 * u, 0);
  pl.addColorStop(0, 'rgba(160,175,255,0)'); pl.addColorStop(0.5, 'rgba(160,175,255,0.35)'); pl.addColorStop(1, 'rgba(160,175,255,0)');
  g.fillStyle = pl; g.fillRect(playX - 26 * u, areaTop, 52 * u, areaBottom - areaTop);
  g.fillStyle = '#fff'; g.fillRect(playX - 1.5 * u, areaTop, 3 * u, areaBottom - areaTop);
  // 막 시작한 음 불꽃
  g.globalCompositeOperation = 'lighter';
  for (let i = lowerBound(sc.notes, t - 0.45); i < sc.notes.length; i++) {
    const n = sc.notes[i];
    if (n.s > t) break;
    if (n.p < sc.rLo || n.p > sc.rHi) continue;
    const a = (t - n.s) / 0.45, cy = yOf(n.p) + rowH / 2, c = colorOf(n.ti), rad = (16 + 46 * a) * u;
    const gr = g.createRadialGradient(playX, cy, 0, playX, cy, rad);
    gr.addColorStop(0, rgba(c, 0.6 * (1 - a))); gr.addColorStop(1, rgba(c, 0));
    g.fillStyle = gr; g.fillRect(playX - rad, cy - rad, rad * 2, rad * 2);
  }
  g.globalCompositeOperation = 'source-over';
  g.restore();

  // 왼쪽 건반
  for (let p = sc.rLo; p <= sc.rHi; p++) {
    const a = an.act.get(p), black = BLACK.has(p % 12), y = yOf(p);
    g.fillStyle = a && !black ? colorOf(a.ti) : '#e9ecf6';
    g.fillRect(0, y + 0.5 * u, leftW - 4 * u, rowH - 1 * u);
    if (black) { g.fillStyle = a ? colorOf(a.ti) : '#1c2033'; g.fillRect(0, y + 0.5 * u, leftW * 0.62, rowH - 1 * u); }
    if (p % 12 === 0) { g.fillStyle = a ? '#fff' : '#69708c'; g.font = `600 ${Math.min(15 * u, rowH * 0.8)}px ${FONT}`; g.textAlign = 'right'; g.fillText(noteName(p), leftW - 12 * u, y + rowH - 4 * u); }
  }
  g.fillStyle = '#2b3150'; g.fillRect(leftW - 4 * u, areaTop, 4 * u, areaBottom - areaTop);

  // 드럼 줄
  if (sc.hasDrums) {
    const ly = areaBottom + gap;
    DRUM_PADS.forEach((d, i) => {
      const y = ly + i * laneRow, k = ah.pads[i];
      g.fillStyle = i % 2 ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.06)'; g.fillRect(leftW, y, W - leftW, laneRow);
      g.fillStyle = k > 0.25 ? '#fff' : '#8991ad'; g.font = `700 ${16 * u}px ${FONT}`; g.textAlign = 'right'; g.fillText(d.name, leftW - 12 * u, y + laneRow - 6 * u);
    });
    g.save(); g.beginPath(); g.rect(leftW, ly, W - leftW, laneH); g.clip();
    for (let i = lowerBound(sc.hits, t - ROLL_BEFORE * ROLL_SEC - 0.1); i < sc.hits.length; i++) {
      const h = sc.hits[i];
      if (h.s > t + ROLL_SEC) break;
      const age = t - h.s, c = DRUM_PADS[h.pad].color, y = ly + h.pad * laneRow + laneRow / 2;
      const hot = age >= 0 && age < 0.15 ? 1 - age / 0.15 : 0;
      g.fillStyle = age > 0 ? rgba(c, 0.4 + 0.6 * hot) : c;
      g.beginPath(); g.arc(xOf(h.s), y, (6 + 5 * hot) * u, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  }
}

// ───────── 유튜브 업로드용 제목·설명
export function youtubeText(song) {
  const c = CONCEPTS_BY_ID[song.concept];
  const title = c ? `${song.title} | ${c.name}` : song.title;
  const lines = [song.title, '', [c && c.name, `BPM ${Math.round(song.bpm)}`, song.key].filter(Boolean).join(' · '), '', ...(song.credit ? [song.credit, ''] : []), 'Made with JK 작곡실', '', song.aiTags || `#${(c ? c.name : '음악').replace(/[\s·()\/]/g, '')} #작곡 #연주영상`];
  return { title, description: lines.join('\n') };
}
