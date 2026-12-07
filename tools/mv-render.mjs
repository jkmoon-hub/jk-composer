// 추상 뮤직비디오 HTML 페이지를 MP4 로 뽑는다 — 실시간 녹화가 아니라 가상 시계로 프레임마다 정확히 찍는다.
//   node tools/mv-render.mjs --dir <곡 폴더(index.html, audio.mp3)> --out <파일.mp4> [--w 1920 --h 1080 --fps 30] [--from 0 --to 끝] [--crf 18]
// 준비: npm install --no-save puppeteer-core  (시스템 Chrome 사용), python tools/mv-spectrum.py 로 <dir>/spec_<fps>.bin
// 방법: performance.now/Date/setTimeout/requestAnimationFrame/미디어 재생 시각/CSS 전환을 모두 가상 시간으로 바꾸고,
//       웹 오디오 분석기는 미리 계산한 스펙트럼(spec_<fps>.bin)으로 흉내 낸다 → 브라우저에서 볼 때와 같은 반응.
//       재생 버튼을 누른 순간이 0초. 조작 막대·커서는 숨긴다. 화면(JPEG) → ffmpeg(libx264) + 원래 음원(AAC).
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : d; };
const dir = path.resolve(opt('dir', '.')), out = path.resolve(opt('out', path.join(dir, 'video.mp4')));
const W = +opt('w', 1920), H = +opt('h', 1080), FPS = +opt('fps', 30), CRF = opt('crf', '18');
const CHROME = opt('chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe');
const specFile = path.join(dir, `spec_${FPS}.bin`);
if (!fs.existsSync(specFile)) { console.error('스펙트럼 없음: python tools/mv-spectrum.py', path.join(dir, 'audio.mp3'), specFile, '--fps', FPS); process.exit(1); }
const specBuf = fs.readFileSync(specFile);
if (specBuf.toString('latin1', 0, 4) !== 'MVSP') throw new Error('spec 형식 오류');
const [sfps, NB, NF] = [specBuf.readUInt32LE(4), specBuf.readUInt32LE(8), specBuf.readUInt32LE(12)];
if (sfps !== FPS) throw new Error('spec fps 다름');
const DUR = NF / FPS;
const from = +opt('from', 0), to = Math.min(+opt('to', DUR), DUR);
const MV = { fps: FPS, nb: NB, nf: NF, dur: DUR, spec: specBuf.subarray(16, 16 + NB * NF).toString('base64'),
  rms: specBuf.subarray(16 + NB * NF).toString('base64') };

// ---------- 페이지에 먼저 심는 가상 시계 ----------
function shim(MV) {
  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const SPEC = b64(MV.spec), RMS = new Float32Array(b64(MV.rms).buffer), FPS = MV.fps, NB = MV.nb, NF = MV.nf;
  let vnow = 0;
  performance.now = () => vnow;
  const d0 = Date.now(); Date.now = () => d0 + vnow;
  let tid = 1; const timers = new Map();
  window.setTimeout = (fn, ms, ...a) => { const id = tid++; timers.set(id, { t: vnow + Math.max(0, +ms || 0), fn, a, iv: 0 }); return id; };
  window.setInterval = (fn, ms, ...a) => { const iv = Math.max(1, +ms || 0), id = tid++; timers.set(id, { t: vnow + iv, fn, a, iv }); return id; };
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  let rafq = [], rid = 1;
  window.requestAnimationFrame = (cb) => { const id = rid++; rafq.push({ id, cb }); return id; };
  window.cancelAnimationFrame = (id) => { rafq = rafq.filter((r) => r.id !== id); };
  // 미디어: 모든 오디오 요소가 하나의 가상 재생 시각을 공유 (실제 소리는 내지 않음)
  const M = { playing: false, base: 0, startV: 0 };
  const mt = () => (M.playing ? M.base + (vnow - M.startV) / 1000 : M.base);
  const P = HTMLMediaElement.prototype, def = (k, g, s) => Object.defineProperty(P, k, { get: g, set: s, configurable: true });
  def('currentTime', function () { return mt(); }, function (v) { M.base = Math.max(0, +v || 0); M.startV = vnow; const el = this; setTimeout(() => el.dispatchEvent(new Event('seeked')), 0); });
  def('paused', () => !M.playing); def('ended', () => false); def('seeking', () => false);
  def('duration', () => MV.dur); def('readyState', () => 4); def('playbackRate', () => 1, () => {});
  P.play = function () { if (!M.playing) { M.base = mt(); M.startV = vnow; M.playing = true; this.dispatchEvent(new Event('play')); } return Promise.resolve(); };
  P.pause = function () { if (M.playing) { M.base = mt(); M.playing = false; this.dispatchEvent(new Event('pause')); } };
  // 웹 오디오: 미리 계산한 스펙트럼으로 분석기 흉내
  const frameAt = () => Math.min(NF - 1, Math.max(0, Math.round(mt() * FPS)));
  class Node { connect(n) { return n; } disconnect() {} }
  class Analyser extends Node {
    constructor() { super(); this.fftSize = 2048; this.smoothingTimeConstant = 0.8; this.minDecibels = -100; this.maxDecibels = -30; this._s = null; }
    get frequencyBinCount() { return this.fftSize / 2; }
    getByteFrequencyData(arr) {
      const off = frameAt() * NB, tau = this.smoothingTimeConstant;
      if (!this._s || this._s.length !== arr.length) this._s = new Float32Array(arr.length);
      for (let i = 0; i < arr.length; i++) {
        const lin = i < NB ? Math.pow(10, (SPEC[off + i] / 255 * 140 - 140) / 20) : 0;
        const s = (this._s[i] = tau * this._s[i] + (1 - tau) * lin);
        const db = 20 * Math.log10(s + 1e-12);
        arr[i] = Math.max(0, Math.min(255, Math.round(255 * (db - this.minDecibels) / (this.maxDecibels - this.minDecibels))));
      }
    }
    getFloatFrequencyData(arr) { const off = frameAt() * NB; for (let i = 0; i < arr.length; i++) arr[i] = i < NB ? SPEC[off + i] / 255 * 140 - 140 : -140; }
    getFloatTimeDomainData(arr) { const r = RMS[frameAt()] * 1.414 + 1e-4; for (let i = 0; i < arr.length; i++) arr[i] = r * Math.sin(i * 0.37); }
    getByteTimeDomainData(arr) { const r = RMS[frameAt()] * 1.414; for (let i = 0; i < arr.length; i++) arr[i] = Math.round(128 + 127 * r * Math.sin(i * 0.37)); }
  }
  class AC { constructor() { this.state = 'running'; this.sampleRate = 48000; this.destination = new Node(); }
    get currentTime() { return vnow / 1000; }
    createMediaElementSource() { return new Node(); } createAnalyser() { return new Analyser(); }
    createGain() { const g = new Node(); g.gain = { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} }; return g; }
    resume() { return Promise.resolve(); } suspend() { return Promise.resolve(); } close() { this.state = 'closed'; return Promise.resolve(); } }
  window.AudioContext = window.webkitAudioContext = AC;
  window.__vt = {
    step(ms) {
      vnow = ms;
      for (let g = 0; g < 5000; g++) {
        let best = null, bid = 0;
        for (const [id, t] of timers) if (t.t <= vnow && (!best || t.t < best.t)) { best = t; bid = id; }
        if (!best) break;
        if (best.iv) best.t += best.iv; else timers.delete(bid);
        try { typeof best.fn === 'function' ? best.fn(...best.a) : (0, eval)(String(best.fn)); } catch (e) { console.error(e); }
      }
      const q = rafq; rafq = [];
      for (const r of q) { try { r.cb(vnow); } catch (e) { console.error(e); } }
      for (const a of document.getAnimations()) { if (a._vs === undefined) { a._vs = vnow; a.pause(); } a.currentTime = vnow - a._vs; }
      return mt();
    },
    mediaTime: mt,
    seek(t) { M.base = Math.max(0, +t || 0); M.startV = vnow; },
  };
}

const HIDE = '#ctl,#controls,.ctl{display:none!important} *{cursor:none!important}';
const PLAY = ['#bigplay', '#gateBtn', '#startBtn', '#big'];

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: true, defaultViewport: { width: W, height: H, deviceScaleFactor: 1 },
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--mute-audio', '--hide-scrollbars', '--force-color-profile=srgb'],
});
const page = await browser.newPage();
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') console.log('[page]', m.type(), m.text()); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.setRequestInterception(true);
const MIME = { '.html': 'text/html; charset=utf-8', '.mp3': 'audio/mpeg', '.json': 'application/json', '.js': 'text/javascript' };
page.on('request', (r) => {
  const u = new URL(r.url());
  if (u.hostname !== 'mv.local') return r.continue();
  const f = path.join(dir, decodeURIComponent(u.pathname));
  if (!f.startsWith(dir) || !fs.existsSync(f)) return r.respond({ status: 404, body: '' });
  r.respond({ status: 200, contentType: MIME[path.extname(f)] || 'application/octet-stream', headers: { 'Access-Control-Allow-Origin': '*' }, body: fs.readFileSync(f) });
});
await page.evaluateOnNewDocument(shim, MV);
await page.goto('http://mv.local/index.html', { waitUntil: 'networkidle0', timeout: 120000 });
await page.evaluate(() => document.fonts.ready);
const gl = await page.evaluate(() => { const c = document.createElement('canvas').getContext('webgl'); const d = c && c.getExtension('WEBGL_debug_renderer_info'); return c ? (d ? c.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'webgl') : 'no-webgl'; });
console.log('WebGL:', gl);
await page.addStyleTag({ content: HIDE });
await page.evaluate((sels) => { for (const s of sels) { const e = document.querySelector(s); if (e) { e.click(); return s; } } throw new Error('재생 버튼 없음'); }, PLAY);
if (from > 0) await page.evaluate((t) => window.__vt.seek(t), from);
// 첫 프레임 전에 살짝 돌려 초기 상태를 안정
await page.evaluate(() => window.__vt.step(0));

const n0 = Math.round(from * FPS), n1 = Math.floor(to * FPS);
const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-',
  '-ss', String(from), '-t', String((n1 - n0) / FPS), '-i', path.join(dir, 'audio.mp3'),
  '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'medium', '-crf', CRF, '-maxrate', opt('maxrate', '14M'), '-bufsize', '28M', '-pix_fmt', 'yuv420p', '-r', String(FPS),
  '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', '-shortest', out], { stdio: ['pipe', 'inherit', 'inherit'] });
const ffDone = new Promise((res) => ff.on('close', res));
const t0 = Date.now();
for (let f = n0; f < n1; f++) {
  const vms = (f - n0) * 1000 / FPS;
  await page.evaluate((ms) => window.__vt.step(ms), vms);
  const img = await page.screenshot({ type: 'jpeg', quality: 92, optimizeForSpeed: true });
  if (!ff.stdin.write(img)) await new Promise((r) => ff.stdin.once('drain', r));
  if ((f - n0) % (FPS * 5) === 0) {
    const done = f - n0 + 1, el = (Date.now() - t0) / 1000;
    console.log(`[${new Date().toTimeString().slice(0, 8)}] ${path.basename(dir)} ${(f / FPS).toFixed(1)}s / ${(n1 / FPS).toFixed(1)}s  ${(el / done * 1000).toFixed(0)}ms/frame  남은 약 ${Math.round(el / done * (n1 - f) / 60)}분`);
  }
}
ff.stdin.end();
const code = await ffDone;
await browser.close();
console.log(code === 0 ? `MV_DONE ${out}` : `ffmpeg 실패 ${code}`);
