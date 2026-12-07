// SoundFont 2 (.sf2) 읽기와 샘플 재생 — 외부 라이브러리 없이 직접 구현
//  지원: 샘플 루프, 키·벨로시티 존, 볼륨 엔벨로프(딜레이/어택/홀드/디케이/서스테인/릴리즈), 로우패스 필터, 팬,
//        튜닝(코스/파인/스케일/루트키), 하이햇 같은 exclusive class, 프리셋+인스트루먼트 제너레이터 합산
//  미지원: 모듈레이터(비브라토 LFO 등), SF3(압축) — 읽을 때 안내 메시지를 띄운다

const GEN = {
  startAddrs: 0, endAddrs: 1, startLoop: 2, endLoop: 3, startCoarse: 4, fc: 8, q: 9, pan: 17, endCoarse: 12,
  delay: 33, attack: 34, hold: 35, decay: 36, sustain: 37, release: 38, instrument: 41, keyRange: 43, velRange: 44,
  startLoopCoarse: 45, att: 48, endLoopCoarse: 50, coarse: 51, fine: 52, sampleId: 53, modes: 54, scale: 56, excl: 57, rootKey: 58,
};
const DEFAULTS = { [GEN.fc]: 13500, [GEN.q]: 0, [GEN.pan]: 0, [GEN.delay]: -12000, [GEN.attack]: -12000, [GEN.hold]: -12000, [GEN.decay]: -12000, [GEN.sustain]: 0, [GEN.release]: -12000, [GEN.att]: 0, [GEN.coarse]: 0, [GEN.fine]: 0, [GEN.scale]: 100 };
const ADDITIVE = [GEN.fc, GEN.q, GEN.pan, GEN.delay, GEN.attack, GEN.hold, GEN.decay, GEN.sustain, GEN.release, GEN.att, GEN.coarse, GEN.fine, GEN.scale];

const tc = (v) => Math.pow(2, v / 1200);               // 타임센트 → 초
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export function parseSf2(buf) {
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  const str = (o, n) => { let s = ''; for (let i = 0; i < n; i++) { const c = u8[o + i]; if (!c) break; s += String.fromCharCode(c); } return s; };
  if (u8.length < 12 || str(0, 4) !== 'RIFF' || str(8, 4) !== 'sfbk') throw new Error('SoundFont(.sf2) 파일이 아니에요.');

  // 청크 순회
  const chunks = {};
  const walk = (start, end, into) => {
    let p = start;
    while (p + 8 <= end) {
      const id = str(p, 4), size = dv.getUint32(p + 4, true), data = p + 8;
      if (id === 'LIST') { const type = str(data, 4); const sub = {}; walk(data + 4, data + size, sub); into[type] = sub; }
      else into[id] = { off: data, size };
      p = data + size + (size & 1);
    }
  };
  walk(12, u8.length, chunks);
  const info = chunks.INFO || {}, sdta = chunks.sdta || {}, pdta = chunks.pdta || {};
  if (!pdta.phdr || !sdta.smpl) {
    if (info.ifil && dv.getUint16(info.ifil.off, true) >= 3) throw new Error('이 파일은 SF3(압축) 형식이에요. 아직 지원하지 않아서 .sf2 버전을 받아 주세요.');
    throw new Error('SoundFont 데이터가 비어 있어요.');
  }
  const ver = info.ifil ? dv.getUint16(info.ifil.off, true) : 2;
  if (ver >= 3) throw new Error('이 파일은 SF3(압축) 형식이에요. 아직 지원하지 않아서 .sf2 버전을 받아 주세요.');

  // 샘플 풀 (16비트). 오프셋이 홀수면 복사
  const smplCount = sdta.smpl.size >> 1;
  const pcm = sdta.smpl.off % 2 === 0 ? new Int16Array(buf, sdta.smpl.off, smplCount) : new Int16Array(buf.slice(sdta.smpl.off, sdta.smpl.off + smplCount * 2));

  const rec = (c, size, fn) => { const out = []; if (!c) return out; for (let i = 0; i + size <= c.size; i += size) out.push(fn(c.off + i)); return out; };
  const phdr = rec(pdta.phdr, 38, (o) => ({ name: str(o, 20), preset: dv.getUint16(o + 20, true), bank: dv.getUint16(o + 22, true), bag: dv.getUint16(o + 24, true) }));
  const pbag = rec(pdta.pbag, 4, (o) => ({ gen: dv.getUint16(o, true) }));
  const pgen = rec(pdta.pgen, 4, (o) => { const raw = dv.getUint16(o + 2, true); return { op: dv.getUint16(o, true), v: raw > 32767 ? raw - 65536 : raw, lo: raw & 255, hi: raw >> 8 }; });
  const inst = rec(pdta.inst, 22, (o) => ({ name: str(o, 20), bag: dv.getUint16(o + 20, true) }));
  const ibag = rec(pdta.ibag, 4, (o) => ({ gen: dv.getUint16(o, true) }));
  const igen = rec(pdta.igen, 4, (o) => { const raw = dv.getUint16(o + 2, true); return { op: dv.getUint16(o, true), v: raw > 32767 ? raw - 65536 : raw, lo: raw & 255, hi: raw >> 8 }; });
  const shdr = rec(pdta.shdr, 46, (o) => ({
    name: str(o, 20), start: dv.getUint32(o + 20, true), end: dv.getUint32(o + 24, true), loopStart: dv.getUint32(o + 28, true), loopEnd: dv.getUint32(o + 32, true),
    rate: dv.getUint32(o + 36, true) || 44100, pitch: u8[o + 40], correction: (u8[o + 41] << 24) >> 24, type: dv.getUint16(o + 44, true),
  }));
  if (!phdr.length || !shdr.length) throw new Error('SoundFont에 프리셋이나 샘플이 없어요.');

  // 존 목록 만들기 (제너레이터 → Map)
  const zonesOf = (bags, gens, from, to) => {
    const out = [];
    for (let i = from; i < to; i++) {
      const g = new Map();
      for (let k = bags[i].gen; k < bags[i + 1].gen; k++) g.set(gens[k].op, gens[k]);
      out.push(g);
    }
    return out;
  };
  const presetList = phdr.slice(0, -1).map((p, i) => ({ name: p.name, bank: p.bank, preset: p.preset, from: p.bag, to: phdr[i + 1].bag }));
  const presetIndex = new Map(presetList.map((p) => [p.bank * 256 + p.preset, p]));

  const flatCache = new Map();
  function flatten(p) {
    const key = p.bank * 256 + p.preset;
    if (flatCache.has(key)) return flatCache.get(key);
    const pz = zonesOf(pbag, pgen, p.from, p.to);
    const pGlobal = pz.length && !pz[0].has(GEN.instrument) ? pz[0] : new Map();
    const out = [];
    for (const z of pz) {
      if (!z.has(GEN.instrument)) continue;
      const insIdx = z.get(GEN.instrument).v;
      const ins = inst[insIdx], nextBag = inst[insIdx + 1];
      if (!ins || !nextBag) continue;
      const iz = zonesOf(ibag, igen, ins.bag, nextBag.bag);
      const iGlobal = iz.length && !iz[0].has(GEN.sampleId) ? iz[0] : new Map();
      for (const s of iz) {
        if (!s.has(GEN.sampleId)) continue;
        const get = (op, m1, m2) => (m1.has(op) ? m1.get(op) : m2.get(op));
        const rng = (op, a, b) => { const x = get(op, a, iGlobal), y = get(op, b, pGlobal); return [Math.max(x ? x.lo : 0, y ? y.lo : 0), Math.min(x ? x.hi : 127, y ? y.hi : 127)]; };
        const [kLo, kHi] = rng(GEN.keyRange, s, z);
        const [vLo, vHi] = rng(GEN.velRange, s, z);
        if (kLo > kHi || vLo > vHi) continue;
        const g = {};
        for (const op of ADDITIVE) {
          const a = get(op, s, iGlobal), b = get(op, z, pGlobal);
          g[op] = (a ? a.v : DEFAULTS[op]) + (b ? b.v : 0);
        }
        const ig = (op) => { const a = get(op, s, iGlobal); return a ? a.v : 0; };
        const sh = shdr[s.get(GEN.sampleId).v];
        if (!sh || sh.type & 0x8000) continue; // ROM 샘플 제외
        const rk = get(GEN.rootKey, s, iGlobal);
        const modes = get(GEN.modes, s, iGlobal), ex = get(GEN.excl, s, iGlobal);
        out.push({
          sampleIdx: s.get(GEN.sampleId).v, sh, kLo, kHi, vLo, vHi, g,
          rootKey: rk && rk.v >= 0 && rk.v <= 127 ? rk.v : sh.pitch === 255 ? 60 : sh.pitch,
          loop: modes ? (modes.v & 3) === 1 || (modes.v & 3) === 3 : false,
          excl: ex ? ex.v : 0,
          startOff: ig(GEN.startAddrs) + 32768 * ig(GEN.startCoarse), endOff: ig(GEN.endAddrs) + 32768 * ig(GEN.endCoarse),
          loopStartOff: ig(GEN.startLoop) + 32768 * ig(GEN.startLoopCoarse), loopEndOff: ig(GEN.endLoop) + 32768 * ig(GEN.endLoopCoarse),
        });
      }
    }
    flatCache.set(key, out);
    return out;
  }

  const bufCache = new Map();
  /** 존의 샘플을 AudioBuffer로 (처음 쓸 때 변환, 이후 캐시). 컨텍스트와 무관하게 재사용 가능 */
  function sampleBuffer(z) {
    const k = `${z.sampleIdx}:${z.startOff}:${z.endOff}`;
    let b = bufCache.get(k);
    if (b) return b;
    const sh = z.sh;
    const start = sh.start + z.startOff, end = Math.min(smplCount, sh.end + z.endOff);
    const len = Math.max(2, end - start);
    const data = new Float32Array(len);
    for (let i = 0; i < len; i++) data[i] = (pcm[start + i] || 0) / 32768;
    const ab = new AudioBuffer({ length: len, sampleRate: clamp(sh.rate, 3000, 384000), numberOfChannels: 1 });
    ab.copyToChannel(data, 0);
    b = { ab, loopStart: clamp((sh.loopStart + z.loopStartOff - start) / sh.rate, 0, len / sh.rate), loopEnd: clamp((sh.loopEnd + z.loopEndOff - start) / sh.rate, 0, len / sh.rate) };
    bufCache.set(k, b);
    return b;
  }

  return {
    name: info.INAM ? str(info.INAM.off, info.INAM.size) : '(이름 없음)',
    presets: presetList.map((p) => ({ name: p.name, bank: p.bank, preset: p.preset })),
    sampleCount: shdr.length - 1,
    hasPreset: (bank, prog) => presetIndex.has(bank * 256 + prog),
    zonesFor(bank, prog, key, vel) {
      const p = presetIndex.get(bank * 256 + prog);
      return p ? flatten(p).filter((z) => key >= z.kLo && key <= z.kHi && vel >= z.vLo && vel <= z.vHi) : [];
    },
    sampleBuffer,
  };
}

// ───────── 한 음 재생
/** hooks: { register(nodes, gainNode, endTime), unregister, chokes: Map }
 *  thick=true(멜로디 악기만): 같은 음을 ±6센트 어긋난 두 겹으로 쌓고 좌우로 살짝 벌려 두껍게 한다.
 *  이미 좌/우로 나뉜 스테레오 샘플(팬 ±250 이상)은 음정만 어긋나게 하고 좌우 위치는 건드리지 않는다.
 *  반환: 소리가 났으면 true */
export function playSfNote(ctx, out, font, bank, prog, pitch, when, dur, vel, { drum = false, hooks, level = 0.45, thick = false, cents = 6, spread = 0.3 } = {}) {
  const zones = font.zonesFor(bank, prog, pitch, Math.max(1, vel));
  if (!zones.length) return false;
  const v = vel / 127;
  const layers = thick && !drum ? [{ det: cents, pan: -spread }, { det: -cents, pan: spread }] : [{ det: 0, pan: 0 }];
  const layerLevel = layers.length > 1 ? 0.72 : 1;      // 두 겹이 합쳐져도 전체 음량이 크게 늘지 않게
  const chokeNew = new Map();                           // 이번 음에서 새로 만든 exclusive class 그룹
  for (const z of zones) {
    const sb = font.sampleBuffer(z);
    const g = z.g;
    const stereoHalf = Math.abs(g[GEN.pan]) >= 250;
    // 하이햇 등 같은 그룹은 새 소리가 나면 앞 소리를 끊는다 (한 음의 좌/우 존끼리는 서로 끊지 않는다)
    if (z.excl && hooks && hooks.chokes && !chokeNew.has(z.excl)) {
      const prev = hooks.chokes.get(z.excl);
      if (prev) for (const a of prev) { try { a.gain.cancelScheduledValues(when); a.gain.setTargetAtTime(0, when, 0.008); } catch { /* ignore */ } }
      const grp = [];
      chokeNew.set(z.excl, grp); hooks.chokes.set(z.excl, grp);
    }
    for (const L of layers) {
      const src = new AudioBufferSourceNode(ctx, { buffer: sb.ab });
      if (z.loop && sb.loopEnd > sb.loopStart + 0.001) { src.loop = true; src.loopStart = sb.loopStart; src.loopEnd = sb.loopEnd; }
      src.detune.value = clamp((pitch - z.rootKey) * g[GEN.scale] + g[GEN.coarse] * 100 + g[GEN.fine] + z.sh.correction + L.det, -12000, 12000);

      // 볼륨 엔벨로프
      const delay = tc(clamp(g[GEN.delay], -12000, 5000)), attack = tc(clamp(g[GEN.attack], -12000, 8000)), hold = tc(clamp(g[GEN.hold], -12000, 5000));
      const decay = tc(clamp(g[GEN.decay], -12000, 8000)), rel = Math.min(8, tc(clamp(g[GEN.release], -12000, 8000)));
      const sus = clamp(g[GEN.sustain], 0, 1440);
      const peak = Math.pow(10, -clamp(g[GEN.att], 0, 1440) / 200) * v * v * level * layerLevel;
      const susGain = Math.pow(10, -sus / 200);
      const decayDur = Math.max(0.001, decay * (sus / 1000));
      const tAtk = when + delay, tHold = tAtk + attack, tDec = tHold + hold;
      let end = when + Math.max(0.02, dur);
      if (drum) end = Math.max(end, when + Math.min(4, sb.ab.duration / Math.pow(2, src.detune.value / 1200)));
      // 노트 끝 시점의 엔벨로프 값
      let at;
      if (end <= tAtk) at = 0;
      else if (end < tHold) at = peak * ((end - tAtk) / attack);
      else if (end < tDec) at = peak;
      else if (sus > 0 && end < tDec + decayDur) at = peak * Math.pow(susGain, (end - tDec) / decayDur);
      else at = peak * susGain;

      const amp = ctx.createGain();
      amp.gain.setValueAtTime(0, when);
      if (attack > 0.002) { amp.gain.setValueAtTime(0, tAtk); amp.gain.linearRampToValueAtTime(peak, tHold); }
      else amp.gain.setValueAtTime(peak, tAtk);
      if (hold > 0.002) amp.gain.setValueAtTime(peak, tDec);
      if (sus > 0) amp.gain.exponentialRampToValueAtTime(Math.max(1e-5, peak * susGain), tDec + decayDur);
      amp.gain.cancelScheduledValues(end);
      amp.gain.setValueAtTime(Math.max(at, 1e-6), end);
      amp.gain.setTargetAtTime(0, end, Math.max(0.003, rel / 11.5));
      const stopAt = end + rel + 0.05;

      let head = src;
      const nodes = [src];
      if (g[GEN.fc] < 13500) {
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = clamp(8.176 * Math.pow(2, g[GEN.fc] / 1200), 20, 20000);
        f.Q.value = clamp(g[GEN.q] / 10, 0, 40);
        head.connect(f); head = f;
      }
      head.connect(amp);
      let tail = amp;
      const pan = clamp(g[GEN.pan] / 500 + (stereoHalf ? 0 : L.pan), -1, 1);
      if (Math.abs(pan) >= 0.02 && ctx.createStereoPanner) {
        const p = ctx.createStereoPanner(); p.pan.value = pan;
        amp.connect(p); tail = p;
      }
      tail.connect(out);
      if (z.excl && chokeNew.has(z.excl)) chokeNew.get(z.excl).push(amp);
      src.start(when);
      src.stop(stopAt);
      const reg = hooks ? hooks.register(nodes, amp, stopAt) : null;
      src.onended = () => { if (reg && hooks.unregister) hooks.unregister(reg); try { tail.disconnect(); amp.disconnect(); } catch { /* ignore */ } };
    }
  }
  return true;
}

// 앱의 드럼 키트 → GM 드럼 프리셋 번호 (없으면 0번으로 대체)
export const KIT_PRESET = { 'kit-acoustic': 0, 'kit-rock': 16, 'kit-jazz': 32, 'kit-lofi': 8, 'kit-808': 25, 'kit-house': 24, 'kit-8bit': 24, 'kit-cinema': 48, 'kit-kpop': 26, 'kit-trap': 25 };
