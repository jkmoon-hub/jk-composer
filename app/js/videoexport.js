// 연주 영상 내보내기 — 소리는 WAV 내보내기와 같은 엔진으로 미리 만들고, 화면은 프레임마다 직접 그려서
// WebCodecs로 압축한 뒤 mux.js로 MP4(H.264+AAC) 또는 WebM(VP9+Opus) 파일로 묶는다. 실시간 녹화가 아니라서 창을 가리거나 다른 일을 해도 된다.
import { S } from './state.js';
import { tempoMap } from './score.js';
import { renderWav } from './synth.js';
import * as T from './transport.js';
import { activeFont, SF, sfGainLin } from './soundfont.js';
import { makeScene, drawFrame, VIDEO_STYLES, youtubeText } from './video.js';
import { muxMp4, muxWebm } from './mux.js';
import { createAvatar, avatarBox, DANCE_STYLES, AVATAR_POS, webglSupported } from './avatar.js';
import { listAiSongs, loadAiSong } from './aisong.js';
import { toast, download, safeName, copyText } from './ui.js';

const FPS = 30, SR = 48000;
const $ = (id) => document.getElementById(id);
export const videoSupported = () => typeof VideoEncoder === 'function' && typeof AudioEncoder === 'function' && typeof VideoFrame === 'function';

const yieldNow = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
const clamp01 = (x) => Math.max(0, Math.min(1, x));
/** 영상 시간 t(초)에서의 곡의 박 위치. 제목 화면(곡 시작 전)은 첫 BPM으로 이어서 센다(음수). */
const beatAt = (sc, t) => { const mt = t - sc.lead; return mt >= 0 ? sc.beatOf(mt) : (mt * sc.song.bpm) / 60; };
const aborted = () => Object.assign(new Error('취소했어요'), { aborted: true });

/** 이 브라우저가 만들 수 있는 형식을 고른다 (MP4가 되면 MP4, 안 되면 WebM) */
async function pickFormat(W, H, bitrate, prefer = 'auto') {
  const ok = async (fn) => { try { const r = await fn(); return r && r.supported ? r : null; } catch { return null; } };
  const aac = await ok(() => AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: SR, numberOfChannels: 2, bitrate: 192000 }));
  if (aac && prefer !== 'webm') {
    for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.420028']) {
      const cfg = { codec, width: W, height: H, bitrate, framerate: FPS, avc: { format: 'avc' } };
      if (await ok(() => VideoEncoder.isConfigSupported(cfg))) return { ext: 'mp4', vcfg: cfg, acfg: { codec: 'mp4a.40.2', sampleRate: SR, numberOfChannels: 2, bitrate: 192000 }, vname: 'H.264 + AAC' };
    }
  }
  const opus = await ok(() => AudioEncoder.isConfigSupported({ codec: 'opus', sampleRate: SR, numberOfChannels: 2, bitrate: 160000 }));
  if (opus) {
    for (const [codec, id] of [['vp09.00.40.08', 'V_VP9'], ['vp8', 'V_VP8']]) {
      const cfg = { codec, width: W, height: H, bitrate, framerate: FPS };
      if (await ok(() => VideoEncoder.isConfigSupported(cfg))) return { ext: 'webm', vcfg: cfg, acfg: { codec: 'opus', sampleRate: SR, numberOfChannels: 2, bitrate: 160000 }, vid: id, vname: 'VP9 + Opus' };
    }
  }
  return null;
}

/**
 * 영상을 만든다. signal로 취소할 수 있고 onProgress(0~1, 안내문)로 진행을 알린다.
 * avatar(선택): { av 또는 data(VRM ArrayBuffer), style(춤 번호), pos, scale } — 곡 박자에 맞춰 춤추는 아바타를 화면 위에 얹는다.
 * scene+pcm(선택): 미리 만든 장면과 소리를 쓴다 — AI 곡(음원·가사 포함). 없으면 지금 곡을 내장 엔진으로 소리까지 만든다.
 * 돌려주는 값: { blob, ext, seconds, width, height, format }
 */
export async function exportVideo({ style = 'fall', height = 1080, song = S.song, onProgress = () => {}, signal, prefer = 'auto', avatar = null, scene = null, pcm = null, maxSeconds = 0, range = null } = {}) {
  if (!videoSupported()) throw new Error('이 브라우저는 영상 만들기를 지원하지 않아요. 최신 Chrome이나 Edge로 열어 주세요.');
  // 쇼츠(세로)는 9:16 — 1080p 는 1080×1920, 720p 는 720×1280
  const vertical = style === 'shorts';
  const W = vertical ? (height === 1080 ? 1080 : 720) : (height === 1080 ? 1920 : 1280), H = vertical ? (height === 1080 ? 1920 : 1280) : height;
  const bitrate = height === 1080 ? 6e6 : 3e6;   // 단순한 그래픽이라 이 정도로 충분하고, 유튜브가 다시 압축한다
  const fmt = await pickFormat(W, H, bitrate, prefer);
  if (!fmt) throw new Error('이 브라우저에서 쓸 수 있는 영상 압축 방식을 찾지 못했어요. 최신 Chrome이나 Edge로 열어 주세요.');
  const check = () => { if (signal?.aborted) throw aborted(); };

  const sc = scene || makeScene(song);

  // 1) 소리 — WAV 내보내기와 같은 엔진, 곡 앞에 제목 화면 시간(lead)만큼 비워서 화면과 맞춘다
  if (!pcm) {
    onProgress(0, '소리 만드는 중…');
    await new Promise((r) => setTimeout(r, 30));
    const tm = tempoMap(song), total = sc.bars * sc.bpb;
    const { buffer } = await renderWav(song, tm, total, {
      sampleRate: SR, tail: sc.tail, lead: sc.lead, userFx: S.userFx, font: activeFont(), sfThick: SF.thick, sfSynthDrums: SF.synthDrums, sfGain: sfGainLin(), encode: false,
      onProgress: (f) => onProgress(f * 0.25, '소리 만드는 중…'),
    });
    pcm = { L: buffer.getChannelData(0), R: buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : buffer.getChannelData(0), length: buffer.length };
  }
  check();

  // 2) 소리 압축
  const achunks = [];
  let adesc = null, err = null;
  const aenc = new AudioEncoder({
    output: (c, meta) => {
      const data = new Uint8Array(c.byteLength); c.copyTo(data);
      achunks.push({ data, ts: c.timestamp, dur: c.duration || 0 });
      if (!adesc && meta?.decoderConfig?.description) adesc = new Uint8Array(meta.decoderConfig.description);
    },
    error: (e) => { err = e; },
  });
  aenc.configure(fmt.acfg);
  const L = pcm.L, R = pcm.R;
  // range: { from, to } = 곡 안의 구간(음원 시각 초) — 그 부분만 잘라 영상으로(쇼츠용). 앞은 살짝 페이드인, 끝은 페이드아웃.
  const cutFrom = range ? Math.max(0, Math.round((sc.lead + range.from) * SR)) : 0;
  const aEndAbs = range ? Math.min(pcm.length, Math.round((sc.lead + range.to) * SR)) : (maxSeconds > 0 ? Math.min(pcm.length, Math.round(maxSeconds * SR)) : pcm.length);   // maxSeconds: 시험용으로 앞부분만
  if (range && !(aEndAbs - cutFrom > SR)) throw new Error('자를 구간이 너무 짧거나 곡 길이를 벗어났어요');
  const aEnd = aEndAbs - cutFrom, FADE_IN = Math.round(0.15 * SR), FADE_OUT = Math.round(0.8 * SR);
  for (let o = 0; o < aEnd; o += 4800) {
    const n = Math.min(4800, aEnd - o);
    const data = new Float32Array(n * 2);
    data.set(L.subarray(cutFrom + o, cutFrom + o + n), 0); data.set(R.subarray(cutFrom + o, cutFrom + o + n), n);
    if (range) for (let j = 0; j < n; j++) { const k = o + j, gn = Math.min(1, k / FADE_IN, (aEnd - k) / FADE_OUT); if (gn < 1) { data[j] *= gn; data[n + j] *= gn; } }
    const ad = new AudioData({ format: 'f32-planar', sampleRate: SR, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((o / SR) * 1e6), data });
    aenc.encode(ad); ad.close();
    if (aenc.encodeQueueSize > 24) await new Promise((r) => aenc.addEventListener('dequeue', r, { once: true }));
    if (err) throw err;
  }
  await aenc.flush(); aenc.close();
  if (err) throw err;
  check();

  // 3) 화면 그리기 + 영상 압축
  const vchunks = [];
  let vdesc = null;
  const venc = new VideoEncoder({
    output: (c, meta) => {
      const data = new Uint8Array(c.byteLength); c.copyTo(data);
      vchunks.push({ data, ts: c.timestamp, dur: c.duration || Math.round(1e6 / FPS), key: c.type === 'key' });
      if (!vdesc && meta?.decoderConfig?.description) vdesc = new Uint8Array(meta.decoderConfig.description);
    },
    error: (e) => { err = e; },
  });
  venc.configure(fmt.vcfg);
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d', { alpha: false });
  const t0 = range ? cutFrom / SR : 0;     // 영상 시간 중 자른 부분의 시작
  const clipSec = range ? aEnd / SR : (maxSeconds > 0 ? Math.min(sc.duration, maxSeconds) : sc.duration);
  const N = Math.ceil(clipSec * FPS);
  // 춤추는 아바타: 머리카락·치마 움직임이 이어지도록 프레임을 순서대로 한 장씩 진행시킨다(시작 전 1초는 워밍업)
  let av = null, avBox = null, ownAv = false;
  const dt = 1 / FPS;
  try {
    if (avatar) {
      onProgress(0.27, '아바타 준비 중…');
      ownAv = !avatar.av;
      av = avatar.av || await createAvatar(avatar.data);
      avBox = avatarBox(W, H, avatar);
      av.resize(avBox.w, avBox.h);
      for (let k = 0; k < FPS; k++) { const t = -1 + k * dt; av.step(beatAt(sc, t), t, dt, avatar.style ?? 0); }
      check();
    }
    for (let i = 0; i < N; i++) {
      check(); if (err) throw err;
      drawFrame(g, W, H, sc, t0 + i / FPS, style);
      if (range) {                                       // 자른 영상: 시작은 어둡게에서 밝게, 끝은 페이드아웃
        const tt = i / FPS, fa = Math.max(1 - tt / 0.2, 0, (tt - (clipSec - 0.8)) / 0.8);
        if (fa > 0) { g.fillStyle = `rgba(0,0,0,${Math.min(1, fa)})`; g.fillRect(0, 0, W, H); }
      }
      if (av) {
        const t = t0 + i / FPS;
        av.step(beatAt(sc, t), t, dt, avatar.style ?? 0);
        const a = clamp01((t - (sc.lead - 0.4)) / 0.4);      // 곡이 시작할 때 살짝 나타남
        if (a > 0) av.draw(g, avBox.x, avBox.y, avBox.w, avBox.h, a);
      }
      const f = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
      venc.encode(f, { keyFrame: i % (FPS * 2) === 0 });
      f.close();
      if (venc.encodeQueueSize > 6) await new Promise((r) => venc.addEventListener('dequeue', r, { once: true }));
      if (i % 6 === 0) { onProgress(0.28 + 0.68 * (i / N), `화면 만드는 중… ${Math.round((i / N) * 100)}%`); await yieldNow(); }
    }
  } finally {
    if (av && ownAv) av.dispose();
  }
  await venc.flush(); venc.close();
  if (err) throw err;
  check();

  // 4) 파일로 묶기
  onProgress(0.97, '파일로 묶는 중…');
  await yieldNow();
  const video = { width: W, height: H, description: vdesc, samples: vchunks };
  let blob;
  if (fmt.ext === 'mp4') blob = muxMp4({ video, audio: { sampleRate: SR, channels: 2, description: adesc || Uint8Array.of(0x11, 0x90), samples: achunks } });
  else blob = muxWebm({ video, audio: { sampleRate: SR, channels: 2, description: adesc, samples: achunks }, videoCodec: fmt.vid });
  onProgress(1, '완료');
  return { blob, ext: fmt.ext, seconds: range ? clipSec : sc.duration, width: W, height: H, format: fmt.vname };
}

// ───────── 내보내기 창
let scene = null, style = 'fall', running = null, lastResult = null;
let aiRes = null, aiList = [], aiBusy = false, aiExtras = true;   // aiExtras: 코드·베이스·드럼 표시   // 영상 소스: null=지금 작곡 중인 곡, aiRes=고른 AI 곡(음원·가사 포함)
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const mb = (n) => (n / 1048576).toFixed(n > 10485760 ? 0 : 1) + 'MB';

// ───────── 춤추는 아바타 옵션
const AV_KEY = 'jk-avatar';
const avOpt = { on: false, file: '', style: 0, pos: 'br', scale: 50 };
try { Object.assign(avOpt, JSON.parse(localStorage.getItem(AV_KEY) || '{}')); } catch { /* ignore */ }
const saveAv = () => { try { localStorage.setItem(AV_KEY, JSON.stringify(avOpt)); } catch { /* ignore */ } };
const uploaded = new Map();       // 내 컴퓨터에서 고른 VRM: 이름 → ArrayBuffer
let avCache = null, avLoading = null;   // 불러온 아바타 하나를 미리보기와 영상 만들기가 같이 쓴다
const setAvMsg = (m, bad = false) => { const el = $('av-msg'); if (el) { el.textContent = m; el.style.color = bad ? '#e55' : ''; } };

async function avData(name) {
  if (uploaded.has(name)) return uploaded.get(name);
  const r = await fetch('/api/avatars/' + encodeURIComponent(name));
  if (!r.ok) throw new Error('아바타 파일을 읽을 수 없어요');
  return r.arrayBuffer();
}
/** 선택한 아바타를 불러온다(이미 불러왔으면 그대로). 실패하면 예외. */
function ensureAvatar() {
  if (!avOpt.file) return Promise.reject(new Error('아바타 파일을 골라 주세요. 아바타(.vrm)를 avatars 폴더에 넣거나 📂 버튼으로 고르세요.'));
  const key = avOpt.file;
  if (avCache && avCache.key === key) return Promise.resolve(avCache.av);
  if (avLoading && avLoading.key === key) return avLoading.p;
  const p = (async () => {
    setAvMsg('아바타 불러오는 중… (처음 한 번 몇 초 걸려요)');
    try {
      const av = await createAvatar(await avData(key));
      if (avCache) avCache.av.dispose();
      avCache = { key, av };
      setAvMsg(`✔ ${key}`);
      drawPreview();
      return av;
    } catch (e) { setAvMsg('⚠ ' + (e.message || e), true); throw e; }
    finally { avLoading = null; }
  })();
  avLoading = { key, p };
  return p;
}

function drawPreview() {
  const cv = $('vid-preview');
  if (!scene || !cv) return;
  const g = cv.getContext('2d');
  const t = (+$('vid-seek').value / 1000) * scene.duration;
  if (style === 'shorts') {            // 세로 9:16 을 가로 미리보기 캔버스 가운데에 (양옆은 검게)
    const ow = Math.round((cv.height * 9) / 16), off = document.createElement('canvas'); off.width = ow; off.height = cv.height;
    drawFrame(off.getContext('2d'), ow, cv.height, scene, t, style);
    g.fillStyle = '#000'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(off, Math.round((cv.width - ow) / 2), 0);
    return;
  }
  drawFrame(g, cv.width, cv.height, scene, t, style);
  if (avOpt.on && avCache && avCache.key === avOpt.file) {
    const av = avCache.av, box = avatarBox(cv.width, cv.height, { pos: avOpt.pos, scale: avOpt.scale / 100 });
    av.resize(box.w, box.h);
    const dt = 1 / FPS;
    for (let k = 8; k >= 0; k--) { const tt = t - k * dt; av.step(beatAt(scene, tt), tt, dt, avOpt.style); }   // 약간 앞에서부터 진행시켜 머리카락이 자리 잡게
    av.draw(g, box.x, box.y, box.w, box.h, clamp01((t - (scene.lead - 0.4)) / 0.4));
  }
}

async function refreshAvatarList() {
  const sel = $('av-file'); if (!sel) return;
  let names = [];
  try { const r = await fetch('/api/avatars'); if (r.ok) names = (await r.json()).map((x) => x.name); } catch { /* 서버가 없으면 내 파일만 */ }
  for (const n of uploaded.keys()) if (!names.includes(n)) names.push(n);
  sel.innerHTML = '';
  for (const n of names) { const o = document.createElement('option'); o.value = n; o.textContent = n; sel.appendChild(o); }
  if (!names.length) { const o = document.createElement('option'); o.value = ''; o.textContent = '(avatars 폴더에 .vrm 파일을 넣어 주세요)'; sel.appendChild(o); }
  if (!names.includes(avOpt.file)) avOpt.file = names[0] || '';
  sel.value = avOpt.file;
}

function initAvatarUI() {
  const st = $('av-style'), pos = $('av-pos');
  for (const s of DANCE_STYLES) { const o = document.createElement('option'); o.value = s.id; o.textContent = s.name; o.title = s.desc; st.appendChild(o); }
  for (const p of AVATAR_POS) { const o = document.createElement('option'); o.value = p.id; o.textContent = p.name; pos.appendChild(o); }
  st.value = avOpt.style; pos.value = avOpt.pos; $('av-scale').value = avOpt.scale; $('av-scale-v').textContent = avOpt.scale + '%';
  $('av-on').checked = avOpt.on; $('av-box').hidden = !avOpt.on;
  const turnOn = async () => {
    if (!webglSupported()) { avOpt.on = false; $('av-on').checked = false; $('av-box').hidden = true; setAvMsg('이 브라우저는 3D 그래픽(WebGL)을 쓸 수 없어요.', true); toast('이 브라우저는 3D 그래픽(WebGL)을 쓸 수 없어서 아바타를 넣을 수 없어요.', { kind: 'err', ms: 5000 }); return; }
    await refreshAvatarList();
    ensureAvatar().catch(() => {});
  };
  $('av-on').addEventListener('change', (e) => {
    avOpt.on = e.target.checked; $('av-box').hidden = !avOpt.on; saveAv();
    if (avOpt.on) turnOn(); else drawPreview();
  });
  $('av-file').addEventListener('change', (e) => { avOpt.file = e.target.value; saveAv(); ensureAvatar().catch(() => {}); });
  $('av-pick').addEventListener('click', () => $('av-upload').click());
  $('av-upload').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    uploaded.set(f.name, await f.arrayBuffer()); avOpt.file = f.name; saveAv();
    await refreshAvatarList(); ensureAvatar().catch(() => {});
  });
  st.addEventListener('change', () => { avOpt.style = +st.value; saveAv(); drawPreview(); });
  pos.addEventListener('change', () => { avOpt.pos = pos.value; saveAv(); drawPreview(); });
  $('av-scale').addEventListener('input', (e) => { avOpt.scale = +e.target.value; $('av-scale-v').textContent = avOpt.scale + '%'; drawPreview(); });
  $('av-scale').addEventListener('change', saveAv);
  if (avOpt.on) turnOn();
}

function rebuild() {
  if (aiRes) {
    scene = aiExtras ? aiRes.scene : aiRes.sceneLean;
    const names = aiExtras ? aiRes.extraNames : [];
    $('vid-info').innerHTML = `AI 곡 <b>${aiRes.meta.title}</b> · 길이 <b>${mmss(scene.duration)}</b> · 소리: <b>YuE2 음원 그대로</b> · 가사 ${aiRes.lines}줄` +
      `<br><small>${aiExtras ? '화면: 보컬·반주 멜로디 + 코드(악보 기호)' + (names.length ? ' + ' + names.join(' + ') : '') + ' — 드럼·베이스는 음원 소리에서 추정한 어림값이에요.' : '화면: 보컬·반주 멜로디만.'}</small>` +
      `<br><small>악보와 음원 맞춤 점검: 음이름 일치 ${Math.round((aiRes.sync.stats?.top1 || 0) * 100)}% (악보 대비 음원이 ${aiRes.sync.points[1] ? Math.abs(aiRes.sync.points[1].off).toFixed(2) : '0'}초 어긋나 있어 자동으로 보정)</small>`;
  } else {
    scene = makeScene(S.song);
    const secs = Math.round(scene.duration);
    $('vid-info').innerHTML = `곡 길이 <b>${mmss(scene.duration)}</b> · 소리: <b>${SF.on ? '사운드폰트' : '내장 신스'}</b> (WAV 내보내기와 똑같이 코러스·EQ까지 들어가요)` +
      (secs > 480 ? '<br>⚠ 긴 곡이라 시간이 오래 걸리고 파일도 커요.' : '');
  }
  drawPreview();
}

async function refreshSources() {
  const sel = $('vid-src'); if (!sel) return;
  aiList = await listAiSongs();
  const keep = aiRes ? aiRes.meta.id : '';
  sel.innerHTML = '<option value="">지금 작곡 중인 곡 (내장 악기 소리)</option>' + aiList.map((m) => `<option value="${m.id}">🎤 AI 곡 · ${m.title}${m.subtitle ? ' (' + m.subtitle.replace(/^AI 작곡 · /, '') + ')' : ''}</option>`).join('');
  sel.value = aiList.some((m) => m.id === keep) ? keep : '';
  $('vid-src-row').hidden = !aiList.length;
}

async function pickSource(id) {
  if (running || aiBusy) return;
  if (!id) { aiRes = null; $('vid-extras-row').hidden = true; $('vid-range-row').hidden = true; rebuild(); return; }
  const meta = aiList.find((m) => m.id === id); if (!meta) return;
  aiBusy = true; $('vid-go').disabled = true;
  const info = $('vid-info');
  try {
    aiRes = await loadAiSong(meta, { onProgress: (m) => { info.textContent = m; } });
    rebuild();
    $('vid-extras-row').hidden = false; $('vid-range-row').hidden = false; $('vid-seek').value = 300; drawPreview();
    $('vid-to').placeholder = String(Math.round(aiRes.audioSec)); $('vid-from').placeholder = '0';
  } catch (e) {
    aiRes = null; $('vid-src').value = ''; $('vid-extras-row').hidden = true; $('vid-range-row').hidden = true;
    toast('AI 곡을 불러오지 못했어요: ' + (e.message || e), { kind: 'err', ms: 7000 });
    rebuild();
  } finally { aiBusy = false; $('vid-go').disabled = false; }
}

export function openVideo() {
  if (!videoSupported()) { toast('이 브라우저는 영상 만들기를 지원하지 않아요. 최신 Chrome이나 Edge로 열어 주세요.', { kind: 'err', ms: 6000 }); return; }
  if (!running) { $('vid-done').hidden = true; $('vid-progress').hidden = true; }
  rebuild();
  refreshSources();
  // 미리볼 위치: 지금 재생 위치가 있으면 거기, 없으면 곡의 4분의 1 지점
  const at = S.pos > 0 && !aiRes ? (scene.lead + scene.tm.beatToSec(S.pos)) / scene.duration : 0.25;
  $('vid-seek').value = Math.round(Math.min(0.95, Math.max(0.05, at)) * 1000);
  drawPreview();
  $('modal-video').hidden = false;
}

function setStyle(id) {
  style = id;
  document.querySelectorAll('#vid-style button').forEach((b) => b.classList.toggle('on', b.dataset.style === id));
  $('vid-style-desc').textContent = VIDEO_STYLES.find((s) => s.id === id).desc;
  drawPreview();
}

async function go() {
  if (running) return;
  T.stop();
  const ctl = new AbortController();
  running = ctl;
  $('vid-go').disabled = true; $('vid-cancel').hidden = false; $('vid-done').hidden = true;
  const prog = $('vid-progress'), bar = $('vid-bar'), msg = $('vid-msg');
  prog.hidden = false;
  const t0 = performance.now();
  try {
    let avatar = null;
    if (avOpt.on) {
      msg.textContent = '아바타 불러오는 중…';
      avatar = { av: await ensureAvatar(), style: avOpt.style, pos: avOpt.pos, scale: avOpt.scale / 100 };
    }
    // 자르기(AI 곡만): 곡의 몇 초부터 몇 초까지. 비워 두면 전체.
    let range = null;
    if (aiRes && ($('vid-from').value !== '' || $('vid-to').value !== '')) {
      const from = $('vid-from').value === '' ? 0 : +$('vid-from').value, to = $('vid-to').value === '' ? aiRes.audioSec : +$('vid-to').value;
      if (!(from >= 0 && to > from + 1)) throw new Error('자르기 구간이 올바르지 않아요 (끝이 시작보다 1초 이상 뒤여야 해요)');
      range = { from, to: Math.min(to, aiRes.audioSec) };
    }
    const res = await exportVideo({
      style, height: +$('vid-size').value, signal: ctl.signal, avatar, scene: aiRes ? (aiExtras ? aiRes.scene : aiRes.sceneLean) : null, pcm: aiRes ? aiRes.pcm : null, range,
      onProgress: (f, m) => {
        bar.style.width = Math.round(f * 100) + '%'; msg.textContent = m;
        if ($('modal-video').hidden) ctl.abort();   // 창을 닫으면 취소
      },
    });
    const vsong = aiRes ? aiRes.scene.song : S.song;
    const name = `${safeName(vsong.title)}${aiRes ? '-' + safeName(aiRes.meta.id) : ''}-${style === 'roll' ? '피아노롤' : style === 'shorts' ? '쇼츠' : '폭포수'}${aiRes ? '-가사' : ''}${range ? '-' + Math.round(range.from) + '~' + Math.round(range.to) + '초' : ''}${avatar ? '-아바타' : ''}.${res.ext}`;
    lastResult = { ...res, name };
    download(res.blob, name);
    // 프로젝트의 videos 폴더에도 저장(다운로드 폴더를 못 찾을 때를 위해). 실패해도 무시.
    fetch('/api/videos/' + encodeURIComponent(name), { method: 'PUT', body: res.blob }).then((r) => { if (r.ok) toast('videos 폴더에도 저장했어요', { ms: 2500 }); }).catch(() => {});
    prog.hidden = true;
    const took = Math.round((performance.now() - t0) / 1000);
    $('vid-result').textContent = `${name} · ${mb(res.blob.size)} · ${mmss(res.seconds)} · ${res.width}×${res.height} · ${res.format} (만드는 데 ${took}초)`;
    // 유튜브 문구: 패키지의 meta.shorts(쇼츠: title·description / 일반 영상: video.title·video.description)가 있으면 그걸, 없으면 기본 문구
    const yt = youtubeText(vsong), sh = aiRes && aiRes.meta.shorts, ov = sh && (style === 'shorts' ? sh : sh.video);
    $('vid-yt-title').value = (ov && ov.title) || yt.title; $('vid-yt-desc').value = (ov && ov.description) || yt.description;
    $('vid-done').hidden = false;
  } catch (e) {
    prog.hidden = true;
    if (!e.aborted) toast('영상 만들기 실패: ' + (e.message || e), { kind: 'err', ms: 8000 });
    else toast('영상 만들기를 그만뒀어요.', { ms: 2000 });
  } finally {
    running = null; $('vid-go').disabled = false; $('vid-cancel').hidden = true;
  }
}

export function initVideoUI() {
  const box = $('vid-style');
  for (const s of VIDEO_STYLES) {
    const b = document.createElement('button'); b.textContent = s.name; b.dataset.style = s.id;
    b.addEventListener('click', () => setStyle(s.id)); box.appendChild(b);
  }
  setStyle('fall');
  initAvatarUI();
  $('vid-src').addEventListener('change', (e) => pickSource(e.target.value));
  try { aiExtras = localStorage.getItem('jk-ai-extras') !== '0'; } catch { /* ignore */ }
  $('vid-extras').checked = aiExtras;
  $('vid-extras').addEventListener('change', (e) => { aiExtras = e.target.checked; try { localStorage.setItem('jk-ai-extras', aiExtras ? '1' : '0'); } catch { /* ignore */ } if (aiRes) rebuild(); });
  $('vid-seek').addEventListener('input', drawPreview);
  $('vid-go').addEventListener('click', go);
  $('vid-cancel').addEventListener('click', () => running && running.abort());
  $('vid-again').addEventListener('click', () => lastResult && download(lastResult.blob, lastResult.name));
  $('vid-copy-title').addEventListener('click', async () => toast((await copyText($('vid-yt-title').value)) ? '제목을 복사했어요' : '복사하지 못했어요', { ms: 1800 }));
  $('vid-copy-desc').addEventListener('click', async () => toast((await copyText($('vid-yt-desc').value)) ? '설명을 복사했어요' : '복사하지 못했어요', { ms: 1800 }));
}
