// 회로 모델 — 부품·전선·보드, 저장 형식, 좌표 계산
import { BOARDS, boardDef } from './boards.js';
import { PARTS } from './parts.js';

export const WIRE_COLORS = ['#e0342b', '#111111', '#0a7cd6', '#12a24a', '#e8b400', '#a35bd6', '#ff7a00'];
export const NEW_PART_AT = { x: 700, y: 210 };

let seq = 1;
function nextId(prefix) { return prefix + (seq++) + '-' + Math.random().toString(36).slice(2, 5); }

export function newCircuit(boardId = 'uno') {
  const b = boardDef(boardId);
  return {
    board: b.id,
    presetId: null,
    parts: [{ id: 'board', type: 'board', board: b.id, x: 270, y: 330, rot: 0, props: {} }],
    wires: [],
  };
}

export function boardPart(c) { return c.parts.find((p) => p.type === 'board'); }

export function partById(c, id) { return c.parts.find((p) => p.id === id) || null; }

export function defOf(part) {
  return part.type === 'board' ? boardDef(part.board) : PARTS[part.type];
}

export function pinsOf(part) {
  if (part.type === 'board') return boardDef(part.board).pins;
  return PARTS[part.type]?.pins || [];
}

export function pinDef(part, pinId) {
  return pinsOf(part).find((p) => p.id === pinId) || null;
}

export function rotatePoint(x, y, deg) {
  const r = (deg * Math.PI) / 180;
  const cos = Math.cos(r), sin = Math.sin(r);
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

export function pinWorld(part, pinId) {
  const p = pinDef(part, pinId);
  if (!p) return null;
  const q = rotatePoint(p.x, p.y, part.rot || 0);
  return { x: part.x + q.x, y: part.y + q.y };
}

export function addPart(c, type, x = NEW_PART_AT.x, y = NEW_PART_AT.y, props = {}) {
  const def = PARTS[type];
  if (!def) return null;
  const part = {
    id: nextId('p'),
    type,
    x: Math.round(x),
    y: Math.round(y),
    rot: 0,
    props: { ...def.defaults, ...props },
  };
  c.parts.push(part);
  c.presetId = null;
  return part;
}

export function removePart(c, id) {
  const i = c.parts.findIndex((p) => p.id === id);
  if (i < 0) return false;
  const part = c.parts[i];
  if (part.type === 'board') return false;
  c.parts.splice(i, 1);
  c.wires = c.wires.filter((w) => w.from.part !== id && w.to.part !== id);
  c.presetId = null;
  return true;
}

export function addWire(c, from, to, color) {
  if (!from || !to) return null;
  if (from.part === to.part && from.pin === to.pin) return null;
  const a = partById(c, from.part), b = partById(c, to.part);
  if (!a || !b) return null;
  if (a.type === 'board' && b.type === 'board') return null;
  if (!pinDef(a, from.pin) || !pinDef(b, to.pin)) return null;
  const dup = c.wires.find((w) => (w.from.part === from.part && w.from.pin === from.pin && w.to.part === to.part && w.to.pin === to.pin)
    || (w.from.part === to.part && w.from.pin === to.pin && w.to.part === from.part && w.to.pin === from.pin));
  if (dup) return dup;
  const wire = {
    id: nextId('w'),
    from: { part: from.part, pin: from.pin },
    to: { part: to.part, pin: to.pin },
    color: color || WIRE_COLORS[c.wires.length % WIRE_COLORS.length],
  };
  c.wires.push(wire);
  c.presetId = null;
  return wire;
}

export function removeWire(c, id) {
  const i = c.wires.findIndex((w) => w.id === id);
  if (i < 0) return false;
  c.wires.splice(i, 1);
  c.presetId = null;
  return true;
}

// 핀의 네트(같은 전선으로 이어진 점들)를 찾는다 — 회로 점검·시뮬레이션에서 사용
export function netMap(c) {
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
  for (const w of c.wires) {
    if (partById(c, w.from.part) && partById(c, w.to.part)) union(key(w.from.part, w.from.pin), key(w.to.part, w.to.pin));
  }
  const bp = boardPart(c);
  if (bp) {
    for (const rail of boardDef(bp.board).rails) {
      for (let i = 1; i < rail.pins.length; i++) union(key(bp.id, rail.pins[0]), key(bp.id, rail.pins[i]));
    }
  }
  const groups = new Map();
  for (const k of parent.keys()) {
    const r = find(k);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(k);
  }
  return { find, key, groups };
}

export function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

export function serialize(c, extra = {}) {
  return {
    version: 1,
    board: c.board,
    presetId: c.presetId || null,
    parts: c.parts.map((p) => ({ id: p.id, type: p.type, board: p.board, x: p.x, y: p.y, rot: p.rot, props: { ...p.props } })),
    wires: c.wires.map((w) => ({ id: w.id, from: { ...w.from }, to: { ...w.to }, color: w.color })),
    ...extra,
  };
}

export function deserialize(data) {
  const board = BOARDS[data?.board] ? data.board : 'uno';
  const c = newCircuit(board);
  const parts = [];
  for (const p of Array.isArray(data?.parts) ? data.parts : []) {
    if (p.type === 'board') continue;
    if (!PARTS[p.type]) continue;
    parts.push({
      id: String(p.id || nextId('p')),
      type: p.type,
      x: Number(p.x) || 0,
      y: Number(p.y) || 0,
      rot: [0, 90, 180, 270].includes(Number(p.rot)) ? Number(p.rot) : 0,
      props: { ...PARTS[p.type].defaults, ...(p.props || {}) },
    });
  }
  const validParts = new Set(parts.map((p) => p.id));
  const wires = [];
  for (const w of Array.isArray(data?.wires) ? data.wires : []) {
    if (!w?.from || !w?.to) continue;
    if (w.from.part !== 'board' && !validParts.has(w.from.part)) continue;
    if (w.to.part !== 'board' && !validParts.has(w.to.part)) continue;
    wires.push({
      id: String(w.id || nextId('w')),
      from: { part: String(w.from.part), pin: String(w.from.pin) },
      to: { part: String(w.to.part), pin: String(w.to.pin) },
      color: /^#[0-9a-f]{3,8}$/i.test(String(w.color || '')) ? w.color : WIRE_COLORS[wires.length % WIRE_COLORS.length],
    });
  }
  c.parts = c.parts.concat(parts);
  c.wires = wires;
  c.presetId = data?.presetId || null;
  return c;
}

// 보드만 바꾸고 부품·전선은 유지한다. 새 보드에 없는 핀을 가리키던 전선은 지운다.
export function switchBoard(c, boardId) {
  const b = boardDef(boardId);
  const bp = boardPart(c);
  const keep = new Set(b.pins.map((p) => p.id));
  c.wires = c.wires.filter((w) => {
    const fromBoard = w.from.part === bp.id, toBoard = w.to.part === bp.id;
    if (fromBoard && !keep.has(w.from.pin)) return false;
    if (toBoard && !keep.has(w.to.pin)) return false;
    return true;
  });
  if (bp) { bp.board = b.id; bp.props = {}; }
  c.board = b.id;
  return c;
}
