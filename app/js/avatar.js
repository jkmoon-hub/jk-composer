// 춤추는 아바타 — VRM 아바타(VRoid 등)를 three.js로 그려서 연주 영상 위에 얹는다.
// avatar-dance-kit(케릭터 폴더)의 춤 동작을 옮겨 왔고, "시간 + BPM" 대신 곡의 실제 박 위치(beat)를 받는다.
// → 곡 중간에 템포가 바뀌어도 춤이 따라가고, 같은 박이면 항상 같은 자세(영상 만들기가 매번 똑같이 나온다).
// 3D 라이브러리(three.js, three-vrm)는 app/vendor/ 에 들어 있고(인터넷 불필요), 아바타를 쓸 때만 불러온다.

export const DANCE_STYLES = [
  { id: 0, name: '기본 댄스', desc: '양팔을 번갈아 올렸다 내리는 기본 동작' },
  { id: 5, name: '기본 댄스+', desc: '팔을 번갈아 올리고 상체·머리가 시간차로 따라와요' },
  { id: 1, name: '웨이브', desc: '양팔이 물결처럼 흐르는 동작' },
  { id: 6, name: '웨이브+', desc: '팔이 물결처럼 이어지는 동작 + 몸 흔들기' },
  { id: 2, name: '점프', desc: '두 팔을 번쩍 들며 뛰는 동작' },
  { id: 4, name: '살랑살랑', desc: '상체가 먼저, 골반과 다리는 늦게 — 부드러운 동작' },
  { id: 3, name: '클럽 댄스', desc: '펌프·스텝·핸즈업·바디롤을 8박씩 돌아가며' },
];
export const AVATAR_POS = [
  { id: 'br', name: '오른쪽 아래' }, { id: 'bl', name: '왼쪽 아래' }, { id: 'tr', name: '오른쪽 위' }, { id: 'tl', name: '왼쪽 위' }, { id: 'c', name: '가운데' },
];

let libs = null;
export const webglSupported = () => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } };
async function loadLibs() {
  if (!libs) {
    const THREE = await import('three');
    const { GLTFLoader } = await import('../vendor/three/addons/loaders/GLTFLoader.js');
    const vrmLib = await import('../vendor/three-vrm.module.js');
    libs = { THREE, GLTFLoader, VRMLoaderPlugin: vrmLib.VRMLoaderPlugin, VRMUtils: vrmLib.VRMUtils };
  }
  return libs;
}

/**
 * 아바타를 만든다. data는 VRM 파일의 ArrayBuffer.
 * 돌려주는 값: { resize(w,h), step(beat, time, dt, style), draw(g, x, y, w, h, alpha), dispose() }
 */
export async function createAvatar(data) {
  if (!webglSupported()) throw new Error('이 브라우저는 3D 그래픽(WebGL)을 쓸 수 없어요. 최신 Chrome이나 Edge로 열어 주세요.');
  const { THREE, GLTFLoader, VRMLoaderPlugin, VRMUtils } = await loadLibs();
  const loader = new GLTFLoader(); loader.register((p) => new VRMLoaderPlugin(p));
  const gltf = await loader.parseAsync(data.slice(0), '');
  const vrm = gltf.userData.vrm;
  if (!vrm) throw new Error('VRM 아바타 파일이 아니에요. VRoid Studio에서 내보낸 .vrm 파일을 써 주세요.');
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.removeUnnecessaryJoints(gltf.scene);
  VRMUtils.rotateVRM0(vrm);
  vrm.scene.traverse((o) => { o.frustumCulled = false; });

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 2 / 3, 0.1, 50);   // 세로로 긴 화면이라 시야각 42°
  camera.position.set(0, 1.2, 3.3); camera.lookAt(0, 0.95, 0);
  const light = new THREE.DirectionalLight(0xffffff, Math.PI * 0.9); light.position.set(1, 2, 2); scene.add(light);
  scene.add(new THREE.AmbientLight(0xffffff, 0.55));
  scene.add(vrm.scene);
  const pose = makeDancer(THREE, vrm);
  let cw = 0, ch = 0;

  return {
    resize(w, h) {
      w = Math.max(16, Math.round(w)); h = Math.max(16, Math.round(h));
      if (w === cw && h === ch) return;
      cw = w; ch = h; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    },
    /** beat: 곡의 박 위치(음수 가능), time: 영상 시간(깜빡임용), dt: 이전 프레임과의 간격(머리카락·치마 움직임용) */
    step(beat, time, dt, style = 0) {
      pose(beat + 128, time, style);      // 128박(=8·4·2박 주기의 배수)을 더해 음수 박에서도 같은 박자 위상을 유지
      vrm.update(dt);
      renderer.render(scene, camera);
    },
    draw(g, x, y, w, h, alpha = 1) {
      const a = g.globalAlpha; g.globalAlpha = alpha;
      g.drawImage(renderer.domElement, x, y, w, h);
      g.globalAlpha = a;
    },
    dispose() {
      try { scene.remove(vrm.scene); VRMUtils.deepDispose(vrm.scene); } catch { /* ignore */ }
      renderer.dispose(); try { renderer.forceContextLoss(); } catch { /* ignore */ }
    },
  };
}

/** 영상 위에서 아바타가 놓일 자리 (영상 높이 H 기준). 아바타 한 장의 크기는 높이 H*scale, 가로는 그 2/3. */
export function avatarBox(W, H, { pos = 'br', scale = 0.55 } = {}) {
  const h = Math.round(H * scale), w = Math.round(h * 2 / 3), m = Math.round(20 * H / 1080);
  const x = pos === 'bl' || pos === 'tl' ? m : pos === 'c' ? Math.round((W - w) / 2) : W - w - m;
  const y = pos === 'tl' || pos === 'tr' ? m : pos === 'c' ? Math.round((H - h) / 2) : H - h - m;
  return { x, y, w, h };
}

// ───────────────────────── 춤 동작 (avatar-dance-kit/dance.html 에서 옮김)
function makeDancer(THREE, vrm) {
  const E = new THREE.Euler();
  function rot(name, x = 0, y = 0, z = 0) {
    const n = vrm.humanoid.getNormalizedBoneNode(name); if (!n) return;
    E.set(x, y, z); n.quaternion.setFromEuler(E);
  }
  const S = Math.sin, PI = Math.PI;

  // ===== 클럽 댄스: 8박자 4구간 =====
  const V = (x, y, z) => new THREE.Vector3(x, y, z).normalize();
  const lerpN = (a, b, t) => a + (b - a) * t;
  function lerpP(A, B, t) { const o = {}; for (const k in A) { const a = A[k], b = B[k]; o[k] = Array.isArray(a) ? a.map((v, i) => lerpN(v, b[i], t)) : lerpN(a, b, t); } return o; }
  const sm = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
  function base() {
    return { hipsE: [0, 0, 0], spineE: [0, 0, 0], chestE: [0, 0, 0], neckE: [0, 0, 0], headE: [0, 0, 0], hipX: 0,
      ab: [0.2, 0.2], fw: [0.2, 0.2], kn: [0.4, 0.4],
      lU: [0.4, -0.9, 0.1], lL: [0.3, -0.9, 0.2], rU: [-0.4, -0.9, 0.1], rL: [-0.3, -0.9, 0.2], handW: 0 };
  }
  const mir = (v) => [-v[0], v[1], v[2]];
  function section(i, B) {
    const P = base(), pu = 0.5 + 0.5 * Math.cos(2 * PI * B), s1 = Math.sin(PI * B), s2 = Math.sin(PI * B / 2);
    if (i === 0) { // 바운스 그루브 + 주먹 펌프
      P.fw = [0.15 + 0.3 * pu, 0.15 + 0.3 * pu]; P.kn = [0.3 + 0.6 * pu, 0.3 + 0.6 * pu]; P.ab = [0.25, 0.25];
      P.spineE = [0.08 + 0.12 * pu, 0.22 * s1, 0]; P.hipsE = [0, -0.12 * s1, 0]; P.headE = [0.1 * pu, -0.1 * s1, 0.05 * s1];
      const al = Math.max(0, s1), ar = Math.max(0, -s1);
      const pump = (a) => { const u = [lerpN(0.4, 0.6, a), lerpN(-0.85, -0.15, a), lerpN(0.25, 0.8, a)]; const l = [lerpN(0.3, 0.1, a), lerpN(-0.9, 0.9, a), lerpN(0.3, 0.5, a)]; return [u, l]; };
      const [lu, ll] = pump(al), [ru, rl] = pump(ar); P.lU = lu; P.lL = ll; P.rU = mir(ru); P.rL = mir(rl);
    } else if (i === 1) { // 스텝 터치 + 박수
      const wL = 0.5 + 0.5 * Math.sin(PI * B / 2), c = 0.5 + 0.5 * Math.cos(PI * (B + 1));
      const st = { ab: 0.08, fw: 0.15, kn: 0.35 }, fr = { ab: 0.3, fw: 0.0, kn: 0.15 };
      P.ab = [lerpN(fr.ab, st.ab, wL), lerpN(st.ab, fr.ab, wL)]; P.fw = [lerpN(fr.fw, st.fw, wL), lerpN(st.fw, fr.fw, wL)];
      P.kn = [lerpN(fr.kn, st.kn, wL), lerpN(st.kn, fr.kn, wL)];
      P.hipX = (wL - 0.5) * 0.16; P.spineE = [0.08, 0.1 * (wL - 0.5), -(wL - 0.5) * 0.3]; P.headE = [0.05, 0, (wL - 0.5) * 0.3];
      const u = [lerpN(0.6, 0.35, c), lerpN(-0.8, -0.4, c), lerpN(0.2, 0.85, c)], l = [lerpN(0.3, -0.55, c), lerpN(-0.9, 0.1, c), lerpN(0.2, 0.85, c)];
      P.lU = u; P.lL = l; P.rU = mir(u); P.rL = mir(l);
    } else if (i === 2) { // 핸즈업 + 힙스웨이
      P.fw = [0.2 + 0.08 * pu, 0.2 + 0.08 * pu]; P.kn = [0.4 + 0.16 * pu, 0.4 + 0.16 * pu]; P.ab = [0.28, 0.28];
      P.hipX = 0.06 * s2; P.hipsE = [0, 0.28 * Math.cos(PI * B / 2), 0.14 * s2]; P.spineE = [0.04, -0.12 * Math.cos(PI * B / 2), -0.18 * s2];
      P.headE = [0, 0, 0.12 * s2];
      const sw = 0.45 * s2;
      P.lU = [0.45 + sw, 0.85, 0.15]; P.lL = [0.2 + sw, 0.95, 0.1]; P.rU = [-0.45 + sw, 0.85, 0.15]; P.rL = [-0.2 + sw, 0.95, 0.1];
    } else { // 바디 롤 + 팔 돌리기
      const ph = PI * B, cs = Math.cos(ph), sn = Math.sin(ph);
      P.fw = [0.15 + 0.25 * pu, 0.15 + 0.25 * pu]; P.kn = [0.3 + 0.5 * pu, 0.3 + 0.5 * pu]; P.ab = [0.25, 0.25];
      P.spineE = [0.28 * Math.sin(ph), 0, 0]; P.chestE = [0.28 * Math.sin(ph - 0.9), 0, 0]; P.headE = [0.25 * Math.sin(ph - 1.8), 0, 0];
      P.hipsE = [-0.18 * Math.sin(ph + 0.4), 0, 0];
      P.lU = [0.4, -0.5, 0.8]; P.rU = [-0.4, -0.5, 0.8];
      P.lL = [0.05 + 0.35 * cs, 0.1 + 0.7 * sn, 0.85]; P.rL = [-(0.05 + 0.35 * cs), 0.1 + 0.7 * sn, 0.85];
    }
    return P;
  }
  function clubParams(B) {
    const i = Math.floor(B / 8), loc = B - i * 8, t = sm(loc - 7);
    const A = section(i % 4, B); return t > 0 ? lerpP(A, section((i + 1) % 4, B), t) : A;
  }

  // ===== 살랑살랑: 상체 먼저, 골반·다리는 늦게 =====
  function sallangParams(B) {
    const P = base(), f = PI * B, pu = 0.5 + 0.5 * Math.cos(2 * PI * B);
    const sL = Math.sin(f), sHead = Math.sin(f + 0.6), wL = 0.5 + 0.5 * sL;
    P.hipX = 0.075 * Math.sin(f - 0.2);
    P.hipsE = [0, 0.14 * Math.cos(f - 0.3), 0.1 * Math.sin(f - 0.3)];
    P.spineE = [0.03, -0.1 * Math.cos(f + 0.1), -0.1 * Math.sin(f + 0.2)];
    P.chestE = [0.02 + 0.03 * pu, -0.1 * Math.cos(f + 0.4), -0.13 * Math.sin(f + 0.6)];
    P.neckE = [0, 0.08 * Math.cos(f + 0.9), 0.08 * Math.sin(f + 1.0)];
    P.headE = [0.05 * Math.sin(2 * f + 0.5), -0.18 * Math.cos(f + 1.1), 0.2 * sHead];
    P.ab = [0.13, 0.13];
    P.kn = [0.18 + 0.3 * (1 - wL) + 0.1 * pu, 0.18 + 0.3 * wL + 0.1 * pu];
    P.fw = [P.kn[0] * 0.5, P.kn[1] * 0.5];
    const sw = Math.sin(f - 0.4), sw2 = Math.sin(f - 0.9), cw = Math.cos(f - 0.4);
    P.lU = [0.36 + 0.2 * sw, -0.92, 0.1 + 0.1 * cw]; P.lL = [0.3 + 0.28 * sw2, -0.86, 0.34 + 0.12 * cw];
    P.rU = [-0.36 + 0.2 * sw, -0.92, 0.1 + 0.1 * cw]; P.rL = [-0.3 + 0.28 * sw2, -0.86, 0.34 + 0.12 * cw];
    P.handW = 0.35 * Math.sin(2 * f - 0.8);
    return P;
  }

  // ===== 기본 댄스+ : 팔 번갈아 올리기 + 시간차 =====
  const mixV = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  function basicPlus(B) {
    const P = base(), f = PI * B / 2, pu = 0.5 + 0.5 * Math.cos(2 * PI * B);
    const a = Math.sin(f), b = -a, aL = Math.sin(f - 0.5), bL = -aL;
    const ga = sm(Math.max(0, a)), gb = sm(Math.max(0, b)), gaL = sm(Math.max(0, aL)), gbL = sm(Math.max(0, bL));
    P.lU = mixV([0.36, -0.92, 0.1], [0.3, 0.9, 0.2], ga); P.lL = mixV([0.3, -0.86, 0.34], [-0.25, 0.95, 0.25], gaL);
    const ru = mixV([0.36, -0.92, 0.1], [0.3, 0.9, 0.2], gb), rl = mixV([0.3, -0.86, 0.34], [-0.25, 0.95, 0.25], gbL);
    P.rU = mir(ru); P.rL = mir(rl);
    const sU = Math.sin(f - 0.9);
    P.chestE = [0.03 - 0.05 * Math.max(ga, gb) + 0.04 * pu, -0.14 * Math.cos(f - 0.8), -0.14 * sU];
    const up = Math.max(ga, gb), bnc = 0.42 * pu + 0.16 * (1 - up);
    P.spineE = [0.03 + 0.05 * pu - 0.06 * up, -0.1 * Math.cos(f - 0.5), -0.08 * Math.sin(f - 0.5)];
    P.hipsE = [0, 0.16 * Math.cos(f - 0.2), 0.08 * Math.sin(f - 0.2)];
    P.hipX = 0.07 * Math.sin(f - 0.2);
    P.neckE = [0, 0.06 * Math.cos(f), 0.06 * Math.sin(f)];
    P.headE = [0.06 * Math.sin(2 * f + 0.4), -0.12 * Math.cos(f + 0.3), 0.16 * Math.sin(f + 0.4)];
    const wL = 0.5 + 0.5 * Math.sin(f - 1.3);
    P.ab = [0.2, 0.2]; P.kn = [0.2 + 0.2 * (1 - wL) + bnc, 0.2 + 0.2 * wL + bnc]; P.fw = [P.kn[0] * 0.55, P.kn[1] * 0.55];
    P.handW = 0.4 * Math.sin(2 * f - 0.8);
    return P;
  }
  // ===== 웨이브+ : 팔이 물결처럼 이어지는 동작 =====
  function wavePlus(B) {
    const P = base(), g = PI * B / 2, pu = 0.5 + 0.5 * Math.cos(2 * PI * B);
    const arm = (ph) => { const tu = 0.1 + 0.95 * Math.sin(g + ph), tl = 0.2 + 1.0 * Math.sin(g + ph - 0.9);
      return [[Math.cos(tu), Math.sin(tu), 0.12], [Math.cos(tl), Math.sin(tl), 0.12 + 0.25 * Math.cos(g + ph - 0.9)]]; };
    const [lu, ll] = arm(0), [ru, rl] = arm(PI);
    P.lU = lu; P.lL = ll; P.rU = mir(ru); P.rL = mir(rl);
    P.handW = 0.5 * Math.sin(2 * g - 1.6);
    P.chestE = [0.03, -0.12 * Math.cos(g - 0.5), -0.15 * Math.sin(g - 0.3)];
    P.spineE = [0.03, -0.08 * Math.cos(g - 0.2), -0.1 * Math.sin(g - 0.1)];
    P.hipsE = [0, 0.18 * Math.cos(g - 0.1), 0.08 * Math.sin(g - 0.1)];
    P.hipX = 0.08 * Math.sin(g - 0.1);
    P.neckE = [0, 0.07 * Math.cos(g + 0.2), 0.07 * Math.sin(g + 0.2)];
    P.headE = [0.05 * Math.sin(2 * g + 0.3), -0.14 * Math.cos(g + 0.4), 0.18 * Math.sin(g + 0.5)];
    const wL = 0.5 + 0.5 * Math.sin(g - 1.0);
    const bnc = 0.36 * pu + 0.12 * (0.5 + 0.5 * Math.sin(2 * g));
    P.ab = [0.2, 0.2]; P.kn = [0.2 + 0.22 * (1 - wL) + bnc, 0.2 + 0.22 * wL + bnc]; P.fw = [P.kn[0] * 0.55, P.kn[1] * 0.55];
    P.spineE[0] = 0.03 + 0.05 * pu;
    return P;
  }
  const PFN = { 3: clubParams, 4: sallangParams, 5: basicPlus, 6: wavePlus };
  let LT = 0, LS = 0;
  const qE = (e) => new THREE.Quaternion().setFromEuler(new THREE.Euler(e[0], e[1], e[2]));
  const X1 = new THREE.Vector3(1, 0, 0), XM = new THREE.Vector3(-1, 0, 0), YM = new THREE.Vector3(0, -1, 0);
  const arcQ = (a, b) => new THREE.Quaternion().setFromUnitVectors(a, b);

  function clubPose(B, time, style) {
    const h = vrm.humanoid, nd = (n) => h.getNormalizedBoneNode(n);
    const hips = nd('hips'); if (!hips.userData.rest) hips.userData.rest = hips.position.clone();
    if (!LT) { vrm.scene.updateMatrixWorld(true); const p = (n) => nd(n).getWorldPosition(new THREE.Vector3());
      LT = p('leftUpperLeg').distanceTo(p('leftLowerLeg')); LS = p('leftLowerLeg').distanceTo(p('leftFoot')); }
    const r0 = hips.userData.rest, P = PFN[style](B);
    const G = {};
    const setW = (n, par, qw) => { G[n] = qw.clone(); nd(n).quaternion.copy(par ? G[par].clone().invert().multiply(qw) : qw); };
    setW('hips', null, qE(P.hipsE));
    setW('spine', 'hips', G.hips.clone().multiply(qE(P.spineE)));
    setW('chest', 'spine', G.spine.clone().multiply(qE(P.chestE)));
    setW('neck', 'chest', G.chest.clone().multiply(qE(P.neckE)));
    setW('head', 'neck', G.neck.clone().multiply(qE(P.headE)));
    for (const [side, ax, U, L] of [['left', X1, P.lU, P.lL], ['right', XM, P.rU, P.rL]]) {
      const qu = arcQ(ax, V(...U)), ql = arcQ(ax, V(...L));
      setW(side + 'UpperArm', 'chest', G.chest.clone().multiply(qu));
      setW(side + 'LowerArm', side + 'UpperArm', G.chest.clone().multiply(ql));
      setW(side + 'Hand', side + 'LowerArm', G[side + 'LowerArm'].clone().multiply(qE([0, 0, (side === 'left' ? 1 : -1) * P.handW])));
    }
    let down = 0; const yaw = qE([0, P.hipsE[1], 0]);
    [['left', 1, 0], ['right', -1, 1]].forEach(([side, sg, k]) => {
      const ab = P.ab[k], fw = P.fw[k], kn = P.kn[k];
      const td = V(sg * Math.sin(ab) * Math.cos(fw), -Math.cos(ab) * Math.cos(fw), Math.sin(fw));
      const sd = V(sg * Math.sin(ab) * 0.3, -Math.cos(fw - kn), Math.sin(fw - kn));
      setW(side + 'UpperLeg', 'hips', G.hips.clone().multiply(arcQ(YM, td)));
      setW(side + 'LowerLeg', side + 'UpperLeg', G.hips.clone().multiply(arcQ(YM, sd)));
      setW(side + 'Foot', side + 'LowerLeg', yaw);
      down = Math.max(down, -(LT * td.y + LS * sd.y));
    });
    hips.position.set(r0.x + P.hipX, (r0.y - (LT + LS)) + down, r0.z);
    const em = vrm.expressionManager; if (em) { em.setValue('happy', 0.7); em.setValue('blink', (((time % 3.2) + 3.2) % 3.2) < 0.12 ? 1 : 0); }
  }

  return function pose(B, time, style) {
    if (style >= 3) return clubPose(B, time, style);
    const ph = B * PI;                 // 1박 = PI
    const h = vrm.humanoid;
    const hips = h.getNormalizedBoneNode('hips');
    const bounce = Math.abs(S(ph)) * (style === 2 ? 0.12 : 0.045);
    if (!hips.userData.rest) hips.userData.rest = hips.position.clone(); const r0 = hips.userData.rest; hips.position.set(r0.x + S(ph * 0.5) * 0.05, r0.y + bounce, r0.z);

    let lUA = [0, 0, -1.2], rUA = [0, 0, 1.2], lLA = [0, 0, 0], rLA = [0, 0, 0];
    let spineY = S(ph * 0.5) * 0.18, spineZ = S(ph * 0.5) * 0.06, headZ = S(ph * 0.5 + 0.6) * 0.1, headX = S(ph) * 0.05;
    let hipsY = S(ph * 0.5) * 0.22, hipsZ = -S(ph * 0.5) * 0.05;
    let lUL = [S(ph * 0.5) * 0.12 + 0.05, 0, -0.04], rUL = [-S(ph * 0.5) * 0.12 + 0.05, 0, 0.04];
    let lLL = [Math.max(0, S(ph * 0.5)) * 0.5, 0, 0], rLL = [Math.max(0, -S(ph * 0.5)) * 0.5, 0, 0];

    if (style === 0) { // 기본: 양팔 번갈아 올렸다 내리기
      const a = S(ph * 0.5), b = -a;
      lUA = [0.3 * S(ph), 0.2, -1.2 + Math.max(0, a) * 2.0]; lLA = [0, -0.2 - Math.max(0, a) * 0.9, 0];
      rUA = [0.3 * S(ph), -0.2, 1.2 - Math.max(0, b) * 2.0]; rLA = [0, 0.2 + Math.max(0, b) * 0.9, 0];
    } else if (style === 1) { // 웨이브: 양팔 물결
      lUA = [0.2, 0.3, -0.35 + S(ph * 0.5) * 0.5]; lLA = [0, -1.1 + S(ph * 0.5 + 0.8) * 0.5, S(ph) * 0.35];
      rUA = [0.2, -0.3, 0.35 + S(ph * 0.5 + PI) * 0.5]; rLA = [0, 1.1 + S(ph * 0.5 + PI + 0.8) * 0.5, S(ph) * -0.35];
      lUA[2] = -0.9 + S(ph * 0.5) * 0.9; rUA[2] = 0.9 + S(ph * 0.5 + PI) * 0.9;
      spineY *= 1.4; hipsY *= 1.2;
    } else { // 점프: 두 팔 번쩍
      const up = Math.max(0, S(ph));
      lUA = [0, 0, -1.2 + up * 2.5]; rUA = [0, 0, 1.2 - up * 2.5]; lLA = [0, -0.1, 0]; rLA = [0, 0.1, 0];
      lUL = [-up * 0.5, 0, -0.05]; rUL = [-up * 0.5, 0, 0.05]; lLL = [up * 0.9, 0, 0]; rLL = [up * 0.9, 0, 0];
      spineY *= 0.4; hipsY *= 0.4;
    }
    rot('hips', 0, hipsY, hipsZ);
    rot('spine', 0.03 + S(ph) * 0.03, spineY, spineZ);
    rot('chest', 0, spineY * 0.6, spineZ * 0.6);
    rot('neck', 0, -spineY * 0.4, headZ * 0.4);
    rot('head', headX, -spineY * 0.5, headZ);
    rot('leftUpperArm', ...lUA); rot('rightUpperArm', ...rUA);
    rot('leftLowerArm', ...lLA); rot('rightLowerArm', ...rLA);
    rot('leftUpperLeg', ...lUL); rot('rightUpperLeg', ...rUL);
    rot('leftLowerLeg', ...lLL); rot('rightLowerLeg', ...rLL);
    rot('leftHand', 0, 0, S(ph) * 0.2); rot('rightHand', 0, 0, -S(ph) * 0.2);
    const em = vrm.expressionManager;
    if (em) { em.setValue('happy', 0.55 + 0.2 * S(ph * 0.5)); em.setValue('blink', (((time % 3.2) + 3.2) % 3.2) < 0.12 ? 1 : 0); }
  };
}
