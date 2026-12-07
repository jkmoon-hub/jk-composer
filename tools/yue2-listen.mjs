// YuE2 결과 폴더(<곡>/<a,b…>/audio.flac + score.abc) → 듣기 편한 mp3 + 곡별 첫 후렴 비교 파일 + 목차
//   node tools/yue2-listen.mjs --in yue2-out/nightdrive --out yue2-out/nightdrive-listen [--clip 18]
// 첫 후렴 위치 = 악보(score.abc)에서 보컬 마디 중 첫 "% chorus" 가 시작되는 마디 비율 × 오디오 길이(어림값).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (n, d = '') => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const IN = path.resolve(opt('in')), OUT = path.resolve(opt('out')), CLIP = +opt('clip', '18');
if (!opt('in') || !opt('out')) { console.error('사용법: node tools/yue2-listen.mjs --in 결과폴더 --out 청취폴더'); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });
const ff = (a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]);
const dur = (f) => +execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }).trim();

function scoreInfo(abc) {
  const key = (abc.match(/^K:\s*(\S+)/m) || [])[1] || '?', bpm = (abc.match(/^Q:\s*1\/4=(\d+)/m) || [])[1] || '?';
  let sec = '', voice = '', bars = 0, chorusAt = -1;
  for (const raw of abc.split('\n')) {
    const l = raw.trim();
    if (l.startsWith('%')) { sec = l.slice(1).trim().toLowerCase(); continue; }
    const v = l.match(/^V:\s*(\S+)/); if (v) { voice = v[1]; continue; }
    if (voice !== 'Vocal' || !l || /^[A-Z]:/.test(l)) continue;
    if (chorusAt < 0 && sec.startsWith('chorus')) chorusAt = bars;
    for (const tok of l.split('|').map((t) => t.trim()).filter(Boolean)) { const z = tok.match(/^Z(\d*)$/); bars += z ? (+z[1] || 1) : 1; }
  }
  return { key, bpm, bars, chorusFrac: chorusAt >= 0 && bars ? chorusAt / bars : 0.3 };
}

const lines = ['곡별 청취 파일 (' + path.basename(OUT) + ')', ''];
for (const song of fs.readdirSync(IN).filter((d) => fs.statSync(path.join(IN, d)).isDirectory()).sort()) {
  const vars = fs.readdirSync(path.join(IN, song)).filter((v) => fs.existsSync(path.join(IN, song, v, 'audio.flac'))).sort();
  if (!vars.length) continue;
  const parts = [], info = [];
  for (const v of vars) {
    const dir = path.join(IN, song, v), flac = path.join(dir, 'audio.flac');
    const d = dur(flac), s = fs.existsSync(path.join(dir, 'score.abc')) ? scoreInfo(fs.readFileSync(path.join(dir, 'score.abc'), 'utf8')) : { key: '?', bpm: '?', chorusFrac: 0.3 };
    ff(['-i', flac, '-b:a', '256k', path.join(OUT, `${song}_${v}.mp3`)]);
    const st = Math.max(0, Math.min(d - CLIP, s.chorusFrac * d - 1));
    const clip = path.join(OUT, `.clip_${song}_${v}.wav`);
    ff(['-ss', st.toFixed(2), '-t', String(CLIP), '-i', flac, '-af', `afade=t=in:d=0.4,afade=t=out:st=${CLIP - 1}:d=1,apad=pad_dur=1.5`, '-ar', '48000', '-ac', '2', clip]);
    parts.push(clip);
    info.push(`${v}: ${s.key} ♩${s.bpm} ${Math.round(d)}초 (후렴 약 ${Math.round(st)}초부터)`);
  }
  const cmp = `비교_${song}_첫후렴_${vars.join('-')}.mp3`;
  ff([...parts.flatMap((p) => ['-i', p]), '-filter_complex', parts.map((_, i) => `[${i}:a]`).join('') + `concat=n=${parts.length}:v=0:a=1`, '-b:a', '256k', path.join(OUT, cmp)]);
  parts.forEach((p) => fs.rmSync(p));
  lines.push(`[${song}]  ${cmp} : ${vars.join(' → ')} (각 ${CLIP}초, 사이 1.5초 쉼)`, '  ' + info.join(' | '));
  console.log(song, info.join(' | '));
}
lines.push('', '※ 첫 후렴 위치는 악보 마디 비율로 어림한 값이라 몇 초 어긋날 수 있어요.');
// 품질 검사(악보 잘림·빠진 구간·중간 무음·클리핑·끝 끊김 + Studio 점수) → 품질.txt  (--no-quality 로 끔)
if (!args.includes('--no-quality')) {
  try {
    execFileSync('python', [path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'yue2-post', 'post.py'), 'quality', IN, '--out', path.join(OUT, '품질.txt')],
      { stdio: 'inherit', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    lines.push('※ 기계 품질 검사 결과는 같은 폴더의 품질.txt (확인 필요 곡이 위쪽).');
  } catch (e) { console.warn('품질 검사 건너뜀:', e.message); }
}
fs.writeFileSync(path.join(OUT, '목차.txt'), lines.join('\n') + '\n');
console.log('→ ' + OUT);
