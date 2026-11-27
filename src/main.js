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
import { Sim, circuitWarnings } from './sim.js';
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
  getState: () => (state.sim ? (part) => state.sim.partState(part) : null),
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
  onToggleButton: () => { afterEdit(); },
});

/* ── 상태 반영 ────────────────────────────────────────── */
let saveTimer = null;
function autosave() {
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
  $('board-badge').textContent = board.name;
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
}

function afterEdit() {
  state.circuit.presetId = null;
  autosave();
  canvas.render();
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
    part.props[key] = e.target.tagName === 'SELECT' ? e.target.value : Number(e.target.value);
    const out = e.target.closest('label')?.querySelector('output');
    if (out) out.textContent = part.props[key];
    const title = host.querySelector('b');
    if (title) title.textContent = partTitle(part);
    if (state.sim) state.sim.ver++;
    canvas.render();
    autosave();
  };
  host.onchange = host.oninput;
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
  if (!code.trim()) { toast('코드가 비어 있어요'); return; }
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
  syncCode();
  state.selected = null;
  state.history = [];
  renderAll();
  autosave();
  $('preset-dialog').close();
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
  $('code-panel').hidden = tab !== 'code';
  $('blocks-panel').hidden = tab !== 'blocks';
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
  $('btn-new').addEventListener('click', () => {
    stop();
    state.circuit = newCircuit(state.board);
    state.program = emptyProgram();
    state.name = '';
    state.selected = null;
    state.history = [];
    state.codeSource = 'blocks';
    syncCode();
    renderAll();
    autosave();
    toast('새 회로를 펼쳤어요');
  });
  $('btn-presets').addEventListener('click', () => {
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
  } else {
    const loaded = loadPreset('blink', 'uno');
    state.circuit = loaded.circuit;
    state.program = loaded.program;
    state.codeSource = 'blocks';
    syncCode();
  }
  blocksUI.render();
  renderAll();
  serialStatus('대기');
  appendSerial('별무리 전자 공학 디자이너 — 예제 회로로 시작해요. ▶ 를 누르면 시뮬레이션이 돌아갑니다.', 'sys');
}

boot();
