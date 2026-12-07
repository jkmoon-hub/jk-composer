// 뮤직비디오 페이지의 "MP4 만들기"를 화면 없는 Chrome 에서 돌려 파일로 바로 저장한다 (저장 창 없음, 창을 닫아도 무관).
//   node tools/mv-export.mjs --dir <곡 폴더(index.html …)> --out <저장할 .mp4> [--sub 4|1]
// 페이지 약속: window.mvReady, 그리고 window.__mvExport(opts) 또는 window.mvExport() 중 하나.
//   __mvExport({sub}) (친절한 목소리 방식) / mvExport() + 전역 EXSUB (점프 컷 방식).
// 페이지가 다운로드 링크로 파일을 내보내면, CDP 다운로드 경로를 잡아 그 파일을 --out 으로 옮긴다.
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : d; };
const dir = path.resolve(opt('dir', '.')), out = path.resolve(opt('out', path.join(dir, 'video.mp4'))), SUB = +opt('sub', 4), TO = +opt('to', 0);   // --to 초: 앞부분만 시험
const dl = path.join(path.dirname(out), '_dl_' + Date.now());
fs.mkdirSync(dl, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: opt('chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe'), headless: true,
  defaultViewport: { width: 540, height: 960 }, protocolTimeout: 0,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--mute-audio', '--hide-scrollbars'],
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
page.on('console', (m) => { const t = m.text(); if (m.type() === 'error') console.log('[page]', t); });
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl, eventsEnabled: true });
await page.setRequestInterception(true);
page.on('request', (r) => {
  const u = new URL(r.url());
  if (u.hostname !== 'localhost' || u.port !== '7391') return r.continue();   // localhost = 보안 문맥(WebCodecs 필요)
  const f = path.join(dir, decodeURIComponent(u.pathname));
  if (!f.startsWith(dir) || !fs.existsSync(f)) return r.respond({ status: 404, body: '' });
  r.respond({ status: 200, body: fs.readFileSync(f), headers: { 'Access-Control-Allow-Origin': '*' } });
});
// 진행 표시: 페이지 상태 글(say)을 몇 초마다 읽어 찍음
await page.goto('http://localhost:7391/index.html', { waitUntil: 'networkidle0', timeout: 120000 });
await page.evaluate(() => window.mvReady);
const kind = await page.evaluate(() => (window.__mvExport ? 'opts' : window.mvExport ? 'global' : 'none'));
if (kind === 'none') { console.error('페이지에 내보내기 함수가 없음'); process.exit(1); }
const t0 = Date.now();
const tick = setInterval(async () => {
  try { const s = await page.evaluate(() => (document.querySelector('#msg,#status,#say,.say,[role=status]') || {}).textContent || ''); if (s) console.log(`[${new Date().toTimeString().slice(0, 8)}] ${s.replace(/\s+/g, ' ').trim()}`); } catch {}
}, 30000);
const run = page.evaluate(async (kind, SUB, TO) => {
  if (kind === 'opts') { await window.__mvExport(TO ? { sub: SUB, to: TO } : { sub: SUB }); }
  else { try { EXSUB = SUB; } catch (e) {} await window.mvExport(TO || undefined); }
  return true;
}, kind, SUB, TO);
await run;
// 다운로드가 끝날 때까지 대기
let file = null;
for (let i = 0; i < 600; i++) {
  const fsx = fs.readdirSync(dl).filter((f) => f.endsWith('.mp4'));
  if (fsx.length) { file = path.join(dl, fsx[0]); break; }
  await new Promise((r) => setTimeout(r, 500));
}
clearInterval(tick);
await browser.close();
if (!file) { console.error('파일이 저장되지 않음'); process.exit(1); }
fs.renameSync(file, out);
fs.rmSync(dl, { recursive: true, force: true });
console.log(`EXPORT_DONE ${out} ${(fs.statSync(out).size / 1048576).toFixed(1)}MB ${Math.round((Date.now() - t0) / 60000)}분`);
