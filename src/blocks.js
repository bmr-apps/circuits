// 블록 코딩 — 블록을 조립하면 아두이노 C++ / MicroPython 코드를 만들어 준다.
// 모델: { setup: [block…], loop: [block…] }
// 블록: { id, type, fields: {…}, body: [block…], alt: [block…] }

let seq = 1;
const uid = () => 'b' + (seq++);

const OUTPUT_PINS_UNO = [3, 5, 6, 9, 10, 11];

export const CATALOG = {
  pinmode: {
    group: '준비', kind: 'control', title: '핀 모드',
    parts: ['핀', { f: 'pin', type: 'pin', def: 13 }, '모드', { f: 'mode', type: 'select', def: 'OUTPUT', options: [['OUTPUT', '출력'], ['INPUT', '입력'], ['INPUT_PULLUP', '입력 풀업']] }],
    onlySetup: true,
  },
  serialbegin: {
    group: '준비', kind: 'control', title: '시리얼 시작',
    parts: ['시리얼 시작', { f: 'baud', type: 'number', def: 9600 }],
    onlySetup: true,
  },
  servoattach: {
    group: '준비', kind: 'control', title: '서보 준비',
    parts: ['서보 핀', { f: 'pin', type: 'pin', def: 9 }, '준비'],
    onlySetup: true,
  },
  lcdbegin: {
    group: '준비', kind: 'control', title: 'LCD 준비',
    parts: ['LCD 시작 (SDA', { f: 'sda', type: 'pin', def: 21 }, ': SCL', { f: 'scl', type: 'pin', def: 22 }, ')'],
    onlySetup: true,
  },
  varinit: {
    group: '준비', kind: 'control', title: '변수 만들기',
    parts: ['변수', { f: 'name', type: 'var', def: 'distance' }, '=', { f: 'value', type: 'number', def: 0 }],
    onlySetup: true,
  },
  digitalwrite: {
    group: '출력', kind: 'out', title: '디지털 쓰기',
    parts: ['핀', { f: 'pin', type: 'pin', def: 13 }, '를', { f: 'level', type: 'select', def: 'HIGH', options: [['HIGH', '켜기(HIGH)'], ['LOW', '끄기(LOW)']] }],
  },
  pwmwrite: {
    group: '출력', kind: 'out', title: '세기(PWM)',
    parts: ['핀', { f: 'pin', type: 'pin', def: 9 }, '세기', { f: 'value', type: 'number', def: 128, min: 0, max: 255 }],
  },
  tone: {
    group: '출력', kind: 'out', title: '소리내기',
    parts: ['핀', { f: 'pin', type: 'pin', def: 8 }, '부저', { f: 'freq', type: 'number', def: 1000 }, 'Hz', { f: 'ms', type: 'number', def: 200 }, 'ms'],
  },
  servowrite: {
    group: '출력', kind: 'out', title: '서보 각도',
    parts: ['서보 핀', { f: 'pin', type: 'pin', def: 9 }, '각도', { f: 'angle', type: 'number', def: 90, min: 0, max: 180 }, '°'],
  },
  serialprint: {
    group: '출력', kind: 'out', title: '시리얼 출력',
    parts: ['시리얼에', { f: 'text', type: 'text', def: '안녕' }, '출력'],
  },
  lcdprint: {
    group: '출력', kind: 'out', title: 'LCD 글자',
    parts: ['LCD', { f: 'row', type: 'number', def: 0, min: 0, max: 1 }, '행', { f: 'col', type: 'number', def: 0, min: 0, max: 15 }, '열에', { f: 'text', type: 'text', def: '안녕' }],
  },
  delay: {
    group: '흐름', kind: 'control', title: '기다리기',
    parts: [{ f: 'ms', type: 'number', def: 500 }, 'ms 기다리기'],
  },
  varassign: {
    group: '흐름', kind: 'control', title: '변수에 센서 값',
    parts: ['변수', { f: 'name', type: 'var', def: 'distance' }, '='],
    sensor: { f: 'sensor', type: 'select', def: 'distance', options: [['distance', '초음파 거리(cm)'], ['temp', '온도(℃)'], ['hum', '습도(%)'], ['analog', '아날로그 값'], ['digital', '디지털 값']] },
    sensorParts: {
      distance: ['초음파 TRIG', { f: 'trig', type: 'pin', def: 7 }, 'ECHO', { f: 'echo', type: 'pin', def: 6 }],
      temp: ['온습도 핀', { f: 'dhtPin', type: 'pin', def: 2 }],
      hum: ['온습도 핀', { f: 'dhtPin', type: 'pin', def: 2 }],
      analog: [{ f: 'aPin', type: 'pin', def: 0 }],
      digital: ['핀', { f: 'dPin', type: 'pin', def: 2 }],
    },
  },
  ifdigital: {
    group: '조건', kind: 'control', title: '만약 디지털',
    parts: ['만약 핀', { f: 'pin', type: 'pin', def: 2 }, '가', { f: 'level', type: 'select', def: 'HIGH', options: [['HIGH', 'HIGH'], ['LOW', 'LOW']] }, '이면'],
    body: 'then', alt: 'else',
  },
  ifanalog: {
    group: '조건', kind: 'control', title: '만약 아날로그',
    parts: ['만약', { f: 'pin', type: 'pin', def: 0 }, '값이', { f: 'op', type: 'select', def: '>', options: [['>', '>'], ['<', '<'], ['>=', '≥'], ['<=', '≤']] }, { f: 'value', type: 'number', def: 500 }],
    body: 'then', alt: 'else',
  },
  ifvar: {
    group: '조건', kind: 'control', title: '만약 변수',
    parts: ['만약', { f: 'name', type: 'var', def: 'distance' }, { f: 'op', type: 'select', def: '<', options: [['>', '>'], ['<', '<'], ['>=', '≥'], ['<=', '≤'], ['==', '=']] }, { f: 'value', type: 'number', def: 20 }],
    body: 'then', alt: 'else',
  },
  repeat: {
    group: '조건', kind: 'control', title: '반복',
    parts: [{ f: 'times', type: 'number', def: 5 }, '번 반복'],
    body: 'then',
  },
};

export const PALETTE = [
  'pinmode', 'serialbegin', 'varinit', 'servoattach', 'lcdbegin',
  'digitalwrite', 'pwmwrite', 'tone', 'servowrite', 'serialprint', 'lcdprint',
  'delay', 'repeat', 'ifdigital', 'ifanalog', 'ifvar', 'varassign',
];

export function newBlock(type) {
  const def = CATALOG[type];
  const fields = {};
  for (const p of def.parts) if (p.f) fields[p.f] = p.def;
  if (def.sensor) fields[def.sensor.f] = def.sensor.def;
  if (def.sensorParts) {
    for (const [k, parts] of Object.entries(def.sensorParts)) {
      for (const p of parts) if (p.f && fields[p.f] == null) fields[p.f] = p.def;
    }
  }
  const b = { id: uid(), type, fields, body: [], alt: [] };
  if (def.sensor) b.fields.sensor = def.sensor.def;
  if (def.body) b.body = [];
  if (def.alt) b.alt = [];
  return b;
}

export function emptyProgram() { return { setup: [], loop: [] }; }

export function cloneProgram(p) { return JSON.parse(JSON.stringify(p)); }

/* ── 코드 만들기 ──────────────────────────────────────── */

const safeName = (name, i) => {
  const s = String(name || '').replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, '_$1');
  return s || ('v' + i);
};

function collect(program) {
  const pins = new Map();      // pin → mode
  const explicitPins = new Set(); // pinMode 블록으로 직접 정한 핀 (setup 코드가 이미 넣는다)
  const pwmPins = new Set();
  const vars = [];
  const initVars = new Set();   // '변수 만들기' 블록이 이미 0으로 시작하는 변수
  const features = new Set();
  const adcPins = new Set();
  const lcdPin = { sda: 21, scl: 22 };
  const walk = (list) => {
    for (const b of list) {
      const f = b.fields;
      if (b.type === 'pinmode') { pins.set(String(f.pin), f.mode); explicitPins.add(String(f.pin)); }
      if (b.type === 'digitalwrite') { if (!pins.has(String(f.pin))) pins.set(String(f.pin), 'OUTPUT'); }
      if (b.type === 'pwmwrite') { if (!pins.has(String(f.pin))) pins.set(String(f.pin), 'OUTPUT'); pwmPins.add(String(f.pin)); }
      if (b.type === 'tone') { if (!pins.has(String(f.pin))) pins.set(String(f.pin), 'OUTPUT'); features.add('tone'); }
      if (b.type === 'servowrite' || b.type === 'servoattach') { features.add('servo'); }
      if (b.type === 'lcdbegin' || b.type === 'lcdprint') { features.add('lcd'); if (b.type === 'lcdbegin') { lcdPin.sda = f.sda; lcdPin.scl = f.scl; } }
      if (b.type === 'serialbegin' || b.type === 'serialprint') features.add('serial');
      if (b.type === 'varinit') { const n = safeName(f.name, vars.length); if (!vars.includes(n)) vars.push(n); initVars.add(n); }
      if (b.type === 'varassign') {
        features.add('var');
        const n = safeName(f.name, vars.length);
        if (!vars.includes(n)) vars.push(n);
        if (f.sensor === 'distance') { features.add('distance'); if (!pins.has(String(f.trig))) pins.set(String(f.trig), 'OUTPUT'); if (!pins.has(String(f.echo))) pins.set(String(f.echo), 'INPUT'); }
        if (f.sensor === 'temp' || f.sensor === 'hum') features.add('dht');
        if (f.sensor === 'analog') { features.add('analog'); adcPins.add(String(f.aPin)); }
        if (f.sensor === 'digital') { if (!pins.has(String(f.dPin))) pins.set(String(f.dPin), 'INPUT'); }
      }
      if (b.type === 'ifdigital') { if (!pins.has(String(f.pin))) pins.set(String(f.pin), 'INPUT_PULLUP'); }
      if (b.type === 'ifanalog') features.add('analog');
      if (b.type === 'ifanalog') adcPins.add(String(f.pin));
      if (b.type === 'ifvar') features.add('var');
      if (b.body?.length) walk(b.body);
      if (b.alt?.length) walk(b.alt);
    }
  };
  walk(program.setup);
  walk(program.loop);
  return { pins, explicitPins, pwmPins, vars, initVars, features, lcdPin, adcPins };
}

const level = (v) => (v === 'HIGH' ? 'HIGH' : 'LOW');
const levelPy = (v) => (v === 'HIGH' ? 1 : 0);

function cppExprValue(text, vars) {
  const t = String(text || '').trim();
  const hit = vars.find((v) => v === t);
  return hit ? hit : JSON.stringify(String(text ?? ''));
}

function cppBranch(list, ind, ctx) {
  if (!list.length) return '  '.repeat(ind) + '// (비어 있음)\n';
  return list.map((b) => cppBlock(b, ind, ctx)).join('');
}

function cppBlock(b, ind, ctx) {
  const f = b.fields;
  const pad = '  '.repeat(ind);
  switch (b.type) {
    case 'pinmode': return `${pad}pinMode(${f.pin}, ${f.mode});\n`;
    case 'serialbegin': return `${pad}Serial.begin(${f.baud});\n`;
    case 'servoattach': ctx.servoPin = f.pin; return `${pad}servo.attach(${f.pin});\n`;
    case 'lcdbegin': return `${pad}lcd.init();\n${pad}lcd.backlight();\n`;
    case 'varinit': return `${pad}${safeName(f.name, 0)} = ${Number(f.value) || 0};\n`;
    case 'digitalwrite': return `${pad}digitalWrite(${f.pin}, ${level(f.level)});\n`;
    case 'pwmwrite': return `${pad}analogWrite(${f.pin}, ${Math.max(0, Math.min(255, Number(f.value) || 0))});\n`;
    case 'tone': return `${pad}tone(${f.pin}, ${Number(f.freq) || 440}, ${Number(f.ms) || 0});\n`;
    case 'servowrite': ctx.servoPin = ctx.servoPin ?? f.pin; return `${pad}servo.write(${Math.max(0, Math.min(180, Number(f.angle) || 0))});\n`;
    case 'serialprint': return `${pad}Serial.println(${cppExprValue(f.text, ctx.vars)});\n`;
    case 'lcdprint': return `${pad}lcd.setCursor(${Number(f.col) || 0}, ${Number(f.row) || 0});\n${pad}lcd.print(${cppExprValue(f.text, ctx.vars)});\n`;
    case 'delay': return `${pad}delay(${Number(f.ms) || 0});\n`;
    case 'varassign': {
      const name = safeName(f.name, 0);
      if (f.sensor === 'distance') return `${pad}${name} = readDistanceCm(${f.trig}, ${f.echo});\n`;
      if (f.sensor === 'temp') return `${pad}${name} = dht.readTemperature();\n`;
      if (f.sensor === 'hum') return `${pad}${name} = dht.readHumidity();\n`;
      if (f.sensor === 'analog') return `${pad}${name} = analogRead(${analogLabel(ctx.board, f.aPin)});\n`;
      return `${pad}${name} = digitalRead(${f.dPin});\n`;
    }
    case 'ifdigital': {
      const head = `${pad}if (digitalRead(${f.pin}) == ${level(f.level)}) {\n`;
      const then = cppBranch(b.body, ind + 1, ctx);
      const alt = b.alt.length ? `${pad}} else {\n${cppBranch(b.alt, ind + 1, ctx)}` : '';
      return head + then + alt + `${pad}}\n`;
    }
    case 'ifanalog': {
      const head = `${pad}if (analogRead(${analogLabel(ctx.board, f.pin)}) ${f.op} ${Number(f.value) || 0}) {\n`;
      const then = cppBranch(b.body, ind + 1, ctx);
      const alt = b.alt.length ? `${pad}} else {\n${cppBranch(b.alt, ind + 1, ctx)}` : '';
      return head + then + alt + `${pad}}\n`;
    }
    case 'ifvar': {
      const head = `${pad}if (${safeName(f.name, 0)} ${f.op} ${Number(f.value) || 0}) {\n`;
      const then = cppBranch(b.body, ind + 1, ctx);
      const alt = b.alt.length ? `${pad}} else {\n${cppBranch(b.alt, ind + 1, ctx)}` : '';
      return head + then + alt + `${pad}}\n`;
    }
    case 'repeat': {
      const head = `${pad}for (int i = 0; i < ${Number(f.times) || 1}; i++) {\n`;
      return head + cppBranch(b.body, ind + 1, ctx) + `${pad}}\n`;
    }
    default: return '';
  }
}

function analogLabel(board, pin) {
  if (board.id === 'uno') {
    const n = Number(pin);
    if (Number.isFinite(n) && n <= 5) return 'A' + n;
    return String(pin);
  }
  return String(pin);
}

export function generateCpp(program, board = { id: 'uno' }) {
  const ctx = { pins: [], vars: [], features: new Set(), board, servoPin: null };
  const info = collect(program);
  ctx.vars = info.vars;
  const inc = [];
  if (info.features.has('servo')) inc.push('#include <Servo.h>');
  if (info.features.has('dht')) inc.push('#include <DHT.h>');
  if (info.features.has('lcd')) inc.push('#include <Wire.h>', '#include <LiquidCrystal_I2C.h>');

  const decls = [];
  if (info.features.has('servo')) decls.push('Servo servo;');
  if (info.features.has('dht')) decls.push('DHT dht(2, DHT11);');
  if (info.features.has('lcd')) decls.push('LiquidCrystal_I2C lcd(0x27, 16, 2);');
  for (const v of info.vars) decls.push(`float ${v} = 0;`);

  const pinSetup = [];
  for (const [pin, mode] of info.pins) {
    if (info.explicitPins.has(pin)) continue;
    pinSetup.push(`  pinMode(${pin}, ${mode});`);
  }
  if (info.features.has('dht')) pinSetup.push('  dht.begin();');

  const setup = cppBranch(program.setup, 1, ctx);
  const loop = cppBranch(program.loop, 1, ctx);

  const helper = info.features.has('distance')
    ? '// 초음파 거리(cm) — 소리 왕복 시간 × 0.034 ÷ 2\nfloat readDistanceCm(int trig, int echo) {\n  digitalWrite(trig, LOW);\n  delayMicroseconds(2);\n  digitalWrite(trig, HIGH);\n  delayMicroseconds(10);\n  digitalWrite(trig, LOW);\n  long duration = pulseIn(echo, HIGH, 30000);\n  return duration * 0.034 / 2;\n}\n'
    : '';

  const out = [];
  out.push('// 별무리 전자 공학 디자이너 — 블록으로 만든 코드');
  if (inc.length) out.push(inc.join('\n'));
  if (decls.length) out.push(decls.join('\n'));
  if (helper) out.push(helper);
  const setupLines = [...pinSetup];
  if (setup.trim()) setupLines.push(setup.trimEnd());
  out.push('void setup() {');
  out.push(setupLines.length ? setupLines.join('\n') : '  // 준비할 것이 없어요');
  out.push('}');
  out.push('void loop() {');
  out.push(loop.trim() ? loop.trimEnd() : '  // 여기에 동작을 넣어 보세요');
  out.push('}');
  return out.join('\n') + '\n';
}

function pyBranch(list, ind, ctx) {
  if (!list.length) return '  '.repeat(ind) + 'pass\n';
  return list.map((b) => pyBlock(b, ind, ctx)).join('');
}

function pyBlock(b, ind, ctx) {
  const f = b.fields;
  const pad = '  '.repeat(ind);
  switch (b.type) {
    case 'pinmode': return '';
    case 'serialbegin': return '';
    case 'servoattach': return '';
    case 'lcdbegin': return '';
    case 'varinit': return `${pad}${safeName(f.name, 0)} = ${Number(f.value) || 0}\n`;
    case 'digitalwrite': return `${pad}p${f.pin}.value(${levelPy(f.level)})\n`;
    case 'pwmwrite': return `${pad}pwm${f.pin}.duty(${Math.max(0, Math.min(255, Number(f.value) || 0))})\n`;
    case 'tone': return `${pad}tone_piezo(${f.pin}, ${Number(f.freq) || 440}, ${Number(f.ms) || 0})\n`;
    case 'servowrite': return `${pad}servo_write(${f.pin}, ${Math.max(0, Math.min(180, Number(f.angle) || 0))})\n`;
    case 'serialprint': return `${pad}print(${pyExprValue(f.text, ctx.vars)})\n`;
    case 'lcdprint': return `${pad}lcd_print(${Number(f.row) || 0}, ${Number(f.col) || 0}, ${pyExprValue(f.text, ctx.vars)})\n`;
    case 'delay': return `${pad}time.sleep_ms(${Number(f.ms) || 0})\n`;
    case 'varassign': {
      const name = safeName(f.name, 0);
      if (f.sensor === 'distance') return `${pad}${name} = read_distance(${f.trig}, ${f.echo})\n`;
      if (f.sensor === 'temp') return `${pad}${name} = dht_temp(${f.dhtPin})\n`;
      if (f.sensor === 'hum') return `${pad}${name} = dht_hum(${f.dhtPin})\n`;
      if (f.sensor === 'analog') return `${pad}${name} = adc${f.aPin}.read()\n`;
      return `${pad}${name} = p${f.dPin}.value()\n`;
    }
    case 'ifdigital': return `${pad}if p${f.pin}.value() == ${levelPy(f.level)}:\n${pyBranch(b.body, ind + 1, ctx)}${b.alt.length ? `${pad}else:\n${pyBranch(b.alt, ind + 1, ctx)}` : ''}`;
    case 'ifanalog': return `${pad}if adc${f.pin}.read() ${f.op} ${Number(f.value) || 0}:\n${pyBranch(b.body, ind + 1, ctx)}${b.alt.length ? `${pad}else:\n${pyBranch(b.alt, ind + 1, ctx)}` : ''}`;
    case 'ifvar': return `${pad}if ${safeName(f.name, 0)} ${f.op} ${Number(f.value) || 0}:\n${pyBranch(b.body, ind + 1, ctx)}${b.alt.length ? `${pad}else:\n${pyBranch(b.alt, ind + 1, ctx)}` : ''}`;
    case 'repeat': return `${pad}for _i in range(${Number(f.times) || 1}):\n${pyBranch(b.body, ind + 1, ctx)}`;
    default: return '';
  }
}

function pyExprValue(text, vars) {
  const t = String(text || '').trim();
  const hit = vars.find((v) => v === t);
  return hit ? hit : JSON.stringify(String(text ?? ''));
}

export function generatePython(program, board = { id: 'esp32' }) {
  const info = collect(program);
  const ctx = { vars: info.vars, board };
  const lines = ['# 별무리 전자 공학 디자이너 — 블록으로 만든 코드', 'from machine import Pin, PWM, ADC', 'import time', ''];

  // 핀 객체 선언
  const declared = new Set();
  for (const [pin, mode] of info.pins) {
    if (declared.has(pin)) continue;
    declared.add(pin);
    const modeExpr = mode === 'INPUT_PULLUP' ? 'Pin.IN, Pin.PULL_UP' : mode === 'INPUT' ? 'Pin.IN' : 'Pin.OUT';
    lines.push(`p${pin} = Pin(${pin}, ${modeExpr})`);
  }
  for (const pin of info.pwmPins) lines.push(`pwm${pin} = PWM(Pin(${pin}), freq=1000)`);
  const adcPins = info.adcPins;
  for (const pin of adcPins) lines.push(`adc${pin} = ADC(Pin(${pin}))`);
  for (const v of info.vars) if (!info.initVars.has(v)) lines.push(`${v} = 0`);
  lines.push('');

  const setupCode = pyBranch(program.setup, 0, ctx).replace(/\n?  pass\n/, '');
  if (setupCode.trim()) lines.push(setupCode.trimEnd(), '');
  lines.push('while True:');
  const loopCode = pyBranch(program.loop, 1, ctx);
  lines.push(loopCode.trimEnd() || '  pass');
  return lines.join('\n') + '\n';
}

export function generate(program, board) {
  return board.kind === 'python' ? generatePython(program, board) : generateCpp(program, board);
}
