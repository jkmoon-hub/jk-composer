#!/usr/bin/env node
// 시험용 아주 작은 SoundFont(.sf2) 생성기 — 사운드폰트 기능이 제대로 도는지 확인할 때만 쓴다.
//   node tools/make-test-sf2.mjs soundfonts/_test-sine.sf2
// 내용: 0번 프리셋(사인파, 루프) / 1번 프리셋(키 범위 둘로 나뉨 + 글로벌 존) / 128뱅크 0번(드럼: 36=노이즈, 38=사인 원샷)
import fs from 'node:fs';
import path from 'node:path';

const out = process.argv[2] || 'soundfonts/_test-sine.sf2';
const RATE = 22050, N = 2000;
// 샘플 0: 441Hz 사인 (한 주기 50샘플), 샘플 1: 짧은 노이즈
const sine = new Int16Array(N); for (let i = 0; i < N; i++) sine[i] = Math.round(Math.sin((2 * Math.PI * i) / 50) * 20000);
let seed = 7; const noise = new Int16Array(1000); for (let i = 0; i < 1000; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; noise[i] = Math.round(((seed / 4294967296) * 2 - 1) * 18000 * Math.pow(1 - i / 1000, 2)); }
const pool = new Int16Array(N + 46 + 1000 + 46); pool.set(sine, 0); pool.set(noise, N + 46);

const bytes = (...parts) => Buffer.concat(parts.map((p) => (Buffer.isBuffer(p) ? p : Buffer.from(p))));
const u16 = (v) => { const b = Buffer.alloc(2); b.writeUInt16LE(v & 0xffff); return b; };
const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0); return b; };
const s16 = (v) => { const b = Buffer.alloc(2); b.writeInt16LE(v); return b; };
const name = (s) => { const b = Buffer.alloc(20); b.write(s, 'latin1'); return b; };
const chunk = (id, data) => bytes(Buffer.from(id, 'latin1'), u32(data.length), data, data.length & 1 ? Buffer.alloc(1) : Buffer.alloc(0));
const list = (type, ...subs) => chunk('LIST', bytes(Buffer.from(type, 'latin1'), ...subs));

// 제너레이터: [연산코드, 값]  (키/벨로시티 범위는 lo | hi<<8)
const G = { keyRange: 43, instrument: 41, sampleId: 53, modes: 54, attack: 34, release: 38, rootKey: 58, fine: 52, coarse: 51, att: 48, excl: 57 };
const gen = (op, v) => bytes(u16(op), op === 43 || op === 44 ? u16(v) : s16(v));
const rng = (lo, hi) => lo | (hi << 8);

// 인스트루먼트 0: 사인(루프)   인스트루먼트 1: 글로벌(fine +0) + 존 둘(0-59, 60-127 → coarse -12)   인스트루먼트 2: 드럼
const igens = [];
const ibag = [];
const addIBag = (gens) => { ibag.push(igens.length); igens.push(...gens); };
addIBag([gen(G.sampleId, 0), gen(G.modes, 1), gen(G.attack, -7200), gen(G.release, -4800)]);               // inst0 zone0
const inst1Start = ibag.length;
addIBag([gen(G.attack, -7200)]);                                                                            // inst1 global
addIBag([gen(G.keyRange, rng(0, 59)), gen(G.sampleId, 0), gen(G.modes, 1)]);
addIBag([gen(G.keyRange, rng(60, 127)), gen(G.coarse, -12), gen(G.sampleId, 0), gen(G.modes, 1)]);
const inst2Start = ibag.length;
addIBag([gen(G.keyRange, rng(36, 36)), gen(G.sampleId, 1), gen(G.rootKey, 36)]);
addIBag([gen(G.keyRange, rng(38, 38)), gen(G.sampleId, 0), gen(G.rootKey, 69)]);
const inst = [[name('SineLoop'), 0], [name('SplitWithGlobal'), inst1Start], [name('Kit'), inst2Start], [name('EOI'), ibag.length]];

const pgens = [], pbag = [];
const addPBag = (gens) => { pbag.push(pgens.length); pgens.push(...gens); };
const p0 = pbag.length; addPBag([gen(G.instrument, 0)]);
const p1 = pbag.length; addPBag([gen(G.fine, 0)]); addPBag([gen(G.instrument, 1)]);                          // 프리셋 글로벌 존 + 존
const p2 = pbag.length; addPBag([gen(G.instrument, 2)]);
const phdr = [[name('TestSine'), 0, 0, p0], [name('TestSplit'), 1, 0, p1], [name('TestKit'), 0, 128, p2], [name('EOP'), 0, 0, pbag.length]];

const shdr = [
  [name("sine441"), 0, N, 500, 1500, RATE, 69, -4, 0, 1],
  [name('noise'), N + 46, N + 46 + 1000, N + 46 + 100, N + 46 + 900, RATE, 60, 0, 0, 1],
  [name('EOS'), 0, 0, 0, 0, 0, 0, 0, 0, 0],
];

const phdrB = Buffer.concat(phdr.map(([n, pr, bk, bg]) => bytes(n, u16(pr), u16(bk), u16(bg), u32(0), u32(0), u32(0))));
const pbagB = Buffer.concat([...pbag, pgens.length].map((g, i) => bytes(u16(i < pbag.length ? g : pgens.length), u16(0))));
const pgenB = bytes(...pgens, u16(0), u16(0));
const instB = Buffer.concat(inst.map(([n, b]) => bytes(n, u16(b))));
const ibagB = Buffer.concat([...ibag, igens.length].map((g, i) => bytes(u16(i < ibag.length ? g : igens.length), u16(0))));
const igenB = bytes(...igens, u16(0), u16(0));
const shdrB = Buffer.concat(shdr.map(([n, st, en, ls, le, r, p, c, l, t]) => bytes(n, u32(st), u32(en), u32(ls), u32(le), u32(r), Buffer.from([p]), Buffer.from([c & 255]), u16(l), u16(t))));
const empty = (sz) => Buffer.alloc(sz);

const info = list('INFO', chunk('ifil', bytes(u16(2), u16(1))), chunk('isng', Buffer.from('EMU8000\0', 'latin1')), chunk('INAM', Buffer.from('JK test sine font\0\0', 'latin1')));
const sdta = list('sdta', chunk('smpl', Buffer.from(pool.buffer)));
const pdta = list('pdta', chunk('phdr', phdrB), chunk('pbag', pbagB), chunk('pmod', empty(10)), chunk('pgen', pgenB), chunk('inst', instB), chunk('ibag', ibagB), chunk('imod', empty(10)), chunk('igen', igenB), chunk('shdr', shdrB));
const body = bytes(Buffer.from('sfbk', 'latin1'), info, sdta, pdta);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, bytes(Buffer.from('RIFF', 'latin1'), u32(body.length), body));
console.log('저장:', out, fs.statSync(out).size, 'bytes');
