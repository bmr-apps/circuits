// 시뮬레이터 — 보드 핀 상태, 전선 네트, 부품 동작(불빛·서보·부저·LCD·센서)
import { boardDef, resolvePin } from './boards.js';
import { boardPart, pinsOf, partById, pinDef, netMap } from './circuit.js';

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

/* ── 기초 회로 계산 ────────────────────────────────────────
 * 전원(건전지·보드 5V/3V3·HIGH 로 내보낸 디지털 핀)에서 접지(GND·건전지 −)까지
 * 이어진 길을 찾아 저항을 더하고 전류를 구한다. 직렬은 길 하나에 소자가 여럿,
 * 병렬은 길이 여럿으로 계산된다. */
export const LAMP_R = 120;      // 전구 저항(Ω)
const IDEAL_R = 0.05;           // 닫힌 스위치·버튼·도선
const BUZZER_R = 200;
const LED_VF = 2.0;             // LED 문턱 전압(V)
const MAX_PATHS = 24;
const MAX_DEPTH = 16;

const emptyAnalysis = () => ({
  closed: false, current: 0, totalI: 0, voltage: 0, totalR: 0,
  paths: [], el: new Map(), liveNets: new Set(), order: new Map(),
  source: null, open: [], warnings: [],
});

export function analyzeCircuit(c, pinStates = null) {
  const an = emptyAnalysis();
  if (!c) return an;
  const bp = boardPart(c);
  const bd = bp ? boardDef(bp.board) : null;
  const nm = netMap(c);
  const root = (partId, pinId) => nm.find(nm.key(partId, pinId));

  // 전류가 지나갈 수 있는 소자
  const els = [];
  const addEl = (part, a, b, R, extra = {}) => {
    const ra = root(part.id, a), rb = root(part.id, b);
    if (ra === rb) return;                       // 양 끝이 이미 이어져 있으면 지나가지 않는다
    els.push({ id: part.id, type: part.type, part, a: ra, b: rb, R, vf: extra.vf || 0, load: !!extra.load, sw: !!extra.sw });
  };
  for (const p of c.parts) {
    const pr = p.props || {};
    if (p.type === 'resistor') addEl(p, '1', '2', Math.max(1, Number(pr.value) || 220));
    else if (p.type === 'lamp') addEl(p, '1', '2', LAMP_R, { load: true });
    else if (p.type === 'led') addEl(p, 'a', 'k', IDEAL_R, { load: true, vf: LED_VF });
    else if (p.type === 'buzzer') addEl(p, 'p', 'n', BUZZER_R, { load: true });
    else if (p.type === 'switch') { if (pr.on) addEl(p, '1', '2', IDEAL_R, { sw: true }); else an.open.push(p.id); }
    else if (p.type === 'button') { if (pr.pressed) addEl(p, '1', '2', IDEAL_R, { sw: true }); else an.open.push(p.id); }
  }

  // 접지와 전원
  const grounds = new Set();
  for (const p of c.parts) if (p.type === 'battery') grounds.add(root(p.id, '-'));
  if (bd) for (const rail of bd.rails) if (rail.level === 0) for (const pid of rail.pins) grounds.add(root(bp.id, pid));

  const sources = [];
  for (const p of c.parts) {
    if (p.type === 'battery') sources.push({ v: Math.max(0.5, Number(p.props.voltage) || 3), pos: root(p.id, '+'), part: p, label: '건전지' });
  }
  if (bd) {
    const supply = bd.id === 'esp32' ? 3.3 : 5;
    for (const rail of bd.rails) {
      if (rail.level > 0) sources.push({ v: rail.name === 'VCC3' ? 3.3 : supply, pos: root(bp.id, rail.pins[0]), part: bp, label: bd.short + ' ' + rail.pins[0] });
    }
    const read = (id) => (pinStates && (pinStates.get ? pinStates.get(id) : pinStates[id])) || null;
    for (const p of bd.pins) {
      if (!p.caps.out) continue;
      const s = read(p.id);
      if (!s || (s.mode !== 'OUTPUT' && s.mode !== 'PWM') || !(s.value > 8)) continue;
      sources.push({ v: supply * (s.value / 255), pos: root(bp.id, p.id), part: bp, label: bd.short + ' ' + p.label, pin: p.id });
    }
  }

  // 같은 곳에서 시작하는 전원은 센 것이 하나만 남긴다
  const byPos = new Map();
  for (const s of sources) {
    if (grounds.has(s.pos)) continue;
    const cur = byPos.get(s.pos);
    if (!cur || s.v > cur.v) byPos.set(s.pos, s);
  }
  const srcs = [...byPos.values()];
  if (!srcs.length) return an;

  const adj = new Map();
  for (const e of els) {
    if (!adj.has(e.a)) adj.set(e.a, []);
    if (!adj.has(e.b)) adj.set(e.b, []);
    adj.get(e.a).push({ e, other: e.b });
    adj.get(e.b).push({ e, other: e.a });
  }

  // 전원 → 접지 길 찾기(많아야 MAX_PATHS 개)
  const found = [];
  for (const src of srcs) {
    const chain = [];
    const seenNet = new Set([src.pos]);
    const seenEl = new Set();
    const walk = (node, depth) => {
      if (found.length >= MAX_PATHS || depth > MAX_DEPTH) return;
      for (const step of adj.get(node) || []) {
        if (seenEl.has(step.e.id)) continue;
        const next = step.other;
        if (seenNet.has(next)) continue;
        if (grounds.has(next)) {
          found.push({ src, els: [...chain, step.e], ground: next });
          if (found.length >= MAX_PATHS) return;
          continue;
        }
        seenEl.add(step.e.id); seenNet.add(next); chain.push(step.e);
        walk(next, depth + 1);
        chain.pop(); seenNet.delete(next); seenEl.delete(step.e.id);
        if (found.length >= MAX_PATHS) return;
      }
    };
    walk(src.pos, 0);
  }

  // 길마다 전류를 구해 소자·도선에 나누어 준다
  const elStat = new Map();
  let totalI = 0, best = null, bestI = 0;
  for (const p of found) {
    let R = 0, Vf = 0;
    for (const e of p.els) { R += e.R; Vf += e.vf; }
    const I = (p.src.v - Vf) / Math.max(0.5, R);
    if (!(I > 0.000001)) continue;
    totalI += I;
    for (const e of p.els) {
      const st = elStat.get(e.id) || { I: 0, R: e.R, vf: e.vf, type: e.type };
      st.I += I;
      elStat.set(e.id, st);
    }
    if (I > bestI) {
      bestI = I;
      best = { src: p.src, R, Vf, I, els: p.els, ground: p.ground };
    }
  }
  if (!best) return an;

  // 도선이 어느 쪽으로 흐르는지 — 가장 센 길의 순서를 쓴다
  const order = new Map();
  let cur = best.src.pos;
  order.set(cur, 0);
  best.els.forEach((e, i) => {
    cur = e.a === cur ? e.b : e.a;
    order.set(cur, i + 1);
  });
  const liveNets = new Set(order.keys());
  liveNets.add(best.ground);

  an.closed = true;
  an.voltage = best.src.v;
  an.current = bestI;
  an.currentTotal = totalI;
  an.totalI = totalI;
  an.totalR = best.R;
  an.Req = totalI > 0 ? best.src.v / totalI : best.R;
  an.vf = best.Vf;
  an.paths = found.map((p) => {
    let R = 0, Vf = 0;
    for (const e of p.els) { R += e.R; Vf += e.vf; }
    return { R, Vf, I: (p.src.v - Vf) / Math.max(0.5, R), els: p.els.map((e) => e.id) };
  }).filter((p) => p.I > 0);
  an.el = elStat;
  an.liveNets = liveNets;
  an.order = order;
  an.source = best.src;
  an.ground = best.ground;
  an.elements = best.els;

  // 위험한 회로 알림
  const led = [...elStat.entries()].find(([id]) => partById(c, id)?.type === 'led');
  if (led && led[1].I > 0.06) an.warnings.push('LED 에 전류가 너무 많이 흘러요(' + (led[1].I * 1000).toFixed(0) + 'mA) — 보호 저항을 넣어 주세요');
  if (best.R < 1.2 && !best.els.some((e) => e.load)) an.warnings.push('저항이나 부품 없이 전원과 접지가 바로 이어졌어요(합선)');
  if (totalI > 0.5) an.warnings.push('전체 전류가 ' + totalI.toFixed(2) + 'A 로 너무 커요 — 실제라면 건전지가 뜨거워져요');
  if (!an.closed && an.open.length) an.warnings.push('회로가 열려 있어요 — 스위치나 버튼을 눌러 길을 닫아 보세요');
  return an;
}

// 시뮬레이션을 돌리지 않아도 화면에 보여 줄 부품 상태
export function partStateFromAnalysis(part, an) {
  const st = {};
  const e = an?.el?.get(part.id);
  const I = e ? e.I : 0;
  if (part.type === 'lamp') { st.current = I; st.lit = I > 0.0002 ? 255 : 0; }
  if (part.type === 'led') { st.current = I; st.lit = I > 0.0002 ? clamp(Math.round((I / 0.02) * 255), 40, 255) : 0; }
  if (part.type === 'switch') st.on = !!part.props.on;
  if (part.type === 'button') st.pressed = !!part.props.pressed;
  if (part.type === 'buzzer') { st.current = I; st.tone = I > 0.001; }
  if (part.type === 'servo') st.angle = Number(part.props.angle) || 0;
  return st;
}

export class Sim {
  constructor(circuit, opts = {}) {
    this.c = circuit;
    this.onSerial = opts.onSerial || (() => {});
    this.audio = opts.audio || null;
    this.board = boardDef(circuit.board);
    this.pins = new Map();           // pinId → {mode, value}
    this.servo = new Map();          // partId → angle
    this.tones = new Map();          // partId → {freq, until}
    this.lines = new Map();          // partId → [줄…]
    this.cursor = new Map();         // partId → {col,row}
    this.pinging = 0;                // 초음파 표시용 시각
    this.ver = 0;
    this.cache = null;
    this.anCache = null;             // 회로 계산 결과 캐시
    this.startedAt = performance.now();
    this.notes = new Set();
    this.reset();
  }

  reset() {
    this.pins.clear();
    this.servo.clear();
    this.tones.clear();
    this.lines.clear();
    this.cursor.clear();
    this.ver++;
    this.cache = null;
    this.anCache = null;
    this.startedAt = performance.now();
    this.audio?.stop?.();
  }

  // 전원·접지·저항을 따진 회로 계산(전류 mA, 합성 저항)
  analysis() {
    if (this.anCache && this.anCache.ver === this.ver) return this.anCache.an;
    const an = analyzeCircuit(this.c, this.pins);
    this.anCache = { ver: this.ver, an };
    return an;
  }

  note(msg) {
    if (this.notes.has(msg)) return;
    this.notes.add(msg);
    this.onSerial(msg, 'sys');
  }

  // ── 핀 기본 ────────────────────────────────────────────
  key(pin) {
    const id = resolvePin(this.board, pin);
    if (!this.board.pins.some((p) => p.id === id)) {
      throw new Error(`${this.board.short}에는 ${pin} 번 핀이 없어요`);
    }
    return id;
  }

  state(pin) {
    const id = this.key(pin);
    let s = this.pins.get(id);
    if (!s) { s = { mode: 'INPUT', value: 0, explicit: false }; this.pins.set(id, s); }
    return s;
  }

  setMode(pin, mode) {
    const s = this.state(pin);
    s.mode = mode === 2 ? 'INPUT_PULLUP' : mode === 1 || mode === 'OUTPUT' ? 'OUTPUT' : 'INPUT';
    s.explicit = true;
    this.ver++;
  }

  digitalWrite(pin, value) {
    const s = this.state(pin);
    if (!s.explicit || s.mode === 'OUTPUT' || s.mode === 'PWM') s.mode = 'OUTPUT';
    s.value = value ? 255 : 0;
    this.ver++;
  }

  analogWrite(pin, value) {
    const s = this.state(pin);
    if (!s.explicit || s.mode === 'OUTPUT' || s.mode === 'PWM') s.mode = 'PWM';
    s.value = clamp(Math.round(value), 0, 255);
    this.ver++;
  }

  // ── 네트 계산 ──────────────────────────────────────────
  build() {
    if (this.cache && this.cache.ver === this.ver) return this.cache;
    const c = this.c, bp = boardPart(c);
    const parent = new Map();
    const find = (k) => {
      if (!parent.has(k)) parent.set(k, k);
      let r = k;
      while (parent.get(r) !== r) r = parent.get(r);
      let x = k;
      while (parent.get(x) !== r) { const nx = parent.get(x); parent.set(x, r); x = nx; }
      return r;
    };
    const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
    const key = (part, pin) => part + ':' + pin;

    for (const p of c.parts) for (const pin of pinsOf(p)) find(key(p.id, pin.id));
    for (const w of c.wires) union(key(w.from.part, w.from.pin), key(w.to.part, w.to.pin));

    // 저항은 전류가 흐르는 소자로 본다(양 끝을 이어 준다). 버튼은 눌렸을 때만.
    for (const p of c.parts) {
      if (p.type === 'resistor') union(key(p.id, '1'), key(p.id, '2'));
      if (p.type === 'button' && p.props.pressed) union(key(p.id, '1'), key(p.id, '2'));
    }
    // 보드 안에서 이어진 전원 레일
    if (bp) {
      for (const rail of boardDef(bp.board).rails) {
        for (let i = 1; i < rail.pins.length; i++) union(key(bp.id, rail.pins[0]), key(bp.id, rail.pins[i]));
      }
    }

    // 네트마다 전압(0~255)을 모은다. LOW(접지)가 가장 세고, 풀업은 약하다.
    const high = new Map();
    const low = new Set();
    const pull = new Set();
    const push = (root, v) => {
      if (v === 0) low.add(root);
      else high.set(root, Math.max(high.get(root) ?? 0, v));
    };
    if (bp) {
      for (const rail of boardDef(bp.board).rails) push(find(key(bp.id, rail.pins[0])), rail.level);
      for (const p of boardDef(bp.board).pins) {
        if (!p.caps.out) continue;
        const s = this.pins.get(p.id);
        if (!s) continue;
        if (s.mode === 'OUTPUT' || s.mode === 'PWM') push(find(key(bp.id, p.id)), s.value);
        if (s.mode === 'INPUT_PULLUP') pull.add(find(key(bp.id, p.id)));
      }
    }
    const level = new Map();
    const roots = new Set([...high.keys(), ...low, ...pull]);
    for (const r of roots) {
      level.set(r, low.has(r) ? 0 : high.has(r) ? high.get(r) : pull.has(r) ? 255 : null);
    }
    const info = { find, key, level, ver: this.ver };
    this.cache = info;
    return info;
  }

  netOf(partId, pinId) {
    const b = this.build();
    return b.find(b.key(partId, pinId));
  }

  levelOf(partId, pinId) {
    const b = this.build();
    const root = b.find(b.key(partId, pinId));
    return b.level.has(root) ? b.level.get(root) : null;
  }

  boardPinLevel(pinId) {
    const bp = boardPart(this.c);
    return bp ? this.levelOf(bp.id, pinId) : null;
  }

  // ── 읽기 ───────────────────────────────────────────────
  digitalRead(pin) {
    const id = this.key(pin);
    const s = this.state(id);
    if (s.mode === 'OUTPUT' || s.mode === 'PWM') return s.value >= 128 ? 1 : 0;
    const lv = this.boardPinLevel(id);
    if (lv == null) return s.mode === 'INPUT_PULLUP' ? 1 : 0;
    return lv >= 128 ? 1 : 0;
  }

  analogRead(pin) {
    const id = this.key(pin);
    const bp = boardPart(this.c);
    if (!bp) return 0;
    const root = this.netOf(bp.id, id);
    const adc = this.board.adcMax;
    for (const p of this.c.parts) {
      if (p.type === 'pot' && this.netOf(p.id, '2') === root) return Math.round((clamp(Number(p.props.pos) || 0, 0, 100) / 100) * adc);
      if (p.type === 'ldr' && (this.netOf(p.id, '1') === root || this.netOf(p.id, '2') === root)) return Math.round((clamp(Number(p.props.lux) || 0, 0, 100) / 100) * adc);
      if (p.type === 'soil' && this.netOf(p.id, 'AOUT') === root) return Math.round((clamp(Number(p.props.moisture) || 0, 0, 100) / 100) * adc);
    }
    const lv = this.boardPinLevel(id);
    if (lv == null) return 0;
    return Math.round((lv / 255) * adc);
  }

  pulseIn(pin, _state, timeout = 1000000) {
    const bp = boardPart(this.c);
    if (!bp) return 0;
    const root = this.netOf(bp.id, this.key(pin));
    for (const p of this.c.parts) {
      if (p.type !== 'hcsr04') continue;
      if (this.netOf(p.id, 'ECHO') !== root) continue;
      const dist = clamp(Number(p.props.dist) || 2, 2, 400);
      this.pinging = performance.now();
      return Math.min(timeout, Math.round(dist * 58));
    }
    return 0;
  }

  dhtValue(pin, kind) {
    const bp = boardPart(this.c);
    let target = null;
    if (bp) {
      const root = this.netOf(bp.id, this.key(pin));
      target = this.c.parts.find((p) => p.type === 'dht' && this.netOf(p.id, 'DATA') === root) || null;
    }
    if (!target) target = this.c.parts.find((p) => p.type === 'dht') || null;
    if (!target) { this.note('온습도 센서가 회로에 없어요 — 온습도 센서를 넣어 주세요'); return 0; }
    return Number(kind === 'h' ? target.props.hum : target.props.temp) || 0;
  }

  // ── 쓰기 ───────────────────────────────────────────────
  tone(pin, freq, duration) {
    const bp = boardPart(this.c);
    const root = bp ? this.netOf(bp.id, this.key(pin)) : null;
    let target = this.c.parts.find((p) => p.type === 'buzzer' && root != null && this.netOf(p.id, 'p') === root);
    if (!target) target = this.c.parts.find((p) => p.type === 'buzzer');
    if (!target) { this.note('피에조 부저가 회로에 없어 소리가 나지 않아요'); return; }
    const f = clamp(Math.round(freq) || 440, 20, 8000);
    this.tones.set(target.id, { freq: f, until: duration > 0 ? performance.now() + duration : Infinity });
    this.audio?.tone?.(f);
  }

  noTone() {
    for (const [id] of this.tones) this.tones.delete(id);
    this.audio?.stop?.();
  }

  servoWrite(pin, angle) {
    const bp = boardPart(this.c);
    const root = bp ? this.netOf(bp.id, this.key(pin)) : null;
    const target = this.c.parts.find((p) => p.type === 'servo' && root != null && this.netOf(p.id, 'SIG') === root)
      || this.c.parts.find((p) => p.type === 'servo');
    if (!target) { this.note('서보모터가 회로에 없어 움직이지 않아요'); return; }
    this.servo.set(target.id, clamp(Math.round(angle), 0, 180));
  }

  display(kind) {
    const t = this.c.parts.find((p) => p.type === kind);
    return t || null;
  }

  displayClear(kind) {
    const t = this.display(kind);
    if (t) this.lines.set(t.id, []);
  }

  displayCursor(kind, col, row) {
    const t = this.display(kind);
    if (t) this.cursor.set(t.id, { col: clamp(col | 0, 0, 40), row: clamp(row | 0, 0, 8) });
  }

  displayPrint(kind, text) {
    const t = this.display(kind);
    if (!t) { this.note((kind === 'lcd' ? 'LCD' : 'OLED') + ' 가 회로에 없어 글자가 보이지 않아요'); return; }
    const cols = kind === 'lcd' ? 16 : 14;
    const rows = kind === 'lcd' ? 2 : 4;
    const lines = this.lines.get(t.id) || Array.from({ length: rows }, () => '');
    while (lines.length < rows) lines.push('');
    const cur = this.cursor.get(t.id) || { col: 0, row: 0 };
    const s = String(text).replace(/\r/g, '');
    let col = cur.col, row = cur.row;
    for (const ch of s) {
      if (ch === '\n') { row = Math.min(rows - 1, row + 1); col = 0; continue; }
      const line = (lines[row] || '').padEnd(cols, ' ').split('');
      if (col < cols) line[col] = ch;
      lines[row] = line.join('');
      col++;
      if (col >= cols) { col = 0; row = Math.min(rows - 1, row + 1); }
    }
    this.lines.set(t.id, lines.slice(0, rows));
    this.cursor.set(t.id, { col: col % cols, row });
  }

  millis() { return Math.max(0, Math.round((performance.now() - this.startedAt) * (this.speed || 1))); }

  // ── 화면(부품) 상태 ─────────────────────────────────────
  tick() {
    const now = performance.now();
    for (const [id, t] of this.tones) if (t.until < now) this.tones.delete(id);
    if (this.tones.size === 0) this.audio?.stop?.();
    if (this.pinging && now - this.pinging > 350) this.pinging = 0;
  }

  partState(part) {
    const st = {};
    const an = this.analysis();
    const cur = an.el.get(part.id)?.I || 0;
    if (part.type === 'led') {
      const aLv = this.levelOf(part.id, 'a');
      const kLv = this.levelOf(part.id, 'k');
      const ok = aLv != null && (aLv > 0) && (kLv == null || kLv < 128);
      st.lit = ok ? aLv : 0;
      if (this.levelOf(part.id, 'a') != null && this.levelOf(part.id, 'k') != null && aLv === kLv) st.lit = 0;
      if (cur > 0.0002) st.lit = Math.max(st.lit || 0, clamp(Math.round((cur / 0.02) * 255), 40, 255));
      st.current = cur;
    }
    if (part.type === 'lamp') { st.current = cur; st.lit = cur > 0.0002 ? 255 : 0; }
    if (part.type === 'switch') st.on = !!part.props.on;
    if (part.type === 'button') st.pressed = !!part.props.pressed;
    if (part.type === 'buzzer') { st.tone = this.tones.has(part.id) || cur > 0.001; st.current = cur; }
    if (part.type === 'servo') st.angle = this.servo.has(part.id) ? this.servo.get(part.id) : Number(part.props.angle) || 0;
    if (part.type === 'lcd' || part.type === 'oled') st.lines = this.lines.get(part.id) || [];
    if (part.type === 'hcsr04') st.pinging = this.pinging > 0;
    return st;
  }

  boardState() {
    return { pin13: this.boardPinLevel(this.board.id === 'uno' ? '13' : '2') >= 128 };
  }
}

// 회로 점검 — 실행할 때 도움말로 보여 준다
export function circuitWarnings(c) {
  const out = [];
  const bp = boardPart(c);
  const wired = new Set();
  for (const w of c.wires) { wired.add(w.from.part); wired.add(w.to.part); }
  for (const p of c.parts) {
    if (p.type === 'board') continue;
    if (!wired.has(p.id)) out.push(`${labelOf(p)} 가 아무 핀에도 연결되지 않았어요`);
  }
  const ledNoRes = c.parts.filter((p) => p.type === 'led' && !c.parts.some((r) => r.type === 'resistor'));
  if (ledNoRes.length && !out.length) out.push('LED 는 저항과 함께 쓰는 게 좋아요 (과전류 방지)');
  if (!bp) return out.slice(0, 4);
  return out.slice(0, 4);
}

function labelOf(p) {
  const names = { battery: '건전지', switch: '스위치', lamp: '전구', led: 'LED', resistor: '저항', button: '버튼', pot: '가변저항', hcsr04: '초음파 센서', dht: '온습도 센서', ldr: '조도 센서', soil: '토양수분 센서', buzzer: '부저', servo: '서보모터', lcd: 'LCD', oled: 'OLED' };
  return names[p.type] || p.type;
}
