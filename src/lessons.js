// 기초 전자공학 레슨 — 회로 만들기·설명·수식 안내를 한 곳에 모은다.
import { newCircuit, addPart, addWire } from './circuit.js';
import { loadPreset } from './presets.js';

const RED = '#e0342b', BLK = '#111111', BLU = '#0a7cd6', GRN = '#12a24a', YEL = '#e8b400';

// 건전지 회로(보드 없이) 만들기
function build(items, wires) {
  const c = newCircuit('uno');
  c.parts = [];
  const ids = {};
  for (const [key, type, x, y, props = {}] of items) {
    const p = addPart(c, type, x, y, props);
    p.rot = 0;
    ids[key] = p.id;
  }
  for (const [a, ap, b, bp, color] of wires) {
    addWire(c, { part: ids[a], pin: String(ap) }, { part: ids[b], pin: String(bp) }, color);
  }
  c.presetId = null;
  return c;
}

// 부품 설명 — 부품 탭에 그대로 쓰인다
export const PART_ROLE = {
  battery: '회로에 전압을 걸어 주는 에너지원입니다. ＋에서 나온 전류가 회로를 돌아 －로 돌아옵니다.',
  switch: '도선의 길을 열고 닫는 부품입니다. 닫히면 회로가 이어져 전류가 흐릅니다.',
  lamp: '전류를 빛으로 바꾸는 부품입니다. 전구의 저항은 약 120 Ω 으로 봅니다.',
  led: '한쪽 방향으로만 전류가 흐르는 발광 다이오드입니다. 약 2 V 를 쓰고 나머지가 저항에 걸립니다.',
  resistor: '전류의 크기를 제한합니다. LED가 타지 않도록 보호하는 역할을 합니다.',
  button: '누르는 동안에만 접점이 닿는 스위치입니다. 아두이노에서는 입력(INPUT)으로 읽습니다.',
  buzzer: '전기 신호를 소리로 바꿉니다. 전류가 흐르면 소리가 납니다.',
  pot: '손으로 돌려 저항을 바꾸는 부품입니다. 아날로그 입력(A0)으로 값을 읽습니다.',
  ldr: '밝기를 저항으로 바꿉니다. 밝을수록 저항이 작아집니다.',
  soil: '흙 속 수분을 전압으로 바꿔 알려 줍니다. 아날로그 입력으로 읽습니다.',
  hcsr04: '초음파를 보내고 돌아오는 시간으로 거리를 잽니다.',
  dht: '온도와 습도를 디지털 값으로 알려 줍니다.',
  servo: '각도를 0~180° 로 움직이는 모터입니다.',
  lcd: '글자를 두 줄까지 보여 주는 화면입니다.',
  oled: '작은 흑백 화면입니다.',
  board: '아두이노·ESP32 보드입니다. 코드로 핀에 전압을 내보내거나 읽습니다.',
};

export const LESSONS = [
  {
    id: 'open-closed',
    num: 1,
    short: '열린·닫힌 회로',
    title: '열린 회로와 닫힌 회로',
    goal: '전류는 길이 끊기지 않고 이어졌을 때만 흐른다는 것을 확인합니다.',
    steps: [
      '건전지(3 V) · 스위치 · 전구가 한 줄로 이어져 있어요.',
      '3D 실험실에서 스위치를 눌러 접점을 닫아 보세요. 2D 배선이나 회로도 탭에서 눌러도 됩니다.',
      '전구에 불이 들어오고 도선 위로 전류 구슬이 흐르는지 보세요.',
      '다시 누르면 열린 회로가 되어 전류가 0 mA 로 돌아갑니다.',
    ],
    build: () => ({
      circuit: build([
        ['bat', 'battery', 280, 330, { voltage: 3 }],
        ['sw', 'switch', 500, 190, { on: false }],
        ['lamp', 'lamp', 720, 330],
      ], [
        ['bat', '+', 'sw', '1', RED],
        ['sw', '2', 'lamp', '1', YEL],
        ['lamp', '2', 'bat', '-', BLK],
      ]),
    }),
  },
  {
    id: 'ohm',
    num: 2,
    short: '옴의 법칙',
    title: '전압 · 전류 · 저항',
    goal: '옴의 법칙 V = I × R 을 숫자로 확인합니다. 전압이 커지면 전류가 커지고, 저항이 커지면 전류가 작아집니다.',
    steps: [
      '회로도 탭의 전압 슬라이더로 전압을 1.5 V ~ 9 V 로 바꿔 보세요.',
      '전압이 올라가면 전류(mA)도 같이 올라갑니다.',
      '저항을 1 kΩ 으로 바꾸면 전류가 확 줄어듭니다.',
      '수식 탭에서 I = V / R 계산이 그대로 맞는지 확인하세요.',
    ],
    build: () => ({
      circuit: build([
        ['bat', 'battery', 260, 340, { voltage: 3 }],
        ['res', 'resistor', 500, 220, { value: 220 }],
        ['lamp', 'lamp', 760, 340],
      ], [
        ['bat', '+', 'res', '1', RED],
        ['res', '2', 'lamp', '1', YEL],
        ['lamp', '2', 'bat', '-', BLK],
      ]),
    }),
  },
  {
    id: 'series-parallel',
    num: 3,
    short: '직렬·병렬',
    title: '직렬과 병렬 연결',
    goal: '직렬은 길이 하나라 전류가 같고, 병렬은 길이 여럿이라 전류가 나뉘는 것을 비교합니다.',
    steps: [
      '아래 버튼으로 직렬과 병렬을 바꿔 보며 전구의 밝기를 비교하세요.',
      '직렬: 전구 두 개가 한 길에 있어 저항이 더해지고 전류가 작아집니다.',
      '병렬: 전구마다 길이 따로 있어 각자 같은 전압을 받고 전체 전류는 더해집니다.',
      '수식 탭에서 합성 저항 계산을 확인하세요.',
    ],
    variants: [
      {
        label: '직렬 연결',
        build: () => ({
          circuit: build([
            ['bat', 'battery', 260, 340, { voltage: 3 }],
            ['l1', 'lamp', 520, 200],
            ['l2', 'lamp', 760, 340],
          ], [
            ['bat', '+', 'l1', '1', RED],
            ['l1', '2', 'l2', '1', YEL],
            ['l2', '2', 'bat', '-', BLK],
          ]),
        }),
      },
      {
        label: '병렬 연결',
        build: () => ({
          circuit: build([
            ['bat', 'battery', 260, 340, { voltage: 3 }],
            ['l1', 'lamp', 560, 180],
            ['l2', 'lamp', 560, 470],
          ], [
            ['bat', '+', 'l1', '1', RED],
            ['bat', '+', 'l2', '1', RED],
            ['l1', '2', 'bat', '-', BLK],
            ['l2', '2', 'bat', '-', BLK],
          ]),
        }),
      },
    ],
  },
  {
    id: 'led-resistor',
    num: 4,
    short: 'LED 보호 저항',
    title: 'LED와 보호 저항',
    goal: 'LED에는 반드시 보호 저항을 함께 쓴다는 것을 계산으로 이해합니다.',
    steps: [
      '저항을 넣었을 때의 전류를 수식 탭에서 확인하세요. (약 4.5 mA)',
      '아래 버튼으로 저항을 빼면 전류가 확 커지면서 경고가 뜹니다.',
      '실제 LED는 이렇게 큰 전류에서 바로 타 버립니다.',
      '다시 저항을 넣어 안전한 회로로 돌아오세요.',
    ],
    variants: [
      {
        label: '보호 저항 있음',
        build: () => ({
          circuit: build([
            ['bat', 'battery', 260, 340, { voltage: 3 }],
            ['res', 'resistor', 520, 220, { value: 220 }],
            ['led', 'led', 770, 340, { color: 'red' }],
          ], [
            ['bat', '+', 'res', '1', RED],
            ['res', '2', 'led', 'a', YEL],
            ['led', 'k', 'bat', '-', BLK],
          ]),
        }),
      },
      {
        label: '저항 없이 연결',
        build: () => ({
          circuit: build([
            ['bat', 'battery', 260, 340, { voltage: 3 }],
            ['led', 'led', 640, 340, { color: 'red' }],
          ], [
            ['bat', '+', 'led', 'a', RED],
            ['led', 'k', 'bat', '-', BLK],
          ]),
        }),
      },
    ],
  },
  {
    id: 'arduino-blink',
    num: 5,
    short: '아두이노 LED',
    title: '아두이노 디지털 출력 (LED 깜빡이)',
    goal: '아두이노 13번 핀으로 LED를 켜고 끄는 디지털 출력을 이해합니다.',
    steps: [
      '▶ 시뮬레이션 실행을 누르면 0.5초마다 LED가 켜지고 꺼집니다.',
      '3D 실험실에서 13번 핀 도선 위 전류 구슬이 켜짐·꺼짐에 맞춰 움직이는지 보세요.',
      'HIGH 를 내보내면 5 V 가 걸리고, LOW 면 0 V 가 되어 전류가 멈춥니다.',
      '자유 설계 모드로 바꾸면 같은 회로로 블록·코드를 직접 고칠 수 있어요.',
    ],
    codeNote: `void setup() {\n  pinMode(13, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrite(13, HIGH);   // LED 켜짐\n  delay(500);\n  digitalWrite(13, LOW);    // LED 꺼짐\n  delay(500);\n}`,
    action: { label: '자유 설계로 코드 고치기', run: 'free' },
    build: () => {
      const loaded = loadPreset('blink', 'uno');
      return { circuit: loaded.circuit, program: loaded.program, pins: new Map([['13', { mode: 'OUTPUT', value: 255 }]]) };
    },
  },
  {
    id: 'button-sensor',
    num: 6,
    short: '버튼·센서 경보',
    title: '버튼 입력과 센서 경보',
    goal: '버튼으로 회로를 닫아 LED와 부저로 알리는 입력 회로를 만들고, 실제로는 센서가 그 버튼 역할을 한다는 것을 이해합니다.',
    steps: [
      '3D 실험실에서 푸시 버튼을 눌러 보세요. 누르는 동안 회로가 닫힙니다.',
      '버튼이 닿으면 LED에 불이 들어오고 부저에 전류가 흐릅니다.',
      '회로도 탭에서 버튼 기호를 눌러도 똑같이 동작합니다.',
      '아두이노에서는 초음파 센서가 잰 거리가 이 버튼 역할을 합니다 — 예제를 열어 확인해 보세요.',
    ],
    action: { label: '초음파 거리 경보 예제 열기', run: 'sonar' },
    build: () => ({
      circuit: build([
        ['bat', 'battery', 240, 340, { voltage: 3 }],
        ['btn', 'button', 430, 210],
        ['res', 'resistor', 620, 180, { value: 220 }],
        ['led', 'led', 800, 250, { color: 'green' }],
        ['buz', 'buzzer', 620, 470],
      ], [
        ['bat', '+', 'btn', '1', RED],
        ['btn', '2', 'res', '1', BLU],
        ['res', '2', 'led', 'a', YEL],
        ['led', 'k', 'bat', '-', BLK],
        ['btn', '2', 'buz', 'p', GRN],
        ['buz', 'n', 'bat', '-', BLK],
      ]),
    }),
  },
];

export function lessonById(id) { return LESSONS.find((l) => l.id === id) || null; }
export function lessonIndex(id) { return LESSONS.findIndex((l) => l.id === id); }
