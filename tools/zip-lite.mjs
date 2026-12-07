// 아주 작은 zip 읽기·쓰기 (Node 내장 zlib만 사용, 외부 프로그램 불필요). zip64(4GB 초과)는 지원하지 않는다.
import zlib from 'node:zlib';

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

function dosDateTime(d) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}

/** entries: [{ name:'폴더/파일.txt', data:Buffer, mode?:0o644, store?:boolean }] → Buffer(zip) */
export function writeZip(entries, now = new Date()) {
  const { time, date } = dosDateTime(now);
  const chunks = [], central = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name.replace(/\\/g, '/'), 'utf8');
    const raw = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data);
    const deflated = e.store || raw.length < 64 ? null : zlib.deflateRawSync(raw, { level: 6 });
    const useDeflate = deflated && deflated.length < raw.length;
    const data = useDeflate ? deflated : raw, method = useDeflate ? 8 : 0, crc = crc32(raw);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(method, 8);
    lh.writeUInt16LE(time, 10); lh.writeUInt16LE(date, 12); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    chunks.push(lh, name, data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE((3 << 8) | 20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(method, 10);
    ch.writeUInt16LE(time, 12); ch.writeUInt16LE(date, 14); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(name.length, 28); ch.writeUInt16LE(0, 30); ch.writeUInt16LE(0, 32); ch.writeUInt16LE(0, 34); ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(((0o100000 | (e.mode ?? 0o644)) << 16) >>> 0, 38); ch.writeUInt32LE(offset, 42);
    central.push(ch, name);
    offset += lh.length + name.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(0, 4); end.writeUInt16LE(0, 6); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16); end.writeUInt16LE(0, 20);
  return Buffer.concat([...chunks, cd, end]);
}

/** zip Buffer → [{ name, data:Buffer, mode, isDir }]. CRC를 검사하고, 잘못됐으면 예외. */
export function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('zip 파일이 아니거나 손상됐어요 (끝 표시를 못 찾음)');
  const n = buf.readUInt16LE(eocd + 10), cdSize = buf.readUInt32LE(eocd + 12), cdOff = buf.readUInt32LE(eocd + 16);
  if (n === 0xffff || cdOff === 0xffffffff || cdSize === 0xffffffff) throw new Error('4GB가 넘는 zip(zip64)은 지원하지 않아요');
  const out = [];
  let p = cdOff;
  for (let i = 0; i < n; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('zip 목록이 손상됐어요');
    const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10), crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24), nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
    const attr = buf.readUInt32LE(p + 38), lho = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nl).toString(flags & 0x0800 ? 'utf8' : 'latin1');
    p += 46 + nl + el + cl;
    const isDir = name.endsWith('/');
    if (isDir) { out.push({ name, data: Buffer.alloc(0), mode: 0o755, isDir: true }); continue; }
    if (buf.readUInt32LE(lho) !== 0x04034b50) throw new Error(`zip 안의 "${name}" 위치가 손상됐어요`);
    const start = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28);
    const comp = buf.subarray(start, start + csize);
    let data;
    if (method === 0) data = comp;
    else if (method === 8) { try { data = zlib.inflateRawSync(comp); } catch { throw new Error(`"${name}" 의 압축 데이터가 손상됐어요 — 다시 받아 보세요`); } }
    else throw new Error(`지원하지 않는 압축 방식(${method}): ${name}`);
    if (data.length !== usize || crc32(data) !== crc) throw new Error(`"${name}" 의 내용이 손상됐어요 (CRC 불일치) — 다시 받아 보세요`);
    out.push({ name, data, mode: (attr >>> 16) & 0o777 || 0o644, isDir: false });
  }
  return out;
}
