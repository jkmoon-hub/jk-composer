// AI 곡(YuE2 음원 + 악보 + 가사)을 영상 장면으로 — 브라우저용. 패키지는 tools/ai-song-pack.mjs 가 ai-songs/<id>/ 에 만든다.
//   listAiSongs() → 목록,  loadAiSong(meta) → { scene, pcm, meta, stats }  (scene: video.js makeScene 결과, pcm: 영상 소리 {L,R,length} 앞에 lead 만큼 무음)
import { parseAbc } from './abcnotes.js';
import { parseLyricSections, buildLyricLines } from './lyrics.js';
import { makeScene } from './video.js';
import { abcToSong, makeWarp } from './aisong-core.js';
export { abcToSong, makeWarp };

const SR = 48000;

export async function listAiSongs() {
  try { const r = await fetch('/api/aisongs'); return r.ok ? await r.json() : []; } catch { return []; }
}

/** extras.json → 장면용 악기 묶음. 박 격자·코드 뿌리음 점검(stats.use)을 통과한 것만 쓴다. */
function extraGroups(ex) {
  if (!ex) return [];
  const use = (ex.stats && ex.stats.use) || {}, out = [];
  if (use.bass && ex.bass.length) out.push({ name: '베이스 (소리에서 추정)', drum: false, notes: ex.bass.map((b) => ({ s: b.s, e: b.e, p: b.p, v: 90 })) });
  const hits = ex.drums.filter((h) => (h.pad === 0 && use.kick) || (h.pad === 1 && use.snare) || (h.pad === 2 && use.hat));
  if (hits.length) out.push({ name: '드럼 (소리에서 추정)', drum: true, hits });
  return out;
}

const cache = new Map();
/** 패키지 하나를 읽어 영상 장면과 소리를 만든다 (같은 곡은 한 번만) */
export async function loadAiSong(meta, { lead = 2.2, tail = 2.5, onProgress = () => {} } = {}) {
  if (cache.has(meta.id)) return cache.get(meta.id);
  const get = async (name, kind = 'text') => {
    const r = await fetch(`/api/aisongs/${encodeURIComponent(meta.id)}/${name}`);
    if (!r.ok) throw new Error(`${meta.id}/${name} 를 읽을 수 없어요 (${r.status})`);
    return kind === 'text' ? r.text() : kind === 'json' ? r.json() : r.arrayBuffer();
  };
  onProgress('악보·가사 읽는 중…');
  const [abcText, lyricsText, sync, extras, membersData, storyData, timingData] = await Promise.all([get('score.abc'), get('lyrics.txt'), get('sync.json', 'json'), get('extras.json', 'json').catch(() => null), get('members.json', 'json').catch(() => null), get('story.json', 'json').catch(() => null), get('lyric_timing.json', 'json').catch(() => null)]);
  const abc = parseAbc(abcText);
  const song = abcToSong(abc, { title: meta.title, subtitle: meta.subtitle });
  const songRich = abcToSong(abc, { title: meta.title, subtitle: meta.subtitle, chords: true });
  const upb = abc.unitsPerBeat;
  let lines = buildLyricLines(abc, parseLyricSections(lyricsText)).map((l) => ({ text: l.text, tag: l.tag, s: l.s / upb, e: l.e / upb, starts: l.starts.map((x) => x / upb), ends: l.ends.map((x) => x / upb) }));
  // 소리에서 잰 줄 시각(lyric_timing.json, mode 'free')이 있으면 그걸 쓴다: AI 가 가사를 건너뛰거나 되풀이한 것까지 들린 순서 그대로, 시간은 음원 시각(초)
  if (timingData && timingData.mode === 'free') {
    const flat = []; for (const sec of parseLyricSections(lyricsText)) for (const t of sec.lines) flat.push({ text: t, tag: sec.tag });
    lines = timingData.lines.filter((tl) => flat[tl.src]).map((tl) => ({ text: flat[tl.src].text, tag: flat[tl.src].tag, src: tl.src, abs: { s: tl.s, e: tl.e, starts: tl.starts, ends: tl.ends } }));
  }
  // 멤버별 보컬 곡이면 줄마다 누가 부르는지(색·이름)를 붙인다 — 줄 순서는 가사 줄 순서와 같다
  if (membersData && membersData.sections) { const flat = membersData.sections.flatMap((x) => x.lines); lines.forEach((l, i) => { l.who = flat[i] || null; }); }
  onProgress('음원 읽는 중… (큰 파일은 몇 초 걸려요)');
  const ab = await get('audio', 'buf');
  const ctx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, SR, SR);   // 디코딩 전용(소리는 안 낸다), 48kHz 로 변환됨
  const dec = await ctx.decodeAudioData(ab);
  const audioSec = dec.length / dec.sampleRate;
  const total = Math.ceil((lead + audioSec + tail) * SR) + 8;
  const L = new Float32Array(total), R = new Float32Array(total), at = Math.round(lead * SR);
  const l0 = dec.getChannelData(0), r0 = dec.numberOfChannels > 1 ? dec.getChannelData(1) : l0;
  if (dec.sampleRate !== SR) throw new Error(`음원 표본 속도가 ${dec.sampleRate}Hz 예요(48000Hz 만 지원)`);
  L.set(l0, at); R.set(r0, at);
  const warp = makeWarp(sync.points);
  const groups = extraGroups(extras);
  const sceneLean = makeScene(song, { lead, tail, warp, lyrics: lines, audioSec, members: membersData ? membersData.members : null, shorts: meta.shorts || null, story: storyData });                              // 보컬·반주 멜로디만
  const scene = groups.length || songRich.tracks.length > song.tracks.length ? makeScene(songRich, { lead, tail, warp, lyrics: lines, audioSec, extras: groups, members: membersData ? membersData.members : null, shorts: meta.shorts || null, story: storyData }) : sceneLean;   // + 코드·베이스·드럼
  const res = { scene, sceneLean, pcm: { L, R, length: total }, meta, sync, extras, extraNames: groups.map((g) => g.name), audioSec, lines: lines.length };
  cache.set(meta.id, res);
  return res;
}
