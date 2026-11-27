// 블록 편집기 화면 — 끌어다 놓기·클릭으로 조립
import { CATALOG, PALETTE, newBlock } from './blocks.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export class BlocksUI {
  constructor(container, opts) {
    this.el = container;
    this.opts = opts;          // { getProgram, onChange }
    this.sel = null;
    this.focusSlot = 'loop';
    this.drag = null;
    this.bind();
  }

  get program() { return this.opts.getProgram(); }

  bind() {
    this.el.addEventListener('click', (e) => this.click(e));
    this.el.addEventListener('change', (e) => this.change(e));
    this.el.addEventListener('input', (e) => this.change(e));
    this.el.addEventListener('pointerdown', (e) => this.grab(e));
    window.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', (e) => this.drop(e));
  }

  // ── 모델 다루기 ────────────────────────────────────────
  listOf(slotId) {
    const p = this.program;
    if (slotId === 'setup') return p.setup;
    if (slotId === 'loop') return p.loop;
    const [kind, id] = slotId.split(':');
    const b = this.findBlock(id);
    if (!b) return null;
    return kind === 'body' ? b.body : b.alt;
  }

  findBlock(id, list = null) {
    const search = (arr) => {
      for (const b of arr) {
        if (b.id === id) return b;
        const hit = search(b.body || []) || search(b.alt || []);
        if (hit) return hit;
      }
      return null;
    };
    return search(list || this.program.setup) || search(this.program.loop);
  }

  parentListOf(id) {
    const p = this.program;
    const search = (arr) => {
      for (const b of arr) {
        if ((b.body || []).some((x) => x.id === id)) return b.body;
        if ((b.alt || []).some((x) => x.id === id)) return b.alt;
        const hit = search(b.body || []) || search(b.alt || []);
        if (hit) return hit;
      }
      return null;
    };
    return search(p.setup) || search(p.loop);
  }

  // ── 그리기 ─────────────────────────────────────────────
  render() {
    const pal = PALETTE.map((t) => `<button type="button" data-add="${t}" title="${esc(CATALOG[t].title)}">${esc(CATALOG[t].title)}</button>`).join('');
    const p = this.program;
    this.el.innerHTML = `
      <div class="blk-pal">${pal}</div>
      ${this.slot('setup', '준비 (setup)', '한 번만 준비해요 · 핀 모드, 변수, 시리얼')}
      ${this.slot('loop', '계속 반복 (loop)', '보드가 켜져 있는 동안 되풀이해요')}`;
  }

  slot(slotId, title, note) {
    const list = this.listOf(slotId);
    const kids = list.map((b) => this.block(b)).join('');
    const hot = this.focusSlot === slotId ? ' hot' : '';
    return `<div class="slot-wrap">
      <div class="slot-title">${esc(title)} <small>${esc(note || '')}</small></div>
      <div class="slot${hot}" data-slot="${slotId}">${kids || '<div class="blk-body-label">여기를 누른 뒤 위 블록을 눌러 추가하세요</div>'}</div>
    </div>`;
  }

  block(b) {
    const def = CATALOG[b.type];
    if (!def) return '';
    const parts = [];
    for (const part of def.parts) parts.push(this.partHtml(part, b));
    if (def.sensor) {
      parts.push(this.controlHtml(def.sensor, b));
      const extra = def.sensorParts[b.fields[def.sensor.f]] || [];
      for (const part of extra) parts.push(this.partHtml(part, b));
    }
    const sel = this.sel === b.id ? ' sel' : '';
    const body = def.body ? `<div class="blk-body" data-slot="body:${b.id}">${(b.body || []).map((x) => this.block(x)).join('')}</div>` : '';
    const alt = def.alt ? `<div class="blk-body-label">아니면</div><div class="blk-body" data-slot="alt:${b.id}">${(b.alt || []).map((x) => this.block(x)).join('')}</div>` : '';
    return `<div class="blk${sel}" data-block="${b.id}" data-kind="${esc(def.kind || 'control')}">
      <span class="grip" data-grip title="끌어서 옮기기">⠿</span>
      <span class="blk-txt">${parts.join(' ')}</span>
      <span class="blk-actions">
        <button type="button" data-act="up" aria-label="위로">↑</button>
        <button type="button" data-act="down" aria-label="아래로">↓</button>
        <button type="button" data-act="del" aria-label="지우기">✕</button>
      </span>
      ${body}${alt}
    </div>`;
  }

  partHtml(part, b) {
    if (typeof part === 'string') return `<span>${esc(part)}</span>`;
    return this.controlHtml(part, b);
  }

  controlHtml(f, b) {
    const v = b.fields[f.f];
    if (f.type === 'select') {
      return `<select data-field="${f.f}" data-block-id="${b.id}" aria-label="${esc(f.f)}">${f.options.map(([val, label]) => `<option value="${esc(val)}"${String(v) === String(val) ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select>`;
    }
    if (f.type === 'number') {
      const min = f.min != null ? ` min="${f.min}"` : '';
      const max = f.max != null ? ` max="${f.max}"` : '';
      return `<input type="number" inputmode="numeric" value="${esc(v)}" data-field="${f.f}" data-block-id="${b.id}" aria-label="${esc(f.f)}"${min}${max}>`;
    }
    const w = f.type === 'var' ? '6' : '9';
    return `<input type="text" size="${w}" value="${esc(v)}" data-field="${f.f}" data-block-id="${b.id}" aria-label="${esc(f.f)}" placeholder="${f.type === 'var' ? '변수' : ''}">`;
  }

  // ── 손짓 ───────────────────────────────────────────────
  click(e) {
    const add = e.target.closest('[data-add]');
    if (add) {
      const list = this.listOf(this.focusSlot) || this.program.loop;
      const b = newBlock(add.getAttribute('data-add'));
      list.push(b);
      this.sel = b.id;
      this.changed();
      return;
    }
    const act = e.target.closest('[data-act]');
    if (act) {
      const holder = act.closest('[data-block]');
      const id = holder?.getAttribute('data-block');
      const b = id ? this.findBlock(id) : null;
      const list = id ? this.parentListOf(id) : null;
      if (!b || !list) return;
      const i = list.indexOf(b);
      const kind = act.getAttribute('data-act');
      if (kind === 'del') { list.splice(i, 1); this.sel = null; }
      if (kind === 'up' && i > 0) { list.splice(i, 1); list.splice(i - 1, 0, b); }
      if (kind === 'down' && i < list.length - 1) { list.splice(i, 1); list.splice(i + 1, 0, b); }
      this.changed();
      return;
    }
    const slot = e.target.closest('[data-slot]');
    if (slot) this.focusSlot = slot.getAttribute('data-slot');
    const blk = e.target.closest('[data-block]');
    if (blk && !e.target.closest('input,select,button')) {
      this.sel = blk.getAttribute('data-block');
    }
    this.render();
  }

  change(e) {
    const t = e.target;
    if (!t.dataset?.field) return;
    const b = this.findBlock(t.dataset.blockId);
    if (!b) return;
    const f = t.dataset.field;
    let v = t.value;
    if (t.type === 'number') v = Number(t.value) || 0;
    b.fields[f] = v;
    const def = CATALOG[b.type];
    if (def?.sensor && f === def.sensor.f) this.render();
    this.opts.onChange?.();
  }

  grab(e) {
    const grip = e.target.closest('[data-grip]');
    if (!grip) return;
    const holder = grip.closest('[data-block]');
    if (!holder) return;
    e.preventDefault();
    this.drag = { id: holder.getAttribute('data-block') };
    const ghost = document.createElement('div');
    ghost.className = 'blk-ghost';
    ghost.textContent = CATALOG[this.findBlock(this.drag.id)?.type]?.title || '블록';
    document.body.appendChild(ghost);
    this.drag.ghost = ghost;
    this.move(e);
  }

  move(e) {
    if (!this.drag) return;
    this.drag.ghost.style.left = (e.clientX + 12) + 'px';
    this.drag.ghost.style.top = (e.clientY + 8) + 'px';
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const slot = under?.closest?.('[data-slot]');
    this.el.querySelectorAll('.slot.over').forEach((s) => s.classList.remove('over'));
    if (slot && !slot.contains(this.drag.ghost)) slot.classList.add('over');
  }

  drop(e) {
    if (!this.drag) return;
    const { id, ghost } = this.drag;
    ghost.remove();
    this.drag = null;
    this.el.querySelectorAll('.slot.over').forEach((s) => s.classList.remove('over'));
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const slot = under?.closest?.('[data-slot]');
    if (!slot) return;
    const target = slot.getAttribute('data-slot');
    const b = this.findBlock(id);
    const from = this.parentListOf(id);
    if (!b || !from) return;
    const to = this.listOf(target);
    if (!to || to === from) { this.render(); return; }
    from.splice(from.indexOf(b), 1);
    to.push(b);
    this.focusSlot = target;
    this.changed();
  }

  changed() {
    this.render();
    this.opts.onChange?.();
  }
}
