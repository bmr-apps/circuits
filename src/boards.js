// 보드 정의 — SVG 핀 배치·핀 기능·레일(GND/5V 등) 정보
// 좌표는 부품 중심(0,0) 기준 로컬 좌표이고, 핀의 (x,y)는 전선이 닿는 끝점이다.

const OUT = ['out', 'in'];

function pin(id, label, padX, padY, dx, dy, extra = {}) {
  return {
    id, label, padX, padY, dx, dy,
    x: padX + dx * 14, y: padY + dy * 14,
    caps: { out: true, in: true, pwm: false, adc: false, ...extra.caps },
    adcCh: extra.adcCh ?? null,
    num: extra.num ?? null,          // 아두이노 핀 번호 (A0 = 14 …)
  };
}

function unoPins() {
  const pins = [];
  // 위쪽 헤더: D13 … D0
  for (let i = 0; i < 14; i++) {
    const n = 13 - i;
    pins.push(pin(String(n), 'D' + n, -156 + i * 24, -130, 0, -1, {
      num: n,
      caps: { out: true, in: true, pwm: [3, 5, 6, 9, 10, 11].includes(n) },
    }));
  }
  // 아래쪽: 전원·아날로그
  const power = [
    ['VIN', 'VIN', -156, ['pwr']],
    ['GND1', 'GND', -132, ['gnd']],
    ['GND2', 'GND', -108, ['gnd']],
    ['5V', '5V', -84, ['rail']],
    ['3V3', '3V3', -60, ['rail']],
  ];
  for (const [id, label, x] of power) {
    pins.push(pin(id, label, x, 130, 0, 1, { caps: { out: false, in: false } }));
  }
  for (let a = 0; a < 6; a++) {
    pins.push(pin('A' + a, 'A' + a, 0 + a * 24, 130, 0, 1, {
      num: 14 + a, adcCh: a, caps: { out: true, in: true, adc: true },
    }));
  }
  return pins;
}

function esp32Pins() {
  const left = [['EN', 'EN'], ['36', 'VP'], ['39', 'VN'], ['34', '34'], ['35', '35'], ['32', '32'], ['33', '33'], ['25', '25'], ['26', '26'], ['27', '27'], ['14', '14'], ['12', '12'], ['13', '13'], ['GND1', 'GND'], ['VIN', 'VIN']];
  const right = [['3V3', '3V3'], ['GND2', 'GND'], ['15', '15'], ['2', '2'], ['4', '4'], ['16', '16'], ['17', '17'], ['5', '5'], ['18', '18'], ['19', '19'], ['21', '21'], ['3', 'RX0'], ['1', 'TX0'], ['22', '22'], ['23', '23']];
  const adc = new Set(['36', '39', '34', '35', '32', '33', '25', '26', '27', '14', '12', '13', '4', '2', '15']);
  const inputOnly = new Set(['34', '35', '36', '39']);
  const pins = [];
  left.forEach(([id, label], i) => {
    const numeric = /^\d+$/.test(id);
    pins.push(pin(id, label, -110, -168 + i * 24, -1, 0, {
      num: numeric ? Number(id) : null,
      caps: numeric ? { out: !inputOnly.has(id), in: true, pwm: !inputOnly.has(id), adc: adc.has(id) } : { out: false, in: false },
    }));
  });
  right.forEach(([id, label], i) => {
    const numeric = /^\d+$/.test(id);
    pins.push(pin(id, label, 110, -168 + i * 24, 1, 0, {
      num: numeric ? Number(id) : null,
      caps: numeric ? { out: !inputOnly.has(id), in: true, pwm: !inputOnly.has(id), adc: adc.has(id) } : { out: false, in: false },
    }));
  });
  return pins;
}

function unoSvg() {
  const dTop = [];
  const dBot = [];
  for (let i = 0; i < 14; i++) {
    const x = -156 + i * 24;
    dTop.push(`<rect x="${x - 5}" y="-135" width="10" height="10" fill="#e9e4d4" stroke="#000" stroke-width="1.6"/>`);
    dTop.push(`<text x="${x}" y="-105" text-anchor="middle" class="pin-label">${13 - i}</text>`);
  }
  const bottom = [
    ['VIN', -156], ['GND', -132], ['GND', -108], ['5V', -84], ['3V3', -60],
    ['A0', 0], ['A1', 24], ['A2', 48], ['A3', 72], ['A4', 96], ['A5', 120],
  ];
  for (const [label, x] of bottom) {
    dBot.push(`<rect x="${x - 5}" y="125" width="10" height="10" fill="#e9e4d4" stroke="#000" stroke-width="1.6"/>`);
    dBot.push(`<text x="${x}" y="116" text-anchor="middle" class="pin-label">${label}</text>`);
  }
  return `
  <g>
    <rect x="-190" y="-130" width="380" height="260" fill="#0f8a72" stroke="#000" stroke-width="3"/>
    <rect x="-172" y="-130" width="344" height="18" fill="#1b1b1b"/>
    <rect x="-172" y="112" width="344" height="18" fill="#1b1b1b"/>
    <rect x="-190" y="-42" width="44" height="62" fill="#c9ced6" stroke="#000" stroke-width="2.4"/>
    <rect x="-182" y="-34" width="28" height="46" fill="#9fa8b2" stroke="#000" stroke-width="1.6"/>
    <rect x="-190" y="52" width="50" height="48" fill="#2b2b2b" stroke="#000" stroke-width="2.4"/>
    <circle cx="-165" cy="76" r="9" fill="#4a4a4a" stroke="#000" stroke-width="1.6"/>
    <rect x="-96" y="-34" width="128" height="78" fill="#232323" stroke="#000" stroke-width="2.4"/>
    <text x="-32" y="-2" text-anchor="middle" fill="#d8d8d8" font-size="11" font-weight="800">ATmega328P</text>
    <rect x="70" y="-42" width="66" height="26" fill="#d9d4c4" stroke="#000" stroke-width="2"/>
    <text x="103" y="-24" text-anchor="middle" fill="#333" font-size="9" font-weight="800">USB</text>
    <text x="150" y="70" text-anchor="end" fill="#eafff6" font-size="26" font-weight="900" letter-spacing="2">UNO</text>
    <text x="150" y="88" text-anchor="end" fill="#bdf0e2" font-size="10" font-weight="700">R3 · BMR</text>
    <circle cx="-176" cy="-121" r="4" fill="#ff5a4d" stroke="#000" stroke-width="1.4" class="uno-led"/>
    <text x="-167" y="-118" fill="#d6fff3" font-size="7.5" font-weight="700">L</text>
    ${dTop.join('')}
    ${dBot.join('')}
  </g>`;
}

function esp32Svg() {
  const labels = [];
  const left = [['EN'], ['VP'], ['VN'], ['34'], ['35'], ['32'], ['33'], ['25'], ['26'], ['27'], ['14'], ['12'], ['13'], ['GND'], ['VIN']];
  const right = [['3V3'], ['GND'], ['15'], ['2'], ['4'], ['16'], ['17'], ['5'], ['18'], ['19'], ['21'], ['RX0'], ['TX0'], ['22'], ['23']];
  left.forEach(([label], i) => {
    const y = -168 + i * 24;
    labels.push(`<rect x="-115" y="${y - 5}" width="10" height="10" fill="#e9e4d4" stroke="#000" stroke-width="1.4"/>`);
    labels.push(`<text x="-98" y="${y + 3}" text-anchor="end" class="pin-label">${label}</text>`);
  });
  right.forEach(([label], i) => {
    const y = -168 + i * 24;
    labels.push(`<rect x="105" y="${y - 5}" width="10" height="10" fill="#e9e4d4" stroke="#000" stroke-width="1.4"/>`);
    labels.push(`<text x="92" y="${y + 3}" text-anchor="start" class="pin-label">${label}</text>`);
  });
  return `
  <g>
    <rect x="-110" y="-200" width="220" height="400" fill="#223c60" stroke="#000" stroke-width="3"/>
    <rect x="-96" y="-196" width="192" height="30" fill="#cfd6de" stroke="#000" stroke-width="2"/>
    <path d="M-96 -181h192M-96 -174h192" stroke="#9aa4af" stroke-width="2"/>
    <rect x="-52" y="-140" width="104" height="86" fill="#c7ccd3" stroke="#000" stroke-width="2.4"/>
    <rect x="-40" y="-128" width="80" height="52" fill="#3b3f45" stroke="#000" stroke-width="1.6"/>
    <text x="0" y="-92" text-anchor="middle" fill="#e6e6e6" font-size="9" font-weight="800">ESP32</text>
    <text x="0" y="-80" text-anchor="middle" fill="#b9c0c8" font-size="8" font-weight="700">WROOM-32</text>
    <rect x="-20" y="150" width="40" height="34" fill="#c9ced6" stroke="#000" stroke-width="2"/>
    <text x="0" y="171" text-anchor="middle" fill="#333" font-size="8" font-weight="800">USB</text>
    <rect x="-24" y="60" width="48" height="20" fill="#d9d4c4" stroke="#000" stroke-width="1.8"/>
    <text x="0" y="74" text-anchor="middle" fill="#333" font-size="7.5" font-weight="800">BOOT</text>
    <circle cx="-76" cy="-168" r="3.4" fill="#ff5a4d" stroke="#000" stroke-width="1.2" class="esp-led"/>
    <text x="0" y="112" text-anchor="middle" fill="#cfe0ff" font-size="10" font-weight="800">DevKit V1</text>
    ${labels.join('')}
  </g>`;
}

export const BOARDS = {
  uno: {
    id: 'uno',
    name: 'Arduino Uno R3',
    short: 'Arduino Uno',
    kind: 'cpp',
    langLabel: 'Arduino C++',
    w: 380, h: 260,
    adcMax: 1023,
    builtinPin: '13',
    rails: [
      { name: 'VCC5', level: 255, pins: ['5V'] },
      { name: 'VCC3', level: 255, pins: ['3V3'] },
      { name: 'GND', level: 0, pins: ['GND1', 'GND2'] },
    ],
    pins: unoPins(),
    svg: unoSvg,
    pwmPins: [3, 5, 6, 9, 10, 11],
    notes: 'StandardFirmata 를 올리면 브라우저에서 실제 핀을 켜고 읽을 수 있어요.',
  },
  esp32: {
    id: 'esp32',
    name: 'ESP32 DevKit',
    short: 'ESP32',
    kind: 'python',
    langLabel: 'MicroPython',
    w: 220, h: 400,
    adcMax: 4095,
    builtinPin: '2',
    rails: [
      { name: 'VCC3', level: 255, pins: ['3V3'] },
      { name: 'GND', level: 0, pins: ['GND1', 'GND2'] },
    ],
    pins: esp32Pins(),
    svg: esp32Svg,
    pwmPins: null,
    notes: 'MicroPython 펌웨어를 올리면 브라우저에서 코드를 보내 바로 실행할 수 있어요.',
  },
};

export function boardDef(id) { return BOARDS[id] || BOARDS.uno; }

export function pinMap(board) {
  const m = new Map();
  for (const p of board.pins) m.set(p.id, p);
  return m;
}

// 코드에 쓴 핀 값(숫자·'A0'·'LED_BUILTIN')을 보드 핀 id 로 바꾼다.
export function resolvePin(board, value) {
  if (value === 'LED_BUILTIN') return board.builtinPin;
  let s = String(value).trim();
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    if (board.id === 'uno' && n >= 14 && n <= 19) return 'A' + (n - 14);
    return s;
  }
  return s.toUpperCase().startsWith('A') && board.id === 'uno' ? s.toUpperCase() : s;
}
