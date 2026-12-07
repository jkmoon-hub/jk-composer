// 🎤 허밍 → 곡: 마이크 녹음(또는 녹음 파일) → 음표 → 자동 반주
import { S, loadSong, normalizeSong } from './state.js';
import { CONCEPTS, CONCEPTS_BY_ID } from './concepts.js';
import { humToMelody, yin, decimate } from './pitch.js';
import { accompany } from './accompany.js';
import { noteName, pcName, usesFlats } from './theory.js';
import { ensureAudio, audition, stop as stopPlay } from './transport.js';
import { toast } from './ui.js';
import { openClaude } from './panels.js';
import { colorOf } from './roll.js';

const $ = (id) => document.getElementById(id);
let rec = null;          // 녹음 중 상태
let result = null;       // 변환 결과 { notes, key, ... , opts }
let previewTimers = [];

const MIC_ERR = {
  NotAllowedError: '마이크 사용이 막혀 있어요. 주소창 옆 자물쇠에서 마이크를 "허용"해 주세요. (또는 아래 "녹음 파일로 하기")',
  NotFoundError: '마이크를 찾을 수 없어요. 연결을 확인하거나 "녹음 파일로 하기"를 써 보세요.',
};

function opts() {
  return {
    concept: $('hum-concept').value,
    bpm: Math.max(40, Math.min(220, +$('hum-bpm').value || 100)),
    grid: +$('hum-grid').value,
    metro: $('hum-metro').checked,
    snap: $('hum-snap').checked,
    intro: $('hum-intro').checked ? 2 : 0,
  };
}

function setState(text, cls = '') { const el = $('hum-state'); el.textContent = text; el.className = cls; }

// ───────── 녹음
function clickSound(ctx, when, accent) {
  const len = Math.floor(ctx.sampleRate * 0.03);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = accent ? 2600 : 1800; bp.Q.value = 0.8;
  const g = ctx.createGain(); g.gain.value = accent ? 0.9 : 0.55;
  src.connect(bp); bp.connect(g); g.connect(ctx.destination);
  src.start(when);
}

async function startRecording() {
  const o = opts();
  stopPlay();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (e) { return setState('⚠ ' + (MIC_ERR[e.name] || '마이크를 열 수 없어요: ' + e.message), 'err'); }
  const ctx = ensureAudio();
  await ctx.resume();
  const src = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser(); analyser.fftSize = 2048;
  const proc = ctx.createScriptProcessor(4096, 1, 1);
  const mute = ctx.createGain(); mute.gain.value = 0;
  const chunks = [];
  proc.onaudioprocess = (e) => { chunks.push(new Float32Array(e.inputBuffer.getChannelData(0))); };
  src.connect(analyser); src.connect(proc); proc.connect(mute); mute.connect(ctx.destination);

  const spb = 60 / o.bpm;
  const startAt = ctx.currentTime + 0.15;
  const countIn = o.metro ? 4 * spb : 3;
  rec = { stream, ctx, src, analyser, proc, mute, chunks, o, startAt, countIn, nextBeat: 0, raf: 0, timer: 0 };
  $('hum-rec').textContent = '⏹ 그만 녹음하기';
  $('hum-rec').classList.add('recording');
  $('hum-result').hidden = true;

  rec.timer = setInterval(() => {
    if (!rec) return;
    if (rec.o.metro) {
      while (rec.startAt + rec.nextBeat * spb < ctx.currentTime + 0.3) { clickSound(ctx, rec.startAt + rec.nextBeat * spb, rec.nextBeat % 4 === 0); rec.nextBeat++; }
    }
  }, 40);
  const buf = new Float32Array(analyser.fftSize);
  const loop = () => {
    if (!rec) return;
    const t = ctx.currentTime - rec.startAt;
    analyser.getFloatTimeDomainData(buf);
    let e = 0; for (let i = 0; i < buf.length; i++) e += buf[i] * buf[i];
    const rms = Math.sqrt(e / buf.length);
    $('hum-level').style.width = Math.min(100, rms * 600) + '%';
    if (t < rec.countIn) {
      const left = Math.ceil((rec.countIn - t) / (rec.o.metro ? spb : 1));
      setState(`준비… ${left}`, 'wait'); $('hum-note').textContent = String(left);
    } else {
      setState(`● 녹음 중 ${(t - rec.countIn).toFixed(1)}초 — 라~ 하고 흥얼거려 보세요`, 'rec');
      let name = '–';
      if (rms > 0.01) {
        const d = decimate(buf, ctx.sampleRate); const p = yin(d.x, 0, d.x.length - (d.x.length % 2), d.sr);
        if (p && p.conf > 0.7) name = noteName(Math.round(69 + 12 * Math.log2(p.freq / 440)));
      }
      $('hum-note').textContent = name;
    }
    rec.raf = requestAnimationFrame(loop);
  };
  loop();
}

function stopRecording(discard = false) {
  if (!rec) return;
  const r = rec; rec = null;
  cancelAnimationFrame(r.raf); clearInterval(r.timer);
  r.proc.disconnect(); r.src.disconnect(); r.mute.disconnect();
  r.stream.getTracks().forEach((t) => t.stop());
  $('hum-rec').textContent = '🎤 녹음 시작';
  $('hum-rec').classList.remove('recording');
  $('hum-level').style.width = '0%'; $('hum-note').textContent = '–';
  if (discard) { setState('녹음을 취소했어요.'); return; }
  const n = r.chunks.reduce((a, c) => a + c.length, 0);
  const all = new Float32Array(n);
  let o = 0; for (const c of r.chunks) { all.set(c, o); o += c.length; }
  analyze(all, r.ctx.sampleRate, r.o, r.o.metro ? r.countIn + 0.06 : null);
}

// ───────── 파일
async function fromFile(file) {
  const o = opts();
  setState('파일을 읽는 중…', 'wait');
  try {
    const ctx = ensureAudio();
    const ab = await ctx.decodeAudioData(await file.arrayBuffer());
    const len = Math.min(ab.length, Math.floor(ab.sampleRate * 90));
    const mono = new Float32Array(len);
    for (let c = 0; c < ab.numberOfChannels; c++) { const d = ab.getChannelData(c); for (let i = 0; i < len; i++) mono[i] += d[i] / ab.numberOfChannels; }
    await new Promise((r) => setTimeout(r, 20));
    analyze(mono, ab.sampleRate, { ...o, metro: false }, null);
  } catch (e) { setState('⚠ 파일을 읽을 수 없어요: ' + e.message, 'err'); }
}

// ───────── 분석 → 결과 표시
function analyze(samples, sr, o, offsetSec) {
  setState('음높이를 분석하는 중…', 'wait');
  setTimeout(() => {
    const r = humToMelody(samples, sr, { bpm: o.bpm, grid: o.grid, offsetSec, snap: o.snap });
    if (r.notes.length < 3) {
      setState('⚠ 음을 거의 찾지 못했어요. 조금 더 크게, 또박또박 "라~" 하고 불러 보세요.', 'err');
      result = null; $('hum-result').hidden = true; return;
    }
    result = { ...r, o };
    setState(`완료! 음표 ${r.notes.length}개를 찾았어요.`, 'ok');
    const k = r.key; const flat = k ? usesFlats(k.tonic, k.mode) : false;
    const end = r.notes.reduce((m, n) => Math.max(m, n.t + n.d), 0);
    const bars = Math.ceil(end / 4);
    $('hum-summary').innerHTML = `추정한 조: <b>${k ? pcName(k.tonic, flat) + ' ' + (k.mode === 'major' ? '장조' : '단조') : '알 수 없음'}</b> · 길이 약 <b>${bars}마디</b>${r.shift ? ` · 목소리 높이를 ${r.shift > 0 ? '+' : ''}${r.shift / 12}옥타브 옮겼어요` : ''}${r.moved ? ` · 조에 안 맞는 음 ${r.moved}개를 보정했어요` : ''}`;
    $('hum-result').hidden = false;
    drawContour();
  }, 30);
}

function drawContour() {
  const c = $('hum-canvas'), g = c.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth, h = c.clientHeight;
  c.width = w * dpr; c.height = h * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#10121a'; g.fillRect(0, 0, w, h);
  const ns = result.notes;
  const end = Math.max(4, ...ns.map((n) => n.t + n.d));
  const lo = Math.min(...ns.map((n) => n.p)) - 2, hi = Math.max(...ns.map((n) => n.p)) + 2;
  g.strokeStyle = '#242836';
  for (let b = 0; b <= end; b += 4) { const x = (b / end) * w; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
  g.fillStyle = colorOf(0);
  for (const n of ns) {
    const x = (n.t / end) * w, y = h - ((n.p - lo) / (hi - lo)) * h;
    g.fillRect(x, y - 4, Math.max(3, (n.d / end) * w - 1), 8);
  }
}

// ───────── 결과 사용하기
function previewMelody() {
  if (!result) return;
  previewTimers.forEach(clearTimeout); previewTimers = [];
  const c = CONCEPTS_BY_ID[result.o.concept] || CONCEPTS_BY_ID.pop;
  const tr = { id: 'hum-preview', role: 'melody', patch: c.roles.melody.patch, vol: 0.9, pan: 0, rev: 0.2, notes: [] };
  const spb = 60 / result.o.bpm;
  for (const n of result.notes) previewTimers.push(setTimeout(() => audition(tr, n.p, Math.max(0.15, n.d * spb * 0.95), n.v), n.t * spb * 1000));
}

function buildSong(withBacking) {
  const o = result.o;
  const key = result.key || { tonic: 0, mode: 'major' };
  if (withBacking) return normalizeSong(accompany({ melody: result.notes, bpm: o.bpm, key, concept: o.concept, introBars: o.intro, title: '허밍 곡' }));
  const flat = usesFlats(key.tonic, key.mode);
  return normalizeSong({ title: '허밍 멜로디', bpm: o.bpm, key: `${pcName(key.tonic, flat)} ${key.mode}`, concept: o.concept, tracks: [{ name: '멜로디 (허밍)', role: 'melody', notes: result.notes.map((n) => [n.t, n.d, n.p, n.v]) }, { name: '코드 반주', role: 'chords' }, { name: '베이스', role: 'bass' }, { name: '드럼', role: 'drums' }] });
}

function useResult(withBacking) {
  if (!result) return;
  const song = buildSong(withBacking);
  previewTimers.forEach(clearTimeout);
  stopPlay();
  loadSong(song);
  $('modal-hum').hidden = true;
  const chords = withBacking ? ` 코드 진행: ${song.brief.match(/코드: ([^)]*)\)/)?.[1] || ''}` : '';
  toast(withBacking ? `🎹 반주를 붙였어요!${chords} — ▶ 재생하고, 🎨 컨셉 바꾸기로 분위기도 바꿔 보세요.` : '멜로디만 불러왔어요. 빈 트랙에 직접 반주를 찍어 보세요.', { kind: 'ok', ms: 8000 });
}

function askClaude() {
  if (!result) return;
  useResult(true);
  const c = CONCEPTS_BY_ID[result.o.concept];
  const text = `허밍으로 만든 멜로디(첫 번째 멜로디 트랙)는 음 하나도 바꾸지 말고 그대로 두세요. 이 멜로디에 어울리는 코드 진행·베이스·드럼·패드·아르페지오를 "${c ? c.name : ''}" 스타일로 전문 작곡가처럼 다시 편곡해 주세요. 필요하면 인트로·후렴 구조로 곡을 늘려도 좋아요.`;
  $('auto-req').value = text; $('chat-req').value = text;
  openClaude();
  toast('Claude 패널에 편곡 요청을 적어 뒀어요. "지금 곡 고치기"(또는 채팅 탭 복사)를 눌러 보세요.', { ms: 6000 });
}

export function initHum() {
  $('hum-concept').innerHTML = CONCEPTS.map((c) => `<option value="${c.id}">${c.emoji} ${c.name}</option>`).join('');
  $('btn-hum').addEventListener('click', () => {
    $('hum-concept').value = S.song.concept || 'pop';
    $('hum-bpm').value = Math.round(S.song.bpm);
    setState('준비됐어요. 이어폰을 끼면 박자 소리가 녹음에 안 섞여요.');
    $('modal-hum').hidden = false;
  });
  $('hum-rec').addEventListener('click', () => (rec ? stopRecording() : startRecording()));
  $('hum-file').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) fromFile(f); e.target.value = ''; });
  $('hum-play').addEventListener('click', previewMelody);
  $('hum-use').addEventListener('click', () => useResult(true));
  $('hum-solo').addEventListener('click', () => useResult(false));
  $('hum-claude').addEventListener('click', askClaude);
  $('hum-concept').addEventListener('change', () => { if (result) result.o.concept = $('hum-concept').value; });
  // 창을 닫으면 녹음 중단
  const m = $('modal-hum');
  new MutationObserver(() => { if (m.hidden && rec) stopRecording(true); }).observe(m, { attributes: true, attributeFilter: ['hidden'] });
  window.__hum = { analyze, get result() { return result; }, opts, buildSong };
}
