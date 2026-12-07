// 스토리(애니메이션) 장면 모음 2 — 시티팝·밤 분위기: 네온 도시, 강변 드라이브, 반짝이는 별, 심장, 불꽃, 거울, 무대 계단 …
// story.js 의 도우미(P)를 가져다 쓰고 registerScenes 로 장면을 더한다. 장면 이름은 story.json 의 줄별 scene 에 쓴다.
import { P, registerScenes } from './story.js';

const { TAU, clamp, easeOut, easeInOut, pop, C, rr, label, chip, glow, note, arrow, figure } = P;
const NEON = ['#ff5fa2', '#59d4ff', '#ffd86b', '#8e7bff', '#4cd6a1'];
const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

function star4(g, x, y, r, rot, color, a = 1) {
  g.save(); g.translate(x, y); g.rotate(rot); g.globalAlpha *= a; g.fillStyle = color; g.beginPath();
  for (let k = 0; k < 8; k++) { const ang = (k * Math.PI) / 4, rad = k % 2 ? r * 0.28 : r; g.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad); }
  g.closePath(); g.fill(); g.restore();
}
function heartShape(g, x, y, s, color) { g.save(); g.translate(x, y); g.scale(s, s); g.fillStyle = color; g.beginPath(); g.moveTo(0, 40); g.bezierCurveTo(-90, -20, -50, -90, 0, -40); g.bezierCurveTo(50, -90, 90, -20, 0, 40); g.fill(); g.restore(); }
function skyline(g, o, baseY, seed, scale = 1) {
  let x = -1000, k = 0;
  while (x < 1000) {
    const w = (70 + rnd(seed + k) * 90) * scale, h = (110 + rnd(seed + k + 9) * 240) * scale;
    g.fillStyle = '#121835'; g.fillRect(x, baseY - h, w, h);
    for (let wy = baseY - h + 14 * scale; wy < baseY - 18 * scale; wy += 26 * scale) for (let wx = x + 10 * scale; wx < x + w - 14 * scale; wx += 22 * scale) {
      const on = Math.sin(o.t * 0.7 + wx * 0.13 + wy * 0.07 + k) > -0.15;
      g.globalAlpha = on ? 0.9 : 0.5; g.fillStyle = on ? (rnd(wx + wy) > 0.6 ? C.yellow : C.cyan) : '#1e2548'; g.fillRect(wx, wy, 10 * scale, 14 * scale);
    }
    g.globalAlpha = 1; x += w + 8 * scale; k++;
  }
}
function neonSign(g, o, text, x, y, color, size, phase = 0) {
  const on = Math.sin(o.t * 9 + phase) > -0.85 ? 1 : 0.35;
  g.save(); g.globalAlpha = on; glow(g, color, 28); g.strokeStyle = color; g.lineWidth = 6;
  g.font = `800 ${size}px ${o.FONT}`; const w = g.measureText(text).width + 34;
  rr(g, x - w / 2, y - size * 0.8, w, size * 1.6, size * 0.4); g.stroke();
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, x, y + 2); g.restore();
}
function stars(g, o, n, seed, top, bottom, spread = 900) {
  for (let i = 0; i < n; i++) { const x = (rnd(seed + i) * 2 - 1) * spread, y = top + rnd(seed + i + 50) * (bottom - top), tw = 0.5 + 0.5 * Math.sin(o.t * (1.5 + rnd(i) * 2.5) + i * 1.7); star4(g, x, y, 8 + rnd(i + 99) * 14, i, NEON[i % 5], tw); }
}
function river(g, o, y0, y1) {
  const gr = g.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, '#1b2250'); gr.addColorStop(1, '#0d1130'); g.fillStyle = gr; g.fillRect(-1000, y0, 2000, y1 - y0);
  for (let i = 0; i < 26; i++) { const x = -760 + i * 60 + Math.sin(o.t * 1.2 + i) * 10, h = 30 + rnd(i) * 70; g.globalAlpha = 0.35; g.fillStyle = NEON[i % 5]; g.fillRect(x, y0 + 8 + Math.sin(o.t * 2 + i) * 4, 8, h); }
  g.globalAlpha = 1;
}
function carShape(g, x, y, s, color = '#ff5fa2') {
  g.save(); g.translate(x, y); g.scale(s, s);
  rr(g, -150, -40, 300, 60, 26); g.fillStyle = color; g.fill();
  rr(g, -80, -86, 170, 56, 28); g.fillStyle = color; g.fill();
  g.fillStyle = '#10142a'; rr(g, -64, -76, 64, 40, 12); g.fill(); rr(g, 8, -76, 62, 40, 12); g.fill();
  for (const wx of [-90, 90]) { g.beginPath(); g.arc(wx, 24, 32, 0, TAU); g.fillStyle = '#0b0e1c'; g.fill(); g.beginPath(); g.arc(wx, 24, 14, 0, TAU); g.fillStyle = '#9aa3c0'; g.fill(); }
  g.fillStyle = '#ffe9a8'; glow(g, '#ffe9a8', 30); g.beginPath(); g.arc(148, -16, 11, 0, TAU); g.fill(); g.restore();
}
function firework(g, x, y, p, color, rays = 14, size = 190) {
  if (p <= 0 || p >= 1) return; const r = size * easeOut(p); g.save(); g.globalAlpha = 1 - p; g.strokeStyle = color; g.lineWidth = 6; g.lineCap = 'round'; glow(g, color, 20);
  for (let i = 0; i < rays; i++) { const a = (i / rays) * TAU; g.beginPath(); g.moveTo(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55); g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); g.stroke(); }
  g.restore();
}

const NIGHT = {
  neonCity(g, o) {
    skyline(g, o, 215, 11); river(g, o, 215, 420);
    neonSign(g, o, 'STAGE', -330, -150, C.pink, 76, 0); neonSign(g, o, 'NIGHT', 330, -90, C.cyan, 64, 2.2);
    star4(g, 520, -230, 22, o.t, C.yellow, 0.8); star4(g, -560, -230, 16, -o.t, C.pink, 0.7);
    const a = pop(o.lt, 0.5); if (a > 0) chip(g, o, '네온 불빛', 0, -240, C.purple, 54, a, '#fff');
  },
  stepsRhythm(g, o) {
    g.fillStyle = '#1b2250'; g.fillRect(-1000, 210, 2000, 8);
    const tap = Math.max(0, Math.sin(o.t * 7.2)), foot = -tap * 26;
    g.save(); g.translate(-120, 150 + foot); rr(g, -90, -12, 200, 54, 24); g.fillStyle = C.pink; g.fill(); rr(g, -70, -62, 120, 62, 24); g.fillStyle = '#ff8fc0'; g.fill(); g.restore();
    for (let i = 0; i < 4; i++) { const k = (o.t * 1.8 + i / 4) % 1; g.save(); g.globalAlpha = 1 - k; g.strokeStyle = NEON[i % 5]; g.lineWidth = 8; g.beginPath(); g.ellipse(-20, 218, 90 + k * 380, 14 + k * 50, 0, 0, TAU); g.stroke(); g.restore(); }
    for (let i = 0; i < 6; i++) { const k = (o.lt * 0.5 + i / 6) % 1; g.globalAlpha = Math.sin(k * Math.PI); note(g, 220 + (i - 2.5) * 70, 120 - k * 300, 0.9, NEON[i % 5], i); } g.globalAlpha = 1;
    const a = pop(o.lt, 0.4); if (a > 0) chip(g, o, '발끝에 닿는 리듬', 0, -230, C.cyan, 52, a);
  },
  fold(g, o) {
    const f = easeInOut((o.lt - 1.0) / 1.2), out = easeInOut((o.lt - 2.4) / 0.8);
    g.save(); g.translate(-60 - out * 380, 40 + out * 150); g.rotate(f * 0.5); g.scale(1 - f * 0.65, 1 - f * 0.55);
    rr(g, -230, -150, 460, 300, 26); g.fillStyle = C.white; g.fill(); g.strokeStyle = C.pink; g.lineWidth = 8; g.stroke();
    label(g, o, '망설임', 0, -10, 110, C.ink); g.restore();
    const a = pop(o.lt, 1.2); if (a > 0) chip(g, o, '접어 두기', 220, -150, C.yellow, 52, a);
    g.save(); g.translate(-470, 250); rr(g, -70, -50, 140, 100, 14); g.fillStyle = '#2a3358'; g.fill(); g.fillStyle = C.gray; g.fillRect(-70, -50, 140, 18); g.restore();
  },
  moment(g, o) {
    g.save(); g.translate(-250, 60); g.lineWidth = 14; g.strokeStyle = C.slate; g.beginPath(); g.arc(0, 0, 200, 0, TAU); g.stroke();
    for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU - Math.PI / 2; g.strokeStyle = C.white; g.lineWidth = i % 3 ? 4 : 8; g.beginPath(); g.moveTo(Math.cos(a) * 170, Math.sin(a) * 170); g.lineTo(Math.cos(a) * 188, Math.sin(a) * 188); g.stroke(); }
    const ha = o.lt * 1.4 - Math.PI / 2; g.strokeStyle = C.pink; g.lineWidth = 12; g.lineCap = 'round'; glow(g, C.pink, 24); g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(ha) * 150, Math.sin(ha) * 150); g.stroke(); g.restore();
    const a = pop(o.lt, 0.4); if (a > 0) { chip(g, o, '이 순간', 260, -40, C.yellow, 90, a); }
    const b = pop(o.lt, 1.4); if (b > 0) chip(g, o, '놓치지 말고', 260, 110, C.cyan, 56, b);
    for (let i = 0; i < 5; i++) star4(g, 150 + i * 120, -190 + Math.sin(o.t * 2 + i) * 20, 14, o.t + i, NEON[i % 5], 0.8);
  },
  heart(g, o) {
    const beat = 1 + 0.16 * o.kick + 0.06 * Math.sin(o.t * 9); glow(g, C.pink, 40); heartShape(g, -330, 30, 3.0 * beat, C.pink); g.shadowBlur = 0;
    g.save(); g.strokeStyle = C.cyan; g.lineWidth = 8; g.lineJoin = 'round'; g.beginPath();
    for (let i = 0; i <= 80; i++) { const x = -40 + i * 11, ph = ((i * 11 - o.t * 300) % 330 + 330) % 330; let y = 80; if (ph > 120 && ph < 140) y -= (ph - 120) * 7; else if (ph >= 140 && ph < 160) y += (ph - 140) * 9 - 140; else if (ph >= 160 && ph < 175) y += 40 - (ph - 160) * 2.7; if (i === 0) g.moveTo(x, y); else g.lineTo(x, y); }
    g.stroke(); g.restore();
    const a = pop(o.lt, 0.5); if (a > 0) chip(g, o, o.v === 1 ? '두근두근' : '심장이 먼저', 250, -170, C.pink, 56, a, '#fff');
  },
  spark(g, o) {
    g.save(); g.strokeStyle = '#8a8fb0'; g.lineWidth = 8; g.lineCap = 'round'; g.beginPath(); g.moveTo(-620, 230); g.bezierCurveTo(-420, 120, -260, 300, -40, 200); g.stroke(); g.restore();
    const k = clamp(o.lt / 1.6), px = -620 + 580 * k, py = 230 - Math.sin(k * 5) * 40 * (1 - k) - k * 30;
    if (k < 1) { g.save(); glow(g, C.yellow, 30); star4(g, px, py, 28 + Math.sin(o.t * 30) * 8, o.t * 6, C.yellow); g.restore(); }
    const r = clamp((o.lt - 1.6) / 1.0); if (r > 0) { const ry = 200 - r * 380 * easeOut(r); g.fillStyle = C.pink; rr(g, -26, ry, 52, 90, 20); g.fill(); g.fillStyle = C.yellow; g.beginPath(); g.moveTo(-18, ry + 90); g.lineTo(0, ry + 90 + 50 + Math.random() * 20); g.lineTo(18, ry + 90); g.fill(); }
    firework(g, 0, -190, (o.lt - 2.7) / 1.0, C.pink, 16, 230); firework(g, 220, -120, (o.lt - 3.0) / 1.0, C.cyan, 12, 170); firework(g, -200, -130, (o.lt - 3.2) / 1.0, C.yellow, 12, 160);
    const a = pop(o.lt, 0.3); if (a > 0) chip(g, o, '불을 붙여 줘', 420, 250, C.yellow, 52, a);
  },
  chorus(g, o) {
    const v = o.v || 0;
    if (v === 0) {                                          // 반짝 반짝: 별이 깜빡이는 도시의 밤
      stars(g, o, 34, 3, -300, 60); skyline(g, o, 300, 21, 0.8);
      glow(g, C.yellow, 50); star4(g, 0, -80, 120 + 12 * o.kick + Math.sin(o.t * 4) * 8, o.t * 0.6, C.yellow); g.shadowBlur = 0;
      const a = pop(o.lt, 0.3); if (a > 0) chip(g, o, '반짝 반짝', 0, 190, C.pink, 66, a, '#fff');
    } else if (v === 1) {                                   // Shine on: 밤이 끝나도 해가 떠오른다
      const dawn = easeInOut(o.lt / 3.4); const gr = g.createLinearGradient(0, -340, 0, 300); gr.addColorStop(0, `rgb(${20 + dawn * 90},${20 + dawn * 40},${50 + dawn * 20})`); gr.addColorStop(1, `rgb(${60 + dawn * 190},${40 + dawn * 90},${90 - dawn * 20})`); g.globalAlpha = 0.9; g.fillStyle = gr; g.fillRect(-1000, -420, 2000, 900); g.globalAlpha = 1;
      stars(g, o, 24, 8, -300, -60); glow(g, '#ffb36b', 60); g.beginPath(); g.arc(0, 260 - dawn * 330, 110, 0, TAU); g.fillStyle = '#ffd1a0'; g.fill(); g.shadowBlur = 0;
      skyline(g, o, 310, 31, 0.8); g.save(); glow(g, C.pink, 40); label(g, o, 'Shine on', 0, -170, 120, C.white); g.restore();
    } else if (v === 2) {                                   // 너와 나의 밤: 둘이 별빛 아래
      stars(g, o, 30, 5, -300, 40); figure(g, -170, 130, 1.8, C.cyan); figure(g, 170, 130, 1.8, C.pink);
      g.save(); g.strokeStyle = C.yellow; g.lineWidth = 6; g.setLineDash([14, 12]); g.lineDashOffset = -o.t * 40; glow(g, C.yellow, 20); g.beginPath(); g.moveTo(-170, 20); g.quadraticCurveTo(0, -150, 170, 20); g.stroke(); g.restore();
      for (let i = 0; i < 4; i++) { const k = (o.lt * 0.4 + i / 4) % 1; g.globalAlpha = Math.sin(k * Math.PI); heartShape(g, -60 + i * 40, -40 - k * 190, 0.5, C.pink); } g.globalAlpha = 1;
      const a = pop(o.lt, 0.3); if (a > 0) chip(g, o, '너와 나의 밤', 0, 290, C.purple, 56, a, '#fff');
    } else if (v === 3) {                                   // 멈추지 마: 달리는 차
      NIGHT.drive(g, { ...o, lt: o.lt + 1 });
    } else {                                                // 피날레: 불꽃놀이
      stars(g, o, 26, 13, -300, 20); skyline(g, o, 305, 41, 0.75);
      for (let i = 0; i < 6; i++) { const ph = (o.lt * 0.9 + i * 0.33) % 2; firework(g, -520 + i * 210 + (i % 2) * 40, -170 + (i % 3) * 60, ph - 0.0, NEON[i % 5], 14, 200); }
      glow(g, C.pink, 40); label(g, o, o.v === 4 ? '반짝 반짝' : o.v === 5 ? 'Shine on' : '우리의 밤', 0, 60, 110, C.white); g.shadowBlur = 0;
    }
  },
  mirror(g, o) {
    g.save(); g.translate(-100, 30); g.beginPath(); g.ellipse(0, 0, 190, 260, 0, 0, TAU); g.fillStyle = '#16204a'; g.fill(); g.lineWidth = 16; g.strokeStyle = C.yellow; glow(g, C.yellow, 20); g.stroke(); g.shadowBlur = 0;
    const blink = Math.abs(Math.sin(o.lt * 1.7)) > 0.97 ? 0.1 : 1;
    for (const ex of [-62, 62]) { g.save(); g.translate(ex, -30); g.scale(1, blink); g.beginPath(); g.ellipse(0, 0, 44, 30, 0, 0, TAU); g.fillStyle = C.white; g.fill(); g.beginPath(); g.arc(Math.sin(o.t) * 10, 0, 17, 0, TAU); g.fillStyle = C.cyan; g.fill(); g.beginPath(); g.arc(Math.sin(o.t) * 10 + 6, -6, 5, 0, TAU); g.fillStyle = '#fff'; g.fill(); g.restore(); }
    star4(g, 90, -140, 24, o.t * 2, C.white, 0.5 + 0.5 * Math.sin(o.t * 5)); g.restore();
    const a = pop(o.lt, 0.5); if (a > 0) chip(g, o, '거울 속 내 눈빛', 330, -90, C.pink, 56, a, '#fff');
  },
  focus(g, o) {
    const p = easeInOut(o.lt / 2.4); g.save(); g.translate(-120, 40); g.filter = `blur(${((1 - p) * 18).toFixed(1)}px)`;
    for (let i = 0; i < 5; i++) { g.beginPath(); g.arc(0, 0, 60 + i * 42, 0, TAU); g.lineWidth = 10; g.strokeStyle = NEON[i % 5]; g.stroke(); }
    star4(g, 0, 0, 60, o.t * 0.5, C.yellow); g.restore(); g.filter = 'none';
    const a = pop(o.lt, 1.8); if (a > 0) chip(g, o, '더 선명해', 330, -60, C.cyan, 66, a);
    label(g, o, 'FOCUS', 330, 90, 44, C.gray, 'center', 600);
  },
  toss(g, o) {
    const k = easeInOut((o.lt - 0.8) / 1.8), x = 220 - k * 880, y = 60 - Math.sin(k * Math.PI) * 220 + k * 40, s = 1 - k * 0.6;
    figure(g, 330, 130, 1.8, C.cyan);
    g.save(); g.globalAlpha = 1 - clamp((k - 0.8) * 5); g.translate(x, y); g.scale(s, s); g.rotate(k * 6); g.beginPath(); g.arc(0, 0, 90, 0, TAU); g.fillStyle = '#3a2d63'; g.fill();
    g.fillStyle = C.red; g.beginPath(); g.arc(-28, -12, 10, 0, TAU); g.arc(28, -12, 10, 0, TAU); g.fill(); g.strokeStyle = C.red; g.lineWidth = 9; g.beginPath(); g.arc(0, 52, 30, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); g.restore();
    const a = pop(o.lt, 0.2); if (a > 0) chip(g, o, '두려움', 220, -90, C.purple, 56, a, '#fff');
    const b = pop(o.lt, 2.3); if (b > 0) chip(g, o, '뒤로 던지고!', -300, 200, C.green, 56, b);
  },
  stepsUp(g, o) {
    for (let i = 0; i < 6; i++) {
      const lit = o.lt > 0.4 + i * 0.45, x = -560 + i * 160, y = 220 - i * 62;
      g.save(); rr(g, x, y, 150, 400, 12); g.fillStyle = lit ? NEON[i % 5] : '#1b2250'; g.globalAlpha = lit ? 0.9 : 1; if (lit) glow(g, NEON[i % 5], 24); g.fill(); g.restore();
    }
    const k = clamp((o.lt - 0.4) / 2.7), idx = k * 5, fx = -485 + idx * 160, fy = 150 - idx * 62 - Math.abs(Math.sin(idx * Math.PI)) * 40;
    figure(g, fx, fy, 1.1, C.white); star4(g, 460, -190, 34 + 6 * Math.sin(o.t * 4), o.t, C.yellow);
    const a = pop(o.lt, 0.3); if (a > 0) chip(g, o, '한 걸음씩', -330, -200, C.cyan, 56, a);
  },
  breath(g, o) {
    const r = 150 + 70 * Math.sin(o.lt * 1.6), gr = g.createRadialGradient(0, 40, 10, 0, 40, r + 40); gr.addColorStop(0, 'rgba(89,212,255,0.9)'); gr.addColorStop(1, 'rgba(142,123,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 40, r + 40, 0, TAU); g.fill();
    g.lineWidth = 10; g.strokeStyle = C.white; g.beginPath(); g.arc(0, 40, r, 0, TAU); g.stroke();
    label(g, o, Math.sin(o.lt * 1.6) > 0 ? '스읍' : '후—', 0, 40, 74, C.white);
    for (let i = 0; i < 8; i++) { const k = (o.lt * 0.35 + i / 8) % 1; g.globalAlpha = Math.sin(k * Math.PI) * 0.8; star4(g, Math.cos(i * 0.8) * (r + 90 + k * 60), 40 + Math.sin(i * 0.8) * (r + 90 + k * 60), 12, i, NEON[i % 5]); } g.globalAlpha = 1;
    const a = pop(o.lt, 0.3); if (a > 0) chip(g, o, '숨 한 번 고르고', 0, -230, C.cyan, 54, a);
  },
  replay(g, o) {
    g.save(); g.translate(-150, 50); g.rotate(o.lt * 1.2); g.lineWidth = 26; g.lineCap = 'round'; g.strokeStyle = C.pink; glow(g, C.pink, 26); g.beginPath(); g.arc(0, 0, 140, 0.4, TAU - 0.9); g.stroke();
    g.fillStyle = C.pink; g.beginPath(); const ex = Math.cos(TAU - 0.9) * 140, ey = Math.sin(TAU - 0.9) * 140; g.moveTo(ex + 40, ey - 20); g.lineTo(ex - 36, ey - 40); g.lineTo(ex + 6, ey + 46); g.fill(); g.restore();
    const a = pop(o.lt, 0.3); if (a > 0) chip(g, o, '한 번 더!', 250, -40, C.yellow, 96, a);
    const b = pop(o.lt, 1.0); if (b > 0) chip(g, o, 'ONE MORE', 250, 110, C.white, 48, b);
  },
  drive(g, o) {                                             // 강변 밤 드라이브 (간주 장면이기도 함)
    skyline(g, o, 60, 51, 0.7); river(g, o, 60, 130);
    g.fillStyle = '#12162e'; g.fillRect(-1000, 130, 2000, 360);
    g.strokeStyle = C.yellow; g.lineWidth = 8; g.setLineDash([60, 50]); g.lineDashOffset = o.t * 260; g.beginPath(); g.moveTo(-1000, 250); g.lineTo(1000, 250); g.stroke(); g.setLineDash([]);
    for (let i = 0; i < 12; i++) { const k = (o.t * 0.9 + i / 12) % 1, x = 800 - k * 1700; g.globalAlpha = 0.9 * (1 - Math.abs(k - 0.5) * 1.6); g.fillStyle = NEON[i % 5]; g.fillRect(x, 150 + (i % 4) * 22, 150 * (0.3 + k), 6); } g.globalAlpha = 1;
    carShape(g, -60, 205 + Math.sin(o.t * 12) * 2, 1.1);
    g.save(); const bg = g.createLinearGradient(100, 190, 560, 190); bg.addColorStop(0, 'rgba(255,233,168,0.5)'); bg.addColorStop(1, 'rgba(255,233,168,0)'); g.fillStyle = bg; g.beginPath(); g.moveTo(100, 190); g.lineTo(560, 120); g.lineTo(560, 290); g.closePath(); g.fill(); g.restore();
    stars(g, o, 18, 17, -300, -60);
    const a = pop(o.lt, 0.3); if (a > 0) chip(g, o, 'NIGHT DRIVE', 0, -210, C.purple, 60, a, '#fff');
  },
  outro(g, o) {
    stars(g, o, 36, 23, -300, 120); skyline(g, o, 310, 61, 0.8);
    // 아웃트로는 AI 가 부르지 않은 구간이라 가사 글자는 쓰지 않고 곡 제목만 보여 준다
    g.save(); glow(g, C.pink, 50); label(g, o, o.sc.song.title, 0, -40, 130 + 8 * o.kick, C.white); g.restore();
    label(g, o, o.sc.song.subtitle || 'AI 작곡', 0, 80, 46, C.gray, 'center', 600);
  },
};
registerScenes(NIGHT);
export const NIGHT_SCENES = Object.keys(NIGHT);
