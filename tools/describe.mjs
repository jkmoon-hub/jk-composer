#!/usr/bin/env node
// 곡을 텍스트로 "들려주는" 도구 — Claude가 자기 곡(.json) 또는 사용자가 고친 곡(.mid/.json)을 읽을 때 쓴다.
//   node tools/describe.mjs songs/my-song.json              요약(트랙·코드 진행·밀도·드럼 패턴·점검 결과)
//   node tools/describe.mjs songs/my-song.mid --detail      모든 음표를 마디별로 나열
//   node tools/describe.mjs songs/my-song.json --bars 9-16  특정 마디만
import { loadSong } from './song-io.mjs';
import { describeSong } from '../app/js/analyze.js';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--') && !/^\d+(-\d+)?$/.test(a));
if (!file) {
  console.error('사용법: node tools/describe.mjs <파일.json|파일.mid> [--detail] [--bars 9-16]');
  process.exit(1);
}
const detail = args.includes('--detail');
let fromBar = 1, toBar = Infinity;
const bi = args.indexOf('--bars');
if (bi >= 0 && args[bi + 1]) {
  const [a, b] = args[bi + 1].split('-').map(Number);
  fromBar = a || 1; toBar = b || a || Infinity;
}
try {
  console.log(describeSong(loadSong(file), { detail, fromBar, toBar }));
} catch (e) {
  console.error('읽기 실패:', e.message);
  process.exit(1);
}
