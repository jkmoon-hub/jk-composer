// Node용 곡 파일 입출력: .json(Claude 형식) 또는 .mid 를 읽어 song 객체로, song을 .json/.mid 로 저장
import fs from 'node:fs';
import path from 'node:path';
import { normalizeSong, stringifySong, extractJson } from '../app/js/score.js';
import { midiToSong, writeMidi } from '../app/js/midi.js';

export function loadSong(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.mid' || ext === '.midi') return midiToSong(new Uint8Array(fs.readFileSync(file)), path.basename(file));
  const raw = extractJson(fs.readFileSync(file, 'utf8'));
  return normalizeSong(raw);
}

export function saveSong(song, file) {
  const ext = path.extname(file).toLowerCase();
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  if (ext === '.mid' || ext === '.midi') fs.writeFileSync(file, writeMidi(song));
  else fs.writeFileSync(file, stringifySong(song) + '\n');
}
