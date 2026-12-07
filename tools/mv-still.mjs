// 뮤직비디오 페이지의 정지 화면 여러 장을 PNG 로 찍고, 한 장짜리 모아보기(contact sheet)도 만든다 (제작 중 확인용).
//   node tools/mv-still.mjs --dir <곡 폴더(index.html …)> --t 0,12.5,40,95 [--out <폴더>] [--w 1080 --h 1920] [--sheet 1]
// 페이지 약속: window.mvReady (Promise, 음원·데이터·폰트 준비 끝) 와 window.mvRenderAt(t) (시각 t 장면을 그 자리에서 그림,
//   Promise 를 돌려줘도 됨). 재생 버튼·조작 막대는 찍지 않도록 ?still=1 로 열어 페이지가 숨긴다.
// 준비: npm install --no-save puppeteer-core (시스템 Chrome 사용). mv-render 와 같은 방식으로 mv.local 주소에서 폴더를 보여 준다.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : d; };
const dir = path.resolve(opt('dir', '.')), out = path.resolve(opt('out', path.join(dir, '_stills')));
const W = +opt('w', 1080), H = +opt('h', 1920), TS = opt('t', '0').split(',').map(Number);
const CHROME = opt('chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe');
fs.mkdirSync(out, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: true, defaultViewport: { width: W, height: H, deviceScaleFactor: 1 },
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--mute-audio', '--hide-scrollbars', '--force-color-profile=srgb', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
await page.setRequestInterception(true);
const MIME = { '.html': 'text/html; charset=utf-8', '.mp3': 'audio/mpeg', '.json': 'application/json', '.js': 'text/javascript', '.bin': 'application/octet-stream', '.png': 'image/png', '.woff2': 'font/woff2' };
page.on('request', (r) => {
  const u = new URL(r.url());
  if (u.hostname !== 'mv.local') return r.continue();
  const f = path.join(dir, decodeURIComponent(u.pathname));
  if (!f.startsWith(dir) || !fs.existsSync(f)) return r.respond({ status: 404, body: '' });
  r.respond({ status: 200, contentType: MIME[path.extname(f)] || 'application/octet-stream', headers: { 'Access-Control-Allow-Origin': '*' }, body: fs.readFileSync(f) });
});
await page.goto('http://mv.local/index.html?still=1', { waitUntil: 'networkidle0', timeout: 120000 });
await page.evaluate(() => document.fonts.ready);
const ok = await page.evaluate(async () => { if (!window.mvReady || !window.mvRenderAt) return 'no-contract'; await window.mvReady; return 'ok'; });
if (ok !== 'ok') { console.error('페이지에 window.mvReady / window.mvRenderAt 가 없음'); await browser.close(); process.exit(1); }
const files = [];
for (const t of TS) {
  const ms = await page.evaluate(async (t) => { const a = performance.now(); await window.mvRenderAt(t); return performance.now() - a; }, t);
  const f = path.join(out, `t${String(t.toFixed(2)).padStart(7, '0')}.png`);
  await page.screenshot({ path: f });
  files.push(f);
  console.log(`still t=${t}s → ${path.basename(f)} (${ms.toFixed(0)}ms)`);
}
await browser.close();
if (logs.length) console.log(logs.slice(0, 20).join('\n'));
if (opt('sheet', '1') === '1' && files.length > 1) {
  const cols = Math.min(4, files.length), rows = Math.ceil(files.length / cols), sw = 360, sh = Math.round(sw * H / W);
  const sheet = path.join(out, 'sheet.jpg');
  const inputs = files.flatMap((f) => ['-i', f]);
  const filt = files.map((_, i) => `[${i}:v]scale=${sw}:${sh}[s${i}]`).join(';') + ';' + files.map((_, i) => `[s${i}]`).join('') +
    `xstack=inputs=${files.length}:layout=${files.map((_, i) => `${(i % cols) * sw}_${Math.floor(i / cols) * sh}`).join('|')}:fill=black[o]`;
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...inputs, '-filter_complex', filt, '-map', '[o]', '-q:v', '3', sheet]);
  console.log('sheet →', sheet, `(${cols}x${rows})`);
}
