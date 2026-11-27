// 부품 정의 — 모양(SVG)·핀 위치·조절 값
// 좌표는 부품 중심(0,0) 기준. 핀의 (x,y)는 전선이 닿는 끝점이다.

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (v) => (Math.round(v * 10) / 10);

export const LED_COLORS = {
  red:    { name: '빨강', on: '#ff2d2d', off: '#7a1f1f' },
  green:  { name: '초록', on: '#25e04a', off: '#1c5c2a' },
  yellow: { name: '노랑', on: '#ffe22e', off: '#6f6415' },
  blue:   { name: '파랑', on: '#4d8dff', off: '#233a73' },
};

function leg(x1, y1, x2, y2) {
  return `<path d="M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}" stroke="#000" stroke-width="2.4" stroke-linecap="round"/>`;
}

function partName(id) {
  const names = {
    led: 'LED', resistor: '저항', button: '푸시 버튼', pot: '가변저항',
    hcsr04: '초음파 센서', dht: '온습도 센서', ldr: '조도 센서', buzzer: '피에조 부저',
    servo: '서보모터', lcd: 'I2C LCD', oled: 'I2C OLED',
  };
  return names[id] || id;
}

export const PARTS = {
  battery: {
    type: 'battery', name: '건전지', group: '기본',
    w: 76, h: 52,
    pins: [
      { id: '-', label: '−', x: -34, y: 0, dx: -1, dy: 0 },
      { id: '+', label: '+', x: 34, y: 0, dx: 1, dy: 0 },
    ],
    defaults: { voltage: 3 },
    controls: [{ key: 'voltage', label: '전압', type: 'select', options: [['1.5', '1.5V'], ['3', '3V'], ['4.5', '4.5V'], ['5', '5V'], ['9', '9V']] }],
    svg(p) {
      const v = Number(p.voltage ?? 3);
      return `
        ${leg(-34, 0, -23, 0)}${leg(23, 0, 34, 0)}
        <rect x="-23" y="-17" width="46" height="34" fill="#ffdc1a" stroke="#000" stroke-width="2.6"/>
        <rect x="-23" y="-17" width="46" height="9" fill="#101010"/>
        <rect x="-17" y="8" width="34" height="5" fill="#101010" opacity=".25"/>
        <text x="0" y="3" text-anchor="middle" font-size="12" font-weight="900" fill="#101010">${n(v)}V</text>
        <text x="29" y="-8" text-anchor="middle" font-size="10" font-weight="900" fill="#e0342b">+</text>
        <text x="-29" y="-8" text-anchor="middle" font-size="11" font-weight="900" fill="#333">−</text>`;
    },
  },

  switch: {
    type: 'switch', name: '스위치', group: '기본',
    w: 64, h: 42,
    pins: [
      { id: '1', label: '1', x: -28, y: 0, dx: -1, dy: 0 },
      { id: '2', label: '2', x: 28, y: 0, dx: 1, dy: 0 },
    ],
    defaults: { on: false },
    controls: [{ key: 'on', label: '접점', type: 'select', options: [['true', '닫힘 (전류 흐름)'], ['false', '열림 (끊김)']] }],
    svg(p) {
      const on = !!p.on;
      return `
        ${leg(-28, 0, -14, 0)}${leg(14, 0, 28, 0)}
        <rect x="-16" y="-2" width="32" height="14" fill="#d8d3c2" stroke="#000" stroke-width="2.4"/>
        <circle cx="-10" cy="5" r="3.2" fill="#fff" stroke="#000" stroke-width="1.6"/>
        <circle cx="10" cy="5" r="3.2" fill="#fff" stroke="#000" stroke-width="1.6"/>
        <g transform="rotate(${on ? 0 : -30} -10 5)">
          <rect x="-11" y="1.5" width="27" height="5" fill="${on ? '#02c245' : '#ff5a4d'}" stroke="#000" stroke-width="1.8"/>
        </g>
        <text x="0" y="-13" text-anchor="middle" font-size="8.5" font-weight="800" fill="#333">${on ? '닫힘' : '열림'}</text>`;
    },
  },

  lamp: {
    type: 'lamp', name: '전구', group: '기본',
    w: 56, h: 68,
    pins: [
      { id: '1', label: '1', x: -14, y: 30, dx: 0, dy: 1 },
      { id: '2', label: '2', x: 14, y: 30, dx: 0, dy: 1 },
    ],
    defaults: {},
    svg(p, s) {
      const cur = Number(s.current || 0);
      const glow = Math.min(1, cur / 0.03);
      return `
        ${leg(-14, 8, -14, 30)}${leg(14, 8, 14, 30)}
        ${glow > 0.02 ? `<circle cx="0" cy="-8" r="${20 + 12 * glow}" fill="#ffe22e" opacity="${0.22 * glow}"/>` : ''}
        <circle cx="0" cy="-8" r="16" fill="${glow > 0.02 ? '#fff2a8' : '#e8e2cf'}" stroke="#000" stroke-width="2.6"/>
        <path d="M-9 -8l18 0M-6 -14l12 12M-6 -2l12 -12" stroke="#101010" stroke-width="1.6" opacity=".55"/>
        <rect x="-9" y="6" width="18" height="6" fill="#c9ced6" stroke="#000" stroke-width="1.8"/>
        <text x="0" y="46" text-anchor="middle" font-size="8" font-weight="800" fill="#333">${cur > 0.0002 ? n(cur * 1000) + ' mA' : '전구'}</text>`;
    },
  },

  led: {
    type: 'led', name: 'LED', group: '기본',
    w: 34, h: 56,
    pins: [
      { id: 'a', label: '+', x: -8, y: 24, dx: 0, dy: 1 },
      { id: 'k', label: '−', x: 8, y: 24, dx: 0, dy: 1 },
    ],
    defaults: { color: 'red' },
    controls: [{ key: 'color', label: '색', type: 'select', options: [['red', '빨강'], ['green', '초록'], ['yellow', '노랑'], ['blue', '파랑']] }],
    svg(p, s) {
      const c = LED_COLORS[p.color] || LED_COLORS.red;
      const lit = s.lit > 0;
      const glow = lit ? 0.25 + 0.75 * Math.min(1, s.lit / 255) : 0;
      return `
        ${leg(-8, 4, -8, 24)}${leg(8, 4, 8, 24)}
        ${lit ? `<circle cx="0" cy="-8" r="${18 + 8 * glow}" fill="${c.on}" opacity="${0.18 * glow}"/>` : ''}
        <circle cx="0" cy="-8" r="13" fill="${lit ? c.on : c.off}" stroke="#000" stroke-width="2.6"/>
        <circle cx="-4" cy="-12" r="3.4" fill="#fff" opacity="${lit ? 0.75 : 0.35}"/>
        <path d="M-13 -8a13 13 0 0 1 4-9" stroke="#fff" stroke-width="1.6" fill="none" opacity=".5"/>
        <text x="-13" y="36" text-anchor="middle" font-size="8" font-weight="800" fill="#333">+</text>
        <text x="13" y="36" text-anchor="middle" font-size="8" font-weight="800" fill="#333">−</text>`;
    },
  },

  resistor: {
    type: 'resistor', name: '저항', group: '기본',
    w: 78, h: 22,
    pins: [
      { id: '1', label: '1', x: -38, y: 0, dx: -1, dy: 0 },
      { id: '2', label: '2', x: 38, y: 0, dx: 1, dy: 0 },
    ],
    defaults: { value: 220 },
    controls: [{ key: 'value', label: '값', type: 'select', options: [['220', '220Ω'], ['330', '330Ω'], ['1000', '1kΩ'], ['10000', '10kΩ']] }],
    svg(p) {
      const label = p.value >= 1000 ? (p.value / 1000) + 'kΩ' : p.value + 'Ω';
      return `
        ${leg(-38, 0, -22, 0)}${leg(22, 0, 38, 0)}
        <rect x="-22" y="-9" width="44" height="18" fill="#f0e6c8" stroke="#000" stroke-width="2.4"/>
        <path d="M-22 0h6M-12 0h6M-2 0h6M8 0h6" stroke="#000" stroke-width="2"/>
        <text x="0" y="-14" text-anchor="middle" font-size="8" font-weight="800" fill="#333">${esc(label)}</text>`;
    },
  },

  button: {
    type: 'button', name: '푸시 버튼', group: '기본',
    w: 52, h: 44,
    pins: [
      { id: '1', label: '1', x: -16, y: 26, dx: 0, dy: 1 },
      { id: '2', label: '2', x: 16, y: 26, dx: 0, dy: 1 },
    ],
    defaults: {},
    svg(p, s) {
      const pressed = s.pressed != null ? !!s.pressed : !!p.pressed;
      return `
        ${leg(-16, 10, -16, 26)}${leg(16, 10, 16, 26)}
        <rect x="-24" y="-14" width="48" height="26" fill="#d8d3c2" stroke="#000" stroke-width="2.6"/>
        <rect x="-19" y="${pressed ? -10 : -20}" width="38" height="18" fill="${pressed ? '#b9b2a0' : '#f4efe1'}" stroke="#000" stroke-width="2.4"/>
        <circle cx="0" cy="${pressed ? -1 : -11}" r="6" fill="#666" stroke="#000" stroke-width="1.8"/>
        <text x="0" y="26" text-anchor="middle" font-size="7.5" font-weight="800" fill="#333">${pressed ? '눌림' : '누르기'}</text>`;
    },
  },

  pot: {
    type: 'pot', name: '가변저항', group: '센서',
    w: 68, h: 56,
    pins: [
      { id: '1', label: 'VCC', x: -18, y: 30, dx: 0, dy: 1 },
      { id: '2', label: 'W', x: 0, y: 30, dx: 0, dy: 1 },
      { id: '3', label: 'GND', x: 18, y: 30, dx: 0, dy: 1 },
    ],
    defaults: { pos: 50 },
    controls: [{ key: 'pos', label: '돌림', type: 'range', min: 0, max: 100, step: 1 }],
    svg(p, s) {
      const a = -135 + (Number(p.pos ?? 50) / 100) * 270;
      return `
        ${leg(-18, 12, -18, 30)}${leg(0, 12, 0, 30)}${leg(18, 12, 18, 30)}
        <rect x="-26" y="-18" width="52" height="32" fill="#2f6f5f" stroke="#000" stroke-width="2.6"/>
        <circle cx="0" cy="-2" r="11" fill="#f4efe1" stroke="#000" stroke-width="2.2"/>
        <g transform="rotate(${n(a)} 0 -2)"><path d="M0 -12V-2" stroke="#000" stroke-width="2.6" stroke-linecap="round"/></g>
        <text x="0" y="-22" text-anchor="middle" font-size="8" font-weight="800" fill="#333">10kΩ</text>`;
    },
  },

  hcsr04: {
    type: 'hcsr04', name: '초음파 센서', group: '센서',
    w: 104, h: 62,
    pins: [
      { id: 'VCC', label: 'VCC', x: -33, y: 30, dx: 0, dy: 1 },
      { id: 'TRIG', label: 'TRIG', x: -11, y: 30, dx: 0, dy: 1 },
      { id: 'ECHO', label: 'ECHO', x: 11, y: 30, dx: 0, dy: 1 },
      { id: 'GND', label: 'GND', x: 33, y: 30, dx: 0, dy: 1 },
    ],
    defaults: { dist: 30 },
    controls: [{ key: 'dist', label: '거리', type: 'range', min: 2, max: 300, step: 1 }],
    svg(p, s) {
      const dist = Number(p.dist ?? 30);
      const on = s.pinging;
      return `
        ${[-33, -11, 11, 33].map((x) => leg(x, 12, x, 30)).join('')}
        <rect x="-45" y="-22" width="90" height="38" fill="#1f5f8b" stroke="#000" stroke-width="2.6"/>
        <circle cx="-22" cy="-3" r="12" fill="#c9ced6" stroke="#000" stroke-width="2.2"/>
        <circle cx="-22" cy="-3" r="7" fill="#8a929c" stroke="#000" stroke-width="1.4"/>
        <circle cx="22" cy="-3" r="12" fill="#c9ced6" stroke="#000" stroke-width="2.2"/>
        <circle cx="22" cy="-3" r="7" fill="#8a929c" stroke="#000" stroke-width="1.4"/>
        <text x="0" y="-26" text-anchor="middle" font-size="8.5" font-weight="800" fill="#333">HC-SR04</text>
        ${on ? `<path d="M-6 -22a16 16 0 0 1 12 0M-2 -30a24 24 0 0 1 16 0" stroke="#0abbee" stroke-width="2" fill="none" opacity=".9"/>` : ''}
        <text x="0" y="46" text-anchor="middle" font-size="8" font-weight="700" fill="#333">${n(dist)} cm</text>`;
    },
  },

  dht: {
    type: 'dht', name: '온습도 센서', group: '센서',
    w: 52, h: 66,
    pins: [
      { id: 'VCC', label: 'VCC', x: -13, y: 34, dx: 0, dy: 1 },
      { id: 'DATA', label: 'DATA', x: 0, y: 34, dx: 0, dy: 1 },
      { id: 'GND', label: 'GND', x: 13, y: 34, dx: 0, dy: 1 },
    ],
    defaults: { temp: 24, hum: 50 },
    controls: [
      { key: 'temp', label: '온도', type: 'range', min: -10, max: 50, step: 1 },
      { key: 'hum', label: '습도', type: 'range', min: 0, max: 100, step: 1 },
    ],
    svg(p) {
      return `
        ${[-13, 0, 13].map((x) => leg(x, 14, x, 34)).join('')}
        <rect x="-20" y="-30" width="40" height="44" fill="#dfe6ee" stroke="#000" stroke-width="2.6"/>
        <path d="M-15 -24h30M-15 -18h30M-15 -12h30M-15 -6h30M-15 0h30M-15 6h30" stroke="#a9b4c0" stroke-width="1.4"/>
        <text x="0" y="26" text-anchor="middle" font-size="7" font-weight="800" fill="#333">DHT11</text>
        <text x="0" y="44" text-anchor="middle" font-size="8" font-weight="700" fill="#333">${n(p.temp)}℃ ${n(p.hum)}%</text>`;
    },
  },

  soil: {
    type: 'soil', name: '토양수분 센서', group: '센서',
    w: 66, h: 82,
    pins: [
      { id: 'VCC', label: 'VCC', x: -18, y: 34, dx: 0, dy: 1 },
      { id: 'AOUT', label: 'AOUT', x: 0, y: 34, dx: 0, dy: 1 },
      { id: 'GND', label: 'GND', x: 18, y: 34, dx: 0, dy: 1 },
    ],
    defaults: { moisture: 40 },
    controls: [{ key: 'moisture', label: '수분', type: 'range', min: 0, max: 100, step: 1 }],
    svg(p) {
      const m = Number(p.moisture ?? 40);
      return `
        ${[-18, 0, 18].map((x) => leg(x, 10, x, 34)).join('')}
        <rect x="-24" y="-26" width="48" height="36" fill="#1f6f4f" stroke="#000" stroke-width="2.6"/>
        <circle cx="-10" cy="-10" r="4" fill="#c9ced6" stroke="#000" stroke-width="1.6"/>
        <circle cx="10" cy="-10" r="4" fill="#c9ced6" stroke="#000" stroke-width="1.6"/>
        <rect x="-20" y="-32" width="40" height="7" fill="#0f8a72" stroke="#000" stroke-width="1.6"/>
        <text x="0" y="-37" text-anchor="middle" font-size="8" font-weight="800" fill="#333">토양수분</text>
        <text x="0" y="26" text-anchor="middle" font-size="8" font-weight="700" fill="#f4efe1">${m}%</text>`;
    },
  },

  ldr: {
    type: 'ldr', name: '조도 센서', group: '센서',
    w: 64, h: 32,
    pins: [
      { id: '1', label: '1', x: -30, y: 0, dx: -1, dy: 0 },
      { id: '2', label: '2', x: 30, y: 0, dx: 1, dy: 0 },
    ],
    defaults: { lux: 50 },
    controls: [{ key: 'lux', label: '밝기', type: 'range', min: 0, max: 100, step: 1 }],
    svg(p) {
      const v = Number(p.lux ?? 50);
      return `
        ${leg(-30, 0, -14, 0)}${leg(14, 0, 30, 0)}
        <circle cx="0" cy="0" r="13" fill="#f6f0c9" stroke="#000" stroke-width="2.6"/>
        <path d="M-8 -8l16 16M-8 8l16 -16M0 -12v24" stroke="#c98a00" stroke-width="2"/>
        <circle cx="0" cy="0" r="13" fill="#ffd60a" opacity="${(v / 100) * 0.25}"/>
        <text x="0" y="-18" text-anchor="middle" font-size="8" font-weight="700" fill="#333">${v}%</text>`;
    },
  },

  buzzer: {
    type: 'buzzer', name: '피에조 부저', group: '출력',
    w: 40, h: 58,
    pins: [
      { id: 'p', label: '+', x: -8, y: 24, dx: 0, dy: 1 },
      { id: 'n', label: '−', x: 8, y: 24, dx: 0, dy: 1 },
    ],
    defaults: {},
    svg(p, s) {
      return `
        ${leg(-8, 4, -8, 24)}${leg(8, 4, 8, 24)}
        <circle cx="0" cy="-8" r="14" fill="#2b2b2b" stroke="#000" stroke-width="2.6"/>
        <circle cx="0" cy="-8" r="3" fill="#666" stroke="#000" stroke-width="1.4"/>
        ${s.tone ? `<path d="M16 -14a13 13 0 0 1 0 12M22 -20a21 21 0 0 1 0 24" stroke="#0abbee" stroke-width="2.4" fill="none" stroke-linecap="round"/>` : ''}
        <text x="0" y="38" text-anchor="middle" font-size="7.5" font-weight="800" fill="#333">${s.tone ? '♪' : '부저'}</text>`;
    },
  },

  servo: {
    type: 'servo', name: '서보모터', group: '출력',
    w: 84, h: 62,
    pins: [
      { id: 'VCC', label: 'VCC', x: 36, y: -10, dx: 1, dy: 0 },
      { id: 'SIG', label: 'SIG', x: 36, y: 0, dx: 1, dy: 0 },
      { id: 'GND', label: 'GND', x: 36, y: 10, dx: 1, dy: 0 },
    ],
    defaults: { angle: 0 },
    controls: [{ key: 'angle', label: '손으로 돌리기', type: 'range', min: 0, max: 180, step: 1 }],
    svg(p, s) {
      const a = Number(s.angle ?? p.angle ?? 0);
      return `
        ${[-10, 0, 10].map((y) => leg(26, y, 36, y)).join('')}
        <rect x="-28" y="-20" width="54" height="40" fill="#2f6f8f" stroke="#000" stroke-width="2.6"/>
        <rect x="-24" y="-24" width="30" height="10" fill="#1e4f68" stroke="#000" stroke-width="1.8"/>
        <circle cx="8" cy="-20" r="7" fill="#d8d3c2" stroke="#000" stroke-width="2"/>
        <g transform="rotate(${n(a)} 8 -20)">
          <rect x="4" y="-23" width="34" height="6" fill="#f4efe1" stroke="#000" stroke-width="2"/>
          <circle cx="38" cy="-20" r="3" fill="#ff5a4d" stroke="#000" stroke-width="1.4"/>
        </g>
        <text x="0" y="42" text-anchor="middle" font-size="9" font-weight="800" fill="#333">${n(a)}°</text>`;
    },
  },

  lcd: {
    type: 'lcd', name: 'I2C LCD', group: '출력',
    w: 132, h: 66,
    pins: [
      { id: 'GND', label: 'GND', x: 66, y: -18, dx: 1, dy: 0 },
      { id: 'VCC', label: 'VCC', x: 66, y: -6, dx: 1, dy: 0 },
      { id: 'SDA', label: 'SDA', x: 66, y: 6, dx: 1, dy: 0 },
      { id: 'SCL', label: 'SCL', x: 66, y: 18, dx: 1, dy: 0 },
    ],
    defaults: {},
    svg(p, s) {
      const lines = s.lines || ['', ''];
      const row = (t, i) => `<text x="-56" y="${-8 + i * 16}" font-size="10.5" font-weight="700" fill="#9dffb0" font-family="monospace">${esc(String(t || '').padEnd(16, ' ').slice(0, 16))}</text>`;
      return `
        <rect x="-58" y="-28" width="116" height="56" fill="#1f5f3f" stroke="#000" stroke-width="2.6"/>
        <rect x="-54" y="-24" width="108" height="48" fill="#0b3b22"/>
        ${row(lines[0], 0)}${row(lines[1], 1)}
        <rect x="58" y="-22" width="10" height="44" fill="#2f6f5f" stroke="#000" stroke-width="2"/>
        <text x="0" y="-32" text-anchor="middle" font-size="8" font-weight="800" fill="#333">LCD 16×2 · I2C</text>`;
    },
  },

  oled: {
    type: 'oled', name: 'I2C OLED', group: '출력',
    w: 104, h: 82,
    pins: [
      { id: 'GND', label: 'GND', x: 52, y: -18, dx: 1, dy: 0 },
      { id: 'VCC', label: 'VCC', x: 52, y: -6, dx: 1, dy: 0 },
      { id: 'SDA', label: 'SDA', x: 52, y: 6, dx: 1, dy: 0 },
      { id: 'SCL', label: 'SCL', x: 52, y: 18, dx: 1, dy: 0 },
    ],
    defaults: {},
    svg(p, s) {
      const lines = s.lines || ['', '', '', ''];
      const out = lines.slice(0, 4).map((t, i) => {
        const size = i === 0 ? 11 : 9;
        return `<text x="-38" y="${-12 + i * 14}" font-size="${size}" font-weight="${i === 0 ? 800 : 600}" fill="#cfe9ff" font-family="monospace">${esc(String(t).slice(0, 14))}</text>`;
      }).join('');
      return `
        <rect x="-42" y="-32" width="84" height="60" fill="#12408f" stroke="#000" stroke-width="2.6"/>
        <rect x="-38" y="-28" width="76" height="52" fill="#05070f"/>
        ${out}
        <text x="0" y="-36" text-anchor="middle" font-size="8" font-weight="800" fill="#333">OLED 128×64</text>`;
    },
  },
};

export const PART_LIST = ['battery', 'switch', 'lamp', 'led', 'resistor', 'button', 'pot', 'ldr', 'soil', 'hcsr04', 'dht', 'buzzer', 'servo', 'lcd', 'oled'];

export function partDef(type) { return PARTS[type]; }
export { partName };

// 캔버스에서 쓰는 부품 안내 이름
export function partTitle(part) {
  const def = PARTS[part.type];
  if (!def) return part.type;
  const props = part.props || {};
  if (part.type === 'led') return 'LED ' + (LED_COLORS[props.color]?.name || '');
  if (part.type === 'resistor') return '저항 ' + (props.value ?? 220) + 'Ω';
  if (part.type === 'battery') return '건전지 ' + Number(props.voltage ?? 3) + 'V';
  if (part.type === 'switch') return '스위치 (' + (props.on ? '닫힘' : '열림') + ')';
  return def.name;
}
