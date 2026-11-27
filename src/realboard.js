// 실제 보드 연결 — Web Serial
//  · Arduino Uno: StandardFirmata 프로토콜 (핀 모드·디지털·PWM·아날로그 읽기)
//  · ESP32: MicroPython REPL 로 작성한 코드를 보내 바로 실행

export const serialSupported = () => typeof navigator !== 'undefined' && !!navigator.serial;

const enc = new TextEncoder();
const dec = new TextDecoder();

export class SerialLink {
  constructor({ onData, onClose } = {}) {
    this.port = null;
    this.reader = null;
    this.writer = null;
    this.onData = onData || (() => {});
    this.onClose = onClose || (() => {});
    this.reading = true;
  }

  async open(baud = 57600) {
    if (!serialSupported()) throw new Error('이 브라우저에서는 실제 보드 연결을 쓸 수 없어요. 크롬·엣지 데스크톱에서 열어 주세요.');
    this.port = await navigator.serial.requestPort();
    await this.port.open({ baudRate: baud, dataBits: 8, stopBits: 1, parity: 'none', flowControl: 'none' });
    this.reader = this.port.readable.getReader();
    this.writer = this.port.writable.getWriter();
    this.loop();
    return this;
  }

  async loop() {
    try {
      while (this.reading) {
        const { value, done } = await this.reader.read();
        if (done) break;
        if (value) this.onData(value);
      }
    } catch { /* 포트가 닫히면 조용히 끝 */ }
  }

  async write(bytes) {
    if (!this.writer) return;
    try { await this.writer.write(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)); } catch { /* 무시 */ }
  }

  async writeText(text) { await this.write(enc.encode(text)); }

  async close() {
    this.reading = false;
    try { await this.reader?.cancel(); } catch { /* 무시 */ }
    try { this.reader?.releaseLock(); } catch { /* 무시 */ }
    try { this.writer?.releaseLock(); } catch { /* 무시 */ }
    try { await this.port?.close(); } catch { /* 무시 */ }
    this.port = null;
    this.onClose();
  }
}

// ── Firmata ──────────────────────────────────────────────
const M = {
  DIGITAL: 0x90, ANALOG: 0xE0, REPORT_ANALOG: 0xC0, REPORT_DIGITAL: 0xD0,
  SET_PIN_MODE: 0xF4, SET_DIGITAL_PIN_VALUE: 0xF5, SYSTEM_RESET: 0xFF, START_SYSEX: 0xF0, END_SYSEX: 0xF7,
};

export class FirmataDevice {
  constructor(board, link, opts = {}) {
    this.board = board;
    this.link = link;
    this.onNote = opts.onNote || (() => {});
    this.serialOut = opts.onSerial || (() => {});
    this.digital = new Array(24).fill(0);
    this.analog = new Map();
    this.ports = [0, 0, 0];
    this.buf = [];
    this.rxText = dec.decode ? '' : '';
    this.inBuf = '';
    this.t0 = performance.now();
    this.notes = new Set();
    link.onData = (chunk) => this.feed(chunk);
    this.pinReportsRequested = new Set();
  }

  note(msg) {
    if (this.notes.has(msg)) return;
    this.notes.add(msg);
    this.onNote(msg);
  }

  async connect() {
    this.link.onData = (chunk) => this.feed(chunk);
    await this.link.write([M.SYSTEM_RESET]);
    await new Promise((r) => setTimeout(r, 400));
    // 모든 디지털 포트 보고 켜기
    for (let port = 0; port < 3; port++) await this.link.write([M.REPORT_DIGITAL | port, 1]);
    await new Promise((r) => setTimeout(r, 150));
  }

  feed(chunk) {
    for (const b of chunk) this.buf.push(b);
    while (this.buf.length >= 3) {
      const cmd = this.buf[0];
      if (cmd === M.START_SYSEX) {
        const end = this.buf.indexOf(M.END_SYSEX);
        if (end < 0) return;
        this.buf.splice(0, end + 1);
        continue;
      }
      if (cmd === M.SYSTEM_RESET) { this.buf.shift(); continue; }
      const hi = cmd & 0xF0;
      if (hi === M.DIGITAL) {
        if (this.buf.length < 3) return;
        const port = cmd & 0x0F;
        const mask = this.buf[1] | (this.buf[2] << 7);
        this.ports[port] = mask;
        for (let i = 0; i < 8; i++) this.digital[port * 8 + i] = (mask >> i) & 1;
        this.buf.splice(0, 3);
        continue;
      }
      if (hi === M.ANALOG) {
        if (this.buf.length < 3) return;
        const ch = cmd & 0x0F;
        this.analog.set(ch, this.buf[1] | (this.buf[2] << 7));
        this.buf.splice(0, 3);
        continue;
      }
      if (cmd === 0xF9) { if (this.buf.length < 3) return; this.buf.splice(0, 3); continue; }
      this.buf.shift();
    }
  }

  pinIndex(pin) {
    const p = String(pin);
    if (/^A\d$/.test(p)) return 14 + Number(p[1]);
    return Number(p);
  }

  async setPinReport(pin) {
    const idx = this.pinIndex(pin);
    if (idx >= 14) {
      const ch = idx - 14;
      if (!this.pinReportsRequested.has('a' + ch)) {
        this.pinReportsRequested.add('a' + ch);
        await this.link.write([M.REPORT_ANALOG | ch, 1]);
      }
    }
  }

  async pinMode(pin, mode) {
    const idx = this.pinIndex(pin);
    const m = mode === 2 ? 2 : mode === 1 || mode === 'OUTPUT' ? 1 : 0;
    await this.link.write([M.SET_PIN_MODE, idx, m]);
    if (m === 0) {
      const port = idx >> 3;
      await this.link.write([M.REPORT_DIGITAL | port, 1]);
    }
  }

  async servoAttach(pin) {
    await this.link.write([M.SET_PIN_MODE, this.pinIndex(pin), 4]);
  }

  async digitalWrite(pin, value) {
    const idx = this.pinIndex(pin);
    const port = idx >> 3;
    const bit = 1 << (idx & 7);
    if (value) this.ports[port] |= bit; else this.ports[port] &= ~bit;
    await this.link.write([M.DIGITAL | port, this.ports[port] & 0x7F, (this.ports[port] >> 7) & 0x7F]);
  }

  async analogWrite(pin, value) {
    const idx = this.pinIndex(pin);
    const v = Math.max(0, Math.min(255, Math.round(value)));
    if (idx <= 15) await this.link.write([M.ANALOG | idx, v & 0x7F, (v >> 7) & 0x7F]);
  }

  async digitalRead(pin) {
    const idx = this.pinIndex(pin);
    const port = idx >> 3;
    await this.link.write([M.REPORT_DIGITAL | port, 1]);
    return this.digital[idx] ? 1 : 0;
  }

  async analogRead(pin) {
    const idx = this.pinIndex(pin);
    const ch = Math.max(0, idx - 14);
    await this.setPinReport(pin);
    return this.analog.get(ch) ?? 0;
  }

  async servoWrite(pin, angle) {
    const idx = this.pinIndex(pin);
    const a = Math.max(0, Math.min(180, Math.round(angle)));
    await this.link.write([M.ANALOG | idx, a & 0x7F, (a >> 7) & 0x7F]);
  }

  async tone(pin) { this.note('실제 아두이노를 Firmata로 쓸 때는 부저 소리(tone)가 지원되지 않아요 — 소리는 시뮬레이션에서 확인해 주세요'); }
  async noTone() {}
  async pulseIn() { this.note('Firmata에서는 pulseIn(초음파)을 쓸 수 없어요 — 초음파는 시뮬레이션에서 확인해 주세요'); return 0; }
  async dhtRead() { this.note('Firmata에서는 DHT 센서를 읽을 수 없어요 — 온습도는 시뮬레이션에서 확인해 주세요'); return 0; }
  async displayPrint(kind, row, col, text) { this.serialOut(`[${kind.toUpperCase()}] ${row},${col} ${text}`); }
  async displayClear() {}
  millis() { return Math.round(performance.now() - this.t0); }
  available() { return this.inBuf.length; }
  readSerial() { const c = this.inBuf[0] || null; this.inBuf = this.inBuf.slice(1); return c; }
  readString() { const s = this.inBuf; this.inBuf = ''; return s; }
  writeInput(text) { this.inBuf += text; }
}

// ── ESP32 MicroPython ───────────────────────────────────
const SHIMS = `# ── 화면·서보·부저 도우미 (보내기 전에 자동으로 붙습니다) ──
def servo_write(pin, angle):
    from machine import Pin, PWM
    p = PWM(Pin(pin), freq=50)
    p.duty(int(26 + (angle / 180) * 76))
    return p

def tone_piezo(pin, freq, ms):
    from machine import Pin, PWM
    import time
    p = PWM(Pin(pin), freq=freq, duty=512)
    time.sleep_ms(ms)
    p.deinit()

def read_distance(trig, echo):
    from machine import Pin
    import time
    t = Pin(trig, Pin.OUT); e = Pin(echo, Pin.IN)
    t.value(0); time.sleep_us(2); t.value(1); time.sleep_us(10); t.value(0)
    d = time_pulse_us(e, 1, 30000)
    return d * 0.034 / 2

def dht_temp(pin):
    import dht
    from machine import Pin
    d = dht.DHT11(Pin(pin)); d.measure(); return d.temperature()

def dht_hum(pin):
    import dht
    from machine import Pin
    d = dht.DHT11(Pin(pin)); d.measure(); return d.humidity()

def lcd_print(row, col, text):
    print("[LCD]", row, col, text)
`;

export class MicroPythonBoard {
  constructor(link, opts = {}) {
    this.link = link;
    this.onOutput = opts.onOutput || (() => {});
    this.onNote = opts.onNote || (() => {});
    this.rx = '';
    this.mode = 'idle';
    link.onData = (chunk) => this.feed(chunk);
  }

  feed(chunk) {
    const text = dec.decode(chunk, { stream: true });
    this.rx += text;
    if (this.mode === 'run') {
      const clean = text.replace(/\x04/g, '').replace(/^OK\r?\n/, '').replace(/\r/g, '');
      if (clean) this.onOutput(clean);
    }
    if (this.rx.length > 20000) this.rx = this.rx.slice(-8000);
  }

  async connect() {
    await this.link.open(115200);
    await new Promise((r) => setTimeout(r, 1800));
    await this.interrupt();
    await this.rawRepl();
  }

  async interrupt() {
    await this.link.write([3, 3]);
    await new Promise((r) => setTimeout(r, 500));
  }

  async rawRepl() {
    this.rx = '';
    this.mode = 'raw';
    await this.link.writeText('\x01');
    await new Promise((r) => setTimeout(r, 500));
  }

  async run(code) {
    await this.interrupt();
    await this.rawRepl();
    await this.link.write([5]);            // raw-paste 모드
    await new Promise((r) => setTimeout(r, 300));
    const payload = SHIMS + '\n' + code.replace(/\r/g, '');
    await this.link.writeText(payload);
    await new Promise((r) => setTimeout(r, 200));
    await this.link.write([4]);            // 실행
    this.mode = 'run';
    this.rx = '';
  }

  async stop() {
    this.mode = 'idle';
    await this.interrupt();
  }

  async writeInput(text) {
    await this.link.writeText(text + '\r\n');
  }
}
