// 스토리(애니메이션) 영상 — 가사 줄마다 "그 줄 내용에 맞는 그림"이 움직인다. 줄이 바뀌는 시각에 장면이 바뀌고, 킥·스네어에 맞춰 살짝 튄다.
// storyboard(story.json): { badge?, lines:[{ scene:'oldLaptop', v?:0 }, …] } — 줄 순서는 가사 줄 순서와 같다. 장면 이름은 아래 SCENES.
// 그림은 전부 캔버스 도형으로 그린다(이미지 파일 없음). 장면 좌표는 가운데가 (0,0)이고 높이 1080 기준 단위(u 배).
const TAU = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const easeOut = (x) => 1 - Math.pow(1 - clamp(x), 3);
const easeInOut = (x) => { x = clamp(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const pop = (lt, delay, dur = 0.45) => { const x = clamp((lt - delay) / dur); return x <= 0 ? 0 : 1 + 0.25 * Math.sin(x * Math.PI) * (1 - x) * 2 - (1 - easeOut(x)) * 1; };   // 0 → 1 로 통통 튀며 나타남
const C = { cyan: '#59d4ff', pink: '#ff5fa2', yellow: '#ffd86b', green: '#4cd6a1', red: '#ff6b6b', white: '#eef1ff', slate: '#2a3358', ink: '#10142a', purple: '#8e7bff', gray: '#7f88aa' };

function rr(g, x, y, w, h, r) {
  g.beginPath();
  const rad = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  if (g.roundRect) g.roundRect(x, y, w, h, rad);
  else { g.moveTo(x + rad, y); g.arcTo(x + w, y, x + w, y + h, rad); g.arcTo(x + w, y + h, x, y + h, rad); g.arcTo(x, y + h, x, y, rad); g.arcTo(x, y, x + w, y, rad); g.closePath(); }
}
function label(g, o, text, x, y, size, color = C.white, align = 'center', weight = 800) { g.save(); g.font = `${weight} ${size}px ${o.FONT}`; g.textAlign = align; g.textBaseline = 'middle'; g.fillStyle = color; g.fillText(text, x, y); g.restore(); }
function chip(g, o, text, x, y, color, size = 40, scale = 1, textColor = '#0b0e1c') {
  g.save(); g.translate(x, y); g.scale(scale, scale);
  g.font = `800 ${size}px ${o.FONT}`; const w = g.measureText(text).width + size * 1.1;
  rr(g, -w / 2, -size * 0.85, w, size * 1.7, size * 0.85); g.fillStyle = color; g.fill();
  g.fillStyle = textColor; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 0, 2); g.restore();
}
function glow(g, color, blur = 24) { g.shadowColor = color; g.shadowBlur = blur; }

// ───────── 도형 도우미
function laptop(g, o, x, y, s, { mood = 'sad', shake = 0, text = '' } = {}) {
  g.save(); g.translate(x + Math.sin(o.lt * 40) * shake, y); g.scale(s, s);
  rr(g, -170, 70, 340, 26, 12); g.fillStyle = '#3a4272'; g.fill();
  rr(g, -140, -120, 280, 190, 16); g.fillStyle = C.ink; g.fill(); g.lineWidth = 6; g.strokeStyle = mood === 'ok' ? C.green : C.cyan; g.stroke();
  g.fillStyle = mood === 'ok' ? C.green : C.cyan;
  if (text) label(g, o, text, 0, -25, 34, C.white);
  else { // 얼굴
    g.beginPath(); g.arc(-40, -45, 11, 0, TAU); g.arc(40, -45, 11, 0, TAU); g.fill();
    g.beginPath(); g.lineWidth = 8; g.lineCap = 'round'; g.strokeStyle = g.fillStyle;
    if (mood === 'sad') g.arc(0, 30, 34, Math.PI * 1.15, Math.PI * 1.85); else g.arc(0, -5, 34, Math.PI * 0.15, Math.PI * 0.85);
    g.stroke();
  }
  g.restore();
}
function cloud(g, x, y, s, color = C.white, alpha = 1) {
  g.save(); g.translate(x, y); g.scale(s, s); g.globalAlpha *= alpha; g.fillStyle = color;
  g.beginPath(); g.arc(-70, 12, 44, 0, TAU); g.arc(-18, -22, 62, 0, TAU); g.arc(50, -2, 50, 0, TAU); g.arc(95, 22, 34, 0, TAU); g.fill();
  rr(g, -114, 10, 244, 46, 23); g.fill(); g.restore();
}
function rack(g, o, x, y, s, { power = 1, dead = false } = {}) {
  g.save(); g.translate(x, y); g.scale(s, s);
  for (let i = 0; i < 3; i++) {
    const yy = -110 + i * 78;
    rr(g, -110, yy, 220, 64, 12); g.fillStyle = dead ? '#3a3040' : '#262d52'; g.fill(); g.lineWidth = 4; g.strokeStyle = dead ? C.red : C.purple; g.stroke();
    for (let k = 0; k < 4; k++) { const on = power && !dead && Math.sin(o.t * 6 + i * 2 + k * 1.3) > -0.2; g.beginPath(); g.arc(-80 + k * 24, yy + 32, 7, 0, TAU); g.fillStyle = dead ? C.red : (on ? C.green : '#394066'); g.fill(); }
    g.fillStyle = '#394066'; for (let k = 0; k < 5; k++) g.fillRect(10 + k * 18, yy + 18, 9, 28);
  }
  g.restore();
}
function note(g, x, y, s, color, rot = 0) {
  g.save(); g.translate(x, y); g.rotate(rot); g.scale(s, s); g.fillStyle = color; g.strokeStyle = color; g.lineWidth = 7; g.lineCap = 'round';
  g.beginPath(); g.ellipse(-8, 24, 17, 12, -0.4, 0, TAU); g.fill(); g.beginPath(); g.moveTo(7, 20); g.lineTo(7, -40); g.quadraticCurveTo(30, -30, 30, -8); g.stroke(); g.restore();
}
function doc(g, x, y, s, color = C.white, alpha = 1) {
  g.save(); g.translate(x, y); g.scale(s, s); g.globalAlpha *= alpha;
  g.beginPath(); g.moveTo(-34, -46); g.lineTo(14, -46); g.lineTo(34, -26); g.lineTo(34, 46); g.lineTo(-34, 46); g.closePath(); g.fillStyle = color; g.fill();
  g.fillStyle = 'rgba(16,20,42,0.45)'; for (let i = 0; i < 3; i++) g.fillRect(-20, -8 + i * 17, 40, 6); g.restore();
}
function arrow(g, x1, y1, x2, y2, color = C.yellow, w = 10) {
  const a = Math.atan2(y2 - y1, x2 - x1); g.save(); g.strokeStyle = color; g.fillStyle = color; g.lineWidth = w; g.lineCap = 'round';
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2 - Math.cos(a) * 22, y2 - Math.sin(a) * 22); g.stroke();
  g.beginPath(); g.moveTo(x2, y2); g.lineTo(x2 - Math.cos(a - 0.5) * 34, y2 - Math.sin(a - 0.5) * 34); g.lineTo(x2 - Math.cos(a + 0.5) * 34, y2 - Math.sin(a + 0.5) * 34); g.closePath(); g.fill(); g.restore();
}
function powerBtn(g, x, y, r, on, press = 0) {
  g.save(); g.translate(x, y); g.scale(1 - 0.08 * press, 1 - 0.08 * press);
  g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fillStyle = on ? C.green : '#3a4272'; if (on) glow(g, C.green, 30); g.fill(); g.shadowBlur = 0;
  g.strokeStyle = on ? '#06241a' : C.gray; g.lineWidth = r * 0.14; g.lineCap = 'round';
  g.beginPath(); g.arc(0, 4, r * 0.48, -Math.PI * 0.32, Math.PI * 1.32 - Math.PI); g.arc(0, 4, r * 0.48, Math.PI * -0.32 - Math.PI * 0.0, Math.PI * 1.32, false); g.stroke();
  g.beginPath(); g.moveTo(0, -r * 0.55); g.lineTo(0, r * 0.05); g.stroke(); g.restore();
}
function terminal(g, o, x, y, w, h, text, typed) {
  g.save(); g.translate(x, y); rr(g, -w / 2, -h / 2, w, h, 16); g.fillStyle = '#080b18'; g.fill(); g.lineWidth = 4; g.strokeStyle = C.slate; g.stroke();
  for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(-w / 2 + 28 + i * 26, -h / 2 + 24, 8, 0, TAU); g.fillStyle = [C.red, C.yellow, C.green][i]; g.fill(); }
  const n = Math.floor(text.length * clamp(typed)); g.font = `700 34px ${o.MONO}`; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = C.green;
  g.fillText('$ ' + text.slice(0, n) + (Math.floor(o.t * 2.5) % 2 ? '▌' : ''), -w / 2 + 30, 14); g.restore();
}
function coin(g, o, x, y, r, txt = '$', spin = 0) { g.save(); g.translate(x, y); g.scale(Math.abs(Math.cos(spin)) * 0.9 + 0.1, 1); g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fillStyle = C.yellow; g.fill(); g.lineWidth = r * 0.12; g.strokeStyle = '#b8902a'; g.stroke(); label(g, o, txt, 0, 2, r * 1.1, '#6a4d00'); g.restore(); }
function coffee(g, o, x, y, s) {
  g.save(); g.translate(x, y); g.scale(s, s);
  rr(g, -70, -30, 140, 110, 22); g.fillStyle = C.white; g.fill();
  g.lineWidth = 16; g.strokeStyle = C.white; g.beginPath(); g.arc(78, 20, 32, -Math.PI / 2, Math.PI / 2); g.stroke();
  g.fillStyle = '#6b4a35'; rr(g, -56, -18, 112, 26, 10); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.65)'; g.lineWidth = 9; g.lineCap = 'round';
  for (let i = -1; i <= 1; i++) { g.beginPath(); const ph = o.t * 3 + i; g.moveTo(i * 36, -46); g.bezierCurveTo(i * 36 + 14 * Math.sin(ph), -78, i * 36 - 14 * Math.sin(ph), -100, i * 36 + 6 * Math.sin(ph), -130); g.stroke(); }
  g.restore();
}
function lockIcon(g, x, y, s, open = 0) { g.save(); g.translate(x, y); g.scale(s, s); g.lineWidth = 16; g.strokeStyle = C.yellow; g.beginPath(); g.arc(0, -34 - open * 16, 38, Math.PI, 0); g.lineTo(38, -14 - open * 16); g.stroke(); rr(g, -56, -18, 112, 92, 16); g.fillStyle = C.yellow; g.fill(); g.beginPath(); g.arc(0, 22, 11, 0, TAU); g.fillStyle = '#6a4d00'; g.fill(); g.fillRect(-4, 24, 8, 24); g.restore(); }
function gear(g, x, y, r, rot, color = C.purple) { g.save(); g.translate(x, y); g.rotate(rot); g.fillStyle = color; g.beginPath(); for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU, rad = i % 2 ? r * 0.82 : r; g.lineTo(Math.cos(a) * rad, Math.sin(a) * rad); } g.closePath(); g.fill(); g.beginPath(); g.arc(0, 0, r * 0.38, 0, TAU); g.fillStyle = C.ink; g.fill(); g.restore(); }
function warn(g, o, x, y, s) { g.save(); g.translate(x, y); g.scale(s, s); g.beginPath(); g.moveTo(0, -60); g.lineTo(58, 44); g.lineTo(-58, 44); g.closePath(); g.fillStyle = C.yellow; g.lineJoin = 'round'; g.fill(); label(g, o, '!', 0, 8, 62, '#4a3400'); g.restore(); }
function wave(g, x, y, w, amp, phase, color, garble = 0) { g.save(); g.fillStyle = color; const n = 34; for (let i = 0; i < n; i++) { const k = i / n, a = Math.abs(Math.sin(k * 9 + phase) * Math.cos(k * 3.3 + phase * 0.7)) * amp * (1 + garble * (Math.sin(i * 7.3 + phase * 5) * 0.6)); g.fillRect(x + i * (w / n), y - Math.max(4, a) / 2, w / n * 0.6, Math.max(8, a)); } g.restore(); }
function stopwatch(g, o, x, y, r, p, color = C.cyan) { g.save(); g.translate(x, y); g.lineWidth = r * 0.14; g.strokeStyle = C.slate; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke(); g.strokeStyle = color; g.beginPath(); g.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(p)); g.stroke(); g.fillStyle = color; g.fillRect(-r * 0.18, -r * 1.35, r * 0.36, r * 0.2); g.lineWidth = r * 0.1; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(-Math.PI / 2 + TAU * clamp(p)) * r * 0.7, Math.sin(-Math.PI / 2 + TAU * clamp(p)) * r * 0.7); g.stroke(); g.restore(); }
function meterBar(g, x, y, w, h, p, color) { rr(g, x, y, w, h, h / 2); g.fillStyle = '#1b2142'; g.fill(); if (p > 0.01) { rr(g, x, y, Math.max(h, w * clamp(p)), h, h / 2); g.fillStyle = color; g.fill(); } }
function figure(g, x, y, s, color = C.cyan) { g.save(); g.translate(x, y); g.scale(s, s); g.fillStyle = color; g.beginPath(); g.arc(0, -42, 26, 0, TAU); g.fill(); g.beginPath(); g.moveTo(-44, 60); g.quadraticCurveTo(-44, -6, 0, -6); g.quadraticCurveTo(44, -6, 44, 60); g.closePath(); g.fill(); g.restore(); }
function card(g, o, x, y, s, name, p = 1) { g.save(); g.translate(x, y); g.scale(s * Math.max(0.01, p), s * Math.max(0.01, p)); g.globalAlpha *= clamp(p * 1.6); rr(g, -86, -110, 172, 220, 18); g.fillStyle = '#1b2142'; g.fill(); g.lineWidth = 4; g.strokeStyle = C.purple; g.stroke(); note(g, 0, -52, 0.9, C.pink); wave(g, -62, 24, 124, 56, o.t * 3 + x * 0.01, C.cyan); label(g, o, name, 0, 82, 30, C.white); g.restore(); }

// ───────── 장면들 (g 는 이미 가운데가 (0,0)·단위 좌표로 맞춰져 있음). o: { lt: 줄 시작 후 초, t: 영상 시간, kick, snare, FONT, MONO, sc }
const SCENES = {
  title(g, o) {
    const n = 26;
    for (let i = 0; i < n; i++) { const h = 40 + Math.abs(Math.sin(o.t * 3 + i * 0.7)) * 130 + o.kick * 70; g.fillStyle = i % 2 ? C.pink : C.cyan; g.globalAlpha = 0.65; rr(g, -650 + i * 50, 150 - h / 2, 30, h, 14); g.fill(); }
    g.globalAlpha = 1; g.save(); glow(g, C.pink, 40); label(g, o, o.sc.song.title, 0, -70, 150 + o.kick * 10, C.white); g.restore();
    label(g, o, o.sc.song.subtitle || 'AI가 만든 랩', 0, 30, 48, C.gray, 'center', 600);
  },
  oldLaptop(g, o) {
    laptop(g, o, 0, 30, 1.7, { mood: 'sad', shake: 1.4 * Math.max(0, 1 - o.lt * 2) });
    const a = pop(o.lt, 0.15); if (a > 0) chip(g, o, 'RAM 8GB', -430, -150, C.yellow, 46, a);
    const b = pop(o.lt, 0.9); if (b > 0) { chip(g, o, '그래픽카드 없음', 440, -120, C.red, 46, b, '#fff'); }
    const c = pop(o.lt, 1.6); if (c > 0) chip(g, o, '사양 바닥', -380, 200, C.gray, 42, c, '#fff');
  },
  aiSong(g, o) {
    laptop(g, o, -380, 60, 1.25, { mood: 'ok' });
    for (let i = 0; i < 9; i++) { const k = (o.lt * 0.55 + i / 9) % 1, x = -240 + k * 700, y = 10 - Math.sin(k * Math.PI) * 190 + Math.sin(i * 3) * 30; g.globalAlpha = Math.sin(k * Math.PI); note(g, x, y, 0.9 + (i % 3) * 0.2, i % 2 ? C.pink : C.cyan, Math.sin(o.t * 2 + i) * 0.3); }
    g.globalAlpha = 1;
    const a = pop(o.lt, 0.5); if (a > 0) { chip(g, o, '3분짜리 곡', 380, -140, C.white, 46, a); }
    const b = pop(o.lt, 1.8); if (b > 0) { chip(g, o, '단 몇 분 만에!', 400, 70, C.green, 52, b); }
    stopwatch(g, o, 560, 230, 52, easeInOut(o.lt / 3), C.green);
  },
  cloudBorrow(g, o) {
    const drop = easeOut(o.lt / 0.9);
    laptop(g, o, -450, 110, 0.95, { mood: 'sad' });
    cloud(g, 80, -170 + (1 - drop) * -260 + Math.sin(o.t * 2) * 8, 1.5, C.white);
    const r = pop(o.lt, 0.9); if (r > 0) rack(g, o, 90, 110, 0.75 * r);
    g.setLineDash([16, 14]); g.lineDashOffset = -o.t * 60; arrow(g, -330, 70, -140, 90, C.yellow, 8); g.setLineDash([]);
    const c = pop(o.lt, 1.6); if (c > 0) chip(g, o, '빌려 쓰기', -300, -120, C.yellow, 46, c);
    const h = pop(o.lt, 2.4); if (h > 0) { stopwatch(g, o, 430, 170, 56, (o.lt * 0.5) % 1, C.yellow); chip(g, o, '시간제', 430, 270, C.cyan, 40, h); }
  },
  runpod(g, o) {
    rack(g, o, -330, 30, 1.45);
    const a = pop(o.lt, 0.2); if (a > 0) { g.save(); g.translate(300, -90); g.scale(a, a); rr(g, -230, -110, 460, 230, 26); g.fillStyle = '#1b2142'; g.fill(); g.lineWidth = 5; g.strokeStyle = C.pink; g.stroke(); label(g, o, 'RunPod · RTX 4090', 0, -62, 42, C.white); label(g, o, '24GB VRAM', 0, -12, 34, C.gray, 'center', 600); label(g, o, `$${(0.9 * easeInOut(o.lt / 2.2)).toFixed(2)} / 시간`, 0, 56, 62, C.yellow); g.restore(); }
    const b = pop(o.lt, 1.4); if (b > 0) chip(g, o, '쓴 만큼만', 300, 190, C.green, 46, b);
    coin(g, o, 540, -230, 40, '$', o.t * 4);
  },
  startRun(g, o) {
    const on = o.lt > 0.6;
    powerBtn(g, -520, -40, 90, on, clamp(1 - Math.abs(o.lt - 0.6) * 4));
    label(g, o, on ? '켜기' : '', -520, 100, 40, C.green);
    const k = clamp((o.lt - 1.3) / 1.4); if (k > 0 && k < 1) { doc(g, -300 + k * 360, 20 - Math.sin(k * Math.PI) * 140, 1.2, C.yellow); }
    cloud(g, 120, -80, 1.0, C.white, 0.9);
    terminal(g, o, 330, 120, 560, 150, 'bash run_all.sh', (o.lt - 2.4) / 1.2);
    if (o.lt > 3.4) for (let i = 0; i < 8; i++) { const q = clamp((o.lt - 3.4 - i * 0.12) / 1.4); g.globalAlpha = Math.sin(q * Math.PI); note(g, 330 + (i - 3.5) * 60, -10 - q * 220, 0.9, i % 2 ? C.pink : C.cyan, i * 0.3); } g.globalAlpha = 1;
  },
  fiveSongs(g, o) {
    for (let i = 0; i < 5; i++) card(g, o, -480 + i * 240, 60, 1.05, `목소리 ${i + 1}`, easeOut((o.lt - 0.2 - i * 0.35) / 0.5));
    stopwatch(g, o, 0, -215, 56, (o.lt * 0.5) % 1, C.cyan); label(g, o, '곡당 약 1분', 190, -215, 48, C.white, 'left');
    const c = pop(o.lt, 2.4); if (c > 0) chip(g, o, '비교해서 골라요', 0, 250, C.pink, 46, c, '#fff');
  },
  stopWarn(g, o) {
    const rise = easeInOut(o.lt / 2.2), hit = o.lt > 2.2;
    label(g, o, '요금 미터', -380, -200, 40, C.gray, 'center', 600);
    meterBar(g, -560, -150, 360, 56, hit ? 0.72 : 0.12 + 0.6 * rise, hit ? C.yellow : C.red);
    const press = hit ? clamp(1 - (o.lt - 2.2) * 5) : 0;
    g.save(); g.translate(300, 20); g.scale(1 - 0.08 * press, 1 - 0.08 * press); g.beginPath(); g.arc(0, 0, 150, 0, TAU); g.fillStyle = hit ? '#7a1f2b' : C.red; glow(g, C.red, hit ? 10 : 40 + o.kick * 30); g.fill(); g.shadowBlur = 0; g.lineWidth = 12; g.strokeStyle = '#fff'; g.stroke(); label(g, o, 'STOP', 0, 4, 78, '#fff'); g.restore();
    if (hit) chip(g, o, '요금 멈춤!', -380, 60, C.green, 52, pop(o.lt, 2.4));
    else warn(g, o, -380, 60, 1.2 + Math.sin(o.t * 8) * 0.06);
  },
  filesVanish(g, o) {
    rack(g, o, -330, 40, 1.2);
    laptop(g, o, 380, 90, 1.0, { mood: 'ok' });
    const k = clamp((o.lt - 0.3) / 1.6); if (k > 0) { doc(g, -140 + k * 400, -90 - Math.sin(k * Math.PI) * 60, 1.2, C.green, 1 - clamp((k - 0.85) * 6)); arrow(g, -150, -150, 150, -150, C.green, 8); label(g, o, '받기 먼저', 0, -205, 46, C.green); }
    const v = clamp((o.lt - 2.2) / 1.6);
    for (let i = 0; i < 5; i++) { g.globalAlpha = 1 - v; doc(g, -430 + i * 70, -190 - v * (80 + i * 14), 0.8, C.white); } g.globalAlpha = 1;
    if (v > 0) chip(g, o, 'Stop 하면 파일 삭제', -330, 230, C.red, 42, pop(o.lt, 2.3), '#fff');
  },
  hook(g, o) {
    const v = o.v || 0, a = 1 + 0.03 * o.kick;
    cloud(g, 220, -130 + Math.sin(o.t * 2) * 10, 1.6 * a, C.white);
    laptop(g, o, -330, 90, 1.15, { mood: v === 3 ? 'sad' : 'ok' });
    g.setLineDash([18, 14]); g.lineDashOffset = -o.t * 80; arrow(g, -150, 10, 90, -30, C.yellow, 8); g.setLineDash([]);
    if (v === 0) { const q = pop(o.lt, 0.3); if (q > 0) chip(g, o, '약해도 괜찮아', 0, 230, C.pink, 56, q, '#fff'); }
    if (v === 1 || v === 0) for (let i = 0; i < 6; i++) { const k = (o.lt * 0.5 + i / 6) % 1; g.globalAlpha = Math.sin(k * Math.PI); note(g, 230 - k * 480, -80 + k * 190, 0.95, i % 2 ? C.pink : C.cyan, i); } g.globalAlpha = 1;
    if (v === 2) { coin(g, o, 440, 160, 52, '$', o.t * 5); const q = pop(o.lt, 0.3); if (q > 0) chip(g, o, '쓴 만큼만 내고 끄기', 100, 235, C.green, 50, q); }
    if (v === 3) { gear(g, 300, 130, 56, o.t * 1.6); gear(g, 390, 80, 38, -o.t * 2.4, C.cyan); label(g, o, 'z z z', -330, -110, 44, C.gray); const q = pop(o.lt, 0.3); if (q > 0) chip(g, o, '클라우드가 대신 일해요', 80, 240, C.cyan, 48, q); }
  },
  honest(g, o) {
    label(g, o, '한국어 랩', -330, -170, 54, C.white); label(g, o, 'English', 330, -170, 54, C.white);
    wave(g, -560, 20, 460, 150, o.t * 2, C.red, 1.4); wave(g, 100, 20, 460, 150, o.t * 2, C.green, 0);
    const a = pop(o.lt, 0.4); if (a > 0) { chip(g, o, '발음이 뭉개질 수 있어요', -330, 190, C.yellow, 44, a); }
    const b = pop(o.lt, 1.6); if (b > 0) chip(g, o, '영어는 더 또렷', 330, 190, C.green, 44, b);
    warn(g, o, -330, -255, 0.7);
  },
  setupHard(g, o) {
    gear(g, -200, 40, 150, o.t * 0.8); gear(g, 40, -60, 100, -o.t * 1.2, C.cyan); gear(g, 190, 110, 70, o.t * 1.6, C.pink);
    for (let i = 0; i < 3; i++) { const k = (o.lt * 0.5 + i / 3) % 1; g.globalAlpha = Math.sin(k * Math.PI); label(g, o, '?', -280 + i * 120, -170 - k * 100, 90, C.yellow); } g.globalAlpha = 1;
    const a = pop(o.lt, 0.9); if (a > 0) { g.save(); g.translate(430, -20); g.scale(a, a); rr(g, -190, -90, 380, 180, 28); g.fillStyle = C.white; g.fill(); label(g, o, '막히면', 0, -28, 48, C.ink); label(g, o, 'Claude 에게!', 0, 34, 54, '#5a3cff'); g.restore(); }
  },
  secure(g, o) {
    figure(g, -440, 40, 1.9, C.cyan); label(g, o, '나', -440, 190, 48, C.white);
    const a = pop(o.lt, 0.3); if (a > 0) { g.save(); g.translate(-60, -20); g.scale(a, a); rr(g, -150, -90, 300, 180, 22); g.fillStyle = '#1b2142'; g.fill(); g.lineWidth = 5; g.strokeStyle = C.yellow; g.stroke(); label(g, o, '결제 · 비밀번호', 0, -30, 40, C.white); g.fillStyle = C.slate; g.fillRect(-110, 14, 220, 34); label(g, o, '••••••••', 0, 32, 34, C.yellow); g.restore(); }
    lockIcon(g, 270, -10, 1.3, o.lt > 1.8 ? 0 : 1);
    arrow(g, -330, 40, -230, 30, C.green, 8);
    const b = pop(o.lt, 1.3); if (b > 0) chip(g, o, '직접 입력', -60, 190, C.green, 52, b);
    const c = pop(o.lt, 2.4); if (c > 0) { figure(g, 470, 50, 1.3, C.gray); g.strokeStyle = C.red; g.lineWidth = 16; g.lineCap = 'round'; g.beginPath(); g.moveTo(410, -40); g.lineTo(530, 110); g.moveTo(530, -40); g.lineTo(410, 110); g.stroke(); chip(g, o, '맡기지 마요', 470, 200, C.red, 40, c, '#fff'); }
  },
  noGpu(g, o) {
    rack(g, o, -300, 40, 1.3, { dead: true });
    const a = pop(o.lt, 0.3); if (a > 0) chip(g, o, '서버가 없대요', -300, -220, C.red, 46, a, '#fff');
    const k = easeOut((o.lt - 1.4) / 0.8);
    if (k > 0) { g.save(); g.globalAlpha = k; rack(g, o, 280 + (1 - k) * 300, 40, 1.3); g.restore(); const b = pop(o.lt, 2.2); if (b > 0) chip(g, o, '새로 만들면 돼요', 280, -220, C.green, 46, b); }
    arrow(g, -110, 40, 90, 40, C.yellow, 10);
    label(g, o, '24GB GPU 필요', 0, 235, 44, C.gray, 'center', 600);
  },
  coffee(g, o) {
    coffee(g, o, -260, 60, 1.9);
    coin(g, o, 100, 120, 44, '$', o.t * 3); coin(g, o, 190, 150, 34, '$', o.t * 3 + 1);
    const a = pop(o.lt, 0.5); if (a > 0) chip(g, o, '커피 한 잔 값도 안 들었어', 260, -120, C.yellow, 50, a);
    const b = pop(o.lt, 1.6); if (b > 0) chip(g, o, '이십 센트 안팎 (추정)', 300, 40, C.gray, 38, b, '#fff');
  },
  wobble(g, o) {
    g.save(); g.translate(-100, -20); g.rotate(Math.sin(o.t * 3) * 0.12); rr(g, -200, -90, 400, 180, 30); g.fillStyle = C.yellow; g.fill(); label(g, o, '$0.90 / 시간', 0, 0, 72, '#4a3400'); g.restore();
    const a = pop(o.lt, 0.6); if (a > 0) chip(g, o, '요금은 달라질 수 있어요', -100, 200, C.pink, 50, a, '#fff');
    for (let i = 0; i < 3; i++) { const k = (o.lt * 0.6 + i / 3) % 1; g.globalAlpha = Math.sin(k * Math.PI); label(g, o, i % 2 ? '↑' : '↓', 280 + i * 70, 20 - k * 80, 80, i % 2 ? C.red : C.green); } g.globalAlpha = 1;
  },
  linkAd(g, o) {
    const a = easeOut(o.lt / 0.6);
    g.save(); g.translate(-380, -40); g.rotate((1 - a) * -0.8); g.scale(a, a); rr(g, -170, -110, 340, 220, 36); g.fillStyle = C.yellow; g.fill(); label(g, o, 'AD', 0, -6, 130, '#4a3400'); label(g, o, '광고 표기', 0, 72, 40, '#4a3400'); g.restore();
    const b = pop(o.lt, 0.5); if (b > 0) chip(g, o, '추천 링크 · 설명란', 300, -110, C.pink, 56, b, '#fff');
    const c = pop(o.lt, 1.3); if (c > 0) chip(g, o, '가입하면 나도 크레딧', 300, 20, C.white, 50, c);
    const bounce = Math.sin(o.t * 5) * 14; arrow(g, 300, 120 + bounce, 300, 230 + bounce, C.yellow, 12);
  },
  thanks(g, o) {
    for (let i = 0; i < 12; i++) { const k = (o.lt * 0.4 + i / 12) % 1, ang = i * 0.9 + o.t; g.globalAlpha = Math.sin(k * Math.PI); note(g, Math.cos(ang) * (200 + k * 360), Math.sin(ang) * (100 + k * 180), 1.1, i % 2 ? C.pink : C.cyan, ang); } g.globalAlpha = 1;
    g.save(); glow(g, C.pink, 40); label(g, o, '고마워', 0, 0, 170, C.white); g.restore();
  },
};
export const STORY_SCENES = Object.keys(SCENES);
/** 다른 파일(story-night.js 등)이 장면과 도우미를 더할 수 있게 연다 */
export const P = { TAU, clamp, easeOut, easeInOut, pop, C, rr, label, chip, glow, laptop, cloud, rack, note, doc, arrow, powerBtn, terminal, coin, coffee, lockIcon, gear, warn, wave, stopwatch, meterBar, figure, card };
export const registerScenes = (obj) => { Object.assign(SCENES, obj); STORY_SCENES.splice(0, STORY_SCENES.length, ...Object.keys(SCENES)); };

/**
 * 스토리 장면 한 프레임. h: video.js 가 넘겨 주는 도우미 { ah, wrapTokens, fitFont, FONT, LYR_PRE, LYR_HOLD }.
 * 위쪽 약 70%: 줄에 맞는 그림, 아래: 가라오케 가사, 오른쪽 위: 광고 표기(story.badge 가 있으면 항상 표시).
 */
export function drawStory(g, W, H, sc, t, h) {
  const u = H / 1080, FONT = h.FONT, MONO = "'Consolas','D2Coding','Malgun Gothic',monospace";
  const kick = h.ah.pads[0] || 0, snare = h.ah.pads[1] || 0;
  const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#0a0e1d'); bg.addColorStop(0.65, '#171c38'); bg.addColorStop(1, '#2a1a42'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const gl = g.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H * 0.42, W * (0.5 + 0.12 * kick)); gl.addColorStop(0, `rgba(142,123,255,${0.18 + 0.2 * kick})`); gl.addColorStop(1, 'rgba(142,123,255,0)'); g.fillStyle = gl; g.fillRect(0, 0, W, H);
  const L = sc.lyrics, story = sc.story || { lines: [] };
  let i = -1; for (let k = 0; k < L.length; k++) { if (L[k].s - h.LYR_PRE <= t) i = k; else break; }
  const lineScene = (k) => story.lines[L[k] && L[k].src !== undefined ? L[k].src : k] || { scene: 'hook' };      // src: 원래 가사 줄 번호(들린 순서가 가사 순서와 다를 때)
  const drawScene = (k, alpha, dx, scale) => {
    const L0 = L[k]; if (!L0) return;
    const def = lineScene(k), fn = SCENES[def.scene] || SCENES.hook;
    g.save(); g.globalAlpha = alpha; g.translate(W / 2 + dx * u, H * 0.37); g.scale(u * scale * (1 + 0.02 * kick), u * scale * (1 + 0.02 * kick));
    fn(g, { lt: Math.max(0, t - (L0.s - 0.35)), t, kick, snare, FONT, MONO, sc, v: def.v || 0 });
    g.restore();
  };
  // 노래가 한참 쉬는 구간(간주)·끝난 뒤(아웃트로)에 보여 줄 장면 이름: story.gap / story.outro
  const gapOf = (k) => { const nx = L[k + 1]; if (k < 0 || !L[k]) return null; if (!nx) return story.outro || null; return nx.s - L[k].e > 6 ? (story.gap || null) : null; };
  const drawGapScene = (name, lt, alpha) => { const fn = SCENES[name]; if (!fn) return; g.save(); g.globalAlpha = alpha; g.translate(W / 2, H * 0.37); g.scale(u, u); fn(g, { lt: Math.max(0, lt), t, kick, snare, FONT, MONO, sc, v: 0 }); g.restore(); };
  const gapName = i >= 0 ? gapOf(i) : null, gapStart = i >= 0 ? L[i].e + 3.0 : 0;
  if (gapName && t >= gapStart) {
    drawGapScene(gapName, t - gapStart, clamp((t - gapStart) / 0.6));
  } else if (i < 0) {                                  // 첫 줄 전: 제목 장면
    g.save(); g.globalAlpha = clamp((t - Math.max(0, (L[0] ? L[0].s : 3) - 12)) / 0.8); g.translate(W / 2, H * 0.37); g.scale(u, u);
    SCENES.title(g, { lt: t, t, kick, snare, FONT, MONO, sc }); g.restore();
  }
  else {
    const e = easeInOut((t - (L[i].s - h.LYR_PRE)) / 0.55);     // 장면 바뀜(0.55초): 이전은 왼쪽으로 사라지고 새 장면이 오른쪽에서 들어옴
    const prevGap = i > 0 ? gapOf(i - 1) : null;
    if (i > 0 && e < 1 && prevGap) { g.save(); g.translate(-260 * e * u, 0); drawGapScene(prevGap, t - (L[i - 1].e + 3.0), 1 - e); g.restore(); }
    else if (i > 0 && e < 1) drawScene(i - 1, 1 - e, -260 * e, 1 - 0.06 * e);
    else if (i === 0 && e < 1) { g.save(); g.globalAlpha = 1 - e; g.translate(W / 2 - 260 * e * u, H * 0.37); g.scale(u, u); SCENES.title(g, { lt: t, t, kick, snare, FONT, MONO, sc }); g.restore(); }   // 제목 → 첫 장면
    drawScene(i, e, (1 - e) * 260, 0.94 + 0.06 * e);
  }
  // 위쪽: 제목(작게)과 광고 표기
  g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.fillStyle = 'rgba(255,255,255,0.85)'; g.font = `800 ${34 * u}px ${FONT}`; g.fillText(sc.song.title, 56 * u, 70 * u);
  if (story.badge) { g.font = `800 ${28 * u}px ${FONT}`; const bw = g.measureText(story.badge).width + 40 * u; rr(g, W - 56 * u - bw, 34 * u, bw, 52 * u, 26 * u); g.fillStyle = 'rgba(255,214,102,0.95)'; g.fill(); g.fillStyle = '#241800'; g.textAlign = 'right'; g.fillText(story.badge, W - 76 * u, 70 * u); }
  // 아래: 가사
  if (i >= 0) {
    const cur = L[i], next = L[i + 1];
    const gone = t - (cur.e + Math.min(h.LYR_HOLD, next ? Math.max(0, next.s - h.LYR_PRE - cur.e) : h.LYR_HOLD));
    if (gone <= 0.4) {
      const a = clamp((t - (cur.s - h.LYR_PRE)) / 0.3) * clamp(1 - gone / 0.4);
      g.save(); g.globalAlpha = a;
      const maxW = W * 0.86; let size = 70 * u, rows;
      for (;;) { g.font = `800 ${size}px ${FONT}`; rows = h.wrapTokens(g, cur.tokens, maxW); if (rows.length <= 2 || size < 40 * u) break; size -= 3 * u; }
      const lh = size * 1.28, boxH = rows.length * lh + 40 * u, top = H * 0.965 - boxH;
      g.globalAlpha = a * 0.62; rr(g, W * 0.06, top, W * 0.88, boxH, 28 * u); g.fillStyle = '#070912'; g.fill(); g.globalAlpha = a;
      g.fillStyle = 'rgba(154,163,192,0.9)'; g.font = `700 ${20 * u}px ${FONT}`; g.textAlign = 'left'; g.fillText(String(cur.tag || '').toUpperCase().split('').join(' '), W * 0.06 + 28 * u, top - 12 * u);
      let k = 0; while (k < cur.starts.length && cur.starts[k] <= t) k++;
      const pos = k === 0 ? 0 : (k - 1) + clamp((t - cur.starts[k - 1]) / Math.max(0.08, cur.ends[k - 1] - cur.starts[k - 1]));
      const sumW = cur.tokens.reduce((x2, tk) => x2 + tk.w, 0) || 1, scale = cur.starts.length / sumW, bounds = []; { let acc = 0; cur.tokens.forEach((tk) => { bounds.push([acc * scale, (acc + tk.w) * scale]); acc += tk.w; }); }
      g.font = `800 ${size}px ${FONT}`; g.textAlign = 'left';
      rows.forEach((row, ri) => {
        let x = (W - row.width) / 2; const yy = top + 20 * u + size * 0.92 + ri * lh;
        for (const it of row.items) {
          g.fillStyle = 'rgba(255,255,255,0.62)'; g.fillText(it.tk.text, x, yy);
          const [a0, b0] = bounds[it.ti], fill = it.tk.w > 0 ? clamp((pos - a0) / (b0 - a0)) : 0;
          if (fill > 0) { g.save(); g.beginPath(); g.rect(x - 2 * u, yy - size * 1.05, (it.w + 4 * u) * fill, size * 1.5); g.clip(); g.fillStyle = C.yellow; g.shadowColor = C.yellow; g.shadowBlur = 16 * u; g.fillText(it.tk.text, x, yy); g.restore(); }
          x += it.w;
        }
      });
      g.restore();
    }
  }
  const p = clamp((t - sc.lead) / (sc.musicEnd - sc.lead)); g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(0, H - 8 * u, W, 8 * u);
  const pg = g.createLinearGradient(0, 0, W, 0); pg.addColorStop(0, '#6c7bff'); pg.addColorStop(1, '#e8478b'); g.fillStyle = pg; g.fillRect(0, H - 8 * u, W * p, 8 * u);
  const fo = clamp((t - (sc.duration - 1.0)) / 1.0); if (fo > 0) { g.fillStyle = `rgba(0,0,0,${fo})`; g.fillRect(0, 0, W, H); }
}
