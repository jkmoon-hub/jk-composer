#!/usr/bin/env node
// 변환:  node tools/convert.mjs 입력.json 출력.mid   (또는 .mid → .json)
import { loadSong, saveSong } from './song-io.mjs';

const [inp, out] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!inp || !out) { console.error('사용법: node tools/convert.mjs <입력> <출력> (.json 또는 .mid)'); process.exit(1); }
saveSong(loadSong(inp), out);
console.log(`저장: ${out}`);
