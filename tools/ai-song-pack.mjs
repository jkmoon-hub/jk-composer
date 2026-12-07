// AI 곡 영상 패키지 만들기 — YuE2 가 만든 음원 + 악보 + 가사 → ai-songs/<id>/ (앱의 영상 창이 읽는다)
//   (랩 곡: --sync rhythm 을 붙이면 음 높이 대신 박자로 시간을 맞춘다)
//   node tools/ai-song-pack.mjs --id wild-heart --title "Wild Heart" --audio yue2-out/free/en_v2/audio.flac --abc 악보.abc --lyrics 가사.txt [--subtitle "AI 작곡 · English"] [--members 배분.json]
// 하는 일: 악보·가사를 패키지 폴더에 복사하고, 음원과 악보의 시간 어긋남을 재서 sync.json 을 만들고(tools/ai-song-align.mjs), 음원에서 드럼·베이스를 추정해 extras.json 을 만들고(tools/ai-song-extras.mjs),
//         가사 줄이 악보의 노래 구간에 모두 짝지어지는지 확인한 뒤 meta.json 을 쓴다. 음원 파일은 복사하지 않고 있는 자리를 가리킨다(40MB 안팎이라).
// 화면에 보이는 가사(--lyrics)는 발음 표기가 아니라 표준 표기를 쓰는 것이 좋다. 음원을 만들 때 쓴 가사와 줄 수·음절 수는 같아야 한다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { lyricLinesFromText, lineSyllables } from '../app/js/lyrics.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d = '') => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const id = opt('id'), title = opt('title'), audio = opt('audio'), abcFile = opt('abc'), lyricsFile = opt('lyrics');
if (!id || !title || !audio || !abcFile || !lyricsFile) { console.error('사용법: node tools/ai-song-pack.mjs --id wild-heart --title "Wild Heart" --audio 음원.flac --abc 악보.abc --lyrics 가사.txt [--subtitle "…"]'); process.exit(1); }
if (!/^[a-z0-9][a-z0-9_-]*$/i.test(id)) { console.error('id 는 영문·숫자·-·_ 만 쓰세요'); process.exit(1); }

const abcText = fs.readFileSync(abcFile, 'utf8').replace(/\r\n/g, '\n');
const lyricsText = fs.readFileSync(lyricsFile, 'utf8').replace(/\r\n/g, '\n');
const { abc, lines } = lyricLinesFromText(abcText, lyricsText);
const bad = lines.filter((l) => lineSyllables(l.text) !== l.starts.length);
const vocalNotes = (abc.voices.Vocal || []).length, covered = lines.reduce((a, l) => a + l.starts.length, 0);
console.log(`가사 줄 ${lines.length}개가 가수 음 ${covered}/${vocalNotes}개에 짝지어졌어요.`);
if (covered !== vocalNotes) console.log(`⚠ 가사가 덮지 못한 가수 음이 ${vocalNotes - covered}개 있어요(줄이 모자라거나 구간 순서가 달라요).`);
for (const l of bad) console.log(`⚠ "${l.text}": 음절 ${lineSyllables(l.text)} / 음 ${l.starts.length}`);

const dir = path.join(ROOT, 'ai-songs', id);
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'score.abc'), abcText);
fs.writeFileSync(path.join(dir, 'lyrics.txt'), lyricsText.trimEnd() + '\n');
if (opt('members')) fs.copyFileSync(path.resolve(opt('members')), path.join(dir, 'members.json'));
if (opt('story')) fs.copyFileSync(path.resolve(opt('story')), path.join(dir, 'story.json'));     // 스토리(애니메이션) 영상의 줄별 장면표
if (opt('timing')) fs.copyFileSync(path.resolve(opt('timing')), path.join(dir, 'lyric_timing.json'));   // 소리에서 잰 줄별 시각(있으면 악보 시간 대신 씀)     // 멤버별 보컬 곡: 줄마다 누가 부르는지(색·이름)
const SYNC_TOOL = opt('sync', 'chroma') === 'rhythm' ? 'ai-song-rhythm-sync.mjs' : 'ai-song-align.mjs';   // --sync rhythm: 랩처럼 음 높이를 악보대로 안 부르는 곡은 박자(음 시작 시각) 기준
execFileSync(process.execPath, [path.join(ROOT, 'tools', SYNC_TOOL), '--audio', audio, '--abc', path.join(dir, 'score.abc'), '--out', path.join(dir, 'sync.json')], { stdio: 'inherit' });
execFileSync(process.execPath, [path.join(ROOT, 'tools', 'ai-song-extras.mjs'), '--audio', audio, '--abc', path.join(dir, 'score.abc'), '--sync', path.join(dir, 'sync.json'), '--out', path.join(dir, 'extras.json')], { stdio: 'inherit' });
const sync = JSON.parse(fs.readFileSync(path.join(dir, 'sync.json'), 'utf8'));
const audioAbs = path.resolve(audio);
const rel = path.relative(ROOT, audioAbs).split(path.sep).join('/');
if (rel.startsWith('..')) { console.error('음원은 JK-COMPOSER 폴더 안에 있어야 해요'); process.exit(1); }
const shortsFile = opt('shorts');   // 쇼츠(세로) 영상 문구: JSON { badge, footer, title, description } — 영상 창이 읽는다
const shorts = shortsFile ? JSON.parse(fs.readFileSync(path.resolve(shortsFile), 'utf8')) : null;
const meta = { id, title, subtitle: opt('subtitle', 'AI 작곡'), ...(shorts ? { shorts } : {}), audio: rel, audioBytes: fs.statSync(audioAbs).size, audioSeconds: sync.stats.audioSeconds, bpm: abc.bpm, key: abc.key, lines: lines.length, alignTop1: sync.stats.top1 };
fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
console.log(`패키지: ${dir}\n  음원 ${rel} (${(meta.audioBytes / 1048576).toFixed(1)}MB, ${meta.audioSeconds}초) · 악보 ${abc.bars}마디 ♩${abc.bpm} · ${sync.method === 'rhythm' ? '박자 점검(우연 상위 5% 넘은 창)' : '맞춤 점검 1위'} ${(sync.stats.top1 * 100).toFixed(0)}%`);
