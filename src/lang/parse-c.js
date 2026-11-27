// 아두이노 C++ 부분집합 파서 — 수업에서 쓰는 문법만 해석한다.
// 지원: 변수·상수, setup/loop 함수, if/else, for, while, 함수 호출, 사칙·비교·논리 연산,
//       객체(Servo·DHT·LiquidCrystal_I2C) 선언과 메서드 호출, #define 상수.

const TYPES = new Set([
  'const', 'static', 'volatile', 'unsigned', 'signed', 'int', 'float', 'double', 'long', 'short',
  'char', 'bool', 'boolean', 'byte', 'word', 'void', 'auto', 'String',
  'Servo', 'DHT', 'LiquidCrystal_I2C', 'Adafruit_SSD1306', 'NewPing', 'SoftwareSerial',
]);
const MODIFIERS = new Set(['const', 'static', 'volatile', 'unsigned', 'signed']);

class CErr extends Error {
  constructor(msg, line) { super(msg + (line ? ` (${line}행)` : '')); this.line = line; }
}

function preprocess(src) {
  const lines = String(src).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  for (const ln of lines) {
    const def = ln.match(/^[ \t]*#define[ \t]+([A-Za-z_]\w*)[ \t]*([^\n]*)$/);
    if (def) { out.push(`const auto ${def[1]} = ${def[2] || '0'};`); continue; }
    if (/^[ \t]*#/.test(ln)) continue;   // #include 등
    out.push(ln);
  }
  return out.join('\n');
}

function lex(src) {
  const toks = [];
  let i = 0, line = 1;
  const push = (t, v) => toks.push({ t, v, line });
  const idStart = (c) => /[A-Za-z_$]/.test(c);
  const idChar = (c) => /[A-Za-z0-9_$]/.test(c);
  const twoOps = ['==', '!=', '<=', '>=', '&&', '||', '++', '--', '+=', '-=', '*=', '/=', '%=', '->', '<<', '>>', '::'];
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { line++; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (src.startsWith('//', i)) { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (src.startsWith('/*', i)) {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? src.length : end + 2;
      for (let k = i; k < stop; k++) if (src[k] === '\n') line++;
      i = stop; continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      let j = i;
      if (src[j] === '0' && /[xXbB]/.test(src[j + 1] || '')) {
        j += 2;
        while (j < src.length && /[0-9a-fA-F]/.test(src[j])) j++;
      } else {
        while (j < src.length && /[0-9]/.test(src[j])) j++;
        if (src[j] === '.') { j++; while (j < src.length && /[0-9]/.test(src[j])) j++; }
      }
      while (j < src.length && /[uUlLfF]/.test(src[j])) j++;
      const raw = src.slice(i, j).replace(/[uUlLfF]+$/, '');
      const n = /^0[xX]/.test(raw) ? parseInt(raw, 16) : /^0[bB]/.test(raw) ? parseInt(raw.slice(2), 2) : Number(raw);
      push('num', n); i = j; continue;
    }
    if (c === '"' || c === "'") {
      const quote = c; let j = i + 1, out = '';
      while (j < src.length && src[j] !== quote) {
        if (src[j] === '\\') {
          const e = src[j + 1];
          out += e === 'n' ? '\n' : e === 't' ? '\t' : e === '\\' ? '\\' : e === '"' ? '"' : e === "'" ? "'" : e;
          j += 2;
        } else { out += src[j]; j++; }
      }
      if (j >= src.length) throw new CErr('따옴표를 닫아 주세요', line);
      push(quote === '"' ? 'str' : 'num', quote === '"' ? out : out.charCodeAt(0));
      i = j + 1; continue;
    }
    if (idStart(c)) {
      let j = i + 1;
      while (j < src.length && idChar(src[j])) j++;
      push('id', src.slice(i, j)); i = j; continue;
    }
    const two = twoOps.find((op) => src.startsWith(op, i));
    if (two) { push('op', two); i += two.length; continue; }
    if ('+-*/%<>=!&|^~?:.,;(){}[]'.includes(c)) { push('op', c); i++; continue; }
    throw new CErr(`알 수 없는 글자 '${c}'`, line);
  }
  toks.push({ t: 'eof', v: '', line });
  return toks;
}

class P {
  constructor(toks) { this.t = toks; this.i = 0; }
  peek(k = 0) { return this.t[Math.min(this.i + k, this.t.length - 1)]; }
  next() { return this.t[this.i++]; }
  is(v, k = 0) { const t = this.peek(k); return (t.t === 'op' || t.t === 'id') && t.v === v; }
  eat(v) { if (this.is(v)) { this.i++; return true; } return false; }
  expect(v) {
    if (!this.eat(v)) throw new CErr(`'${v}' 가 있어야 해요 (지금은 '${this.peek().v || '끝'}' )`, this.peek().line);
  }
  get line() { return this.peek().line; }
}

export function parseArduino(src) {
  const p = new P(lex(preprocess(src)));
  const funcs = new Map();
  const globals = [];
  let setup = null, loop = null;

  // 함수 정의인지 미리 살펴본다: [타입/수정자…] 이름 ( … ) {
  function funcAhead() {
    let k = 0;
    while (p.peek(k).t === 'id' && TYPES.has(p.peek(k).v)) k++;
    if (p.peek(k).t !== 'id') return false;
    k++;
    if (!(p.peek(k).t === 'op' && p.peek(k).v === '(')) return false;
    let depth = 0;
    for (; k < 60; k++) {
      const t = p.peek(k);
      if (t.t === 'eof') return false;
      if (t.v === '(') depth++;
      else if (t.v === ')') { depth--; if (depth === 0) { k++; break; } }
    }
    return p.peek(k).t === 'op' && p.peek(k).v === '{';
  }

  while (p.peek().t !== 'eof') {
    if (funcAhead()) {
      const line = p.line;
      const mods = [];
      while (p.peek().t === 'id' && TYPES.has(p.peek().v)) mods.push(p.next().v);
      const ret = mods.filter((m) => !MODIFIERS.has(m)).pop() || 'void';
      const name = p.next().v;
      p.expect('(');
      const params = [];
      while (!p.is(')')) {
        const pmods = [];
        while (p.peek().t === 'id' && TYPES.has(p.peek().v)) pmods.push(p.next().v);
        const pname = p.peek().t === 'id' ? p.next().v : 'arg' + params.length;
        if (p.is('[')) { p.next(); while (!p.is(']')) p.next(); p.next(); }
        params.push({ name: pname, dtype: pmods.filter((m) => !MODIFIERS.has(m)).pop() || 'int' });
        if (!p.eat(',')) break;
      }
      p.expect(')');
      const body = parseBlock(p);
      const fn = { name, params, body, ret, line };
      if (name === 'setup') setup = body;
      else if (name === 'loop') loop = body;
      else funcs.set(name, fn);
      continue;
    }
    globals.push(parseStatement(p));
  }
  return { lang: 'cpp', globals, funcs, setup, loop };
}

function parseBlock(p) {
  p.expect('{');
  const body = [];
  while (!p.is('}') && p.peek().t !== 'eof') body.push(parseStatement(p));
  p.expect('}');
  return body;
}

function parseStatement(p) {
  const t = p.peek();
  if (t.t === 'op' && t.v === '{') return { k: 'block', body: parseBlock(p), line: t.line };
  if (t.t === 'op' && t.v === ';') { p.next(); return { k: 'block', body: [], line: t.line }; }
  if (t.t === 'id') {
    if (t.v === 'if') {
      p.next(); p.expect('(');
      const cond = parseExpr(p); p.expect(')');
      const then = parseStatement(p);
      let alt = null;
      if (p.is('else')) { p.next(); alt = parseStatement(p); }
      return { k: 'if', cond, then, alt, line: t.line };
    }
    if (t.v === 'while') {
      p.next(); p.expect('(');
      const cond = parseExpr(p); p.expect(')');
      return { k: 'while', cond, body: parseStatement(p), line: t.line };
    }
    if (t.v === 'for') {
      p.next(); p.expect('(');
      let init = null;
      if (!p.is(';')) init = parseStatement(p); else p.next();
      let cond = null;
      if (!p.is(';')) cond = parseExpr(p);
      p.expect(';');
      let update = null;
      if (!p.is(')')) update = parseExpr(p);
      p.expect(')');
      return { k: 'for', init, cond, update, body: parseStatement(p), line: t.line };
    }
    if (t.v === 'return') {
      p.next();
      const e = p.is(';') ? null : parseExpr(p);
      p.eat(';');
      return { k: 'return', e, line: t.line };
    }
    if (t.v === 'break') { p.next(); p.eat(';'); return { k: 'break', line: t.line }; }
    if (t.v === 'continue') { p.next(); p.eat(';'); return { k: 'continue', line: t.line }; }
    if (TYPES.has(t.v)) return parseDecl(p);
  }
  const e = parseExpr(p);
  p.eat(';');
  return { k: 'expr', e, line: t.line };
}

function parseDecl(p) {
  const line = p.line;
  const mods = [];
  while (p.peek().t === 'id' && TYPES.has(p.peek().v)) mods.push(p.next().v);
  const dtype = mods.filter((m) => !MODIFIERS.has(m)).pop() || 'auto';
  const decls = [];
  for (;;) {
    if (p.peek().t !== 'id') throw new CErr('변수 이름이 필요해요', p.line);
    const nameTok = p.next();
    let args = null, init = null, size = null;
    if (p.is('(')) {
      p.next();
      args = [];
      while (!p.is(')')) { args.push(parseExpr(p)); if (!p.eat(',')) break; }
      p.expect(')');
    }
    if (p.is('[')) { p.next(); size = parseExpr(p); p.expect(']'); }
    if (p.eat('=')) init = parseExpr(p);
    decls.push({ k: 'decl', dtype, name: nameTok.v, args, init, size, line });
    if (!p.eat(',')) break;
  }
  p.eat(';');
  return decls.length === 1 ? decls[0] : { k: 'block', body: decls, line };
}

// ── 식 ──────────────────────────────────────────────────
function parseExpr(p) { return parseAssign(p); }

function parseAssign(p) {
  const left = parseTernary(p);
  if (p.peek().t === 'op' && ['=', '+=', '-=', '*=', '/=', '%='].includes(p.peek().v)) {
    const op = p.next().v;
    const right = parseAssign(p);
    if (left.k !== 'name' && left.k !== 'member') throw new CErr('왼쪽에는 변수 이름이 와야 해요', p.line);
    return { k: 'assign', target: left, op, e: right, line: left.line };
  }
  return left;
}

function parseTernary(p) {
  const c = parseOr(p);
  if (p.eat('?')) {
    const a = parseExpr(p);
    p.expect(':');
    const b = parseExpr(p);
    return { k: 'cond', c, a, b, line: c.line };
  }
  return c;
}

function parseOr(p) {
  let a = parseAnd(p);
  while (p.is('||')) { const line = p.next().line; const b = parseAnd(p); a = { k: 'logic', op: 'or', a, b, line }; }
  return a;
}
function parseAnd(p) {
  let a = parseEq(p);
  while (p.is('&&')) { const line = p.next().line; const b = parseEq(p); a = { k: 'logic', op: 'and', a, b, line }; }
  return a;
}
function parseEq(p) {
  let a = parseRel(p);
  while (p.is('==') || p.is('!=')) { const op = p.next().v; const b = parseRel(p); a = { k: 'bin', op, a, b, line: a.line }; }
  return a;
}
function parseRel(p) {
  let a = parseAdd(p);
  while (['<', '>', '<=', '>='].some((o) => p.is(o))) { const op = p.next().v; const b = parseAdd(p); a = { k: 'bin', op, a, b, line: a.line }; }
  return a;
}
function parseAdd(p) {
  let a = parseMul(p);
  while (p.is('+') || p.is('-')) { const op = p.next().v; const b = parseMul(p); a = { k: 'bin', op, a, b, line: a.line }; }
  return a;
}
function parseMul(p) {
  let a = parseUnary(p);
  while (['*', '/', '%'].some((o) => p.is(o))) { const op = p.next().v; const b = parseUnary(p); a = { k: 'bin', op, a, b, line: a.line }; }
  return a;
}
function parseUnary(p) {
  const t = p.peek();
  if (t.t === 'op' && ['-', '+', '!', '~', '++', '--'].includes(t.v)) {
    p.next();
    const a = parseUnary(p);
    if (t.v === '++' || t.v === '--') return { k: 'assign', target: a, op: t.v === '++' ? '+=' : '-=', e: { k: 'num', v: 1 }, line: t.line };
    if (t.v === '!') return { k: 'un', op: 'not', a, line: t.line };
    if (t.v === '~') return { k: 'un', op: 'not', a, line: t.line };
    if (t.v === '+') return a;
    return { k: 'un', op: '-', a, line: t.line };
  }
  if (t.t === 'op' && t.v === '*' ) { p.next(); return parseUnary(p); }  // 포인터 표기는 무시
  if (t.t === 'op' && t.v === '&' ) { p.next(); return parseUnary(p); }
  return parsePostfix(p);
}
function parsePostfix(p) {
  let node = parsePrimary(p);
  for (;;) {
    if (p.is('(')) {
      p.next();
      const args = [];
      while (!p.is(')')) {
        if (p.peek().t === 'op' && p.peek().v === ')') break;
        args.push(parseExpr(p));
        if (!p.eat(',')) break;
      }
      p.expect(')');
      if (node.k === 'name') node = { k: 'call', name: node.id, args, line: node.line };
      else if (node.k === 'member') node = { k: 'mcall', obj: node.obj, name: node.name, args, line: node.line };
      else node = { k: 'call', name: '__call__', args: [node, ...args], line: node.line };
      continue;
    }
    if (p.is('.')) {
      p.next();
      if (p.peek().t !== 'id') throw new CErr('점(.) 뒤에 이름이 필요해요', p.line);
      node = { k: 'member', obj: node, name: p.next().v, line: node.line };
      continue;
    }
    if (p.is('[')) {
      p.next();
      const idx = parseExpr(p);
      p.expect(']');
      node = { k: 'index', obj: node, idx, line: node.line };
      continue;
    }
    if (p.is('++') || p.is('--')) {
      const op = p.next().v;
      node = { k: 'assign', target: node, op: op === '++' ? '+=' : '-=', e: { k: 'num', v: 1 }, line: node.line };
      continue;
    }
    break;
  }
  return node;
}
function parsePrimary(p) {
  const t = p.peek();
  if (t.t === 'num') { p.next(); return { k: 'num', v: t.v, line: t.line }; }
  if (t.t === 'str') { p.next(); return { k: 'str', v: t.v, line: t.line }; }
  if (t.t === 'id') { p.next(); return { k: 'name', id: t.v, line: t.line }; }
  if (t.t === 'op' && t.v === '(') { p.next(); const e = parseExpr(p); p.expect(')'); return e; }
  throw new CErr(`식을 읽을 수 없어요 ('${t.v || '끝'}' )`, t.line);
}
