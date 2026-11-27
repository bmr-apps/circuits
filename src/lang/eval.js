// 코드 실행기 — 파서가 만든 나무(AST)를 실제로 돌린다.
// 보드 위에서 도는 대신, 장치(Device)에 핀·센서·화면 요청을 보낸다.
// 시뮬레이션이면 가상 회로(Sim)로, 실제 보드면 Firmata/시리얼로 간다.
import { parseArduino } from './parse-c.js';
import { parsePython } from './parse-py.js';

class StopSignal extends Error { constructor() { super('stop'); } }
class ReturnSig { constructor(v) { this.v = v; } }
class BreakSig {}
class ContinueSig {}

const CONSTS = {
  HIGH: 1, LOW: 0, INPUT: 0, OUTPUT: 1, INPUT_PULLUP: 2,
  true: 1, false: 0, NULL: 0, DEC: 10, HEX: 16, BIN: 2, PI: Math.PI,
  LED_BUILTIN: 'LED_BUILTIN', DHT11: 11, DHT22: 22,
  A0: 14, A1: 15, A2: 16, A3: 17, A4: 18, A5: 19, A6: 20, A7: 21,
};

const num = (v) => (typeof v === 'number' ? v : typeof v === 'boolean' ? (v ? 1 : 0) : Number(v) || 0);
const truthy = (v) => (typeof v === 'number' ? v !== 0 : typeof v === 'string' ? v.length > 0 : !!v);
const fmt = (v) => {
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 1000) / 1000);
  if (v == null) return '';
  if (typeof v === 'object') return v.__t === 'pin' ? 'Pin(' + v.num + ')' : v.__t || 'object';
  return String(v);
};

export class Runner {
  constructor(opts) {
    this.board = opts.board;
    this.device = opts.device;
    this.serial = opts.serial || (() => {});
    this.speed = opts.speed || 1;
    this.stopped = false;
    this.steps = 0;
    this.globals = Object.create(null);
    this.funcs = new Map();
    this.line = 0;
    this.onNote = opts.onNote || (() => {});
    this.notes = new Set();
  }

  stop() { this.stopped = true; }

  note(msg) {
    if (this.notes.has(msg)) return;
    this.notes.add(msg);
    this.onNote(msg);
  }

  async pace() {
    if (this.stopped) throw new StopSignal();
    this.steps++;
    if (this.steps % 300 === 0) {
      await new Promise((r) => setTimeout(r, 0));
      if (this.stopped) throw new StopSignal();
    }
  }

  async delay(ms) {
    const total = Math.max(0, Number(ms) || 0) / this.speed;
    let left = total;
    while (left > 0) {
      if (this.stopped) throw new StopSignal();
      const chunk = Math.min(left, 20);
      await new Promise((r) => setTimeout(r, chunk));
      left -= chunk;
    }
  }

  async run(code) {
    let ast;
    try {
      ast = this.board.kind === 'python' ? parsePython(code) : parseArduino(code);
    } catch (e) {
      throw new Error('코드를 읽지 못했어요 — ' + e.message);
    }
    try {
      if (ast.lang === 'cpp') {
        for (const [name, fn] of ast.funcs) this.funcs.set(name, fn);
        await this.execBlock(ast.globals, this.globals);
        if (ast.setup) await this.callFunction({ name: 'setup', params: [], body: ast.setup }, []);
        if (ast.loop) {
          while (!this.stopped) {
            await this.callFunction({ name: 'loop', params: [], body: ast.loop }, []);
            await this.pace();
          }
        } else {
          this.note('setup()·loop() 가 없어서 한 번만 실행했어요');
        }
      } else {
        await this.execBlock(ast.program, this.globals);
      }
    } catch (e) {
      if (e instanceof StopSignal) return { stopped: true };
      throw e;
    }
    return { stopped: this.stopped };
  }

  // ── 문장 ───────────────────────────────────────────────
  async execBlock(stmts, scope) {
    for (const s of stmts) await this.execStmt(s, scope);
  }

  async execStmt(node, scope) {
    if (!node) return;
    if (Array.isArray(node)) { await this.execBlock(node, scope); return; }
    this.line = node.line || this.line;
    switch (node.k) {
      case 'block':
        await this.execBlock(node.body, scope);
        return;
      case 'expr':
        await this.evalExpr(node.e, scope);
        return;
      case 'assign':
        await this.evalExpr(node, scope);
        return;
      case 'decl': {
        let v;
        if (node.dtype === 'Servo') v = { __t: 'servo', pin: null };
        else if (node.dtype === 'DHT') v = { __t: 'dht', pin: node.args?.[0] != null ? await this.evalExpr(node.args[0], scope) : 2 };
        else if (node.dtype === 'LiquidCrystal_I2C') v = { __t: 'lcd', col: 0, row: 0 };
        else if (node.dtype === 'Adafruit_SSD1306') v = { __t: 'oled', col: 0, row: 0 };
        else if (node.size) v = [];
        else if (node.init) v = await this.evalExpr(node.init, scope);
        else v = node.dtype === 'float' || node.dtype === 'double' ? 0 : 0;
        if (node.size) {
          const n = Math.min(256, Math.max(0, num(await this.evalExpr(node.size, scope))));
          v = new Array(n).fill(0);
          if (node.init) v = await this.evalExpr(node.init, scope);
        }
        scope[node.name] = v;
        return;
      }
      case 'if': {
        const c = await this.evalExpr(node.cond, scope);
        const thenNode = node.then ?? node.body;
        if (truthy(c)) await this.execStmt(thenNode, scope);
        else if (Array.isArray(node.alt)) await this.execBlock(node.alt, scope);
        else if (node.alt) await this.execStmt(node.alt, scope);
        return;
      }
      case 'while': {
        let guard = 0;
        while (truthy(await this.evalExpr(node.cond, scope))) {
          await this.pace();
          try { await this.execStmt(node.body, scope); } catch (e) {
            if (e instanceof BreakSig) break;
            if (!(e instanceof ContinueSig)) throw e;
          }
          if (++guard > 5_000_000) throw new Error('반복이 너무 많아요 — while 조건을 확인해 주세요');
        }
        return;
      }
      case 'for': {
        if (node.init) await this.execStmt(node.init, scope);
        let guard = 0;
        while (node.cond == null || truthy(await this.evalExpr(node.cond, scope))) {
          await this.pace();
          try { await this.execStmt(node.body, scope); } catch (e) {
            if (e instanceof BreakSig) break;
            if (!(e instanceof ContinueSig)) throw e;
          }
          if (node.update) await this.evalExpr(node.update, scope);
          if (++guard > 5_000_000) throw new Error('반복이 너무 많아요 — for 조건을 확인해 주세요');
        }
        return;
      }
      case 'forin': {
        const it = await this.evalExpr(node.iter, scope);
        const list = Array.isArray(it) ? it : typeof it === 'string' ? [...it] : [];
        for (const v of list) {
          await this.pace();
          scope[node.name] = v;
          try { await this.execStmt(node.body, scope); } catch (e) {
            if (e instanceof BreakSig) break;
            if (!(e instanceof ContinueSig)) throw e;
          }
        }
        return;
      }
      case 'def':
        this.funcs.set(node.name, node);
        return;
      case 'return':
        throw new ReturnSig(node.e ? await this.evalExpr(node.e, scope) : 0);
      case 'break': throw new BreakSig();
      case 'continue': throw new ContinueSig();
      default:
        throw new Error('알 수 없는 문장이에요 (' + node.k + ')');
    }
  }

  async callFunction(fn, args) {
    const scope = Object.create(this.globals);
    fn.params.forEach((p, i) => { scope[p.name || p] = args[i] ?? 0; });
    scope.__name = fn.name;
    try {
      await this.execBlock(fn.body, scope);
    } catch (e) {
      if (e instanceof ReturnSig) return e.v;
      throw e;
    }
    return 0;
  }

  // ── 식 ─────────────────────────────────────────────────
  async evalExpr(node, scope) {
    if (!node) return 0;
    this.line = node.line || this.line;
    switch (node.k) {
      case 'num': return node.v;
      case 'str': return node.v;
      case 'list': {
        const out = [];
        for (const it of node.items) out.push(await this.evalExpr(it, scope));
        return out;
      }
      case 'name': return this.lookup(node.id, node.line, scope);
      case 'member': return this.member(await this.evalExpr(node.obj, scope), node.name);
      case 'index': {
        const o = await this.evalExpr(node.obj, scope);
        const i = num(await this.evalExpr(node.idx, scope));
        if (Array.isArray(o)) return o[i] ?? 0;
        if (typeof o === 'string') return o[i] ?? '';
        return 0;
      }
      case 'logic': {
        const a = await this.evalExpr(node.a, scope);
        if (node.op === 'and') return truthy(a) ? await this.evalExpr(node.b, scope) : a;
        return truthy(a) ? a : await this.evalExpr(node.b, scope);
      }
      case 'un': {
        const a = await this.evalExpr(node.a, scope);
        if (node.op === 'not') return truthy(a) ? 0 : 1;
        return -num(a);
      }
      case 'cond': {
        return truthy(await this.evalExpr(node.c, scope)) ? await this.evalExpr(node.a, scope) : await this.evalExpr(node.b, scope);
      }
      case 'bin': {
        const a = await this.evalExpr(node.a, scope);
        const b = await this.evalExpr(node.b, scope);
        return binop(node.op, a, b);
      }
      case 'assign': return this.assign(node, scope);
      case 'call': return this.callName(node, scope);
      case 'mcall': return this.callMember(node, scope);
      default:
        throw new Error('알 수 없는 식이에요 (' + node.k + ')');
    }
  }

  findVar(name, scope) {
    let s = scope;
    while (s) {
      if (Object.prototype.hasOwnProperty.call(s, name)) return { scope: s, value: s[name] };
      s = Object.getPrototypeOf(s);
    }
    return null;
  }

  lookup(name, line, scope) {
    const found = this.findVar(name, scope);
    if (found) return found.value;
    if (Object.prototype.hasOwnProperty.call(CONSTS, name)) return CONSTS[name];
    if (name === 'Serial') return { __t: 'serial' };
    if (name === 'time' || name === 'utime') return { __t: 'lib', name: 'time' };
    if (name === 'machine') return { __t: 'lib', name: 'machine' };
    if (name === 'Pin') return { __t: 'lib', name: 'Pin' };
    if (name === 'PWM') return { __t: 'ctor', name: 'PWM' };
    if (name === 'ADC') return { __t: 'ctor', name: 'ADC' };
    if (name === 'I2C') return { __t: 'ctor', name: 'I2C' };
    if (name === 'Servo' || name === 'DHT' || name === 'LiquidCrystal_I2C' || name === 'Adafruit_SSD1306') return { __t: 'ctor', name };
    if (this.funcs.has(name)) return { __t: 'fn', name };
    if (BUILTINS[name]) return { __t: 'builtin', name };
    throw new Error(`'${name}' 를 찾을 수 없어요 — 이름을 확인해 주세요` + (line ? ` (${line}행)` : ''));
  }

  async assign(node, scope) {
    const value = await this.evalExpr(node.e, scope);
    const t = node.target;
    if (t.k === 'name') {
      const found = this.findVar(t.id, scope);
      if (node.op !== '=') {
        const cur = found ? found.value : 0;
        (found ? found.scope : scope)[t.id] = binop(node.op[0], cur, value);
      } else {
        (found ? found.scope : scope)[t.id] = value;
      }
      return value;
    }
    if (t.k === 'member') {
      const obj = await this.evalExpr(t.obj, scope);
      const cur = obj[t.name];
      obj[t.name] = node.op === '=' ? value : binop(node.op[0], cur, value);
      return obj[t.name];
    }
    if (t.k === 'index') {
      const obj = await this.evalExpr(t.obj, scope);
      const i = num(await this.evalExpr(t.idx, scope));
      if (Array.isArray(obj)) { obj[i] = node.op === '=' ? value : binop(node.op[0], obj[i], value); return obj[i]; }
    }
    throw new Error('왼쪽에는 변수 이름이 와야 해요');
  }

  async callName(node, scope) {
    const name = node.name;
    const args = [];
    for (const a of node.args || []) args.push(await this.evalExpr(a, scope));
    const kwargs = {};
    if (node.kwargs) for (const [k, v] of Object.entries(node.kwargs)) kwargs[k] = await this.evalExpr(v, scope);

    if (this.funcs.has(name)) return this.callFunction(this.funcs.get(name), args);
    const found = this.findVar(name, scope);
    if (found && found.value?.__t === 'fn') return this.callFunction(this.funcs.get(found.value.name) || found.value, args);
    if (BUILTINS[name]) return BUILTINS[name].call(this, args, kwargs, scope);
    throw new Error(`'${name}' 함수를 찾을 수 없어요` + (node.line ? ` (${node.line}행)` : ''));
  }

  async callMember(node, scope) {
    const obj = await this.evalExpr(node.obj, scope);
    const args = [];
    for (const a of node.args || []) args.push(await this.evalExpr(a, scope));
    const kwargs = {};
    if (node.kwargs) for (const [k, v] of Object.entries(node.kwargs)) kwargs[k] = await this.evalExpr(v, scope);
    return this.memberCall(obj, node.name, args, kwargs);
  }

  member(obj, name) {
    if (obj == null) throw new Error(`'${name}' 를 읽을 수 없어요`);
    if (obj.__t === 'lib') {
      if (obj.name === 'Pin') {
        if (name === 'OUT') return 1;
        if (name === 'IN') return 0;
        if (name === 'PULL_UP') return 1;
        if (name === 'PULL_DOWN') return 2;
        if (name === 'OPEN_DRAIN') return 3;
        if (name === 'IRQ_RISING') return 1;
        return 0;
      }
      if (obj.name === 'machine') {
        if (name === 'Pin') return { __t: 'lib', name: 'Pin' };
        if (name === 'ADC') return { __t: 'ctor', name: 'ADC' };
        if (name === 'PWM') return { __t: 'ctor', name: 'PWM' };
        if (name === 'I2C') return { __t: 'ctor', name: 'I2C' };
        return 0;
      }
      if (obj.name === 'time') {
        if (name === 'sleep') return { __t: 'native', name: 'sleep' };
        if (name === 'sleep_ms') return { __t: 'native', name: 'sleep_ms' };
        if (name === 'sleep_us') return { __t: 'native', name: 'sleep_us' };
        if (name === 'ticks_ms' || name === 'ticks_us') return { __t: 'native', name: 'ticks_ms' };
        return 0;
      }
      return 0;
    }
    if (obj.__t === 'serial') return { __t: 'native', name: 'serial_' + name };
    if (obj.__t === 'pin') {
      if (name === 'value') return { __t: 'native', name: 'pin_value' };
      if (name === 'on') return { __t: 'native', name: 'pin_on' };
      if (name === 'off') return { __t: 'native', name: 'pin_off' };
      if (name === 'high') return { __t: 'native', name: 'pin_on' };
      if (name === 'low') return { __t: 'native', name: 'pin_off' };
      if (name === 'read') return { __t: 'native', name: 'pin_value' };
      return 0;
    }
    if (obj.__t === 'pwm') {
      if (name === 'duty') return { __t: 'native', name: 'pwm_duty' };
      if (name === 'duty_u16') return { __t: 'native', name: 'pwm_duty16' };
      if (name === 'freq') return { __t: 'native', name: 'pwm_freq' };
      if (name === 'deinit') return { __t: 'native', name: 'noop' };
      return 0;
    }
    if (obj.__t === 'adc') {
      if (name === 'read') return { __t: 'native', name: 'adc_read' };
      if (name === 'read_u16') return { __t: 'native', name: 'adc_read16' };
      if (name === 'atten') return { __t: 'native', name: 'noop' };
      return 0;
    }
    if (name === 'length' || name === 'length()') return { __t: 'native', name: 'len' };
    return obj[name] ?? 0;
  }

  async memberCall(obj, name, args, kwargs) {
    if (obj == null) throw new Error(`'${name}' 를 부를 수 없어요`);
    if (obj.__t === 'native') return NATIVE[obj.name]?.call(this, obj, args, kwargs);
    if (obj.__t === 'ctor') return this.construct(obj.name, args, kwargs);
    if (obj.__t === 'lib') {
      if (obj.name === 'Pin') return this.construct('Pin', args, kwargs);
      if (obj.name === 'machine') return this.construct(name, args, kwargs);
      const m = this.member(obj, name);
      return this.memberCall(m, '', args, kwargs);
    }
    if (obj.__t === 'serial') return NATIVE['serial_' + name]?.call(this, obj, args, kwargs);
    if (obj.__t === 'pin') return NATIVE['pin_' + name]?.call(this, obj, args, kwargs);
    if (obj.__t === 'pwm') return NATIVE['pwm_' + name]?.call(this, obj, args, kwargs);
    if (obj.__t === 'adc') return NATIVE['adc_' + name]?.call(this, obj, args, kwargs);
    if (obj.__t === 'servo') {
      if (name === 'attach') { obj.pin = args[0]; await this.device.servoAttach?.(args[0]); return 0; }
      if (name === 'write') { await this.device.servoWrite(obj.pin ?? this.board.builtinPin, num(args[0])); return 0; }
      if (name === 'writeMicroseconds') { await this.device.servoWrite(obj.pin ?? this.board.builtinPin, Math.round(num(args[0]) / 10)); return 0; }
      if (name === 'detach') return 0;
    }
    if (obj.__t === 'lcd') {
      if (name === 'init' || name === 'begin') { await this.device.displayClear('lcd'); obj.col = 0; obj.row = 0; return 0; }
      if (name === 'backlight' || name === 'noBacklight' || name === 'display' || name === 'home') { if (name === 'home') { obj.col = 0; obj.row = 0; } return 0; }
      if (name === 'clear') { await this.device.displayClear('lcd'); obj.col = 0; obj.row = 0; return 0; }
      if (name === 'setCursor') { obj.col = num(args[0]); obj.row = num(args[1]); return 0; }
      if (name === 'print' || name === 'write') {
        const text = args.map(fmt).join('');
        await this.device.displayPrint('lcd', obj.row, obj.col, text);
        obj.col += text.length;
        while (obj.col >= 16) { obj.col -= 16; obj.row = (obj.row + 1) % 2; }
        return 0;
      }
      if (name === 'printAt') { await this.device.displayPrint('lcd', num(args[1]), num(args[0]), fmt(args[2])); return 0; }
    }
    if (obj.__t === 'oled') {
      if (name === 'begin' || name === 'clearDisplay') { await this.device.displayClear('oled'); obj.col = 0; obj.row = 0; return 0; }
      if (name === 'display' || name === 'setTextSize' || name === 'setTextColor' || name === 'dim') return 0;
      if (name === 'setCursor') { obj.col = Math.round(num(args[0]) / 6); obj.row = Math.round(num(args[1]) / 16); return 0; }
      if (name === 'print' || name === 'println') {
        const text = args.map(fmt).join('');
        await this.device.displayPrint('oled', obj.row, obj.col, text + (name === 'println' ? '\n' : ''));
        obj.col += text.length;
        return 0;
      }
      if (name === 'clear') { await this.device.displayClear('oled'); return 0; }
    }
    if (obj.__t === 'dht') {
      if (name === 'begin') return 0;
      if (name === 'readTemperature') return this.device.dhtRead(obj.pin, 't');
      if (name === 'readHumidity') return this.device.dhtRead(obj.pin, 'h');
      if (name === 'read') return this.device.dhtRead(obj.pin, 't');
    }
    if (obj.__t === 'string' && name === 'length') return String(obj.v).length;
    if (obj.__t === 'userobj' && obj.methods?.[name]) return this.callFunction(obj.methods[name], args);
    throw new Error(`'${name}' 을 실행할 수 없어요`);
  }

  async construct(name, args = [], kwargs = {}) {
    if (name === 'Servo') return { __t: 'servo', pin: null };
    if (name === 'DHT') return { __t: 'dht', pin: args[0] };
    if (name === 'LiquidCrystal_I2C') return { __t: 'lcd', col: 0, row: 0 };
    if (name === 'Adafruit_SSD1306') return { __t: 'oled', col: 0, row: 0 };
    if (name === 'Pin') {
      const pinArg = args[0]?.__t === 'pin' ? args[0].num : args[0];
      let mode = args[1] ?? kwargs.mode ?? 0;
      const pull = args[2] ?? kwargs.pull;
      if (num(mode) === 0 && pull) mode = 2;
      await this.device.pinMode(pinArg, mode);
      return { __t: 'pin', num: pinArg, mode };
    }
    if (name === 'PWM') {
      const pinArg = args[0]?.__t === 'pin' ? args[0].num : args[0];
      await this.device.pinMode(pinArg, 2);
      return { __t: 'pwm', pin: pinArg, freq: kwargs.freq ?? args[1] ?? 1000 };
    }
    if (name === 'ADC') {
      const pinArg = args[0]?.__t === 'pin' ? args[0].num : args[0];
      return { __t: 'adc', pin: pinArg };
    }
    if (name === 'I2C') return { __t: 'i2c' };
    return { __t: 'unknown' };
  }
}

function binop(op, a, b) {
  switch (op) {
    case '+': return typeof a === 'string' || typeof b === 'string' ? fmt(a) + fmt(b) : num(a) + num(b);
    case '-': return num(a) - num(b);
    case '*': return num(a) * num(b);
    case '/': return b === 0 ? 0 : num(a) / num(b);
    case '//': return b === 0 ? 0 : Math.floor(num(a) / num(b));
    case '%': return b === 0 ? 0 : num(a) % num(b);
    case '**': return Math.pow(num(a), num(b));
    case '==': return String(a) === String(b) || num(a) === num(b) ? 1 : 0;
    case '!=': return String(a) === String(b) || num(a) === num(b) ? 0 : 1;
    case '<': return num(a) < num(b) ? 1 : 0;
    case '>': return num(a) > num(b) ? 1 : 0;
    case '<=': return num(a) <= num(b) ? 1 : 0;
    case '>=': return num(a) >= num(b) ? 1 : 0;
    default: return 0;
  }
}

// ── 기본 함수 ────────────────────────────────────────────
const BUILTINS = {
  pinMode: function (args) { this.device.pinMode(args[0], args[1]); return 0; },
  digitalWrite: async function (args) { await this.device.digitalWrite(args[0], truthy(args[1]) ? 1 : 0); return 0; },
  digitalRead: async function (args) { return this.device.digitalRead(args[0]); },
  analogWrite: async function (args) { await this.device.analogWrite(args[0], num(args[1])); return 0; },
  analogRead: async function (args) { return this.device.analogRead(args[0]); },
  analogWriteResolution: function () { return 0; },
  analogReadResolution: function () { return 0; },
  delay: async function (args) { await this.delay(num(args[0])); return 0; },
  delayMicroseconds: async function (args) { await this.delay(num(args[0]) / 1000); return 0; },
  millis: function () { return this.device.millis(); },
  micros: function () { return this.device.millis() * 1000; },
  tone: async function (args) { await this.device.tone(args[0], num(args[1]), args[2] != null ? num(args[2]) : 0); return 0; },
  noTone: async function (args) { await this.device.noTone(args[0]); return 0; },
  pulseIn: async function (args) { return this.device.pulseIn(args[0], num(args[1]), num(args[2] ?? 1000000)); },
  map: function (args) {
    const [x, a1, a2, b1, b2] = args.map(num);
    if (a2 === a1) return b1;
    return (x - a1) * (b2 - b1) / (a2 - a1) + b1;
  },
  constrain: function (args) { return Math.max(num(args[1]), Math.min(num(args[2]), num(args[0]))); },
  abs: function (args) { return Math.abs(num(args[0])); },
  min: function (args) { return Math.min(num(args[0]), num(args[1])); },
  max: function (args) { return Math.max(num(args[0]), num(args[1])); },
  round: function (args) { return Math.round(num(args[0])); },
  floor: function (args) { return Math.floor(num(args[0])); },
  ceil: function (args) { return Math.ceil(num(args[0])); },
  sqrt: function (args) { return Math.sqrt(num(args[0])); },
  pow: function (args) { return Math.pow(num(args[0]), num(args[1])); },
  sq: function (args) { return num(args[0]) ** 2; },
  random: function (args) {
    const a = num(args[0]), b = args[1] == null ? a : num(args[1]);
    return args[1] == null ? Math.floor(Math.random() * a) : a + Math.floor(Math.random() * Math.max(0, b - a));
  },
  randomSeed: function () { return 0; },
  String: function (args) { return fmt(args[0]); },
  char: function (args) { return String.fromCharCode(num(args[0])); },
  int: function (args) { return Math.trunc(num(args[0])); },
  float: function (args) { return num(args[0]); },
  str: function (args) { return fmt(args[0]); },
  len: function (args) { return Array.isArray(args[0]) ? args[0].length : String(args[0] ?? '').length; },
  range: function (args) {
    const a = args.length > 1 ? num(args[0]) : 0;
    const b = args.length > 1 ? num(args[1]) : num(args[0]);
    const step = args[2] != null ? num(args[2]) : 1;
    const out = [];
    for (let i = a; step > 0 ? i < b : i > b; i += step) { out.push(i); if (out.length > 10000) break; }
    return out;
  },
  print: function (args) { this.serial(args.map(fmt).join(' ') + '\n'); return 0; },
  servo_write: function (args) { this.device.servoWrite(args[0], num(args[1])); return 0; },
  tone_piezo: function (args) { this.device.tone(args[0], num(args[1]), num(args[2])); return 0; },
  read_distance: function (args) {
    const us = this.device.pulseIn(args[1], 1, 30000);
    return Math.round((num(us) * 0.034 / 2) * 10) / 10;
  },
  dht_temp: function (args) { return this.device.dhtRead(args[0], 't'); },
  dht_hum: function (args) { return this.device.dhtRead(args[0], 'h'); },
  lcd_print: function (args) {
    this.device.displayPrint('lcd', num(args[0]), num(args[1]), fmt(args[2] ?? ''));
    return 0;
  },
  oled_print: function (args) {
    this.device.displayPrint('oled', num(args[0]), 0, fmt(args[1] ?? args[0]));
    return 0;
  },
  input: function () { return ''; },
  sleep: async function (args) { await this.delay(num(args[0]) * 1000); return 0; },
  Servo: function () { return { __t: 'servo', pin: null }; },
  Pin: function (args) { return this.construct('Pin', args); },
  PWM: function (args) { return { __t: 'pwm', pin: num(args[0]?.num ?? args[0]) }; },
  ADC: function (args) { return { __t: 'adc', pin: num(args[0]?.num ?? args[0]) }; },
};

const NATIVE = {
  serial_print: function (obj, args) { this.serial(args.map(fmt).join('')); return 0; },
  serial_println: function (obj, args) { this.serial(args.map(fmt).join('') + '\n'); return 0; },
  serial_write: function (obj, args) { this.serial(fmt(args[0])); return 0; },
  serial_begin: function () { return 0; },
  serial_flush: function () { return 0; },
  serial_available: function () { return this.device.available(); },
  serial_read: function () { const c = this.device.readSerial(); return c == null ? -1 : c.charCodeAt(0); },
  serial_readString: function () { return this.device.readString(); },
  sleep: async function (obj, args) { await this.delay(num(args[0]) * 1000); return 0; },
  sleep_ms: async function (obj, args) { await this.delay(num(args[0])); return 0; },
  sleep_us: async function (obj, args) { await this.delay(num(args[0]) / 1000); return 0; },
  ticks_ms: function () { return this.device.millis(); },
  pin_value: async function (obj, args) {
    if (args.length) { await this.device.digitalWrite(obj.num, truthy(args[0]) ? 1 : 0); return 0; }
    return this.device.digitalRead(obj.num);
  },
  pin_on: async function (obj) { await this.device.digitalWrite(obj.num, 1); return 0; },
  pin_off: async function (obj) { await this.device.digitalWrite(obj.num, 0); return 0; },
  pin_init: function () { return 0; },
  pwm_duty: async function (obj, args) { await this.device.analogWrite(obj.pin, num(args[0])); return 0; },
  pwm_duty16: async function (obj, args) { await this.device.analogWrite(obj.pin, Math.round((num(args[0]) / 65535) * 255)); return 0; },
  pwm_freq: function () { return 0; },
  adc_read: async function (obj) { const v = await this.device.analogRead(obj.pin); return Math.round((v / this.board.adcMax) * 1023); },
  adc_read16: async function (obj) { const v = await this.device.analogRead(obj.pin); return Math.round((v / this.board.adcMax) * 65535); },
  len: function (obj) { return 0; },
  noop: function () { return 0; },
};
