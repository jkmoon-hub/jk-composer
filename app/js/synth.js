// 소리 엔진 — Web Audio로 악기를 직접 합성한다 (외부 음원 파일 없음, 오프라인에서도 동작).
// 같은 코드가 실시간 재생(AudioContext)과 WAV 내보내기(OfflineAudioContext) 양쪽에 쓰인다.
import { PATCHES_BY_ID, KITS, WAVES, isKit } from './patches.js';
import { playSfNote, KIT_PRESET } from './sf2.js';
import { REAL, SUSTAIN, REAL_KITS, hasModel, bake, drumBake, realDrumCovers, prepareSong, sustainHarmonics, rng as realRng, hashStr } from './realistic.js';

const caches = new WeakMap();
function cacheOf(ctx) {
  if (!caches.has(ctx)) caches.set(ctx, { waves: {}, noise: null, crunch: null, curves: {} });
  return caches.get(ctx);
}
function getWave(ctx, name) {
  const c = cacheOf(ctx);
  if (!c.waves[name]) {
    const h = WAVES[name] || [1];
    const real = new Float32Array(h.length + 1), imag = new Float32Array(h.length + 1);
    h.forEach((a, i) => (imag[i + 1] = a));
    c.waves[name] = ctx.createPeriodicWave(real, imag);
  }
  return c.waves[name];
}
function noiseBuf(ctx, crunchy = false) {
  const c = cacheOf(ctx);
  const key = crunchy ? 'crunch' : 'noise';
  if (!c[key]) {
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    if (crunchy) { let v = 0; for (let i = 0; i < len; i++) { if (i % 6 === 0) v = Math.random() * 2 - 1; d[i] = v; } }
    else for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    c[key] = buf;
  }
  return c[key];
}
// 포화 곡선. master=true: 작은 소리는 그대로 두고 큰 소리만 부드럽게 눌러 줌 / false: 악기 안의 왜곡(최대치 1로 정규화)
function driveCurve(ctx, amt, master = false) {
  const c = cacheOf(ctx);
  const k = Math.round(amt * 20) / 20;
  const key = (master ? 'm' : 'v') + k;
  if (!c.curves[key]) {
    const n = 1024, curve = new Float32Array(n);
    const g = master ? 1 + k * 6 : 1 + k * 40;
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = master ? Math.tanh(x * g) / g * (1 + k * 1.5) : Math.tanh(x * g) / Math.tanh(g);
    }
    c.curves[key] = curve;
  }
  return c.curves[key];
}
function makeImpulse(ctx, secs) {
  const len = Math.max(1, Math.floor(ctx.sampleRate * secs));
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const x = i / len;
      const k = 0.55 - 0.45 * x; // 시간이 지날수록 고음이 줄어드는 감쇠
      lp += ((Math.random() * 2 - 1) - lp) * k;
      d[i] = lp * Math.pow(1 - x, 2.6) * (x < 0.004 ? x / 0.004 : 1);
    }
  }
  return buf;
}

const hz = (p) => 440 * Math.pow(2, (p - 69) / 12);

export function createEngine(ctx, { destination } = {}) {
  const out = destination || ctx.destination;
  const mix = ctx.createGain();
  const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 20000; tone.Q.value = 0.4;
  // 마스터 EQ: 저음 보강(로우셸프 110Hz) · 고음 반짝임(하이셸프 9kHz). 0dB이면 소리가 변하지 않는다.
  const eqLo = ctx.createBiquadFilter(); eqLo.type = 'lowshelf'; eqLo.frequency.value = 110; eqLo.gain.value = 0;
  const eqHi = ctx.createBiquadFilter(); eqHi.type = 'highshelf'; eqHi.frequency.value = 9000; eqHi.gain.value = 0;
  const shaper = ctx.createWaveShaper(); shaper.oversample = '2x';
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16; comp.knee.value = 14; comp.ratio.value = 3.2; comp.attack.value = 0.006; comp.release.value = 0.22;
  const master = ctx.createGain(); master.gain.value = 1.05;
  // 음압(fx.loud): 컴프레서 뒤에서 소리를 키우고 리미터로 천장을 눌러 준다. 0이면 아예 연결하지 않아 예전 소리 그대로.
  const push = ctx.createGain();
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.001; limiter.release.value = 0.1;
  // 리미터가 놓친 순간 피크는 마지막에 부드럽게 깎아 0dBFS를 넘지 않게 한다(0.9까지는 그대로, 그 위만 휘어 줌)
  const ceil = ctx.createWaveShaper(); ceil.oversample = '2x';
  { const n = 2049, c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x); c[i] = Math.sign(x) * (a <= 0.9 ? a : 0.9 + 0.1 * Math.tanh((a - 0.9) / 0.1)); } ceil.curve = c; }
  let limOn = null;
  // mode 0: 예전 그대로(comp → master → out) / 1: 음압(리미터) / 2: 현실감 음원을 쓰는 곡 — 처음 치는 순간의 뾰족한 피크만 마지막에 부드럽게 깎음
  const wireMaster = (mode) => {
    if (mode === limOn) return;
    limOn = mode;
    comp.disconnect(); push.disconnect(); limiter.disconnect(); master.disconnect(); ceil.disconnect();
    if (mode === 1) { comp.connect(push); push.connect(limiter); limiter.connect(master); master.connect(ceil); ceil.connect(out); }
    else if (mode === 2) { comp.connect(master); master.connect(ceil); ceil.connect(out); }
    else { comp.connect(master); master.connect(out); }
  };
  mix.connect(tone); tone.connect(eqLo); eqLo.connect(eqHi); eqHi.connect(shaper); shaper.connect(comp);
  wireMaster(0);

  // 리버브·딜레이 버스
  const revIn = ctx.createGain();
  const conv = ctx.createConvolver();
  const revOut = ctx.createGain(); revOut.gain.value = 0.2;
  revIn.connect(conv); conv.connect(revOut); revOut.connect(mix);
  const delIn = ctx.createGain();
  const delay = ctx.createDelay(2); delay.delayTime.value = 0.3;
  const fb = ctx.createGain(); fb.gain.value = 0.38;
  const delLp = ctx.createBiquadFilter(); delLp.type = 'lowpass'; delLp.frequency.value = 2800;
  const delOut = ctx.createGain(); delOut.gain.value = 0;
  delIn.connect(delay); delay.connect(delLp); delLp.connect(fb); fb.connect(delay); delLp.connect(delOut); delOut.connect(mix);

  const buses = new Map();
  const live = new Set();
  let impulseSize = 0;
  let openHat = null;

  function getBus(track) {
    let b = buses.get(track.id);
    if (!b) {
      const input = ctx.createGain();
      const tail = ctx.createGain();   // 트랙 처리 체인의 끝 (체인이 없으면 input 바로 뒤)
      const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      const rev = ctx.createGain(), del = ctx.createGain();
      input.connect(tail);
      if (pan) { tail.connect(pan); pan.connect(mix); pan.connect(rev); pan.connect(del); }
      else { tail.connect(mix); tail.connect(rev); tail.connect(del); }
      rev.connect(revIn); del.connect(delIn);
      b = { input, tail, pan, rev, del, chainKey: '', chain: [], duck: 0, duckRel: 0.2, audible: true };
      buses.set(track.id, b);
    }
    return b;
  }

  // 코러스는 필요한 트랙(깊이>0)에만 만든다. 건조음은 그대로 두고, 흔들린 소리를 좌우로 벌려 더한다.
  function ensureChorus(b) {
    if (b.cho) return b.cho;
    const inn = ctx.createGain();
    const dL = ctx.createDelay(0.1), dR = ctx.createDelay(0.1);
    dL.delayTime.value = 0.02; dR.delayTime.value = 0.02;
    const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.8;
    const mL = ctx.createGain(), mR = ctx.createGain();
    lfo.connect(mL); lfo.connect(mR); mL.connect(dL.delayTime); mR.connect(dR.delayTime);
    const merger = ctx.createChannelMerger(2);
    const wet = ctx.createGain(); wet.gain.value = 0;
    (b.pan || b.tail).connect(inn); inn.connect(dL); inn.connect(dR);
    dL.connect(merger, 0, 0); dR.connect(merger, 0, 1); merger.connect(wet); wet.connect(mix);
    lfo.start();
    b.cho = { inn, lfo, mL, mR, wet, nodes: [inn, dL, dR, merger, wet] };
    return b.cho;
  }
  // 트랙 처리 체인: 저음 컷(하이패스) → 컴프레서 → 사이드체인 덕. 값이 0인 단계는 만들지도 연결하지도 않는다.
  function applyChain(b, tr, bpm) {
    const hpRaw = Math.max(0, Math.min(400, +tr.hp || 0));
    const hp = hpRaw >= 20 ? hpRaw : 0;
    const cmp = Math.max(0, Math.min(1, +tr.cmp || 0));
    const duck = Math.max(0, Math.min(1, +tr.duck || 0));
    const key = `${hp > 0 ? 'h' : '-'}${cmp > 0 ? 'c' : '-'}${duck > 0 ? 'd' : '-'}`;
    if (key !== b.chainKey) {
      b.input.disconnect(); for (const n of b.chain) n.disconnect();
      const nodes = [];
      if (hp > 0) { b.hpf = b.hpf || Object.assign(ctx.createBiquadFilter(), { type: 'highpass' }); b.hpf.Q.value = 0.7; nodes.push(b.hpf); }
      if (cmp > 0) { b.cmp = b.cmp || ctx.createDynamicsCompressor(); b.mk = b.mk || ctx.createGain(); nodes.push(b.cmp, b.mk); }
      if (duck > 0) { b.dk = b.dk || ctx.createGain(); nodes.push(b.dk); }
      let head = b.input;
      for (const n of nodes) { head.connect(n); head = n; }
      head.connect(b.tail);
      b.chain = nodes; b.chainKey = key;
    }
    if (hp > 0) setP(b.hpf.frequency, hp, 0.02);
    if (cmp > 0) {
      const fast = tr.role === 'drums' || isKit(tr.patch);
      const c = b.cmp;
      const th = -10 - 14 * cmp, rt = 1.5 + 4.5 * cmp;
      setP(c.threshold, th, 0.03); setP(c.knee, 6, 0.03); setP(c.ratio, rt, 0.03);
      setP(c.attack, fast ? 0.003 : tr.role === 'bass' ? 0.008 : 0.015, 0.03); setP(c.release, fast ? 0.09 : tr.role === 'bass' ? 0.14 : 0.25, 0.03);
      // 브라우저 컴프레서는 압축한 만큼(0dB 입력 기준 0.6배) 전체를 자동으로 키운다. 조용한 트랙까지 커지지 않게 그 보정을 지워서,
      // 문턱(threshold) 아래 소리는 그대로이고 문턱을 넘는 큰 소리만 눌리게 한다. 전체 음량은 음량 슬라이더·음압으로 맞춘다.
      setP(b.mk.gain, Math.pow(10, (-0.6 * -th * (1 - 1 / rt)) / 20), 0.03);
    }
    b.duck = duck;
    b.duckRel = Math.max(0.1, Math.min(0.34, (60 / bpm) * 0.45));
  }

  // 킥이 울릴 때 사이드체인을 켠 트랙의 소리를 순간적으로 눌렀다가 박자에 맞춰 되돌린다.
  function triggerDuck(when, vel, except) {
    const v = vel / 127;
    for (const d of buses.values()) {
      if (d === except || !d.dk || d.duck <= 0) continue;
      const low = 1 - Math.min(0.92, d.duck * 0.9 * (0.55 + 0.45 * v));
      const g = d.dk.gain;
      g.setTargetAtTime(low, Math.max(0, when - 0.002), 0.004);
      g.setTargetAtTime(1, when + 0.022, d.duckRel / 3);
    }
  }

  const chorusRate = (chs) => 0.15 * Math.pow(20, Math.min(1, Math.max(0, chs))); // 0.15Hz ~ 3Hz

  const offline = typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext;
  const setP = (param, v, tc) => { if (offline) param.value = v; else param.setTargetAtTime(v, ctx.currentTime, tc); };

  // 곡 상태(음량·팬·뮤트/솔로·이펙트)를 오디오 그래프에 반영. 재생 중에도 호출 가능.
  function sync(song, userFx = {}) {
    const fx = song.fx || {};
    const size = Math.max(0.3, fx.size || 1.2);
    if (Math.abs(size - impulseSize) > 0.05) { conv.buffer = makeImpulse(ctx, size); impulseSize = size; }
    setP(revOut.gain, (fx.mix ?? 0.18) * (userFx.space ?? 1), 0.03);
    setP(delOut.gain, (fx.delay ?? 0) * (userFx.space ?? 1), 0.03);
    setP(delay.delayTime, (60 / song.bpm) * 0.75, 0.05);
    setP(tone.frequency, Math.min(20000, fx.tone || 20000), 0.03);
    const drive = fx.drive || 0;
    shaper.curve = drive > 0.01 ? driveCurve(ctx, drive, true) : null;
    setP(eqLo.gain, Math.max(-12, Math.min(12, fx.eqLow || 0)), 0.03);
    setP(eqHi.gain, Math.max(-12, Math.min(12, fx.eqHigh || 0)), 0.03);
    setP(master.gain, 1.05 * (userFx.master ?? 1), 0.02);
    const loud = Math.max(0, Math.min(1, fx.loud || 0));
    const usesReal = REAL.on && song.tracks.some((x) => hasModel(x.patch) || SUSTAIN[x.patch] || REAL_KITS.has(x.patch));
    wireMaster(loud > 0 ? 1 : (usesReal || font) ? 2 : 0);   // 사운드폰트를 키운 소리도 0dBFS를 넘지 않게 마지막 소프트 천장을 건다
    if (loud > 0) setP(push.gain, Math.pow(10, (loud * 6) / 20), 0.03);
    const anySolo = song.tracks.some((x) => x.solo);
    const ids = new Set();
    for (const tr of song.tracks) {
      ids.add(tr.id);
      const b = getBus(tr);
      const audible = anySolo ? tr.solo : !tr.mute;
      b.audible = audible;
      applyChain(b, tr, song.bpm);
      setP(b.input.gain, audible ? tr.vol * tr.vol * 1.15 : 0, 0.015);
      if (b.pan) setP(b.pan.pan, tr.pan, 0.02);
      setP(b.rev.gain, tr.rev, 0.03);
      setP(b.del.gain, tr.rev * 0.6, 0.03);
      const depth = Math.max(0, Math.min(1, tr.cho || 0));
      if (depth > 0 || b.cho) {
        const c = ensureChorus(b);
        setP(c.wet.gain, depth * 0.8, 0.03);
        setP(c.mL.gain, 0.0015 + 0.0045 * depth, 0.03);
        setP(c.mR.gain, -(0.0015 + 0.0045 * depth), 0.03);
        setP(c.lfo.frequency, chorusRate(tr.chs ?? 0.35), 0.05);
      }
    }
    for (const [id, b] of buses) {
      if (ids.has(id)) continue;
      b.input.disconnect(); b.tail.disconnect(); for (const n of b.chain) n.disconnect(); buses.delete(id);
      if (b.cho) { try { b.cho.lfo.stop(); b.cho.nodes.forEach((n) => n.disconnect()); } catch { /* ignore */ } }
    }
  }

  function register(nodes, gainNode, endTime) {
    const e = { nodes, gainNode, end: endTime };
    live.add(e);
    return e;
  }
  function prune() { const now = ctx.currentTime; for (const e of live) if (e.end < now) live.delete(e); }
  function stopAll() {
    const now = ctx.currentTime;
    for (const e of live) {
      try { e.gainNode.gain.cancelScheduledValues(now); e.gainNode.gain.setTargetAtTime(0, now, 0.015); } catch { /* ignore */ }
      for (const n of e.nodes) { try { n.stop(now + 0.08); } catch { /* 아직 시작 전이면 무시 */ } }
    }
    live.clear();
    for (const d of buses.values()) if (d.dk) { try { d.dk.gain.cancelScheduledValues(now); d.dk.gain.setValueAtTime(1, now); } catch { /* ignore */ } }
  }

  // ───────── 멜로디 악기
  function voice(patch, bus, pitch, when, dur, vel) {
    const sp = patch.spec;
    const f0 = hz(pitch);
    const v = vel / 127;
    const peak = (0.1 + 0.9 * Math.pow(v, 1.4)) * 0.3;
    const amp = ctx.createGain();
    const nodes = [];
    const a = Math.max(0.001, sp.amp.a), tau = Math.max(0.01, sp.amp.d) / 3, sus = sp.amp.s, rel = Math.max(0.02, sp.amp.r);
    const end = when + Math.max(0.02, dur);

    // 앰프 엔벨로프 (닫힌 식으로 노트 종료 시 값을 계산 → 어떤 브라우저에서도 안전)
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime(peak, when + a);
    amp.gain.setTargetAtTime(peak * sus, when + a, tau);
    let vEnd;
    if (end <= when + a) vEnd = peak * ((end - when) / a);
    else vEnd = peak * sus + (peak - peak * sus) * Math.exp(-(end - when - a) / tau);
    amp.gain.cancelScheduledValues(end);
    amp.gain.setValueAtTime(Math.max(vEnd, 0.0001), end);
    amp.gain.setTargetAtTime(0, end, rel / 3);
    const stopAt = end + rel * 1.6 + 0.05;

    // 필터
    let head = amp;
    const f = sp.filt;
    let filt = null;
    if (f && f.f < 19000) {
      filt = ctx.createBiquadFilter();
      filt.type = f.type || 'lowpass';
      filt.Q.value = f.q || 0.5;
      const base = f.f * Math.pow(2, (((pitch - 60) / 12) * (f.kt ?? 0.4)));
      const bc = Math.min(18000, Math.max(80, base));
      if (f.env) {
        const pk = Math.min(18000, bc + f.env * (0.4 + 0.6 * v));
        const ea = f.ea || 0.003, ed = Math.max(0.02, f.ed || 0.3) / 3;
        filt.frequency.setValueAtTime(bc, when);
        filt.frequency.linearRampToValueAtTime(pk, when + ea);
        filt.frequency.setTargetAtTime(bc, when + ea, ed);
      } else filt.frequency.value = bc;
      filt.connect(amp);
      head = filt;
    }
    let pre = head;
    if (sp.drive) {
      const ws = ctx.createWaveShaper(); ws.curve = driveCurve(ctx, sp.drive); ws.oversample = '2x';
      ws.connect(head); pre = ws;
    }

    // 오실레이터 (합이 1을 넘지 않도록 정규화)
    const total = sp.osc.reduce((s, o) => s + (o.g ?? 1), 0) || 1;
    const oscs = [];
    for (const o of sp.osc) {
      const osc = ctx.createOscillator();
      if (o.w.startsWith('wave:')) osc.setPeriodicWave(getWave(ctx, o.w.slice(5)));
      else osc.type = o.w;
      const fo = f0 * Math.pow(2, o.o || 0);
      if (sp.glide) {
        osc.frequency.setValueAtTime(fo * Math.pow(2, sp.glide.from / 12), when);
        osc.frequency.exponentialRampToValueAtTime(fo, when + sp.glide.t);
      } else osc.frequency.value = fo;
      osc.detune.value = o.d || 0;
      const g = ctx.createGain();
      g.gain.value = (o.g ?? 1) / total;
      osc.connect(g); g.connect(pre);
      osc.start(when); osc.stop(stopAt);
      oscs.push(osc); nodes.push(osc);
    }
    // FM
    if (sp.fm && oscs[0]) {
      const mod = ctx.createOscillator(); mod.frequency.value = f0 * sp.fm.ratio;
      const mg = ctx.createGain();
      const idx = sp.fm.idx * f0 * (0.5 + 0.8 * v);
      mg.gain.setValueAtTime(idx, when);
      mg.gain.setTargetAtTime(idx * 0.12, when + 0.005, Math.max(0.03, sp.fm.decay) / 3);
      mod.connect(mg); mg.connect(oscs[0].frequency);
      mod.start(when); mod.stop(stopAt); nodes.push(mod);
    }
    // 비브라토
    if (sp.vib && dur > 0.25) {
      const lfo = ctx.createOscillator(); lfo.frequency.value = sp.vib.rate;
      const lg = ctx.createGain();
      lg.gain.setValueAtTime(0, when);
      lg.gain.setValueAtTime(0, when + sp.vib.delay);
      lg.gain.linearRampToValueAtTime(sp.vib.depth, when + sp.vib.delay + 0.4);
      lfo.connect(lg);
      for (const o of oscs) lg.connect(o.detune);
      lfo.start(when); lfo.stop(stopAt); nodes.push(lfo);
    }
    // 발음 노이즈 (피크·숨소리)
    if (sp.noise) {
      const ns = ctx.createBufferSource(); ns.buffer = noiseBuf(ctx);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = Math.min(12000, sp.noise.f * (0.6 + pitch / 90)); bp.Q.value = sp.noise.q || 1;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(sp.noise.g * v * 0.6, when);
      ng.gain.setTargetAtTime(0, when + 0.003, Math.max(0.01, sp.noise.d) / 3);
      ns.connect(bp); bp.connect(ng); ng.connect(bus.input);
      ns.start(when, Math.random()); ns.stop(when + Math.max(0.1, sp.noise.d * 4)); nodes.push(ns);
    }
    amp.connect(bus.input);
    const reg = register(nodes, amp, stopAt);
    oscs[0].onended = () => { live.delete(reg); try { amp.disconnect(); } catch { /* ignore */ } if (filt) { try { filt.disconnect(); } catch { /* ignore */ } } };
  }

  // ───────── 현실감 지속음 악기 (바이올린·첼로·플루트·브라스·합창 등): 음마다 몸통 공명이 반영된 배음 + 불규칙한 비브라토
  const realWaves = new Map();
  function realWave(id, pitch) {
    const key = id + '|' + pitch;
    let w = realWaves.get(key);
    if (!w) { const imag = sustainHarmonics(id, pitch, ctx.sampleRate); w = ctx.createPeriodicWave(new Float32Array(imag.length), imag); realWaves.set(key, w); }
    return w;
  }
  function sustainVoice(patch, rs, bus, pitch, when, dur, vel) {
    const sp = patch.spec, f0 = hz(pitch), v = vel / 127;
    const R = realRng(hashStr(patch.id + '|' + pitch + '|' + Math.round(when * 1000)));
    const peak = (0.1 + 0.9 * Math.pow(v, 1.4)) * 0.3 * rs.level;
    const amp = ctx.createGain(), nodes = [];
    const a = Math.max(0.001, sp.amp.a), tau = Math.max(0.01, sp.amp.d) / 3, sus = sp.amp.s, rel = Math.max(0.02, sp.amp.r);
    const end = when + Math.max(0.02, dur), stopAt = end + rel * 1.6 + 0.05;
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime(peak, when + a);
    amp.gain.setTargetAtTime(peak * sus, when + a, tau);
    let vEnd;
    if (end <= when + a) vEnd = peak * ((end - when) / a); else vEnd = peak * sus + (peak - peak * sus) * Math.exp(-(end - when - a) / tau);
    amp.gain.cancelScheduledValues(end);
    amp.gain.setValueAtTime(Math.max(vEnd, 0.0001), end);
    amp.gain.setTargetAtTime(0, end, rel / 3);
    // 세게 켜면 밝아지는 필터(활을 세게 그으면/숨을 세게 불면 고음이 늘어난다)
    const f = rs.filt;
    const filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.Q.value = f.q;
    const bc = Math.min(18000, Math.max(120, f.f * Math.pow(2, ((pitch - 60) / 12) * (f.kt ?? 0.4)) * (0.55 + 0.7 * v)));
    if (f.env) {
      const pk = Math.min(18000, bc + f.env * (0.4 + 0.6 * v)), ea = f.ea || 0.003, ed = Math.max(0.02, f.ed || 0.3) / 3;
      filt.frequency.setValueAtTime(bc, when); filt.frequency.linearRampToValueAtTime(pk, when + ea); filt.frequency.setTargetAtTime(bc, when + ea, ed);
    } else filt.frequency.value = bc;
    filt.connect(amp);
    // 오실레이터: 목소리(줄)마다 음정 곡선을 따로 계산 — 비브라토 + 느리게 흔들리는 불규칙함 + 시작할 때 아래에서 올라오는 미끄러짐
    const total = rs.voices.reduce((s, x) => s + x.g, 0), wave = realWave(patch.id, pitch);
    const T = stopAt - when, n = Math.max(2, Math.ceil(T * 60)), vib = rs.vib;
    const vdepth = vib ? vib.depth * Math.min(1, dur / 0.3) : 0;
    const oscs = [];
    for (const vc of rs.voices) {
      const osc = ctx.createOscillator();
      if (vc.sine) osc.type = 'sine'; else osc.setPeriodicWave(wave);
      osc.frequency.value = f0 * Math.pow(2, vc.o || 0);
      const ph = R() * 6.2832, r2 = vib ? vib.rate * (0.94 + R() * 0.12) : 0, w1 = 0.5 + R() * 0.6, w2 = 1.3 + R() * 1.4, p1 = R() * 6.2832, p2 = R() * 6.2832;
      const base = vc.d + (rs.jit ? (R() * 2 - 1) * rs.jit : 0);
      const curve = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const t = (i / (n - 1)) * T;
        let c = base - (rs.scoop || 0) * Math.exp(-t / 0.045);                             // 시작할 때 살짝 아래에서 올라옴
        c += 1.1 * Math.sin(6.2832 * w1 * t + p1) + 0.7 * Math.sin(6.2832 * w2 * t + p2);  // 사람이 연주할 때 생기는 느린 음정 흔들림
        if (vib && t > vib.delay) c += vdepth * Math.min(1, (t - vib.delay) / 0.45) * Math.sin(6.2832 * r2 * t + ph);
        curve[i] = c;
      }
      osc.detune.setValueCurveAtTime(curve, when, T);
      const g = ctx.createGain(); g.gain.value = vc.g / total;
      osc.connect(g); g.connect(filt);
      osc.start(when); osc.stop(stopAt); oscs.push(osc); nodes.push(osc);
    }
    // 숨소리·활 긁는 소리: 소리가 나는 내내 아주 조금 + 시작할 때 조금 더
    if (rs.noise) {
      const nz = rs.noise;
      const ns = ctx.createBufferSource(); ns.buffer = noiseBuf(ctx); ns.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = Math.min(12000, nz.f * (0.7 + pitch / 120)); bp.Q.value = nz.q;
      const ng = ctx.createGain(); ng.gain.value = nz.g * (0.4 + 0.6 * v);
      ns.connect(bp); bp.connect(ng); ng.connect(amp);
      ns.start(when, R() * 1.5); ns.stop(stopAt); nodes.push(ns);
      if (nz.onset) {
        const os = ctx.createBufferSource(); os.buffer = noiseBuf(ctx);
        const ob = ctx.createBiquadFilter(); ob.type = 'bandpass'; ob.frequency.value = Math.min(9000, nz.f * 0.9); ob.Q.value = 0.9;
        const og = ctx.createGain(); og.gain.setValueAtTime(nz.onset * 0.18 * (0.3 + v) * rs.level * 0.3, when); og.gain.setTargetAtTime(0, when + 0.004, 0.035);
        os.connect(ob); ob.connect(og); og.connect(bus.input); os.start(when, R()); os.stop(when + 0.3); nodes.push(os);
      }
    }
    amp.connect(bus.input);
    const reg = register(nodes, amp, stopAt);
    oscs[0].onended = () => { live.delete(reg); try { amp.disconnect(); filt.disconnect(); } catch { /* ignore */ } };
  }

  // ───────── 현실감 음원 (realistic.js가 계산해 둔 음을 샘플처럼 재생)
  const bakedBufs = new Map();
  function bakedVoice(patch, bus, pitch, when, dur, vel) {
    const b = bake(patch.id, pitch, vel, ctx.sampleRate);
    let ab = bakedBufs.get(b.key);
    if (!ab) { ab = ctx.createBuffer(1, b.data.length, ctx.sampleRate); ab.copyToChannel(b.data, 0); bakedBufs.set(b.key, ab); }
    const v = vel / 127;
    const peak = (0.1 + 0.9 * Math.pow(v, 1.4)) * 0.3 * b.level;
    const src = ctx.createBufferSource(); src.buffer = ab; src.playbackRate.value = b.rate;
    const g = ctx.createGain();
    const end = when + Math.max(0.02, dur);
    g.gain.setValueAtTime(peak, when);
    g.gain.setValueAtTime(peak, end);                    // 음이 끝날 때까지는 그대로 울리다가
    g.gain.setTargetAtTime(0, end, b.rel / 3);           // 건반·손가락을 떼면(댐퍼) 짧게 잦아든다
    src.connect(g); g.connect(bus.input);
    const stopAt = end + b.rel * 1.8 + 0.05;
    src.start(when); src.stop(stopAt);
    const reg = register([src], g, stopAt);
    src.onended = () => { live.delete(reg); try { g.disconnect(); } catch { /* ignore */ } };
  }

  // ───────── 드럼
  function noiseHit({ when, vel, hp, bp, bpq = 1, lp, decay, level, bus, crunchy = false, attack = 0.001, keep }) {
    const src = ctx.createBufferSource(); src.buffer = noiseBuf(ctx, crunchy);
    src.loop = true;
    let head = src;
    const chain = [];
    if (hp) { const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp; chain.push(f); }
    if (bp) { const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = bp; f.Q.value = bpq; chain.push(f); }
    if (lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; chain.push(f); }
    for (const f of chain) { head.connect(f); head = f; }
    const g = ctx.createGain();
    const pk = level * (0.25 + 0.75 * (vel / 127));
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(pk, when + attack);
    g.gain.setTargetAtTime(0, when + attack, decay / 3.5);
    head.connect(g); g.connect(bus.input);
    const stopAt = when + decay * 2.2 + 0.05;
    src.start(when, Math.random()); src.stop(stopAt);
    const reg = register([src], g, stopAt);
    src.onended = () => { live.delete(reg); };
    if (keep) keep(g);
    return g;
  }
  function toneHit({ when, vel, type = 'sine', f0, f1, sweep = 0.04, decay, level, bus }) {
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, when);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), when + sweep);
    const g = ctx.createGain();
    const pk = level * (0.3 + 0.7 * (vel / 127));
    g.gain.setValueAtTime(pk, when);
    g.gain.setTargetAtTime(0, when + 0.002, decay / 3.5);
    o.connect(g); g.connect(bus.input);
    const stopAt = when + decay * 2.2 + 0.05;
    o.start(when); o.stop(stopAt);
    const reg = register([o], g, stopAt);
    o.onended = () => { live.delete(reg); };
  }

  function clap(o, lp, level) {
    for (let i = 0; i < 3; i++) noiseHit({ ...o, when: o.when + i * 0.011, bp: 1500, bpq: 0.9, lp, decay: i === 2 ? 0.16 : 0.025, level });
  }

  // 어쿠스틱 계열 킷: 막 진동·스네어 줄·금속판 배음으로 계산한 타격음을 재생 (칠 때마다 3가지 변형을 번갈아)
  function realDrum(kitPatch, bus, pitch, when, vel) {
    if (!realDrumCovers(pitch)) return false;
    if ((pitch === 42 || pitch === 44) && openHat) { try { openHat.gain.cancelScheduledValues(when); openHat.gain.setTargetAtTime(0, when, 0.01); } catch { /* ignore */ } openHat = null; }
    const b = drumBake(kitPatch.id, kitPatch.spec, pitch, vel, when, ctx.sampleRate);
    let ab = bakedBufs.get(b.key);
    if (!ab) { ab = ctx.createBuffer(1, b.data.length, ctx.sampleRate); ab.copyToChannel(b.data, 0); bakedBufs.set(b.key, ab); }
    const src = ctx.createBufferSource(); src.buffer = ab;
    const g = ctx.createGain(); g.gain.value = 0.25 + 0.75 * (vel / 127);
    src.connect(g); g.connect(bus.input);
    const stopAt = when + ab.duration + 0.05;
    src.start(when); src.stop(stopAt);
    const reg = register([src], g, stopAt);
    src.onended = () => { live.delete(reg); try { g.disconnect(); } catch { /* ignore */ } };
    if (pitch === 46) openHat = g;
    return true;
  }

  function drumHit(kitPatch, bus, pitch, when, vel) {
    if (REAL.on && REAL_KITS.has(kitPatch.id) && realDrum(kitPatch, bus, pitch, when, vel)) return;
    const k = kitPatch.spec;
    const lvl = k.gain || 1;
    const o = { when, vel, bus };
    const lp = k.lp;
    switch (pitch) {
      case 35: case 36: // 킥
        toneHit({ ...o, type: k.kw || 'sine', f0: k.kf0, f1: k.kf1, sweep: 0.045, decay: k.kd, level: 0.95 * lvl });
        if (k.click) noiseHit({ ...o, hp: 2500, decay: 0.012, level: 0.4 * k.click * lvl });
        if (k.ksub) toneHit({ ...o, type: 'sine', f0: k.kf1 * 1.2, f1: k.kf1, sweep: 0.07, decay: k.kd * 1.5, level: 0.7 * k.ksub * lvl });   // 킥 밑에 깔리는 서브 레이어
        break;
      case 37: // 림샷
        toneHit({ ...o, type: 'triangle', f0: 900, f1: 600, sweep: 0.02, decay: 0.05, level: 0.45 * lvl });
        noiseHit({ ...o, bp: 3500, bpq: 1.2, decay: 0.03, level: 0.4 * lvl });
        break;
      case 38: case 40: { // 스네어
        const soft = k.soft ? 0.4 : 1;
        noiseHit({ ...o, hp: k.sf * 0.4, bp: k.sf, bpq: 0.6, lp, decay: k.sd, level: 0.75 * lvl * (k.soft ? 0.7 : 1), attack: k.soft ? 0.012 : 0.001 });
        toneHit({ ...o, type: 'triangle', f0: k.sbf * 1.5, f1: k.sbf, sweep: 0.03, decay: 0.11, level: 0.55 * k.sbody * lvl * soft });
        if (k.clapLayer) clap(o, lp, 0.5 * k.clapLayer * lvl);   // 스네어에 클랩을 겹쳐 두껍게
        break;
      }
      case 39: // 클랩
        clap(o, lp, 0.6 * lvl);
        break;
      case 42: case 44: // 닫힌 하이햇
        if (openHat) { try { openHat.gain.cancelScheduledValues(when); openHat.gain.setTargetAtTime(0, when, 0.01); } catch { /* ignore */ } openHat = null; }
        noiseHit({ ...o, hp: k.hf, lp, decay: k.hd * (pitch === 44 ? 0.7 : 1), level: 0.32 * lvl, crunchy: !!k.crush });
        break;
      case 46: // 열린 하이햇
        openHat = noiseHit({ ...o, hp: k.hf * 0.9, lp, decay: k.hod, level: 0.3 * lvl, crunchy: !!k.crush });
        break;
      case 41: case 43: case 45: case 47: case 48: case 50: {
        const f = { 41: 82, 43: 98, 45: 118, 47: 140, 48: 165, 50: 195 }[pitch] * k.tf;
        toneHit({ ...o, type: 'sine', f0: f * 1.5, f1: f, sweep: 0.08, decay: k.td, level: 0.8 * lvl });
        noiseHit({ ...o, bp: f * 6, decay: 0.03, level: 0.15 * lvl });
        break;
      }
      case 49: case 57: // 크래시
        noiseHit({ ...o, hp: 3800, lp: lp ? lp * 1.5 : undefined, decay: k.crd, level: 0.38 * lvl, attack: 0.002, crunchy: !!k.crush });
        break;
      case 51: case 59: case 53: // 라이드
        noiseHit({ ...o, hp: 6500, bp: 9000, bpq: 0.5, decay: pitch === 53 ? 0.5 : 0.7, level: 0.22 * lvl });
        toneHit({ ...o, type: 'triangle', f0: pitch === 53 ? 1200 : 780, f1: pitch === 53 ? 1200 : 780, decay: 0.3, level: 0.06 * lvl });
        break;
      case 56: // 카우벨
        toneHit({ ...o, type: 'square', f0: 560, f1: 560, decay: 0.16, level: 0.22 * lvl });
        toneHit({ ...o, type: 'square', f0: 845, f1: 845, decay: 0.16, level: 0.22 * lvl });
        break;
      case 54: case 70: // 탬버린·셰이커
        noiseHit({ ...o, hp: 7500, bp: 10000, bpq: 0.6, decay: pitch === 54 ? 0.1 : 0.05, level: 0.28 * lvl, attack: pitch === 70 ? 0.012 : 0.001 });
        break;
      default:
        noiseHit({ ...o, hp: 5000, decay: 0.06, level: 0.2 * lvl });
    }
  }

  // 사운드폰트(.sf2)가 켜져 있으면 샘플 음원으로, 없는 프리셋이면 내장 신스로 대체
  let font = null, sfThick = true, sfSynthDrums = true, sfGain = 1;   // sfGain: 사운드폰트 음량 보정(곱셈). 사운드폰트 샘플은 내장 신스보다 작게 녹음돼 있어서 키워 준다.
  const SYNTH_DRUMS = new Set(['kit-808', 'kit-house', 'kit-8bit', 'kit-kpop', 'kit-trap']);
  const chokeMaps = new Map();
  const sfHooks = (track) => {
    if (!chokeMaps.has(track.id)) chokeMaps.set(track.id, new Map());
    return { register, unregister: (e) => live.delete(e), chokes: chokeMaps.get(track.id) };
  };
  function trySoundfont(track, patch, bus, isDrum, pitch, when, dur, vel) {
    if (!font || track.sf === false || (patch.spec && patch.spec.noSf)) return false;
    const hooks = sfHooks(track);
    if (isDrum) {
      if (sfSynthDrums && SYNTH_DRUMS.has(patch.id)) return false;   // 전자 드럼은 샘플보다 합성 쪽이 낫다
      const kp = KIT_PRESET[patch.id] ?? 0;
      const prog = font.hasPreset(128, kp) ? kp : 0;
      return font.hasPreset(128, prog) && playSfNote(ctx, bus.input, font, 128, prog, pitch, when, dur, vel, { drum: true, hooks, level: 0.45 * sfGain });
    }
    const prog = Number.isFinite(track.program) ? track.program : patch.gm;
    return font.hasPreset(0, prog) && playSfNote(ctx, bus.input, font, 0, prog, pitch, when, dur, vel, { hooks, thick: sfThick, level: 0.45 * sfGain });
  }

  function playNote(track, pitch, when, dur, vel) {
    const patch = PATCHES_BY_ID[track.patch] || PATCHES_BY_ID.piano;
    const bus = getBus(track);
    const isDrum = track.role === 'drums' || isKit(patch.id);
    if (isDrum && (pitch === 35 || pitch === 36) && bus.audible) triggerDuck(when, vel, bus);
    if (trySoundfont(track, patch, bus, isDrum, pitch, when, dur, vel)) return;
    if (isDrum) drumHit(isKit(patch.id) ? patch : KITS[0], bus, pitch, when, vel);
    else if (REAL.on && hasModel(patch.id)) bakedVoice(patch, bus, pitch, when, dur, vel);
    else if (REAL.on && SUSTAIN[patch.id]) sustainVoice(patch, SUSTAIN[patch.id], bus, pitch, when, dur, vel);
    else voice(patch, bus, pitch, when, dur, vel);
  }

  return { ctx, sync, playNote, stopAll, prune, master, getBus, setSoundfont: (f, o = {}) => { font = f || null; sfThick = o.thick !== false; sfSynthDrums = o.synthDrums !== false; sfGain = Number.isFinite(o.gain) && o.gain > 0 ? o.gain : 1; } };
}

// ───────── 노트 예약 (실시간·오프라인 공통)
// fromBeat 이상 toBeat 미만에 시작하는 음을 예약. timeOf(beat) → 오디오 시간
export function scheduleRange(engine, song, tm, fromBeat, toBeat, timeOf) {
  for (const tr of song.tracks) {
    const notes = tr.notes;
    let lo = 0, hi = notes.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (notes[mid].t < fromBeat - 1e-9) lo = mid + 1; else hi = mid; }
    for (let i = lo; i < notes.length && notes[i].t < toBeat - 1e-9; i++) {
      const n = notes[i];
      const when = timeOf(n.t);
      const dur = timeOf(n.t + n.d) - when;
      engine.playNote(tr, n.p, when, dur, n.v);
    }
  }
}

// ───────── WAV 내보내기
// 모든 음표를 한꺼번에 예약하면 그래프가 너무 커져 느려지므로, 2초 구간씩 멈췄다가(suspend) 그 구간 음표만 예약한다.
// lead: 곡이 시작하기 전 비워 두는 시간(초). 영상 내보내기는 제목 화면 시간만큼 늘려서 소리와 화면 시각을 맞춘다.
export async function renderWav(song, tm, endBeat, { sampleRate = 44100, tail = 3, lead = 0.05, userFx = {}, onProgress, font = null, sfThick = true, sfSynthDrums = true, sfGain = 1, encode = true } = {}) {
  const OFF = lead;
  if (REAL.on) await prepareSong(song, sampleRate);
  const secs = tm.beatToSec(endBeat) + tail + Math.max(0, OFF - 0.05);
  const ctx = new OfflineAudioContext(2, Math.ceil(secs * sampleRate), sampleRate);
  const engine = createEngine(ctx);
  engine.setSoundfont(font, { thick: sfThick, synthDrums: sfSynthDrums, gain: sfGain });
  engine.sync(song, userFx);
  const timeOf = (b) => tm.beatToSec(b) + OFF;
  const STEP = 2;
  const win = (a, b) => scheduleRange(engine, song, tm, a <= 0 ? 0 : tm.secToBeat(a - OFF), Math.min(endBeat + 1, tm.secToBeat(b - OFF)), timeOf);
  win(0, STEP);
  for (let t = STEP; t < secs; t += STEP) {
    ctx.suspend(t).then(() => { win(t, t + STEP); if (onProgress) onProgress(Math.min(1, t / secs)); ctx.resume(); });
  }
  const buf = await ctx.startRendering();
  return { buffer: buf, wav: encode ? encodeWav(buf) : null };
}

export function encodeWav(buf) {
  const ch = buf.numberOfChannels, len = buf.length, sr = buf.sampleRate;
  const out = new DataView(new ArrayBuffer(44 + len * ch * 2));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); out.setUint32(4, 36 + len * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true); out.setUint32(24, sr, true);
  out.setUint32(28, sr * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); w(36, 'data'); out.setUint32(40, len * ch * 2, true);
  const data = [];
  for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < len; i++) for (let c = 0; c < ch; c++) {
    const s = Math.max(-1, Math.min(1, data[c][i]));
    out.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2;
  }
  return new Blob([out], { type: 'audio/wav' });
}
