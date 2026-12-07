// 파일 열기/저장, 곡 폴더(서버) 연동
import { S, loadSong } from './state.js';
import { normalizeSong, stringifySong, extractJson, tempoMap } from './score.js';
import { midiToSong, writeMidi } from './midi.js';
import { renderWav } from './synth.js';
import { endBeat } from './transport.js';
import { toast, download, safeName } from './ui.js';
import { activeFont, SF, sfGainLin } from './soundfont.js';

export async function openFile(file) {
  const ext = (file.name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
  try {
    let song;
    if (ext === '.json' || ext === '.txt') song = normalizeSong(extractJson(await file.text()));
    else song = midiToSong(new Uint8Array(await file.arrayBuffer()), file.name);
    loadSong(song);
    afterLoad(song, file.name);
  } catch (e) {
    toast(`파일을 열 수 없어요: ${e.message}`, { kind: 'err', ms: 6000 });
  }
}

export function afterLoad(song, name) {
  const notes = song.tracks.reduce((a, t) => a + t.notes.length, 0);
  toast(`"${name}" 불러옴 — 트랙 ${song.tracks.length}개, 음표 ${notes}개. 🎨 컨셉 바꾸기로 악기를 한 번에 바꿔 보세요!`, { kind: 'ok', ms: 6000 });
  const rep = /\.(mid|midi|rmi)$/i.test(name) ? midiToSong.report : null;
  if (rep && rep.length) {
    const n = rep.reduce((a, r) => a + r.fixed, 0);
    toast(`⚠ 이 MIDI는 ${rep.length}개 채널(음표 ${n}개)의 세기(벨로시티)가 1로 잠겨 있어서 그대로는 거의 안 들려요. 자연스러운 세기로 복원했어요 — 드럼은 악기별 기본 세기, 나머지는 표현(CC11) 변화 또는 보통 세기.`, { kind: 'warn', ms: 12000 });
  }
}

export function saveMidi() {
  download(writeMidi(S.song), safeName(S.song.title) + '.mid', 'audio/midi');
}
export function saveJson() {
  download(stringifySong(S.song) + '\n', safeName(S.song.title) + '.json', 'application/json');
}
export async function saveWav() {
  const t = toast('WAV로 만드는 중… (곡 길이에 따라 몇 초 걸려요)', { ms: 0 });
  try {
    await new Promise((r) => setTimeout(r, 30));
    const { wav } = await renderWav(S.song, tempoMap(S.song), endBeat(), { userFx: S.userFx, font: activeFont(), sfThick: SF.thick, sfSynthDrums: SF.synthDrums, sfGain: sfGainLin() });
    download(wav, safeName(S.song.title) + '.wav');
    t.close(); toast('WAV 저장 완료', { kind: 'ok' });
  } catch (e) { t.close(); toast('WAV 만들기 실패: ' + e.message, { kind: 'err', ms: 6000 }); }
}

// ── 곡 폴더 (서버)
export async function serverStatus() {
  try { const r = await fetch('/api/status'); return r.ok ? await r.json() : null; } catch { return null; }
}
export async function listFolder() {
  const r = await fetch('/api/songs');
  if (!r.ok) throw new Error('목록을 가져올 수 없어요');
  const items = await r.json();
  const by = new Map();
  for (const it of items) {
    const base = it.name.replace(/\.(mid|midi|json)$/i, '');
    const e = by.get(base) || { base, json: false, mid: false, mtime: 0 };
    if (/\.json$/i.test(it.name)) e.json = true; else e.mid = true;
    e.mtime = Math.max(e.mtime, it.mtime);
    by.set(base, e);
  }
  return { raw: items, groups: [...by.values()].sort((a, b) => b.mtime - a.mtime) };
}
export async function loadFromFolder(group) {
  const name = group.json ? group.base + '.json' : group.base + (group.mid ? '.mid' : '');
  const r = await fetch('/api/songs/' + encodeURIComponent(name));
  if (!r.ok) throw new Error('파일을 읽을 수 없어요');
  const song = name.endsWith('.json') ? normalizeSong(extractJson(await r.text())) : midiToSong(new Uint8Array(await r.arrayBuffer()), name);
  loadSong(song);
  afterLoad(song, name);
}
export async function saveToFolder() {
  const base = safeName(S.song.title);
  const put = (name, body) => fetch('/api/songs/' + encodeURIComponent(name), { method: 'PUT', body });
  const [a, b] = await Promise.all([put(base + '.json', stringifySong(S.song) + '\n'), put(base + '.mid', writeMidi(S.song))]);
  if (!a.ok || !b.ok) throw new Error('저장 실패 (서버가 켜져 있나요?)');
  return base;
}
