// 예제 회로 — 부품 배치·전선·블록 프로그램(코드는 블록에서 만든다)
import { newCircuit, addPart, addWire } from './circuit.js';
import { newBlock } from './blocks.js';

const RED = '#e0342b', BLK = '#111111', BLU = '#0a7cd6', GRN = '#12a24a', YEL = '#e8b400';

function blk(type, fields = {}) {
  const b = newBlock(type);
  Object.assign(b.fields, fields);
  return b;
}

function wire(c, a, ap, b, bp, color) {
  addWire(c, { part: a, pin: String(ap) }, { part: b, pin: String(bp) }, color);
}

// 부품 붙이기: [키, 종류, x, y, 회전, 속성]
function build(boardId, parts, wires) {
  const c = newCircuit(boardId);
  const ids = { board: 'board' };
  for (const [key, type, x, y, rot = 0, props = {}] of parts) {
    const p = addPart(c, type, x, y, props);
    p.rot = rot;
    ids[key] = p.id;
  }
  for (const [a, ap, b, bp, color] of wires) wire(c, ids[a], ap, ids[b], bp, color);
  return c;
}

const art = (body) => `<svg viewBox="0 0 120 40" role="img" aria-hidden="true">${body}</svg>`;
const ART = {
  led: art('<rect x="2" y="8" width="30" height="24" fill="#0f8a72" stroke="#000" stroke-width="2"/><path d="M32 20h22" stroke="#000" stroke-width="2"/><rect x="54" y="14" width="20" height="12" fill="#f0e6c8" stroke="#000" stroke-width="2"/><path d="M74 20h12" stroke="#000" stroke-width="2"/><circle cx="98" cy="20" r="8" fill="#ff2d2d" stroke="#000" stroke-width="2"/>'),
  button: art('<rect x="2" y="8" width="26" height="24" fill="#0f8a72" stroke="#000" stroke-width="2"/><path d="M28 20h16" stroke="#000" stroke-width="2"/><rect x="44" y="12" width="22" height="16" fill="#d8d3c2" stroke="#000" stroke-width="2"/><path d="M66 20h14" stroke="#000" stroke-width="2"/><circle cx="94" cy="20" r="7" fill="#25e04a" stroke="#000" stroke-width="2"/>'),
  sonar: art('<rect x="2" y="8" width="26" height="24" fill="#0f8a72" stroke="#000" stroke-width="2"/><path d="M28 16h14M28 24h14" stroke="#000" stroke-width="2"/><rect x="44" y="8" width="26" height="24" fill="#1f5f8b" stroke="#000" stroke-width="2"/><circle cx="52" cy="20" r="5" fill="#c9ced6" stroke="#000" stroke-width="1.6"/><circle cx="62" cy="20" r="5" fill="#c9ced6" stroke="#000" stroke-width="1.6"/><path d="M74 20h8" stroke="#000" stroke-width="2"/><circle cx="92" cy="20" r="8" fill="#2b2b2b" stroke="#000" stroke-width="2"/><path d="M104 14a10 10 0 0 1 0 12" stroke="#0abbee" stroke-width="2.4" fill="none"/>'),
  farm: art('<rect x="2" y="8" width="24" height="24" fill="#0f8a72" stroke="#000" stroke-width="2"/><path d="M26 14h10" stroke="#000" stroke-width="2"/><rect x="36" y="4" width="14" height="20" fill="#dfe6ee" stroke="#000" stroke-width="2"/><path d="M36 30h18" stroke="#000" stroke-width="2"/><rect x="58" y="10" width="20" height="16" fill="#2f6f8f" stroke="#000" stroke-width="2"/><rect x="84" y="8" width="32" height="24" fill="#1f5f3f" stroke="#000" stroke-width="2"/><path d="M88 18h24M88 26h18" stroke="#9dffb0" stroke-width="2"/>'),
};

export const PRESETS = [
  {
    id: 'blink',
    name: '① LED 깜빡이기',
    desc: '가장 기본 — 0.5초마다 LED를 켜고 끕니다.',
    art: ART.led,
    build: (board) => board === 'uno'
      ? build('uno', [
        ['res', 'resistor', 620, 230, 0, { value: 220 }],
        ['led', 'led', 780, 230, 0, { color: 'red' }],
      ], [
        ['board', '13', 'res', '1', GRN],
        ['res', '2', 'led', 'a', YEL],
        ['led', 'k', 'board', 'GND2', BLK],
      ])
      : build('esp32', [
        ['res', 'resistor', 640, 280, 0, { value: 220 }],
        ['led', 'led', 790, 280, 0, { color: 'red' }],
      ], [
        ['board', '2', 'res', '1', GRN],
        ['res', '2', 'led', 'a', YEL],
        ['led', 'k', 'board', 'GND2', BLK],
      ]),
    blocks: (board) => {
      const pin = board === 'uno' ? 13 : 2;
      return {
        setup: [blk('pinmode', { pin, mode: 'OUTPUT' }), blk('serialbegin', { baud: 9600 })],
        loop: [
          blk('digitalwrite', { pin, level: 'HIGH' }),
          blk('serialprint', { text: 'LED 켜짐' }),
          blk('delay', { ms: 500 }),
          blk('digitalwrite', { pin, level: 'LOW' }),
          blk('serialprint', { text: 'LED 꺼짐' }),
          blk('delay', { ms: 500 }),
        ],
      };
    },
  },
  {
    id: 'button',
    name: '② 버튼으로 LED 켜기',
    desc: '버튼을 누르면 LED가 켜지고, 떼면 꺼집니다.',
    art: ART.button,
    build: (board) => board === 'uno'
      ? build('uno', [
        ['btn', 'button', 600, 330, 0, {}],
        ['res', 'resistor', 620, 140, 0, { value: 220 }],
        ['led', 'led', 780, 140, 0, { color: 'green' }],
      ], [
        ['board', '2', 'btn', '1', BLU],
        ['btn', '2', 'board', 'GND1', BLK],
        ['board', '13', 'res', '1', GRN],
        ['res', '2', 'led', 'a', YEL],
        ['led', 'k', 'board', 'GND2', BLK],
      ])
      : build('esp32', [
        ['btn', 'button', 600, 360, 0, {}],
        ['res', 'resistor', 640, 140, 0, { value: 220 }],
        ['led', 'led', 800, 140, 0, { color: 'green' }],
      ], [
        ['board', '4', 'btn', '1', BLU],
        ['btn', '2', 'board', 'GND1', BLK],
        ['board', '2', 'res', '1', GRN],
        ['res', '2', 'led', 'a', YEL],
        ['led', 'k', 'board', 'GND2', BLK],
      ]),
    blocks: (board) => {
      const btn = board === 'uno' ? 2 : 4;
      const led = board === 'uno' ? 13 : 2;
      return {
        setup: [blk('pinmode', { pin: btn, mode: 'INPUT_PULLUP' }), blk('pinmode', { pin: led, mode: 'OUTPUT' })],
        loop: [
          {
            ...blk('ifdigital', { pin: btn, level: 'LOW' }),
            body: [blk('digitalwrite', { pin: led, level: 'HIGH' })],
            alt: [blk('digitalwrite', { pin: led, level: 'LOW' })],
          },
          blk('delay', { ms: 50 }),
        ],
      };
    },
  },
  {
    id: 'sonar',
    name: '③ 초음파 거리 경보',
    desc: '20cm 안으로 다가오면 부저와 LED로 알립니다.',
    art: ART.sonar,
    build: (board) => board === 'uno'
      ? build('uno', [
        ['hcsr', 'hcsr04', 620, 300, 0, { dist: 12 }],
        ['buz', 'buzzer', 610, 430, 0, {}],
        ['res', 'resistor', 770, 170, 0, { value: 220 }],
        ['led', 'led', 890, 170, 0, { color: 'red' }],
      ], [
        ['hcsr', 'VCC', 'board', '5V', RED],
        ['hcsr', 'GND', 'board', 'GND1', BLK],
        ['hcsr', 'TRIG', 'board', '7', BLU],
        ['hcsr', 'ECHO', 'board', '6', GRN],
        ['buz', 'p', 'board', '8', YEL],
        ['buz', 'n', 'board', 'GND2', BLK],
        ['board', '13', 'res', '1', GRN],
        ['res', '2', 'led', 'a', YEL],
        ['led', 'k', 'board', 'GND1', BLK],
      ])
      : build('esp32', [
        ['hcsr', 'hcsr04', 620, 340, 0, { dist: 12 }],
        ['buz', 'buzzer', 600, 470, 0, {}],
        ['res', 'resistor', 780, 190, 0, { value: 220 }],
        ['led', 'led', 890, 190, 0, { color: 'red' }],
      ], [
        ['hcsr', 'VCC', 'board', '3V3', RED],
        ['hcsr', 'GND', 'board', 'GND2', BLK],
        ['hcsr', 'TRIG', 'board', '5', BLU],
        ['hcsr', 'ECHO', 'board', '18', GRN],
        ['buz', 'p', 'board', '15', YEL],
        ['buz', 'n', 'board', 'GND1', BLK],
        ['board', '2', 'res', '1', GRN],
        ['res', '2', 'led', 'a', YEL],
        ['led', 'k', 'board', 'GND2', BLK],
      ]),
    blocks: (board) => {
      const trig = board === 'uno' ? 7 : 5;
      const echo = board === 'uno' ? 6 : 18;
      const buz = board === 'uno' ? 8 : 15;
      const led = board === 'uno' ? 13 : 2;
      return {
        setup: [
          blk('pinmode', { pin: trig, mode: 'OUTPUT' }),
          blk('pinmode', { pin: echo, mode: 'INPUT' }),
          blk('pinmode', { pin: buz, mode: 'OUTPUT' }),
          blk('pinmode', { pin: led, mode: 'OUTPUT' }),
          blk('varinit', { name: 'distance', value: 0 }),
          blk('serialbegin', { baud: 9600 }),
        ],
        loop: [
          blk('varassign', { name: 'distance', sensor: 'distance', trig, echo }),
          blk('serialprint', { text: 'distance' }),
          {
            ...blk('ifvar', { name: 'distance', op: '<', value: 20 }),
            body: [
              blk('tone', { pin: buz, freq: 1200, ms: 120 }),
              blk('digitalwrite', { pin: led, level: 'HIGH' }),
            ],
            alt: [blk('digitalwrite', { pin: led, level: 'LOW' })],
          },
          blk('delay', { ms: 100 }),
        ],
      };
    },
  },
  {
    id: 'farm',
    name: '④ 스마트팜 환기창',
    desc: '온도가 28℃를 넘으면 서보로 환기창을 열고 LCD에 알립니다.',
    art: ART.farm,
    build: (board) => board === 'uno'
      ? build('uno', [
        ['dht', 'dht', 590, 210, 0, { temp: 31, hum: 60 }],
        ['servo', 'servo', 760, 330, 0, { angle: 0 }],
        ['lcd', 'lcd', 640, 470, 0, {}],
      ], [
        ['dht', 'VCC', 'board', '5V', RED],
        ['dht', 'DATA', 'board', '2', GRN],
        ['dht', 'GND', 'board', 'GND1', BLK],
        ['servo', 'VCC', 'board', '5V', RED],
        ['servo', 'SIG', 'board', '9', BLU],
        ['servo', 'GND', 'board', 'GND2', BLK],
        ['lcd', 'GND', 'board', 'GND1', BLK],
        ['lcd', 'VCC', 'board', '5V', RED],
        ['lcd', 'SDA', 'board', 'A4', GRN],
        ['lcd', 'SCL', 'board', 'A5', YEL],
      ])
      : build('esp32', [
        ['dht', 'dht', 590, 240, 0, { temp: 31, hum: 60 }],
        ['servo', 'servo', 770, 360, 0, { angle: 0 }],
        ['lcd', 'lcd', 630, 480, 0, {}],
      ], [
        ['dht', 'VCC', 'board', '3V3', RED],
        ['dht', 'DATA', 'board', '4', GRN],
        ['dht', 'GND', 'board', 'GND1', BLK],
        ['servo', 'VCC', 'board', '3V3', RED],
        ['servo', 'SIG', 'board', '13', BLU],
        ['servo', 'GND', 'board', 'GND2', BLK],
        ['lcd', 'GND', 'board', 'GND2', BLK],
        ['lcd', 'VCC', 'board', '3V3', RED],
        ['lcd', 'SDA', 'board', '21', GRN],
        ['lcd', 'SCL', 'board', '22', YEL],
      ]),
    blocks: (board) => {
      const dht = board === 'uno' ? 2 : 4;
      const servo = board === 'uno' ? 9 : 13;
      return {
        setup: [
          blk('pinmode', { pin: servo, mode: 'OUTPUT' }),
          blk('varinit', { name: 'temp', value: 0 }),
          blk('lcdbegin', { sda: board === 'uno' ? 'A4' : 21, scl: board === 'uno' ? 'A5' : 22 }),
          blk('serialbegin', { baud: 9600 }),
        ],
        loop: [
          blk('varassign', { name: 'temp', sensor: 'temp', dhtPin: dht }),
          blk('lcdprint', { row: 0, col: 0, text: 'temp' }),
          {
            ...blk('ifvar', { name: 'temp', op: '>', value: 28 }),
            body: [
              blk('servowrite', { pin: servo, angle: 90 }),
              blk('lcdprint', { row: 1, col: 0, text: '환기 열림' }),
            ],
            alt: [
              blk('servowrite', { pin: servo, angle: 0 }),
              blk('lcdprint', { row: 1, col: 0, text: '환기 닫힘' }),
            ],
          },
          blk('delay', { ms: 1000 }),
        ],
      };
    },
  },
];

export function presetById(id) { return PRESETS.find((p) => p.id === id) || null; }

export function loadPreset(id, boardId) {
  const p = presetById(id) || PRESETS[0];
  const circuit = p.build(boardId);
  circuit.presetId = p.id;
  return { circuit, program: p.blocks(boardId) };
}
