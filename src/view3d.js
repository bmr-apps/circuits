// 3D 실험실 — Three.js 로 작업대 위의 부품과 도선, 흐르는 전류를 그린다.
// 2D 좌표(1000×640)를 작업대 좌표로 옮겨 쓰므로 2D 배선과 같은 회로를 본다.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { boardDef } from './boards.js';
import { PARTS, LED_COLORS } from './parts.js';
import { pinsOf, pinDef, partById, netMap } from './circuit.js';

const SCALE = 40;          // 2D px → 3D 단위
const CX = 500, CY = 320;  // 2D 화면 가운데
const PIN_Y = 0.16;

const C = {
  ink: 0x101010, paper: 0xfffdf6, yellow: 0xffdc1a, blue: 0x0abbee, green: 0x02c245,
  red: 0xff5a4d, teal: 0x0f8a72, gray: 0xd8d3c2, steel: 0xc9ced6, dark: 0x232323,
};

export function webglAvailable() {
  try {
    const cv = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && Boolean(cv.getContext('webgl2') || cv.getContext('webgl')));
  } catch {
    return false;
  }
}

const wx = (x) => (x - CX) / SCALE;
const wz = (y) => (y - CY) / SCALE;

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0.04, flatShading: true, ...opts });
}

function outlineOf(geo, color = C.ink) {
  return new THREE.LineSegments(new THREE.EdgesGeometry(geo, 24), new THREE.LineBasicMaterial({ color }));
}

// 네오브루탈리즘 느낌: 채운 상자 + 검은 테두리
function box(w, h, d, color, line = true) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const grp = new THREE.Group();
  grp.add(new THREE.Mesh(geo, mat(color)));
  if (line) grp.add(outlineOf(geo));
  return grp;
}

function cyl(r1, r2, h, color, seg = 16) {
  const geo = new THREE.CylinderGeometry(r1, r2, h, seg);
  const grp = new THREE.Group();
  grp.add(new THREE.Mesh(geo, mat(color)));
  grp.add(outlineOf(geo));
  return grp;
}

function pinPoint(part, pin) {
  const rot = ((part.rot || 0) * Math.PI) / 180;
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const lx = pin.x * cos - pin.y * sin;
  const ly = pin.x * sin + pin.y * cos;
  return new THREE.Vector3(wx(part.x + lx), PIN_Y, wz(part.y + ly));
}

// 작업대용 모눈 천 — 1단위 모눈, 5단위마다 굵은 선
function benchTexture(anisotropy) {
  const S = 512, N = 10, cell = S / N;
  const cv = document.createElement('canvas');
  cv.width = S; cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = '#f6efdc';
  g.fillRect(0, 0, S, S);
  g.strokeStyle = '#ddd0ae';
  g.lineWidth = 2;
  for (let i = 1; i < N; i++) {
    g.beginPath();
    g.moveTo(i * cell, 0); g.lineTo(i * cell, S);
    g.moveTo(0, i * cell); g.lineTo(S, i * cell);
    g.stroke();
  }
  g.strokeStyle = '#bfae85';
  g.lineWidth = 5;
  for (const i of [0, 5, 10]) {
    g.beginPath();
    g.moveTo(i * cell, 0); g.lineTo(i * cell, S);
    g.moveTo(0, i * cell); g.lineTo(S, i * cell);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 6);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (anisotropy) tex.anisotropy = anisotropy;
  return tex;
}

/* ── 글자 배지(스프라이트) ────────────────────────────── */
function textTexture(text, size = 42) {
  const cv = document.createElement('canvas');
  const ctx = cv.getContext('2d');
  const font = `800 ${size}px "Pretendard Variable", Pretendard, system-ui, sans-serif`;
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + 34;
  const h = size + 26;
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  g.font = font;
  g.fillStyle = '#fffdf6';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = '#101010';
  g.lineWidth = 6;
  g.strokeRect(3, 3, w - 6, h - 6);
  g.fillStyle = '#101010';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 2);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  return { tex, aspect: w / h };
}

function makeLabel(text) {
  const { tex, aspect } = textTexture(text);
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
  const h = 0.52;
  spr.scale.set(h * aspect, h, 1);
  spr.renderOrder = 20;
  return spr;
}

function setLabel(spr, text) {
  const old = spr.material.map;
  if (old) old.dispose();
  const { tex, aspect } = textTexture(text);
  spr.material.map = tex;
  spr.material.needsUpdate = true;
  const h = 0.52;
  spr.scale.set(h * aspect, h, 1);
}

/* ── 부품 모양 ────────────────────────────────────────── */
function buildPart(part) {
  const g = new THREE.Group();
  const dyn = {};
  const isBoard = part.type === 'board';
  const def = isBoard ? boardDef(part.board) : PARTS[part.type];
  if (!def) return null;
  const W = (def.w || 60) / SCALE;
  const D = (def.h || 60) / SCALE;
  const props = part.props || {};

  switch (part.type) {
    case 'board': {
      const uno = part.board === 'uno';
      const base = box(W, 0.34, D, uno ? C.teal : 0x223c60);
      base.position.y = 0.17;
      g.add(base);
      const chip = box(W * 0.3, 0.16, D * 0.28, C.dark);
      chip.position.set(-W * 0.05, 0.42, 0);
      g.add(chip);
      const usb = box(W * 0.15, 0.2, D * 0.15, 0xd9d4c4);
      usb.position.set(W * 0.3, 0.43, uno ? -D * 0.2 : D * 0.3);
      g.add(usb);
      for (const pin of pinsOf(part)) {
        const hd = box(0.2, 0.16, 0.2, C.ink, false);
        hd.position.set(pin.x / SCALE, 0.42, pin.y / SCALE);
        const cap = box(0.13, 0.05, 0.13, 0xf0c419, false);
        cap.position.y = 0.09;
        hd.add(cap);
        g.add(hd);
      }
      const lampMat = new THREE.MeshStandardMaterial({ color: 0x7a1f1f, emissive: 0x7a1f1f, emissiveIntensity: 0.2, roughness: 0.5 });
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.24), lampMat);
      led.position.set(uno ? -W * 0.62 : -W * 0.3, 0.42, uno ? -D * 0.45 : -D * 0.45);
      g.add(led);
      dyn.kind = 'board';
      dyn.ledMat = lampMat;
      dyn.badge = () => (uno ? 'Arduino Uno R3' : 'ESP32 DevKit');
      break;
    }
    case 'battery': {
      const body = box(W * 0.84, 0.86, D * 0.72, C.yellow);
      body.position.y = 0.55;
      g.add(body);
      const band = box(W * 0.86, 0.2, D * 0.74, C.ink, false);
      band.position.y = 0.95;
      g.add(band);
      const plus = cyl(0.11, 0.11, 0.24, C.ink, 10);
      plus.rotation.z = Math.PI / 2;
      plus.position.set(W * 0.5, 0.9, 0);
      g.add(plus);
      const minus = box(0.16, 0.16, 0.3, C.steel);
      minus.position.set(-W * 0.5, 0.9, 0);
      g.add(minus);
      dyn.kind = 'battery';
      dyn.badge = () => Number(props.voltage ?? 3) + ' V';
      break;
    }
    case 'switch': {
      const base = box(W * 0.86, 0.24, D * 0.6, C.gray);
      base.position.y = 0.16;
      g.add(base);
      const pivot = box(0.5, 0.16, 0.3, C.red);
      pivot.position.set(0, 0.4, 0);
      g.add(pivot);
      const lever = new THREE.Group();
      const bar = box(W * 0.72, 0.14, 0.2, 0xe8463b);
      bar.position.set(W * 0.3, 0, 0);
      lever.add(bar);
      const knob = box(0.22, 0.22, 0.26, C.ink);
      knob.position.set(W * 0.62, 0, 0);
      lever.add(knob);
      lever.position.set(-W * 0.3, 0.5, 0);
      g.add(lever);
      dyn.kind = 'switch';
      dyn.lever = lever;
      dyn.badge = () => (props.on ? '닫힘 · ON' : '열림 · OFF');
      break;
    }
    case 'lamp': {
      const socket = cyl(0.32, 0.36, 0.4, C.steel);
      socket.position.y = 0.2;
      g.add(socket);
      const glassMat = new THREE.MeshStandardMaterial({ color: 0xefe9d8, transparent: true, opacity: 0.55, roughness: 0.2, emissive: 0xffe22e, emissiveIntensity: 0 });
      const glass = new THREE.Mesh(new THREE.SphereGeometry(0.52, 18, 14), glassMat);
      glass.position.y = 0.92;
      g.add(glass);
      const coreMat = new THREE.MeshBasicMaterial({ color: 0xfff0a0, transparent: true, opacity: 0.15 });
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 12), coreMat);
      core.position.y = 0.92;
      g.add(core);
      dyn.kind = 'lamp';
      dyn.glowMat = glassMat;
      dyn.coreMat = coreMat;
      dyn.badge = () => (dyn.mA || 0) > 0.2 ? dyn.mA.toFixed(0) + ' mA' : '전구';
      break;
    }
    case 'led': {
      const col = new THREE.Color((LED_COLORS[props.color] || LED_COLORS.red).on);
      const off = new THREE.Color((LED_COLORS[props.color] || LED_COLORS.red).off);
      const bodyMat = new THREE.MeshStandardMaterial({ color: off, emissive: col, emissiveIntensity: 0.15, roughness: 0.5 });
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.3, 14), bodyMat);
      body.position.y = 0.42;
      g.add(body);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), bodyMat);
      dome.position.y = 0.57;
      g.add(dome);
      const base = box(0.56, 0.1, 0.34, C.ink, false);
      base.position.y = 0.24;
      g.add(base);
      dyn.kind = 'led';
      dyn.ledMat = bodyMat;
      dyn.badge = () => (dyn.mA || 0) > 0.2 ? dyn.mA.toFixed(1) + ' mA' : '0 mA';
      break;
    }
    case 'resistor': {
      const body = cyl(0.19, 0.19, W * 0.62, 0xf0e6c8, 14);
      body.rotation.z = Math.PI / 2;
      body.position.y = 0.32;
      g.add(body);
      const bands = [0x111111, 0xf0f0f0, 0xe0342b, 0xe8b400];
      bands.forEach((c, i) => {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 14), mat(c, { flatShading: false }));
        b.rotation.z = Math.PI / 2;
        b.position.set(W * 0.16 + i * 0.09, 0.32, 0);
        g.add(b);
      });
      for (const s of [-1, 1]) {
        const lead = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, W * 0.18, 8), mat(C.steel));
        lead.rotation.z = Math.PI / 2;
        lead.position.set(s * W * 0.4, PIN_Y, 0);
        g.add(lead);
      }
      const v = Number(props.value) || 220;
      dyn.kind = 'resistor';
      dyn.badge = () => (v >= 1000 ? v / 1000 + ' kΩ' : v + ' Ω');
      break;
    }
    case 'button': {
      const base = box(W * 0.8, 0.26, D * 0.62, C.gray);
      base.position.y = 0.17;
      g.add(base);
      const cap = cyl(0.34, 0.34, 0.2, 0xf4efe1, 16);
      cap.position.y = 0.5;
      g.add(cap);
      const dot = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.06, 12), mat(0x666666));
      dot.position.y = 0.62;
      cap.add(dot);
      dyn.kind = 'button';
      dyn.cap = cap;
      dyn.badge = () => (props.pressed ? '눌림' : '누르기');
      break;
    }
    case 'buzzer': {
      const body = cyl(0.44, 0.44, 0.5, 0x2b2b2b);
      body.position.y = 0.32;
      g.add(body);
      const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 12), mat(0x666666));
      hole.position.y = 0.6;
      g.add(hole);
      dyn.kind = 'buzzer';
      dyn.body = body;
      dyn.badge = () => (dyn.mA || 0) > 1 ? '♪ ' + dyn.mA.toFixed(0) + ' mA' : '부저';
      break;
    }
    case 'servo': {
      const body = box(W * 0.66, 0.6, D * 0.6, 0x2f6f8f);
      body.position.y = 0.4;
      g.add(body);
      const armPivot = new THREE.Group();
      armPivot.position.set(0, 0.78, 0);
      const arm = box(0.9, 0.1, 0.16, 0xf4efe1);
      arm.position.x = 0.4;
      armPivot.add(arm);
      g.add(armPivot);
      dyn.kind = 'servo';
      dyn.arm = armPivot;
      dyn.badge = () => (Math.round(dyn.angle || 0)) + '°';
      break;
    }
    case 'pot': {
      const body = box(W * 0.7, 0.4, D * 0.6, 0x2f6f5f);
      body.position.y = 0.3;
      g.add(body);
      const knob = cyl(0.28, 0.28, 0.14, 0xf4efe1, 16);
      knob.position.y = 0.56;
      g.add(knob);
      const mark = box(0.28, 0.06, 0.07, C.ink, false);
      mark.position.set(0.12, 0.64, 0);
      knob.add(mark);
      dyn.kind = 'pot';
      dyn.knob = knob;
      dyn.badge = () => (Number(props.pos ?? 50)) + '%';
      break;
    }
    case 'ldr': {
      const base = box(W * 0.7, 0.2, D * 0.7, 0xf6f0c9);
      base.position.y = 0.14;
      g.add(base);
      const eye = cyl(0.3, 0.3, 0.12, 0xf6f0c9, 16);
      eye.position.y = 0.3;
      g.add(eye);
      const slit = box(0.36, 0.04, 0.08, 0xc98a00, false);
      slit.position.y = 0.37;
      g.add(slit);
      dyn.kind = 'ldr';
      dyn.badge = () => Number(props.lux ?? 50) + '%';
      break;
    }
    case 'hcsr04': {
      const base = box(W * 0.86, 0.5, D * 0.6, 0x1f5f8b);
      base.position.y = 0.32;
      g.add(base);
      for (const s of [-1, 1]) {
        const eye = cyl(0.3, 0.3, 0.22, C.steel, 16);
        eye.rotation.x = Math.PI / 2;
        eye.position.set(s * W * 0.22, 0.36, D * 0.3);
        g.add(eye);
        const pupil = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.24, 12), mat(0x8a929c));
        pupil.rotation.x = Math.PI / 2;
        pupil.position.set(s * W * 0.22, 0.36, D * 0.32);
        g.add(pupil);
      }
      dyn.kind = 'hcsr04';
      dyn.badge = () => Number(props.dist ?? 30) + ' cm';
      break;
    }
    case 'dht': {
      const body = box(W * 0.7, 0.7, D * 0.5, 0xdfe6ee);
      body.position.y = 0.4;
      g.add(body);
      for (let i = 0; i < 5; i++) {
        const line = box(W * 0.66, 0.02, 0.05, 0xa9b4c0, false);
        line.position.set(0, 0.35 + i * 0.1, -D * 0.26);
        g.add(line);
      }
      dyn.kind = 'dht';
      dyn.badge = () => Number(props.temp ?? 24) + '℃';
      break;
    }
    case 'soil': {
      const body = box(W * 0.68, 0.6, D * 0.42, 0x1f6f4f);
      body.position.y = 0.4;
      g.add(body);
      for (const s of [-1, 1]) {
        const prong = box(0.09, 0.7, 0.09, C.steel);
        prong.position.set(s * W * 0.2, 0.2, 0);
        g.add(prong);
      }
      dyn.kind = 'soil';
      dyn.badge = () => Number(props.moisture ?? 40) + '%';
      break;
    }
    case 'lcd':
    case 'oled': {
      const isLcd = part.type === 'lcd';
      const body = box(W * 0.94, 0.5, D * 0.9, isLcd ? 0x1f5f3f : 0x12408f);
      body.position.y = 0.3;
      g.add(body);
      const scr = box(W * 0.8, 0.06, D * 0.66, 0x0b3b22, false);
      scr.position.y = 0.57;
      g.add(scr);
      dyn.kind = 'display';
      dyn.badge = () => (isLcd ? 'LCD 16×2' : 'OLED');
      break;
    }
    default: {
      const body = box(W * 0.8, 0.5, D * 0.8, C.gray);
      body.position.y = 0.32;
      g.add(body);
      dyn.kind = 'part';
      dyn.badge = () => def.name || part.type;
    }
  }

  // 핀 발(작은 금속 기둥) — 보드는 자체 헤더가 있어 생략
  if (part.type !== 'board') {
    for (const pin of pinsOf(part)) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.26, 8), mat(0xb0b6bf));
      post.position.set(pin.x / SCALE, PIN_Y, pin.y / SCALE);
      g.add(post);
    }
  }
  return { group: g, dyn };
}

/* ── 3D 실험실 ────────────────────────────────────────── */
export class View3D {
  constructor(host, opts) {
    this.host = host;
    this.opts = opts || {};
    this.ok = false;
    this.dirty = true;
    this.active = false;
    this.raf = 0;
    this.dyn = new Map();
    this.badges = new Map();
    this.particles = [];
    this.time = 0;
    this.last = 0;
    this.down = null;
    this.resizeObs = null;
    try {
      this.init();
      this.ok = true;
    } catch (err) {
      console.warn('3D를 시작하지 못했어요', err);
      this.ok = false;
    }
  }

  init() {
    const canvas = this.host.querySelector('canvas');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xf4efe1);
    this.camera = new THREE.PerspectiveCamera(45, 1.6, 0.1, 300);
    this.camera.position.set(0, 13, 15);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.09;
    this.controls.maxPolarAngle = Math.PI * 0.492;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 46;
    this.controls.target.set(0, 0, 0);

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xcfc6ae, 1.15));
    const key = new THREE.DirectionalLight(0xffffff, 1.45);
    key.position.set(7, 15, 9);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xffffff, 0.45);
    fill.position.set(-9, 8, -8);
    this.scene.add(fill);

    const benchTex = benchTexture(this.renderer.capabilities.getMaxAnisotropy());
    const bench = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 60),
      new THREE.MeshStandardMaterial({ map: benchTex, color: 0xffffff, roughness: 1 }),
    );
    bench.rotation.x = -Math.PI / 2;
    bench.position.y = 0;
    this.scene.add(bench);

    this.partGroup = new THREE.Group();
    this.wireGroup = new THREE.Group();
    this.scene.add(this.partGroup, this.wireGroup);

    this.renderer.domElement.addEventListener('pointerdown', (e) => { this.down = { x: e.clientX, y: e.clientY }; });
    this.renderer.domElement.addEventListener('pointerup', (e) => this.clicked(e));

    if (typeof ResizeObserver === 'function') {
      this.resizeObs = new ResizeObserver(() => this.resize());
      this.resizeObs.observe(this.host);
    }
    this.resize();
    this.rebuild();
  }

  resize() {
    if (!this.renderer) return;
    const w = Math.max(120, this.host.clientWidth || 600);
    const h = Math.max(120, this.host.clientHeight || 380);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  markDirty() { this.dirty = true; }

  resume() {
    if (!this.ok) return;
    this.active = true;
    this.resize();
    this.start();
  }

  pause() {
    this.active = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  start() {
    if (this.raf || !this.ok || !this.active) return;
    this.last = performance.now();
    const tick = (ts) => {
      if (!this.active) { this.raf = 0; return; }
      this.raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (ts - this.last) / 1000);
      this.last = ts;
      if (this.dirty) this.rebuild();
      if (!this.controls) return;
      this.controls.update();
      this.update(dt);
      this.renderer.render(this.scene, this.camera);
    };
    this.raf = requestAnimationFrame(tick);
  }

  disposeGroup(group) {
    group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m.map && m.map.isCanvasTexture) m.map.dispose();
          m.dispose();
        }
      }
    });
    group.clear();
  }

  rebuild() {
    if (!this.scene) return;
    this.dirty = false;
    for (const p of this.particles) if (p.mesh) p.mesh.visible = false;
    this.particles = [];
    this.disposeGroup(this.partGroup);
    this.disposeGroup(this.wireGroup);
    this.dyn.clear();
    for (const [, b] of this.badges) {
      if (!b.sprite) continue;
      b.sprite.parent?.remove(b.sprite);
      b.sprite.material.map?.dispose();
      b.sprite.material.dispose();
    }
    this.badges.clear();

    const c = this.opts.getCircuit?.();
    if (!c) return;
    const an = this.opts.getAnalysis?.() || null;

    for (const part of c.parts) {
      const built = buildPart(part);
      if (!built) continue;
      built.group.position.x = wx(part.x);
      built.group.position.z = wz(part.y);
      built.group.userData.partId = part.id;
      built.group.userData.type = part.type;
      built.group.traverse((o) => { o.userData.partId = part.id; o.userData.type = part.type; });
      this.partGroup.add(built.group);
      this.dyn.set(part.id, built.dyn);
      if (built.dyn.badge) {
        const text = built.dyn.badge();
        const spr = makeLabel(text);
        const def = part.type === 'board' ? boardDef(part.board) : PARTS[part.type];
        const top = def ? (def.h || 60) / SCALE / 2 : 1;
        spr.position.set(wx(part.x), Math.max(1.1, top + 0.55), wz(part.y));
        this.scene.add(spr);
        this.badges.set(part.id, { sprite: spr, text });
      }
    }

    // 도선 + 전류 구슬
    const beadGeo = new THREE.SphereGeometry(0.1, 8, 6);
    for (const w of c.wires) {
      const a = partById(c, w.from.part);
      const b = partById(c, w.to.part);
      if (!a || !b) continue;
      const da = pinDef(a, w.from.pin);
      const db = pinDef(b, w.to.pin);
      if (!da || !db) continue;
      const pa = pinPoint(a, da);
      const pb = pinPoint(b, db);
      const mid = new THREE.Vector3().addVectors(pa, pb).multiplyScalar(0.5);
      const dx = pb.x - pa.x, dz = pb.z - pa.z;
      const len = Math.hypot(dx, dz) || 1;
      const off = Math.min(1.7, Math.max(0.3, len * 0.2));
      mid.x += (-dz / len) * off;
      mid.z += (dx / len) * off;
      mid.y = 0.55 + Math.min(2.2, len * 0.1);
      const curve = new THREE.QuadraticBezierCurve3(pa, mid, pb);
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 28, 0.05, 7, false),
        new THREE.MeshStandardMaterial({ color: new THREE.Color(w.color || '#111111'), roughness: 0.6 }),
      );
      this.wireGroup.add(tube);

      const beadMat = new THREE.MeshBasicMaterial({ color: 0xffe95e });
      const count = Math.max(3, Math.min(9, Math.round(curve.getLength() * 1.2)));
      for (let i = 0; i < count; i++) {
        const bead = new THREE.Mesh(beadGeo, beadMat);
        bead.visible = false;
        this.wireGroup.add(bead);
        this.particles.push({ curve, mesh: bead, phase: i / count, speed: 0.3, active: false, wireId: w.id });
      }
    }

    // 전류가 흐르는 도선 표시
    if (an?.liveNets?.size) {
      const nm = netMap(c);
      for (const p of this.particles) {
        const w = c.wires.find((x) => x.id === p.wireId);
        if (!w) continue;
        const a = partById(c, w.from.part);
        const b = partById(c, w.to.part);
        if (!a || !b) continue;
        p.active = an.liveNets.has(nm.find(nm.key(a.id, w.from.pin))) || an.liveNets.has(nm.find(nm.key(b.id, w.to.pin)));
      }
    }
    this.frameAll();
  }

  update(dt) {
    const c = this.opts.getCircuit?.();
    if (!c) return;
    const st = this.opts.getState;
    this.time += dt;

    for (const part of c.parts) {
      const d = this.dyn.get(part.id);
      if (!d) continue;
      const s = st ? st(part) : {};
      const mA = (s.current || 0) * 1000;
      d.mA = mA;
      if (d.kind === 'led') {
        const lit = Math.min(1, (s.lit || 0) / 255);
        d.ledMat.emissiveIntensity = 0.12 + lit * 2.4;
        d.ledMat.color.set(lit > 0.05 ? (LED_COLORS[part.props?.color] || LED_COLORS.red).on : (LED_COLORS[part.props?.color] || LED_COLORS.red).off);
      } else if (d.kind === 'lamp') {
        const glow = Math.min(1, (s.lit || 0) / 255);
        d.glowMat.emissiveIntensity = glow * 1.6;
        d.glowMat.opacity = 0.42 + glow * 0.4;
        d.coreMat.opacity = 0.12 + glow * 0.75;
      } else if (d.kind === 'switch') {
        const target = part.props?.on ? 0 : -0.62;
        d.lever.rotation.z += (target - d.lever.rotation.z) * Math.min(1, dt * 14);
      } else if (d.kind === 'button') {
        const target = part.props?.pressed ? 0.42 : 0.5;
        d.cap.position.y += (target - d.cap.position.y) * Math.min(1, dt * 16);
      } else if (d.kind === 'buzzer') {
        const on = s.tone;
        const pulse = on ? 1 + Math.sin(this.time * 26) * 0.06 : 1;
        d.body.scale.set(pulse, 1, pulse);
      } else if (d.kind === 'servo') {
        const a = ((Number(s.angle) || 0) * Math.PI) / 180;
        d.arm.rotation.y += (a - d.arm.rotation.y) * Math.min(1, dt * 6);
      } else if (d.kind === 'pot') {
        d.knob.rotation.y = ((Number(part.props?.pos ?? 50) / 100) * Math.PI * 2) - Math.PI;
      } else if (d.kind === 'board') {
        const on = Boolean(s.pin13);
        d.ledMat.emissiveIntensity = on ? 2.4 : 0.12;
        d.ledMat.color.set(on ? 0xff2d2d : 0x7a1f1f);
      }
      const b = this.badges.get(part.id);
      if (b && d.badge) {
        const text = d.badge();
        if (text && text !== b.text) {
          b.text = text;
          setLabel(b.sprite, text);
        }
      }
    }

    for (const p of this.particles) {
      if (!p.active) { p.mesh.visible = false; continue; }
      p.mesh.visible = true;
      const t = (p.phase + this.time * p.speed) % 1;
      p.curve.getPoint(t, p.mesh.position);
    }
  }

  clicked(e) {
    if (!this.down) return;
    const dx = e.clientX - this.down.x, dy = e.clientY - this.down.y;
    this.down = null;
    if (dx * dx + dy * dy > 64) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const hits = ray.intersectObjects(this.partGroup.children, true);
    if (!hits.length) {
      this.opts.onSelect?.(null);
      return;
    }
    const id = hits[0].object.userData.partId;
    if (!id) return;
    const part = partById(this.opts.getCircuit?.(), id);
    if (!part) return;
    this.opts.onSelect?.({ kind: 'part', id });
    if (part.type === 'switch' || part.type === 'button') this.opts.onToggle?.(part);
  }

  frameAll() {
    const c = this.opts.getCircuit?.();
    if (!c || !this.controls) return;
    const box3 = new THREE.Box3();
    for (const part of c.parts) {
      const def = part.type === 'board' ? boardDef(part.board) : PARTS[part.type];
      const hw = (def?.w || 60) / SCALE / 2;
      const hh = (def?.h || 60) / SCALE / 2;
      box3.expandByPoint(new THREE.Vector3(wx(part.x) - hw, 0.3, wz(part.y) - hh));
      box3.expandByPoint(new THREE.Vector3(wx(part.x) + hw, 0.3, wz(part.y) + hh));
    }
    if (box3.isEmpty()) box3.set(new THREE.Vector3(-2, 0, -2), new THREE.Vector3(2, 0, 2));
    const center = box3.getCenter(new THREE.Vector3());
    const size = box3.getSize(new THREE.Vector3());
    const aspect = this.camera.aspect > 0 ? this.camera.aspect : 1.6;
    const tanV = Math.tan((this.camera.fov * Math.PI) / 360);
    const tanH = tanV * aspect;
    const needH = (size.x / 2 + 1.3) / tanH;
    const needV = (size.z / 2 + 1.5) / tanV;
    const dist = Math.min(34, Math.max(4.5, Math.max(needH, needV) * 1.06));
    this.controls.target.set(center.x, 0.5, center.z);
    this.camera.position.set(center.x + dist * 0.06, dist * 0.86, center.z + dist * 0.78);
    this.camera.lookAt(this.controls.target);
    this.controls.update();
  }

  orbit(dir) {
    if (!this.controls) return;
    const off = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
    const radius = off.length();
    let theta = Math.atan2(off.x, off.z);
    const phi = Math.acos(Math.max(-1, Math.min(1, off.y / radius)));
    theta += dir * (Math.PI / 6);
    this.camera.position.set(
      this.controls.target.x + radius * Math.sin(phi) * Math.sin(theta),
      this.controls.target.y + radius * Math.cos(phi),
      this.controls.target.z + radius * Math.sin(phi) * Math.cos(theta),
    );
    this.camera.lookAt(this.controls.target);
    this.controls.update();
  }

  zoom(f) {
    if (!this.controls) return;
    const off = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
    const len = Math.max(this.controls.minDistance, Math.min(this.controls.maxDistance, off.length() * f));
    off.setLength(len);
    this.camera.position.copy(this.controls.target).add(off);
    this.camera.lookAt(this.controls.target);
    this.controls.update();
  }

  topView() {
    if (!this.controls) return;
    const off = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
    const len = off.length();
    this.camera.position.set(this.controls.target.x, this.controls.target.y + len, this.controls.target.z + 0.001);
    this.camera.lookAt(this.controls.target);
    this.controls.update();
  }
}
