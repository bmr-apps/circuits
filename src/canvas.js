// 회로 캔버스 — SVG 그리기와 손짓(끌기·돌리기·전선 잇기·지우기)
import { BOARDS, boardDef } from './boards.js';
import { PARTS } from './parts.js';
import { pinWorld, pinsOf, partById, netMap } from './circuit.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (v) => Math.round(v * 100) / 100;

export class Canvas {
  constructor(svg, opts) {
    this.svg = svg;
    this.opts = opts;            // { getCircuit, getState, getSelection, onEdit, onSelect, onHint, onToggleButton }
    this.sel = opts.getSelection ? opts.getSelection() : null;
    this.drag = null;
    this.wireFrom = null;
    this.pointer = null;
    this.dirty = false;
    this.bind();
  }

  get c() { return this.opts.getCircuit(); }
  get state() { return this.opts.getState ? this.opts.getState() : null; }

  bind() {
    const svg = this.svg;
    svg.addEventListener('pointerdown', (e) => this.down(e));
    svg.addEventListener('pointermove', (e) => this.move(e));
    svg.addEventListener('pointerup', (e) => this.up(e));
    svg.addEventListener('pointercancel', () => this.cancel());
    svg.addEventListener('contextmenu', (e) => { e.preventDefault(); this.cancel(); });
    window.addEventListener('keydown', (e) => {
      if (e.target !== document.body && e.target.tagName !== 'BODY') return;
      if (e.key === 'Escape') this.cancel();
    });
  }

  toWorld(e) {
    const pt = this.svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const m = this.svg.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const p = pt.matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  }

  cancel() {
    if (this.drag) { this.drag = null; this.svg.classList.remove('dragging'); }
    if (this.wireFrom) { this.wireFrom = null; this.svg.classList.remove('wiring'); }
    this.render();
  }

  // ── 그리기 ─────────────────────────────────────────────
  render() {
    const c = this.c;
    if (!c) return;
    const st = this.state;
    const an = this.opts.getAnalysis ? this.opts.getAnalysis() : null;
    const nm = an ? netMap(c) : null;
    const out = [];
    out.push(`<defs>
      <pattern id="circuits-grid" width="20" height="20" patternUnits="userSpaceOnUse">
        <path d="M20 0H0V20" fill="none" stroke="#e7e0cc" stroke-width="1"/>
      </pattern>
    </defs>`);
    out.push(`<rect x="-2000" y="-2000" width="5000" height="4000" fill="url(#circuits-grid)"/>`);

    // 전선
    out.push('<g class="wires">');
    for (const w of c.wires) {
      const a = partById(c, w.from.part), b = partById(c, w.to.part);
      if (!a || !b) continue;
      const pa = pinWorld(a, w.from.pin), pb = pinWorld(b, w.to.pin);
      if (!pa || !pb) continue;
      const path = wirePath(pa, pb);
      const sel = this.sel?.kind === 'wire' && this.sel.id === w.id;
      let flow = '';
      if (nm && an.liveNets?.size) {
        const ra = nm.find(nm.key(a.id, w.from.pin));
        const rb = nm.find(nm.key(b.id, w.to.pin));
        if (an.liveNets.has(ra) || an.liveNets.has(rb)) {
          const oa = an.order?.get(ra), ob = an.order?.get(rb);
          const rev = oa != null && ob != null && oa > ob;
          flow = `<path class="wire-flow${rev ? ' rev' : ''}" d="${path}"/>`;
        }
      }
      out.push(`<g class="wire-g" data-wire="${esc(w.id)}">
        <path class="wire-hit" d="${path}"/>
        <path class="wire${sel ? ' sel' : ''}" d="${path}" stroke="${esc(w.color)}" stroke-width="${sel ? 4.5 : 3.2}" fill="none" stroke-linecap="round"/>
        ${flow}
      </g>`);
    }
    out.push('</g>');

    // 부품
    out.push('<g class="parts">');
    for (const part of c.parts) {
      const isBoard = part.type === 'board';
      const def = isBoard ? boardDef(part.board) : PARTS[part.type];
      if (!def) continue;
      const ps = st ? st(part) : {};
      const sel = this.sel?.kind === 'part' && this.sel.id === part.id;
      const w = def.w || 60, h = def.h || 60;
      const inner = isBoard ? def.svg(part, ps) : def.svg(part.props || {}, ps);
      const pinDots = pinsOf(part).map((pin) => {
        const active = this.wireFrom && this.wireFrom.part === part.id && this.wireFrom.pin === pin.id;
        return `<circle class="pin-tip${active ? ' on' : ''}" data-part="${esc(part.id)}" data-pin="${esc(pin.id)}" cx="${n(pin.x)}" cy="${n(pin.y)}" r="4.6" fill="#fff" stroke="#000" stroke-width="1.8"/>
          <circle data-part="${esc(part.id)}" data-pin="${esc(pin.id)}" cx="${n(pin.x)}" cy="${n(pin.y)}" r="11" fill="transparent" stroke="none"/>`;
      }).join('');
      out.push(`<g class="part" data-part="${esc(part.id)}" data-type="${esc(part.type)}" transform="translate(${n(part.x)} ${n(part.y)}) rotate(${part.rot || 0})">
        ${inner}
        ${pinDots}
        ${sel ? `<rect class="sel-box" x="${-w / 2 - 6}" y="${-h / 2 - 6}" width="${w + 12}" height="${h + 12}"/>` : ''}
      </g>`);
    }
    out.push('</g>');

    // 전압·전류 수치 배지
    if (an) {
      out.push('<g class="badges" pointer-events="none">');
      for (const part of c.parts) {
        if (part.type === 'board') continue;
        const text = badgeText(part, an);
        if (!text) continue;
        const def = PARTS[part.type];
        const h = def?.h || 50;
        const x = part.x, y = part.y - h / 2 - 11;
        const bw = text.length * 6.6 + 12;
        out.push(`<g class="badge"><rect x="${n(x - bw / 2)}" y="${n(y - 11)}" width="${n(bw)}" height="17"/>` +
          `<text x="${n(x)}" y="${n(y + 1.5)}" text-anchor="middle">${esc(text)}</text></g>`);
      }
      out.push('</g>');
    }

    // 잇는 중인 선
    if (this.wireFrom && this.pointer) {
      const a = partById(c, this.wireFrom.part);
      const pa = a ? pinWorld(a, this.wireFrom.pin) : null;
      if (pa) out.push(`<path class="wire-preview" pointer-events="none" d="M${n(pa.x)} ${n(pa.y)}L${n(this.pointer.x)} ${n(this.pointer.y)}" stroke="#0abbee" stroke-width="2.4" stroke-dasharray="6 5" fill="none"/>`);
    }
    this.svg.innerHTML = out.join('');
    this.svg.classList.toggle('wiring', !!this.wireFrom);
    this.svg.classList.toggle('dragging', !!this.drag);
  }

  // ── 손짓 ───────────────────────────────────────────────
  down(e) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const t = e.target;
    const pinEl = t.closest?.('[data-pin]');
    const partEl = t.closest?.('[data-part]');
    const wireEl = t.closest?.('[data-wire]');
    this.svg.setPointerCapture?.(e.pointerId);

    if (pinEl) {
      const part = pinEl.getAttribute('data-part');
      const pin = pinEl.getAttribute('data-pin');
      if (this.wireFrom) {
        this.finishWire(part, pin);
        return;
      }
      this.wireFrom = { part, pin };
      this.pointer = this.toWorld(e);
      this.opts.onHint?.('다른 핀을 눌러 전선을 이어 주세요 · Esc 로 취소');
      this.render();
      return;
    }

    if (partEl) {
      const id = partEl.getAttribute('data-part');
      const part = partById(this.c, id);
      if (!part) return;
      this.select({ kind: 'part', id });
      if (part.type === 'board') return;
      this.opts.onBeforeEdit?.();
      const w = this.toWorld(e);
      this.drag = { id, dx: w.x - part.x, dy: w.y - part.y, moved: 0, startX: part.x, startY: part.y };
      return;
    }

    if (wireEl) {
      this.select({ kind: 'wire', id: wireEl.getAttribute('data-wire') });
      return;
    }
    this.select(null);
  }

  move(e) {
    this.pointer = this.toWorld(e);
    if (this.drag) {
      const part = partById(this.c, this.drag.id);
      if (!part) return;
      const px = Math.round((this.pointer.x - this.drag.dx) / 10) * 10;
      const py = Math.round((this.pointer.y - this.drag.dy) / 10) * 10;
      this.drag.moved = Math.max(this.drag.moved, Math.abs(px - this.drag.startX) + Math.abs(py - this.drag.startY));
      if (part.x !== px || part.y !== py) {
        part.x = px; part.y = py;
        this.render();
      }
      return;
    }
    if (this.wireFrom) { this.render(); return; }
  }

  up(e) {
    if (this.wireFrom) {
      const pinEl = pinAt(e.clientX, e.clientY);
      if (pinEl) {
        const part = pinEl.getAttribute('data-part');
        const pin = pinEl.getAttribute('data-pin');
        if (part === this.wireFrom.part && pin === this.wireFrom.pin) {
          // 같은 핀에서 손을 뗐다 — 클릭으로 첫 핀을 고른 것으로 보고 다음 핀을 기다린다
          this.render();
          return;
        }
        this.finishWire(part, pin);
        return;
      }
      this.wireFrom = null;
      this.opts.onHint?.('');
      this.render();
      return;
    }
    if (this.drag) {
      const d = this.drag;
      this.drag = null;
      const part = partById(this.c, d.id);
      if (part && d.moved < 6 && part.type === 'button') {
        part.props.pressed = !part.props.pressed;
        this.opts.onToggleButton?.(part);
      }
      if (part && d.moved < 6 && part.type === 'switch') {
        part.props.on = !part.props.on;
        this.opts.onToggleButton?.(part);
      }
      if (d.moved > 0) this.opts.onEdit?.('move');
      this.render();
    }
  }

  finishWire(partId, pinId) {
    const from = this.wireFrom;
    this.wireFrom = null;
    this.opts.onHint?.('');
    if (from && !(from.part === partId && from.pin === pinId)) {
      this.opts.onWire?.(from, { part: partId, pin: pinId });
    }
    this.render();
  }

  select(sel) {
    this.sel = sel;
    this.opts.onSelect?.(sel);
    this.render();
  }
}

// 손을 뗀 자리에 있는 핀 — 위에 걸린 다른 요소(전선 등)를 건너뛰고 찾는다
export function pinAt(x, y) {
  const els = typeof document.elementsFromPoint === 'function'
    ? document.elementsFromPoint(x, y)
    : [document.elementFromPoint(x, y)];
  for (const el of els) {
    const pin = el?.closest?.('[data-pin]');
    if (pin) return pin;
  }
  return null;
}

export function wirePath(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const off = Math.min(70, Math.max(18, len * 0.22));
  const mx = (a.x + b.x) / 2 - (dy / len) * off * 0.5;
  const my = (a.y + b.y) / 2 + (dx / len) * off * 0.5;
  return `M${n(a.x)} ${n(a.y)}Q${n(mx)} ${n(my)} ${n(b.x)} ${n(b.y)}`;
}

export function partBounds(part) {
  const def = part.type === 'board' ? boardDef(part.board) : PARTS[part.type];
  return { w: def?.w || 60, h: def?.h || 60 };
}

// 부품 옆에 붙는 수치 배지 — 전압·저항·전류
export function badgeText(part, an) {
  const I = an?.el?.get(part.id)?.I || 0;
  const mA = I * 1000;
  const mAtext = mA > 0.0002 ? (mA < 10 ? mA.toFixed(1) : mA.toFixed(0)) + ' mA' : null;
  if (part.type === 'battery') return Number(part.props.voltage ?? 3) + ' V';
  if (part.type === 'resistor') {
    const v = Number(part.props.value) || 220;
    return (v >= 1000 ? (v / 1000) + 'kΩ' : v + ' Ω') + (I > 0.0002 ? ' · ' + mAtext : '');
  }
  if (part.type === 'lamp' || part.type === 'led') return mAtext || '0 mA';
  if (part.type === 'switch') return part.props.on ? '닫힘 · ON' : '열림 · OFF';
  if (part.type === 'button') return part.props.pressed ? '눌림' : '열림';
  if (part.type === 'buzzer') return I > 0.001 ? '♪ ' + mAtext : null;
  if (part.type === 'soil') return Number(part.props.moisture ?? 40) + '%';
  return null;
}
