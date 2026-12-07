// 뮤직비디오 페이지의 한 장면을 고해상도로 그려 PNG 로 저장 (음원 표지 3000×3000 만들기용).
//   node tools/mv-cover.mjs --dir <곡 폴더(index.html …)> --t 173.5 --scale 2.7778 --out <png>
// 페이지가 1080×1920 기준으로 그리고, 렌더 크기를 바꾸는 전역 함수 setSize(w,h)(점프 컷) 또는 setScale(s)(친절한 목소리)를
// 가지고 있어야 한다. 캔버스를 (1080·scale)×(1920·scale) 로 키워 그 시각을 다시 그리고 캔버스 내용을 그대로 저장한다.
// 정사각 자르기·글자 얹기는 ffmpeg 로 따로 한다.
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : d; };
const dir = path.resolve(opt('dir', '.')), out = path.resolve(opt('out', 'cover.png')), T = +opt('t', 0), S = +opt('scale', 2.7778);
const browser = await puppeteer.launch({
  executablePath: opt('chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe'), headless: true,
  defaultViewport: { width: 540, height: 960 }, protocolTimeout: 0,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--mute-audio', '--force-color-profile=srgb'],
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.setRequestInterception(true);
page.on('request', (r) => {
  const u = new URL(r.url());
  if (u.hostname !== 'mv.local') return r.continue();
  const f = path.join(dir, decodeURIComponent(u.pathname));
  if (!f.startsWith(dir) || !fs.existsSync(f)) return r.respond({ status: 404, body: '' });
  let body = fs.readFileSync(f);
  if (f.endsWith('index.html')) {   // 렌더 크기 함수가 페이지 안쪽 범위에 있어 밖에서 못 부름 → mvRenderAt 정의 자리에서 꺼내 둠(파일은 그대로)
    const hook = 'window.__hi={setSize:typeof setSize==="function"?setSize:null,setScale:typeof setScale==="function"?setScale:null,' +
      'rp:typeof renderPreview==="function"?renderPreview:null,rf:typeof renderFrame==="function"?renderFrame:null};';
    body = body.toString('utf-8').replace('window.mvRenderAt=', hook + 'window.mvRenderAt=');
  }
  r.respond({ status: 200, body, headers: { 'Access-Control-Allow-Origin': '*' } });
});
await page.goto('http://mv.local/index.html?still=1', { waitUntil: 'networkidle0', timeout: 120000 });
await page.evaluate(() => document.fonts.ready);
const res = await page.evaluate(async (T, S) => {
  await window.mvReady;
  await window.mvRenderAt(T);                       // 보통 크기로 한 번(내부 상태·시간 맞추기)
  const w = Math.round(1080 * S / 2) * 2, h = Math.round(1920 * S / 2) * 2;
  const H = window.__hi || {};
  if (H.setSize && H.rp) { H.setSize(w, h); H.rp(T); }
  else if (H.setScale && H.rf) { H.setScale(S); H.rf(T); }
  else return { err: '렌더 크기 함수(setSize/setScale)가 없음' };
  const cv = document.querySelector('canvas'); const gl = cv.getContext('webgl2'); gl && gl.finish();
  return { w: cv.width, h: cv.height, url: cv.toDataURL('image/png') };
}, T, S);
await browser.close();
if (res.err) { console.error(res.err); process.exit(1); }
fs.writeFileSync(out, Buffer.from(res.url.split(',')[1], 'base64'));
console.log(`COVER ${out} ${res.w}x${res.h} t=${T}`);
