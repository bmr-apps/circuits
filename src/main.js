// 별무리 전자 공학 디자이너 — 화면·실행·저장을 잇는 중심 파일
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './style.css';
import { applyAppInfo } from './app-info.js';
import { loginWithGoogle, logout, onUserChange } from './auth.js';
import { boardDef } from './boards.js';
import { PART_LIST, PARTS, partTitle } from './parts.js';
import {
  newCircuit, addPart, removePart, addWire, removeWire, switchBoard, serialize, deserialize, partById,
} from './circuit.js';
import { Canvas } from './canvas.js';
import { Sim, circuitWarnings, analyzeCircuit, partStateFromAnalysis, LAMP_R } from './sim.js';
import { View3D } from './view3d.js';
import { schematicSVG } from './schematic.js';
import { LESSONS, lessonById, lessonIndex, PART_ROLE } from './lessons.js';
import { Runner } from './lang/eval.js';
import { generate, emptyProgram } from './blocks.js';
import { BlocksUI } from './blocks-ui.js';
import { PRESETS, loadPreset, presetById } from './presets.js';
import { SerialLink, FirmataDevice, MicroPythonBoard, serialSupported } from './realboard.js';
import * as projects from './projects.js';
import { local } from './store.js';

const $ = (id) => document.getElementById(id);
const ROT = [0, 90, 180, 270];

const state = {
  board: 'uno',
  circuit: null,
  program: emptyProgram(),
  code: '',
  codeSource: 'blocks',
  name: '',
  selected: null,
  tab: 'code',
  running: false,
  runner: null,
  sim: null,
  real: null,
  history: [],
  user: null,
  mode: 'free',        // 'lesson' | 'free'
  view: '2d',          // '3d' | '2d'
  lessonId: null,
  lessonVariant: 0,
  lessonTab: 'overview',
  lessonPins: null,    // 레슨에서 미리 켜 둔 핀 상태
};

/* ── 오디오(부저) ─────────────────────────────────────── */
const audio = {
  ctx: null, osc: null, gain: null,
  ensure() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.gain = this.ctx.createGain();
      this.gain.gain.value = 0;
      this.gain.connect(this.ctx.destination);
      this.osc = this.ctx.createOscillator();
      this.osc.type = 'square';
      this.osc.frequency.value = 440;
      this.osc.connect(this.gain);
      this.osc.start();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  },
  tone(freq) {
    this.ensure();
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.osc.frequency.setTargetAtTime(Math.max(20, Math.min(8000, freq)), t, 0.01);
    this.gain.gain.setTargetAtTime(0.045, t, 0.01);
  },
  stop() {
    if (!this.ctx) return;
    this.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
  },
};

/* ── 시리얼 모니터 ─────────────────────────────────────── */
const serialLog = $('serial-log');
let serialCount = 0;
let serialPartial = null;   // Serial.print 처럼 줄바꿈 없이 이어지는 출력을 붙여 둘 줄
function pushSerialLine(div) {
  serialLog.appendChild(div);
  serialCount++;
  while (serialCount > 300) { serialLog.firstElementChild?.remove(); serialCount--; }
}
function appendSerial(text, kind = 'out') {
  if (text == null) return;
  const raw = String(text);
  serialLog.scrollTop = serialLog.scrollHeight;
  if (kind === 'sys' || kind === 'err') {
    serialPartial = null;
    const div = document.createElement('div');
    div.className = kind === 'err' ? 'ln-err' : 'ln-sys';
    div.textContent = raw.replace(/\n$/, '');
    pushSerialLine(div);
    serialLog.scrollTop = serialLog.scrollHeight;
    return;
  }
  const cls = kind === 'in' ? 'ln-in' : '';
  const parts = raw.split('\n');
  for (let i = 0; i < parts.length; i++) {
    if (!serialPartial) {
      if (parts[i] === '' && i === parts.length - 1) break;
      serialPartial = document.createElement('div');
      if (cls) serialPartial.className = cls;
      pushSerialLine(serialPartial);
    }
    serialPartial.textContent += parts[i];
    if (i < parts.length - 1) serialPartial = null;
  }
  serialLog.scrollTop = serialLog.scrollHeight;
}
function serialStatus(text) { $('serial-status').textContent = text; }

/* ── 알림 ─────────────────────────────────────────────── */
let toastTimer = null;
function toast(msg, warn = false) {
  const el = $('toast');
  el.textContent = msg;
  el.className = 'toast' + (warn ? ' warn' : '');
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, warn ? 4600 : 2600);
}

/* ── 캔버스 ───────────────────────────────────────────── */
const canvas = new Canvas($('canvas'), {
  getCircuit: () => state.circuit,
  getState: () => partStateNow,
  getAnalysis: () => analysisNow(),
  getSelection: () => state.selected,
  onSelect: (sel) => { state.selected = sel; renderPartPanel(); },
  onBeforeEdit: () => pushHistory(),
  onEdit: () => { afterEdit(); },
  onWire: (from, to) => {
    pushHistory();
    const w = addWire(state.circuit, from, to);
    if (!w) { toast('같은 핀이거나 이미 이어진 핀이에요', true); return; }
    afterEdit();
  },
  onHint: (text) => {
    const hint = $('hint');
    hint.textContent = text || '';
    hint.hidden = !text;
  },
  onToggleButton: (part) => { afterToggle(part); },
});

/* ── 3D 실험실 ────────────────────────────────────────── */
const view3d = new View3D($('lab3d'), {
  getCircuit: () => state.circuit,
  getAnalysis: () => analysisNow(),
  getState: (part) => partStateNow(part),
  onSelect: (sel) => {
    state.selected = sel;
    canvas.sel = sel;
    renderPartPanel();
    canvas.render();
  },
  onToggle: (part) => togglePart(part),
});

/* ── 회로 계산 캐시 ───────────────────────────────────── */
let anCache = { key: '\u0000', an: null };
function circuitSig() {
  const c = state.circuit;
  if (!c) return '';
  let s = c.board + '#';
  for (const p of c.parts) {
    const pr = p.props || {};
    s += p.id + ':' + p.type + ':' + pr.on + ',' + pr.pressed + ',' + pr.voltage + ',' + pr.value + ',' + pr.color + ';';
  }
  for (const w of c.wires) s += w.from.part + w.from.pin + '>' + w.to.part + w.to.pin + ';';
  if (state.lessonPins) for (const [k, v] of state.lessonPins) s += k + v.mode + v.value;
  return s;
}

function analysisNow() {
  if (state.sim) return state.sim.analysis();
  const key = circuitSig();
  if (anCache.key !== key) anCache = { key, an: analyzeCircuit(state.circuit, state.lessonPins) };
  return anCache.an;
}

function partStateNow(part) {
  if (state.sim) return state.sim.partState(part);
  return partStateFromAnalysis(part, analysisNow());
}

function togglePart(part) {
  if (!part) return;
  if (part.type === 'switch') part.props.on = !part.props.on;
  else if (part.type === 'button') part.props.pressed = !part.props.pressed;
  else return;
  afterToggle(part);
}

function afterToggle(part) {
  if (state.sim) state.sim.ver++;
  canvas.render();
  if (view3d.ok) view3d.markDirty();
  if (part) { state.selected = { kind: 'part', id: part.id }; renderPartPanel(); }
  autosave();
  if (state.mode === 'lesson') renderLessonPanel();
}

/* ── 보기(3D/2D)·모드(레슨/자유) ──────────────── */
function setView(v, opts = {}) {
  if (v === '3d' && !view3d.ok) {
    v = '2d';
    if (!opts.silent) toast('이 브라우저에서는 3D(WebGL)를 쓸 수 없어 2D 배선으로 보여 드려요', true);
  }
  state.view = v;
  $('lab3d').hidden = v !== '3d';
  const svgEl = $('canvas');
  if (v === '3d') svgEl.setAttribute('hidden', '');
  else svgEl.removeAttribute('hidden');
  $('canvas-tools').hidden = v === '3d';
  $('lab3d-tools').hidden = v !== '3d';
  for (const b of document.querySelectorAll('[data-view]')) {
    const on = b.getAttribute('data-view') === v;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  if (v === '3d') view3d.resume();
  else { view3d.pause(); canvas.render(); }
}

function applyModeUI() {
  const lesson = state.mode === 'lesson';
  document.body.classList.toggle('lesson-mode', lesson);
  $('lesson-bar').hidden = !lesson;
  $('lesson-panel').hidden = !lesson;
  $('code-tabs').hidden = lesson;
  $('palette').hidden = lesson;
  if (lesson) { $('code-panel').hidden = true; $('blocks-panel').hidden = true; }
  for (const b of document.querySelectorAll('[data-mode]')) {
    const on = b.getAttribute('data-mode') === state.mode;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
}

function setMode(mode) {
  if (state.mode === mode) return;
  state.mode = mode;
  applyModeUI();
  if (mode === 'lesson') {
    loadLesson(state.lessonId || LESSONS[0].id, state.lessonVariant || 0);
    setView('3d', { silent: true });
  } else {
    setTab(state.tab);
    renderAll();
    toast('자유 설계 모드 — 부품을 넣고 코드를 고쳐 보세요');
  }
}

/* ── 상태 반영 ────────────────────────────────────────── */
let saveTimer = null;
function autosave() {
  if (state.mode === 'lesson') return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    local.set('project', projectPayload(state.name));
  }, 350);
}

function projectPayload(name) {
  return {
    name: name || state.name || '이름 없는 회로',
    updated: new Date().toISOString(),
    circuit: serialize(state.circuit),
    program: state.program,
    code: state.code,
    codeSource: state.codeSource,
  };
}

function applyProject(p, silent = false) {
  state.circuit = deserialize(p.circuit || p);
  state.board = state.circuit.board;
  state.program = p.program && Array.isArray(p.program.setup) ? p.program : emptyProgram();
  state.codeSource = p.codeSource === 'text' ? 'text' : 'blocks';
  state.code = typeof p.code === 'string' ? p.code : generate(state.program, boardDef(state.board));
  state.name = p.name || '';
  state.selected = null;
  state.history = [];
  state.lessonPins = null;
  state.lessonId = null;
  anCache = { key: '\u0000', an: null };
  if (!silent) { renderAll(); autosave(); }
}

function syncCode() {
  state.code = generate(state.program, boardDef(state.board));
  state.codeSource = 'blocks';
  $('editor').value = state.code;
  updateCodeNote();
}

function updateCodeNote() {
  const board = boardDef(state.board);
  $('lang-chip').textContent = board.langLabel;
  const note = $('code-note');
  note.textContent = state.codeSource === 'text'
    ? '직접 고친 코드예요 — 블록을 만지면 코드가 새로 만들어져요'
    : '블록에서 만든 코드예요';
  $('tabs-note').textContent = state.codeSource === 'text'
    ? '코드를 직접 고쳤어요 · 실행은 이 코드로 해요'
    : '블록으로 조립하면 코드가 자동으로 만들어져요';
}

function renderAll() {
  state.board = state.circuit.board;
  const board = boardDef(state.board);
  $('editor').value = state.code;
  $('board-badge').textContent = state.circuit.parts.some((p) => p.type === 'board') ? board.name : '건전지 회로';
  for (const btn of document.querySelectorAll('[data-board]')) {
    const on = btn.getAttribute('data-board') === state.board;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  $('blocks-lang').textContent = board.langLabel;
  updateCodeNote();
  canvas.render();
  blocksUI.render();
  renderPartPanel();
  updateRunUI();
  if (state.mode === 'lesson') { renderLessonBar(); renderLessonPanel(); }
  if (view3d.ok) view3d.markDirty();
}

function afterEdit() {
  state.circuit.presetId = null;
  autosave();
  canvas.render();
  if (view3d.ok) view3d.markDirty();
  if (state.mode === 'lesson') renderLessonPanel();
}

function pushHistory() {
  try {
    state.history.push(JSON.stringify(serialize(state.circuit)));
    if (state.history.length > 60) state.history.shift();
  } catch { /* 무시 */ }
}

function undo() {
  const last = state.history.pop();
  if (!last) { toast('되돌릴 것이 없어요'); return; }
  const keepName = state.name;
  state.circuit = deserialize(JSON.parse(last));
  state.selected = null;
  state.name = keepName;
  canvas.render();
  autosave();
}

/* ── 부품 팔레트 ──────────────────────────────────────── */
function renderPalette() {
  const host = $('palette');
  host.innerHTML = '';
  for (const type of PART_LIST) {
    const def = PARTS[type];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pal-item';
    btn.title = def.name + ' 넣기';
    btn.innerHTML = `<svg viewBox="-72 -44 144 88" preserveAspectRatio="xMidYMid meet" aria-hidden="true">${def.svg({ ...def.defaults }, {})}</svg><span>${def.name}</span>`;
    btn.addEventListener('click', () => {
      pushHistory();
      const spot = freeSpot();
      const p = addPart(state.circuit, type, spot.x, spot.y);
      state.selected = { kind: 'part', id: p.id };
      canvas.select(state.selected);
      afterEdit();
      toast(def.name + ' 를 넣었어요 — 핀을 눌러 전선을 이어 보세요');
    });
    host.appendChild(btn);
  }
}

function freeSpot() {
  const base = { x: 690, y: 170 };
  for (let i = 0; i < 30; i++) {
    const x = base.x + (i % 3) * 110;
    const y = base.y + Math.floor(i / 3) * 110;
    const taken = state.circuit.parts.some((p) => p.type !== 'board' && Math.abs(p.x - x) < 60 && Math.abs(p.y - y) < 50);
    if (!taken) return { x, y };
  }
  return { x: base.x + Math.round(Math.random() * 120), y: base.y + Math.round(Math.random() * 120) };
}

/* ── 부품 조절 패널 ───────────────────────────────────── */
function renderPartPanel() {
  const host = $('part-panel');
  const sel = state.selected;
  const part = sel?.kind === 'part' ? partById(state.circuit, sel.id) : null;
  const def = part ? PARTS[part.type] : null;
  if (!part || !def || !def.controls?.length) { host.hidden = true; host.innerHTML = ''; return; }
  host.hidden = false;
  host.innerHTML = `<b>${partTitle(part)}</b>` + def.controls.map((c) => {
    if (c.type === 'select') {
      return `<label>${c.label}<select data-prop="${c.key}">${c.options.map(([v, l]) => `<option value="${v}"${String(part.props[c.key]) === String(v) ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`;
    }
    return `<label>${c.label} <output>${part.props[c.key]}</output><input type="range" data-prop="${c.key}" min="${c.min}" max="${c.max}" step="${c.step || 1}" value="${part.props[c.key]}"></label>`;
  }).join('');
  host.oninput = (e) => {
    const key = e.target.dataset.prop;
    if (!key) return;
    if (e.target.tagName === 'SELECT') {
      const v = e.target.value;
      part.props[key] = v === 'true' ? true : v === 'false' ? false : v;
    } else {
      part.props[key] = Number(e.target.value);
    }
    const out = e.target.closest('label')?.querySelector('output');
    if (out) out.textContent = part.props[key];
    const title = host.querySelector('b');
    if (title) title.textContent = partTitle(part);
    if (state.sim) state.sim.ver++;
    canvas.render();
    if (view3d.ok) view3d.markDirty();
    if (state.mode === 'lesson') renderLessonPanel();
    autosave();
  };
  host.onchange = host.oninput;
}

/* ── 기초 수업(레슨) ──────────────────────────────────── */
function loadLesson(id, variant = 0) {
  const l = lessonById(id);
  if (!l) return;
  stop();
  const v = l.variants?.[variant] || null;
  const built = (v ? v.build : l.build)();
  state.circuit = built.circuit;
  state.board = state.circuit.board;
  state.program = built.program || emptyProgram();
  state.codeSource = 'blocks';
  state.code = generate(state.program, boardDef(state.board));
  state.lessonPins = built.pins || null;
  state.lessonId = id;
  state.lessonVariant = variant;
  state.selected = null;
  state.history = [];
  state.sim = null;
  anCache = { key: '\u0000', an: null };
  canvas.sel = null;
  renderAll();
}

function renderLessonBar() {
  const host = $('lb-chips');
  host.innerHTML = LESSONS.map((l) => `<button type="button" class="lb-chip${l.id === state.lessonId ? ' on' : ''}" data-lesson="${l.id}" aria-pressed="${l.id === state.lessonId}"><b>${l.num}</b><span>${l.short}</span></button>`).join('');
  const l = lessonById(state.lessonId);
  $('lb-now').textContent = l ? '레슨 ' + l.num + ' · ' + l.title : '';
}

function nowText(an) {
  if (!an?.closed) return '지금: 회로가 열려 있어 전류가 흐르지 않아요 — 길을 닫아 보세요.';
  return '지금: 회로가 닫혔어요 · ' + currentText(an) + ' · 전압 ' + an.voltage.toFixed(1) + ' V · 합성 저항 ' + Math.round(eqR(an)) + ' Ω';
}

// 전류 표시 — 1 A 가 넘으면 A 로
function fmtI(a) {
  const mA = (a || 0) * 1000;
  return mA >= 1000 ? (a || 0).toFixed(2) + ' A' : mA.toFixed(1) + ' mA';
}

// 합성 저항 — LED 문턱 전압이 있으면 저항 성분만, 아니면 V/I 로 계산
function eqR(an) {
  if (!an?.closed) return 0;
  if (an.vf > 0) return an.totalR;
  return an.totalI > 0 ? an.voltage / an.totalI : an.totalR;
}

function currentText(an) {
  if (an.paths && an.paths.length > 1) return '전류 가지마다 ' + fmtI(an.current) + ' · 전체 ' + fmtI(an.totalI || an.current);
  return '전류 ' + fmtI(an.totalI || an.current);
}

function schematicControls() {
  const bat = state.circuit.parts.find((p) => p.type === 'battery');
  const res = state.circuit.parts.find((p) => p.type === 'resistor');
  let html = '<div class="sch-controls">';
  if (bat) {
    const vol = Number(bat.props.voltage) || 3;
    html += `<label class="sch-ctl"><span>전압</span><output>${vol.toFixed(1)} V</output><input type="range" min="1.5" max="9" step="0.5" value="${vol}" data-sch-volt="${escapeHtml(bat.id)}" aria-label="건전지 전압"></label>`;
  }
  if (res) {
    html += `<label class="sch-ctl"><span>저항</span><select data-sch-res="${escapeHtml(res.id)}" aria-label="저항 값">`;
    for (const vv of [220, 330, 1000, 10000]) {
      html += `<option value="${vv}"${Number(res.props.value) === vv ? ' selected' : ''}>${vv >= 1000 ? vv / 1000 + ' kΩ' : vv + ' Ω'}</option>`;
    }
    html += '</select></label>';
  }
  html += '</div>';
  html += '<p class="sch-note">회로도 안의 스위치·버튼을 누르면 3D·2D 화면이 함께 바뀝니다.</p>';
  return html;
}

function formulaHTML(an) {
  const bat = state.circuit.parts.find((p) => p.type === 'battery');
  const V = an?.closed ? an.voltage : (bat ? Number(bat.props.voltage) || 3 : 0);
  const R = eqR(an);
  const I = an?.closed ? (an.totalI || an.current) : 0;
  const vf = an?.vf || 0;
  const mA = I * 1000;
  const out = [];
  out.push(`<h3>지금 회로의 수식</h3>`);
  out.push(`<div class="fx-grid">
    <div class="fx-card v"><b>V</b><span>${V.toFixed(1)} V</span><small>전압</small></div>
    <div class="fx-card r"><b>R</b><span>${an?.closed ? Math.round(R) + ' Ω' : '—'}</span><small>합성 저항</small></div>
    <div class="fx-card i"><b>I</b><span>${fmtI(I)}</span><small>${an?.paths && an.paths.length > 1 ? '전체 전류' : '전류'}</small></div>
  </div>`);
  if (an?.closed && an.paths && an.paths.length > 1) {
    out.push(`<p class="fx-line dim">길이 ${an.paths.length}개(병렬)라 각 길의 전류는 ${fmtI(an.current)}, 전체는 ${fmtI(I)} 입니다.</p>`);
  }
  if (!an?.closed) {
    out.push(`<p class="fx-line">회로가 열려 있어 전류가 흐르지 않습니다 → <b>I = 0 mA</b></p>`);
    out.push(`<p class="fx-line dim">스위치·버튼을 닫으면 계산이 나타납니다.</p>`);
  } else {
    if (vf > 0) {
      out.push(`<p class="fx-line">LED는 문턱 전압 V<sub>f</sub> = ${vf.toFixed(1)} V 를 먼저 쓰고, 남은 전압이 저항에 걸립니다.<br><b>I = (V − V<sub>f</sub>) / R = (${V.toFixed(1)} − ${vf.toFixed(1)}) / ${Math.round(R)} Ω = ${mA.toFixed(1)} mA</b></p>`);
    } else {
      out.push(`<p class="fx-line">옴의 법칙 <b>V = I × R</b> 을 전류로 풀면<br><b>I = V / R = ${V.toFixed(1)} V / ${Math.round(R)} Ω = ${I.toFixed(4)} A = ${mA.toFixed(1)} mA</b></p>`);
      out.push(`<p class="fx-line dim">전압을 두 배로 올리면 전류도 두 배가 되고, 저항을 두 배로 올리면 전류는 절반이 됩니다.</p>`);
    }
    const rows = (an.elements || []).filter((e) => e.type !== 'switch' && e.type !== 'button').map((e) => {
      const st = an.el.get(e.id);
      const part = partById(state.circuit, e.id);
      const drop = st ? st.I * st.R + (st.vf || 0) : 0;
      return `<tr><td>${escapeHtml(part ? partTitle(part) : e.type)}</td><td>${st ? Math.round(st.R) + ' Ω' : '—'}</td><td>${st ? (st.I * 1000).toFixed(1) + ' mA' : '0 mA'}</td><td>${drop.toFixed(2)} V</td></tr>`;
    }).join('');
    if (rows) out.push(`<table class="fx-table"><thead><tr><th>부품</th><th>저항</th><th>전류</th><th>전압 강하</th></tr></thead><tbody>${rows}</tbody></table>`);
    const lamps = (an.elements || []).filter((e) => e.type === 'lamp');
    if (lamps.length >= 2) {
      if (an.paths.length <= 1) {
        out.push(`<p class="fx-line">직렬 연결이에요. 저항이 그대로 더해집니다.<br><b>R = ${lamps.map(() => Math.round(LAMP_R)).join(' + ')} = ${Math.round(an.Req)} Ω</b> → 전류가 작아져 전구가 어두워집니다.</p>`);
      } else {
        out.push(`<p class="fx-line">병렬 연결이에요. 길마다 전류가 따로 흐르고 전체는 그 합입니다.<br><b>I = ${an.paths.map((p) => (p.I * 1000).toFixed(1)).join(' mA + ')} mA = ${(an.totalI * 1000).toFixed(1)} mA</b> → 전구마다 같은 전압을 받습니다.</p>`);
        out.push(`<p class="fx-line dim">합성 저항은 1/R = ${an.paths.map(() => '1/' + Math.round(LAMP_R)).join(' + ')} 이라 ${Math.round(an.Req)} Ω 으로 줄어듭니다(작을수록 전류가 많이 흐릅니다).</p>`);
      }
    }
  }
  if (an?.warnings?.length) out.push(`<ul class="fx-warn">${an.warnings.map((w) => `<li>⚠ ${escapeHtml(w)}</li>`).join('')}</ul>`);
  return out.join('');
}

function renderLessonPanel() {
  const l = lessonById(state.lessonId);
  const host = $('lesson-body');
  if (!l) { host.innerHTML = ''; return; }
  const an = analysisNow();
  const variants = l.variants || [];
  const vi = Math.min(state.lessonVariant || 0, Math.max(0, variants.length - 1));
  let html = '';
  if (state.lessonTab === 'parts') {
    const parts = state.circuit.parts.filter((p) => p.type !== 'board');
    const board = state.circuit.parts.find((p) => p.type === 'board');
    html = `<h3>이 회로에 쓰인 부품</h3><ul class="ls-parts">`
      + parts.map((p) => `<li><b>${escapeHtml(partTitle(p))}</b><span>${PART_ROLE[p.type] || ''}</span></li>`).join('')
      + (board ? `<li><b>${escapeHtml(boardDef(board.board).name)}</b><span>${PART_ROLE.board}</span></li>` : '')
      + `</ul><p class="ls-tip">부품을 누르면 2D 화면에서 고르고 값을 바꿀 수 있어요.</p>`;
  } else if (state.lessonTab === 'schematic') {
    html = `<div class="sch-wrap">${schematicSVG(state.circuit, an)}</div>` + schematicControls();
  } else if (state.lessonTab === 'formula') {
    html = formulaHTML(an);
  } else {
    html = `<div class="ls-head"><span class="ls-num">레슨 ${l.num}</span><h2>${escapeHtml(l.title)}</h2></div>
      <p class="ls-goal">${l.goal}</p>
      ${variants.length ? `<div class="ls-variants">${variants.map((x, i) => `<button type="button" class="mini${i === vi ? ' on' : ''}" data-lesson-variant="${i}">${x.label}</button>`).join('')}</div>` : ''}
      <div class="ls-now ${an.closed && !an.warnings?.length ? 'on' : an.closed ? 'warn' : 'off'}">${nowText(an)}</div>
      ${an.warnings?.length ? `<ul class="fx-warn">${an.warnings.map((w) => `<li>⚠ ${escapeHtml(w)}</li>`).join('')}</ul>` : ''}
      <h3>지금 해 볼 것</h3>
      <ol class="ls-steps">${l.steps.map((s) => `<li>${s}</li>`).join('')}</ol>
      ${l.codeNote ? `<h3>이 회로의 코드</h3><pre class="ls-code">${escapeHtml(l.codeNote)}</pre>` : ''}
      ${l.action ? `<div class="ls-actions"><button type="button" class="btn primary" data-lesson-action="${l.action.run}">${l.action.label}</button></div>` : ''}
      <p class="ls-tip">3D 화면은 끌어서 돌리고, 스크롤(모바일은 두 손가락)로 확대합니다. 스위치·버튼은 3D에서 직접 누를 수 있어요.</p>`;
  }
  host.innerHTML = html;
}

function refreshSchematic() {
  const wrap = $('lesson-body').querySelector('.sch-wrap');
  if (wrap) wrap.innerHTML = schematicSVG(state.circuit, analysisNow());
  canvas.render();
  if (view3d.ok) view3d.markDirty();
}

function runLessonAction(kind) {
  if (kind === 'free') { setMode('free'); return; }
  if (kind === 'sonar') {
    setMode('free');
    loadPresetUI('sonar');
    return;
  }
}

/* ── 실행 ─────────────────────────────────────────────── */
let rafId = null;
let lastPaint = 0;

function paintLoop(ts) {
  if (!state.running || !state.sim) { rafId = null; return; }
  state.sim.tick();
  if (ts - lastPaint > 80) { lastPaint = ts; canvas.render(); }
  rafId = requestAnimationFrame(paintLoop);
}

function updateRunUI() {
  $('btn-run').hidden = state.running;
  $('btn-stop').hidden = !state.running;
  $('btn-run').disabled = state.running;
  const realBtn = $('btn-real');
  if (state.real) {
    realBtn.textContent = state.real.kind === 'uno' ? '🔌 연결됨 · Arduino' : '🔌 연결됨 · ESP32';
    realBtn.classList.add('on');
  } else {
    realBtn.textContent = '🔌 실제 보드 연결';
    realBtn.classList.remove('on');
  }
  $('btn-run').textContent = state.real ? '▶ 실제 보드에서 실행' : '▶ 시뮬레이션 실행';
}

function virtualDevice(sim) {
  return {
    pinMode: (p, m) => sim.setMode(p, m),
    digitalWrite: (p, v) => sim.digitalWrite(p, v),
    digitalRead: (p) => sim.digitalRead(p),
    analogWrite: (p, v) => sim.analogWrite(p, v),
    analogRead: (p) => sim.analogRead(p),
    tone: (p, f, d) => sim.tone(p, f, d),
    noTone: () => sim.noTone(),
    servoWrite: (p, a) => sim.servoWrite(p, a),
    servoAttach: () => {},
    displayPrint: (kind, row, col, text) => { sim.displayCursor(kind, col, row); sim.displayPrint(kind, text); },
    displayClear: (kind) => sim.displayClear(kind),
    dhtRead: (p, k) => sim.dhtValue(p, k),
    pulseIn: (p, v, t) => sim.pulseIn(p, v, t),
    millis: () => sim.millis(),
    available: () => 0,
    readSerial: () => null,
    readString: () => '',
  };
}

async function run() {
  if (state.running) return;
  const board = boardDef(state.board);
  const code = state.code;
  if (!code.trim()) {
    toast(state.mode === 'lesson' ? '이 레슨은 코드 없이 회로를 관찰해요 — 스위치나 버튼을 눌러 보세요' : '코드가 비어 있어요', true);
    return;
  }
  serialLog.innerHTML = '';
  serialCount = 0;
  serialPartial = null;
  serialStatus(state.real ? '실제 보드 실행 중' : '시뮬레이션 실행 중');
  appendSerial(state.real ? '— 실제 보드에서 실행 —' : '— 시뮬레이션 실행 —', 'sys');
  try { audio.ensure(); } catch { /* 소리는 없어도 됨 */ }

  if (state.real) return runReal(board, code);

  stopSimOnly();
  state.sim = new Sim(state.circuit, { onSerial: (t, k) => appendSerial(t, k), audio });
  state.sim.speed = Number($('speed').value) || 1;
  const warnings = circuitWarnings(state.circuit);
  if (warnings.length) appendSerial('회로 점검: ' + warnings.join(' / '), 'sys');
  state.running = true;
  updateRunUI();
  if (!rafId) rafId = requestAnimationFrame(paintLoop);

  const runner = new Runner({
    board,
    device: virtualDevice(state.sim),
    serial: (t) => appendSerial(t),
    speed: state.sim.speed,
    onNote: (m) => appendSerial(m, 'sys'),
  });
  state.runner = runner;
  try {
    const result = await runner.run(code);
    if (result.stopped === false) appendSerial('— 실행이 끝났어요 —', 'sys');
  } catch (e) {
    if (!runner.stopped) {
      appendSerial('⚠ ' + e.message, 'err');
      toast(e.message, true);
    }
  } finally {
    state.running = false;
    state.runner = null;
    audio.stop();
    if (state.sim) { state.sim.tick(); canvas.render(); }
    serialStatus(state.real ? '연결됨' : '대기');
    updateRunUI();
  }
}

async function runReal(board, code) {
  state.running = true;
  updateRunUI();
  try {
    if (state.real.kind === 'uno') {
      if (board.kind !== 'cpp') throw new Error('아두이노에는 C++ 코드가 필요해요 — 보드를 Arduino Uno로 바꾸거나 예제를 불러와 주세요');
      const device = state.real.device;
      const runner = new Runner({
        board: boardDef('uno'),
        device,
        serial: (t) => appendSerial(t),
        speed: 1,
        onNote: (m) => appendSerial(m, 'sys'),
      });
      state.runner = runner;
      await runner.run(code);
    } else {
      if (board.kind !== 'python') throw new Error('ESP32에는 MicroPython 코드가 필요해요 — 보드를 ESP32로 바꾸거나 예제를 불러와 주세요');
      await state.real.mpy.run(code);
    }
  } catch (e) {
    appendSerial('⚠ ' + e.message, 'err');
    toast(e.message, true);
  } finally {
    state.running = false;
    state.runner = null;
    updateRunUI();
    serialStatus(state.real ? '연결됨' : '대기');
  }
}

function stopSimOnly() {
  if (state.runner) state.runner.stop();
  if (state.sim) { state.sim.noTone(); state.sim.tick(); }
  audio.stop();
}

async function stop() {
  const wasRunning = state.running || state.runner;
  stopSimOnly();
  if (state.real?.kind === 'esp32') {
    try { await state.real.mpy.stop(); } catch { /* 무시 */ }
  }
  state.running = false;
  state.runner = null;
  serialStatus(state.real ? '연결됨' : '대기');
  updateRunUI();
  if (wasRunning) appendSerial('— 멈췄어요 —', 'sys');
  canvas.render();
}

/* ── 실제 보드 ────────────────────────────────────────── */
function openRealGuide() {
  if (state.real) {
    const link = state.real.link;
    state.real = null;
    link?.close?.();
    updateRunUI();
    toast('보드 연결을 끊었어요');
    return;
  }
  const body = $('guide-body');
  body.innerHTML = `
    <p>브라우저(크롬·엣지 데스크톱)의 Web Serial 로 보드를 연결합니다. 보드는 USB 케이블로 컴퓨터에 꽂혀 있어야 해요.</p>
    <h3>Arduino Uno R3 — StandardFirmata</h3>
    <ol>
      <li>Arduino IDE 에서 <code>파일 → 예제 → Firmata → StandardFirmata</code> 를 열고 보드에 올립니다.</li>
      <li>아래 <b>Arduino Uno 연결</b> 을 누르고, 목록에서 보드를 고릅니다 (57600 baud).</li>
      <li>그 뒤 <b>실제 보드에서 실행</b> 을 누르면 작성한 C++ 코드의 핀 동작이 실제 보드에 적용됩니다.</li>
    </ol>
    <p class="modal-desc">Firmata 로는 디지털·PWM·아날로그 읽기를 합니다. 부저 소리·초음파·DHT·LCD 는 시뮬레이션에서 확인해 주세요.</p>
    <h3>ESP32 DevKit — MicroPython</h3>
    <ol>
      <li><a href="https://micropython.org/download/ESP32_GENERIC/" target="_blank" rel="noreferrer">micropython.org</a> 에서 ESP32용 .bin 을 받아 <code>esptool.py write_flash</code> 또는 Thonny 의 <b>MicroPython 설치</b>로 올립니다.</li>
      <li>아래 <b>ESP32 연결</b> 을 누르고 포트를 고릅니다 (115200 baud).</li>
      <li>코드를 보내면 바로 실행되고, 시리얼 모니터에 출력이 흐릅니다.</li>
    </ol>
    <p class="modal-desc">ESP32에서 화면·서보 도우미 함수(servo_write, lcd_print 등)는 보내기 전에 자동으로 붙습니다. LCD 글자는 실제 보드에서 시리얼로 출력됩니다 — 실제 LCD 는 MicroPython I2C 드라이버가 필요해요.</p>
    <div class="modal-actions">
      <button type="button" class="btn primary" data-connect="uno">Arduino Uno 연결</button>
      <button type="button" class="btn real" data-connect="esp32">ESP32 연결</button>
    </div>`;
  $('guide-dialog').showModal();
}

async function connectReal(kind) {
  if (!serialSupported()) {
    toast('이 브라우저는 실제 보드 연결(Web Serial)을 지원하지 않아요 — 크롬·엣지 데스크톱에서 열어 주세요', true);
    return;
  }
  const link = new SerialLink({});
  try {
    if (kind === 'uno') {
      await link.open(57600);
      const device = new FirmataDevice(boardDef('uno'), link, {
        onNote: (m) => appendSerial(m, 'sys'),
        onSerial: (m) => appendSerial(m),
      });
      await device.connect();
      state.real = { kind: 'uno', link, device };
      if (state.board !== 'uno') setBoard('uno');
      appendSerial('Arduino Uno 에 연결했어요 (StandardFirmata)', 'sys');
    } else {
      const mpy = new MicroPythonBoard(link, {
        onOutput: (t) => appendSerial(t.replace(/\x04/g, '')),
        onNote: (m) => appendSerial(m, 'sys'),
      });
      await link.open(115200);
      await new Promise((r) => setTimeout(r, 1200));
      await mpy.connect();
      state.real = { kind: 'esp32', link, mpy };
      if (state.board !== 'esp32') setBoard('esp32');
      appendSerial('ESP32 에 연결했어요 (MicroPython)', 'sys');
    }
    $('guide-dialog').close();
    serialStatus('연결됨');
    updateRunUI();
    toast('보드에 연결했어요');
  } catch (e) {
    try { await link.close(); } catch { /* 무시 */ }
    toast('연결하지 못했어요: ' + (e?.message || e), true);
  }
}

/* ── 보드·회로 ────────────────────────────────────────── */
function setBoard(id) {
  if (state.board === id) return;
  stop();
  const presetId = state.circuit.presetId;
  if (presetId) {
    const loaded = loadPreset(presetId, id);
    state.circuit = loaded.circuit;
    state.program = loaded.program;
    state.board = id;
    state.codeSource = 'blocks';
    syncCode();
  } else {
    switchBoard(state.circuit, id);
    state.board = id;
    if (state.codeSource === 'blocks') syncCode();
    else toast('보드를 바꿨어요 — 코드는 그대로예요. 새 보드에 맞게 고쳐 주세요', true);
  }
  state.sim = null;
  renderAll();
  autosave();
}

function loadPresetUI(id) {
  stop();
  const loaded = loadPreset(id, state.board);
  state.circuit = loaded.circuit;
  state.program = loaded.program;
  state.codeSource = 'blocks';
  state.sim = null;
  state.lessonPins = null;
  state.lessonId = null;
  anCache = { key: '\u0000', an: null };
  syncCode();
  state.selected = null;
  state.history = [];
  renderAll();
  autosave();
  const dlg = $('preset-dialog');
  if (dlg.open) dlg.close();
  toast(presetById(id)?.name + ' 예제를 불러왔어요');
}

/* ── 저장·불러오기 ────────────────────────────────────── */
function openSave() {
  $('save-name').value = state.name || (state.circuit.presetId ? (PRESETS.find((p) => p.id === state.circuit.presetId)?.name || '') : '');
  $('save-dialog').showModal();
  setTimeout(() => $('save-name').focus(), 40);
}

async function doSave(e) {
  e.preventDefault();
  const name = $('save-name').value.trim() || '이름 없는 회로';
  state.name = name;
  const payload = projectPayload(name);
  try {
    projects.saveLocal({ ...payload, name });
    if (state.user) {
      try {
        await projects.saveCloud({ name, data: payload });
        appendSerial('구글 계정에도 저장했어요', 'sys');
      } catch (err) {
        toast(err.message, true);
      }
    }
  } catch (err) {
    toast('저장하지 못했어요: ' + err.message, true);
  }
  $('save-dialog').close();
  autosave();
  toast('"' + name + '" 을(를) 저장했어요');
}

async function openLoad() {
  const body = $('open-body');
  body.innerHTML = '<p class="open-empty">불러오는 중…</p>';
  $('open-dialog').showModal();
  const localList = projects.listLocal();
  let cloudList = [];
  let cloudErr = '';
  if (state.user) {
    try { cloudList = await projects.listCloud(); } catch (e) { cloudErr = e.message; }
  }
  const item = (it, cloud) => {
    const when = it.updated ? new Date(it.updated).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
    const parts = it.circuit?.parts?.length ?? 0;
    return `<div class="save-item">
      <div><b>${escapeHtml(it.name || '이름 없는 회로')}</b><div class="meta">${it.circuit?.board === 'esp32' ? 'ESP32' : 'Arduino Uno'} · 부품 ${Math.max(0, parts - 1)}개 · ${when}</div></div>
      <button type="button" class="mini" data-load="${cloud ? 'cloud' : 'local'}:${escapeHtml(String(cloud ? it.cloudId : it.id))}">불러오기</button>
      <button type="button" class="mini" data-del="${cloud ? 'cloud' : 'local'}:${escapeHtml(String(cloud ? it.cloudId : it.id))}" aria-label="지우기">✕</button>
    </div>`;
  };
  body.innerHTML = `
    <div class="open-section">이 브라우저</div>
    ${localList.length ? localList.map((it) => item(it, false)).join('') : '<p class="open-empty">아직 저장한 회로가 없어요. 위의 저장을 눌러 보세요.</p>'}
    <div class="open-section">내 구글 계정${state.user ? ' (' + escapeHtml(state.user.email || '') + ')' : ''}</div>
    ${state.user
      ? (cloudErr ? `<p class="open-empty">${escapeHtml(cloudErr)}</p>` : (cloudList.length ? cloudList.map((it) => item(it, true)).join('') : '<p class="open-empty">계정에 저장한 회로가 없어요.</p>'))
      : '<p class="open-empty">구글 로그인하면 다른 기기에서도 불러올 수 있어요.</p>'}
    <div class="modal-actions"><button type="button" class="btn ghost" data-close>닫기</button></div>`;
  body.onclick = async (ev) => {
    const loadBtn = ev.target.closest('[data-load]');
    const delBtn = ev.target.closest('[data-del]');
    if (loadBtn) {
      const [src, id] = loadBtn.getAttribute('data-load').split(':');
      if (src === 'local') {
        const found = projects.listLocal().find((x) => x.id === id);
        if (found) { applyProject(found); $('open-dialog').close(); toast('"' + found.name + '" 을(를) 열었어요'); }
      } else {
        try {
          const list = await projects.listCloud();
          const found = list.find((x) => x.cloudId === Number(id));
          if (found) { applyProject(found); $('open-dialog').close(); toast('"' + found.name + '" 을(를) 열었어요'); }
        } catch (e) { toast(e.message, true); }
      }
    }
    if (delBtn) {
      const [src, id] = delBtn.getAttribute('data-del').split(':');
      if (src === 'local') { projects.deleteLocal(id); toast('지웠어요'); openLoad(); }
      else {
        try { await projects.deleteCloud(Number(id)); toast('지웠어요'); openLoad(); } catch (e) { toast(e.message, true); }
      }
    }
  };
}

function escapeHtml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/* ── 블록 편집기 ──────────────────────────────────────── */
const blocksUI = new BlocksUI($('blocks-body'), {
  getProgram: () => state.program,
  onChange: () => {
    state.codeSource = 'blocks';
    syncCode();
    autosave();
  },
});

/* ── 화면 탭 ──────────────────────────────────────────── */
function setTab(tab) {
  state.tab = tab;
  const lesson = state.mode === 'lesson';
  $('code-panel').hidden = lesson || tab !== 'code';
  $('blocks-panel').hidden = lesson || tab !== 'blocks';
  for (const b of document.querySelectorAll('[data-tab]')) {
    const on = b.getAttribute('data-tab') === tab;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  }
  if (tab === 'blocks') blocksUI.render();
}

/* ── 이벤트 묶기 ──────────────────────────────────────── */
function bind() {
  for (const btn of document.querySelectorAll('[data-board]')) {
    btn.addEventListener('click', () => setBoard(btn.getAttribute('data-board')));
  }
  for (const btn of document.querySelectorAll('[data-mode]')) {
    btn.addEventListener('click', () => setMode(btn.getAttribute('data-mode')));
  }
  for (const btn of document.querySelectorAll('[data-view]')) {
    btn.addEventListener('click', () => setView(btn.getAttribute('data-view')));
  }
  for (const btn of document.querySelectorAll('[data-cam]')) {
    btn.addEventListener('click', () => {
      const a = btn.getAttribute('data-cam');
      if (a === 'rotL') view3d.orbit(1);
      else if (a === 'rotR') view3d.orbit(-1);
      else if (a === 'zoomIn') view3d.zoom(0.82);
      else if (a === 'zoomOut') view3d.zoom(1.22);
      else if (a === 'top') view3d.topView();
      else if (a === 'reset') view3d.frameAll();
    });
  }
  $('lesson-bar').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-lesson]');
    if (chip) { loadLesson(chip.getAttribute('data-lesson'), 0); return; }
    const nav = e.target.closest('[data-lstep]');
    if (!nav) return;
    const dir = Number(nav.getAttribute('data-lstep'));
    const idx = Math.max(0, lessonIndex(state.lessonId));
    const next = LESSONS[Math.min(LESSONS.length - 1, Math.max(0, idx + dir))];
    if (next) loadLesson(next.id, 0);
  });
  for (const b of document.querySelectorAll('[data-ltab]')) {
    b.addEventListener('click', () => {
      state.lessonTab = b.getAttribute('data-ltab');
      for (const x of document.querySelectorAll('[data-ltab]')) {
        const on = x === b;
        x.classList.toggle('on', on);
        x.setAttribute('aria-selected', on ? 'true' : 'false');
      }
      renderLessonPanel();
    });
  }
  const lessonBody = $('lesson-body');
  const schToggle = (el) => {
    const part = partById(state.circuit, el.getAttribute('data-sch-switch'));
    if (part) togglePart(part);
  };
  lessonBody.addEventListener('click', (e) => {
    const sw = e.target.closest('[data-sch-switch]');
    if (sw) { schToggle(sw); return; }
    const vb = e.target.closest('[data-lesson-variant]');
    if (vb) { loadLesson(state.lessonId, Number(vb.getAttribute('data-lesson-variant'))); return; }
    const ac = e.target.closest('[data-lesson-action]');
    if (ac) runLessonAction(ac.getAttribute('data-lesson-action'));
  });
  lessonBody.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const sw = e.target.closest('[data-sch-switch]');
    if (!sw) return;
    e.preventDefault();
    schToggle(sw);
  });
  lessonBody.addEventListener('input', (e) => {
    const volt = e.target.closest('[data-sch-volt]');
    if (!volt) return;
    const part = partById(state.circuit, volt.getAttribute('data-sch-volt'));
    if (!part) return;
    part.props.voltage = Number(volt.value);
    const out = volt.closest('label')?.querySelector('output');
    if (out) out.textContent = Number(volt.value).toFixed(1) + ' V';
    refreshSchematic();
    autosave();
  });
  lessonBody.addEventListener('change', (e) => {
    const sel = e.target.closest('[data-sch-res]');
    if (!sel) return;
    const part = partById(state.circuit, sel.getAttribute('data-sch-res'));
    if (!part) return;
    part.props.value = Number(sel.value);
    if (state.sim) state.sim.ver++;
    refreshSchematic();
    autosave();
  });
  $('btn-new').addEventListener('click', () => {
    stop();
    if (state.mode === 'lesson') setMode('free');
    state.circuit = newCircuit(state.board);
    state.program = emptyProgram();
    state.name = '';
    state.selected = null;
    state.history = [];
    state.codeSource = 'blocks';
    state.lessonPins = null;
    state.lessonId = null;
    anCache = { key: '\u0000', an: null };
    syncCode();
    renderAll();
    autosave();
    toast('새 회로를 펼쳤어요');
  });
  $('btn-presets').addEventListener('click', () => {
    if (state.mode === 'lesson') setMode('free');
    const list = $('preset-list');
    list.innerHTML = PRESETS.map((p) => `<button type="button" class="preset-card" data-preset="${p.id}">
      <span class="preset-art">${p.art}</span><b>${p.name}</b><span>${p.desc}</span></button>`).join('');
    list.onclick = (e) => {
      const card = e.target.closest('[data-preset]');
      if (card) loadPresetUI(card.getAttribute('data-preset'));
    };
    $('preset-dialog').showModal();
  });
  $('btn-save').addEventListener('click', openSave);
  $('save-form').addEventListener('submit', doSave);
  $('btn-open').addEventListener('click', openLoad);
  $('btn-run').addEventListener('click', run);
  $('btn-stop').addEventListener('click', stop);
  $('btn-real').addEventListener('click', openRealGuide);
  $('btn-sync').addEventListener('click', () => { syncCode(); toast('블록에서 코드를 다시 만들었어요'); });

  for (const b of document.querySelectorAll('[data-tab]')) b.addEventListener('click', () => setTab(b.getAttribute('data-tab')));

  $('editor').addEventListener('input', (e) => {
    state.code = e.target.value;
    state.codeSource = 'text';
    updateCodeNote();
    autosave();
  });
  // Tab 키로 들여쓰기
  $('editor').addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const t = e.target;
      const s = t.selectionStart;
      t.setRangeText('  ', s, t.selectionEnd, 'end');
      state.code = t.value;
      state.codeSource = 'text';
      autosave();
    }
  });

  $('tool-rotate').addEventListener('click', rotateSelected);
  $('tool-delete').addEventListener('click', deleteSelected);
  $('tool-undo').addEventListener('click', undo);
  $('tool-fit').addEventListener('click', () => { $('canvas').setAttribute('viewBox', '0 0 1000 640'); canvas.render(); toast('화면을 맞췄어요'); });

  $('serial-clear').addEventListener('click', () => { serialLog.innerHTML = ''; serialCount = 0; serialPartial = null; });
  $('serial-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('serial-input');
    const text = input.value;
    if (!text) return;
    appendSerial('> ' + text, 'in');
    if (state.real?.kind === 'uno') state.real.device.writeInput(text + '\n');
    else if (state.real?.kind === 'esp32') state.real.mpy.writeInput(text);
    else toast('시뮬레이션에서는 보드로 글자를 보내지 않아요 — 실제 보드에 연결해 보세요');
    input.value = '';
  });

  document.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelected(); }
    if (e.key === 'r' || e.key === 'R') rotateSelected();
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); undo(); }
  });

  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) {
      e.target.closest('dialog')?.close();
    }
    const c = e.target.closest('[data-connect]');
    if (c) connectReal(c.getAttribute('data-connect'));
  });

  for (const d of document.querySelectorAll('dialog')) {
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  }

  onUserChange((user) => {
    state.user = user;
    $('login').hidden = !!user;
    $('logout').hidden = !user;
    $('who').hidden = !user;
    $('who').textContent = user?.email || '';
  });
  $('login').addEventListener('click', () => loginWithGoogle());
  $('logout').addEventListener('click', async () => {
    await logout();
    toast('로그아웃했어요');
  });
}

function rotateSelected() {
  const part = state.selected?.kind === 'part' ? partById(state.circuit, state.selected.id) : null;
  if (!part) { toast('돌릴 부품을 먼저 눌러 주세요'); return; }
  pushHistory();
  part.rot = ROT[(ROT.indexOf(part.rot || 0) + 1) % 4];
  afterEdit();
  canvas.select({ kind: 'part', id: part.id });
}

function deleteSelected() {
  const sel = state.selected;
  if (!sel) { toast('지울 것을 먼저 눌러 주세요'); return; }
  pushHistory();
  if (sel.kind === 'part') {
    if (!removePart(state.circuit, sel.id)) { toast('보드는 지울 수 없어요', true); return; }
  } else if (sel.kind === 'wire') {
    removeWire(state.circuit, sel.id);
  }
  state.selected = null;
  canvas.sel = null;
  afterEdit();
  renderPartPanel();
}

/* ── 시작 ─────────────────────────────────────────────── */
function boot() {
  applyAppInfo(' · BMR APPS');
  renderPalette();
  bind();
  const saved = local.get('project', null);
  if (saved && saved.circuit) {
    applyProject(saved, true);
    state.mode = 'free';
    applyModeUI();
  } else {
    state.mode = 'lesson';
    state.lessonId = LESSONS[0].id;
    applyModeUI();
    loadLesson(LESSONS[0].id, 0);
  }
  setView('3d', { silent: true });
  blocksUI.render();
  renderAll();
  serialStatus('대기');
  appendSerial('별무리 전자 공학 디자이너 — 3D 실험실에서 회로를 바로 만져 볼 수 있어요.', 'sys');
}

boot();
