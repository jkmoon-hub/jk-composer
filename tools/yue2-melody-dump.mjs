// 곡의 가수(멜로디) 음 목록을 JSON 으로: node tools/yue2-melody-dump.mjs songs/곡.json 출력.json
// 이어서  ffmpeg 로 결과 flac → 16kHz 모노 wav 변환 후  python -I tools/yue2-melody-check.py 출력.json <wav폴더(std.wav, sing.wav…)>
import fs from 'node:fs';
import { loadSong } from './song-io.mjs';
import { toMonophonic } from '../app/js/abc.js';
const [file, out] = process.argv.slice(2);
const song = loadSong(file);
const mt = song.tracks.find((t) => t.role === 'melody');
fs.writeFileSync(out, JSON.stringify({ bpm: song.bpm, notes: toMonophonic(mt.notes) }));
console.log(`멜로디 ${mt.notes.length}음 → ${out}`);
