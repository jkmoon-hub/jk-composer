// 영상 파일 묶기 — WebCodecs가 만든 압축 조각(영상·소리)을 MP4 또는 WebM 파일로 합친다. 외부 라이브러리 없음.
//
//   video = { width, height, timescale?, description?: Uint8Array(avcC), samples: [{ data: Uint8Array, ts, dur, key }] }
//   audio = { sampleRate, channels, description?: Uint8Array, samples: [{ data, ts, dur }] }       (ts·dur는 마이크로초)
//
// MP4  : H.264(avc) + AAC.   moov를 앞에 두는 "빨리 재생" 구조라 업로드·미리보기에 유리하다.
// WebM : VP8/VP9 + Opus.     MP4용 코덱이 없는 브라우저의 대안.

const te = new TextEncoder();
const u8 = (...a) => Uint8Array.from(a);
const u16 = (n) => u8((n >> 8) & 255, n & 255);
const u24 = (n) => u8((n >> 16) & 255, (n >> 8) & 255, n & 255);
const u32 = (n) => u8((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
const zeros = (n) => new Uint8Array(n);

function cat(parts) {
  const flat = parts.flat(Infinity).filter((p) => p && p.length !== 0);
  const out = new Uint8Array(flat.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of flat) { out.set(p, o); o += p.length; }
  return out;
}

// ───────── MP4
function box(type, ...parts) {
  const body = cat(parts);
  return cat([u32(8 + body.length), te.encode(type), body]);
}
const fullBox = (type, version, flags, ...parts) => box(type, u32(((version << 24) | flags) >>> 0), ...parts);

const MATRIX = cat([u32(0x00010000), u32(0), u32(0), u32(0), u32(0x00010000), u32(0), u32(0), u32(0), u32(0x40000000)]);

function rle(values) {
  const out = [];
  for (const v of values) {
    const last = out[out.length - 1];
    if (last && last[1] === v) last[0]++; else out.push([1, v]);
  }
  return out;
}

function descriptor(tag, ...parts) {
  const body = cat(parts);
  return cat([u8(tag, 0x80, 0x80, 0x80, body.length), body]);
}

/** 트랙 하나의 표본 정보 정리: 시간 눈금으로 바꾸고, 약 1초 단위 묶음(chunk)으로 나눈다 */
function prepTrack(samples, timescale, fixedDelta) {
  if (!samples.length) return null;
  const dts = samples.map((s) => Math.round((s.ts * timescale) / 1e6));
  for (let i = 1; i < dts.length; i++) if (dts[i] < dts[i - 1]) throw new Error('프레임 순서가 뒤바뀌어 MP4로 묶을 수 없어요');
  const deltas = [];
  samples.forEach((s, i) => {
    if (fixedDelta) { deltas.push(fixedDelta); return; }
    if (i + 1 < dts.length) { deltas.push(Math.max(1, dts[i + 1] - dts[i])); return; }
    const d = Math.round(((s.dur || 0) * timescale) / 1e6);
    deltas.push(d > 0 ? d : i ? deltas[i - 1] : 1);
  });
  const duration = deltas.reduce((a, b) => a + b, 0);
  const chunks = [];
  samples.forEach((s, i) => {
    const bucket = Math.floor(dts[i] / timescale);
    const last = chunks[chunks.length - 1];
    if (last && last.bucket === bucket) last.count++; else chunks.push({ bucket, first: i, count: 1 });
  });
  return { samples, deltas, duration, chunks, timescale };
}

export function muxMp4({ video, audio }) {
  const vt = prepTrack(video.samples, 90000);
  const at = audio && audio.samples.length ? prepTrack(audio.samples, audio.sampleRate) : null;
  if (!vt) throw new Error('영상 프레임이 없어요');
  const W = video.width, H = video.height;

  // mdat 안의 배치 순서: 1초 단위로 영상 묶음 → 소리 묶음을 번갈아 둔다
  const order = [];
  const maxBucket = Math.max(vt.chunks.at(-1).bucket, at ? at.chunks.at(-1).bucket : 0);
  let vi = 0, ai = 0, off = 0;
  const parts = [];
  for (let k = 0; k <= maxBucket; k++) {
    for (const [t, kind] of [[vt, 'v'], [at, 'a']]) {
      if (!t) continue;
      const idx = kind === 'v' ? vi : ai;
      const c = t.chunks[idx];
      if (!c || c.bucket !== k) continue;
      c.offset = off;
      for (let i = c.first; i < c.first + c.count; i++) { parts.push(t.samples[i].data); off += t.samples[i].data.length; }
      if (kind === 'v') vi++; else ai++;
      order.push(kind);
    }
  }
  const mdatSize = off;

  const stbl = (t, entry, withKeys, base) => box('stbl',
    fullBox('stsd', 0, 0, u32(1), entry),
    fullBox('stts', 0, 0, u32(rle(t.deltas).length), rle(t.deltas).map(([n, d]) => cat([u32(n), u32(d)]))),
    withKeys ? (() => { const ks = []; t.samples.forEach((s, i) => { if (s.key) ks.push(i + 1); }); return fullBox('stss', 0, 0, u32(ks.length), ks.map(u32)); })() : null,
    (() => {
      const ent = []; let prev = -1;
      t.chunks.forEach((c, i) => { if (c.count !== prev) { ent.push(cat([u32(i + 1), u32(c.count), u32(1)])); prev = c.count; } });
      return fullBox('stsc', 0, 0, u32(ent.length), ent);
    })(),
    fullBox('stsz', 0, 0, u32(0), u32(t.samples.length), t.samples.map((s) => u32(s.data.length))),
    fullBox('stco', 0, 0, u32(t.chunks.length), t.chunks.map((c) => u32(base + c.offset))));

  const movieMs = (t) => Math.round((t.duration * 1000) / t.timescale);
  const durMs = Math.max(movieMs(vt), at ? movieMs(at) : 0);

  const avc1 = box('avc1', zeros(6), u16(1), zeros(16), u16(W), u16(H), u32(0x00480000), u32(0x00480000), zeros(4), u16(1), zeros(32), u16(0x18), u16(0xffff),
    box('avcC', video.description || zeros(0)));
  const mp4a = at ? box('mp4a', zeros(6), u16(1), zeros(8), u16(audio.channels), u16(16), u16(0), u16(0), u32(audio.sampleRate * 65536),
    fullBox('esds', 0, 0, descriptor(3, u16(1), u8(0),
      descriptor(4, u8(0x40, 0x15), u24(0), u32(256000), u32(192000), descriptor(5, audio.description || zeros(0))),
      descriptor(6, u8(2))))) : null;

  const trak = (id, t, kind, entry, base) => box('trak',
    fullBox('tkhd', 0, 3, u32(0), u32(0), u32(id), u32(0), u32(movieMs(t)), zeros(8), u16(0), u16(0), u16(kind === 'v' ? 0 : 0x0100), u16(0), MATRIX,
      u32(kind === 'v' ? W * 65536 : 0), u32(kind === 'v' ? H * 65536 : 0)),
    box('mdia',
      fullBox('mdhd', 0, 0, u32(0), u32(0), u32(t.timescale), u32(t.duration), u16(0x55c4), u16(0)),
      fullBox('hdlr', 0, 0, u32(0), te.encode(kind === 'v' ? 'vide' : 'soun'), zeros(12), te.encode(kind === 'v' ? 'VideoHandler' : 'SoundHandler'), u8(0)),
      box('minf',
        kind === 'v' ? fullBox('vmhd', 0, 1, u16(0), zeros(6)) : fullBox('smhd', 0, 0, u16(0), u16(0)),
        box('dinf', fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, 1))),
        stbl(t, entry, kind === 'v', base))));

  const moov = (base) => box('moov',
    fullBox('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(durMs), u32(0x00010000), u16(0x0100), zeros(10), MATRIX, zeros(24), u32(at ? 3 : 2)),
    trak(1, vt, 'v', avc1, base),
    at ? trak(2, at, 'a', mp4a, base) : null);

  const ftyp = box('ftyp', te.encode('isom'), u32(0x200), te.encode('isom'), te.encode('iso2'), te.encode('avc1'), te.encode('mp41'));
  const moovLen = moov(0).length;                   // 크기는 오프셋 값과 상관없으니 한 번 만들어 길이만 잰다
  const base = ftyp.length + moovLen + 8;           // mdat 헤더(8바이트) 다음이 첫 표본
  const head = moov(base);
  return new Blob([ftyp, head, u32(8 + mdatSize), te.encode('mdat'), ...parts], { type: 'video/mp4' });
}

// ───────── WebM (Matroska)
function vsize(n) {
  let len = 1;
  while (n >= 2 ** (7 * len) - 1) len++;
  const out = new Uint8Array(len);
  let v = n;
  for (let i = len - 1; i >= 0; i--) { out[i] = v % 256; v = Math.floor(v / 256); }
  out[0] |= 1 << (8 - len);
  return out;
}
const el = (id, ...parts) => { const body = cat(parts); return cat([id, vsize(body.length), body]); };
const uint = (id, n) => { const b = []; let v = n; do { b.unshift(v % 256); v = Math.floor(v / 256); } while (v > 0); return el(id, Uint8Array.from(b)); };
const f64 = (id, x) => { const d = new DataView(new ArrayBuffer(8)); d.setFloat64(0, x); return el(id, new Uint8Array(d.buffer)); };
const str = (id, s) => el(id, te.encode(s));
const ID = (...a) => Uint8Array.from(a);

function opusHead(channels, rate, preskip = 312) {
  const d = new DataView(new ArrayBuffer(19));
  te.encode('OpusHead').forEach((c, i) => d.setUint8(i, c));
  d.setUint8(8, 1); d.setUint8(9, channels); d.setUint16(10, preskip, true); d.setUint32(12, rate, true); d.setUint16(16, 0, true); d.setUint8(18, 0);
  return new Uint8Array(d.buffer);
}

export function muxWebm({ video, audio, videoCodec = 'V_VP9' }) {
  const ms = (us) => Math.round(us / 1000);
  const hasAudio = audio && audio.samples.length;
  const lastV = video.samples.at(-1);
  const durMs = Math.max(ms(lastV.ts + (lastV.dur || 0)), hasAudio ? ms(audio.samples.at(-1).ts + (audio.samples.at(-1).dur || 0)) : 0);

  const preskip = 312;
  const tracks = el(ID(0x16, 0x54, 0xae, 0x6b),
    el(ID(0xae), uint(ID(0xd7), 1), uint(ID(0x73, 0xc5), 1), uint(ID(0x83), 1), uint(ID(0x9c), 0), str(ID(0x86), videoCodec),
      el(ID(0xe0), uint(ID(0xb0), video.width), uint(ID(0xba), video.height))),
    hasAudio ? el(ID(0xae), uint(ID(0xd7), 2), uint(ID(0x73, 0xc5), 2), uint(ID(0x83), 2), uint(ID(0x9c), 0), str(ID(0x86), 'A_OPUS'),
      el(ID(0x63, 0xa2), audio.description && audio.description.length ? new Uint8Array(audio.description) : opusHead(audio.channels, audio.sampleRate, preskip)),
      uint(ID(0x56, 0xaa), Math.round((preskip * 1e9) / 48000)), uint(ID(0x56, 0xbb), 80000000),
      el(ID(0xe1), f64(ID(0xb5), audio.sampleRate), uint(ID(0x9f), audio.channels))) : null);

  const blocks = [
    ...video.samples.map((s) => ({ tr: 1, ts: ms(s.ts), key: !!s.key, data: s.data })),
    ...(hasAudio ? audio.samples.map((s) => ({ tr: 2, ts: ms(s.ts), key: true, data: s.data })) : []),
  ].sort((a, b) => a.ts - b.ts || a.tr - b.tr);

  const clusters = [];
  let cur = null;
  for (const b of blocks) {
    if (!cur || b.ts - cur.start >= 5000 || (b.tr === 1 && b.key && b.ts - cur.start >= 1000)) { cur = { start: b.ts, items: [] }; clusters.push(cur); }
    const head = cat([u8(0x80 | b.tr), u16(Math.max(-32768, Math.min(32767, b.ts - cur.start)) & 0xffff), u8(b.key ? 0x80 : 0)]);
    cur.items.push(el(ID(0xa3), head, b.data));
  }
  const clusterEls = clusters.map((c) => el(ID(0x1f, 0x43, 0xb6, 0x75), uint(ID(0xe7), c.start), c.items));

  const info = el(ID(0x15, 0x49, 0xa9, 0x66), uint(ID(0x2a, 0xd7, 0xb1), 1000000), f64(ID(0x44, 0x89), durMs), str(ID(0x4d, 0x80), 'JK-COMPOSER'), str(ID(0x57, 0x41), 'JK-COMPOSER'));
  const ebml = el(ID(0x1a, 0x45, 0xdf, 0xa3), uint(ID(0x42, 0x86), 1), uint(ID(0x42, 0xf7), 1), uint(ID(0x42, 0xf2), 4), uint(ID(0x42, 0xf3), 8), str(ID(0x42, 0x82), 'webm'), uint(ID(0x42, 0x87), 4), uint(ID(0x42, 0x85), 2));
  const segBody = cat([info, tracks, clusterEls]);
  return new Blob([ebml, cat([ID(0x18, 0x53, 0x80, 0x67), vsize(segBody.length)]), segBody], { type: 'video/webm' });
}
