// MicroPython 부분집합 파서 — ESP32 블록이 만드는 코드와 학생이 쓰는 기본 문법을 해석한다.
// 지원: 변수, while/for range, if/elif/else, def, 함수 호출, and/or/not, 비교·사칙 연산,
//       Pin/PWM/ADC 객체, time.sleep, print.

class PyErr extends Error {
  constructor(msg, line) { super(msg + (line ? ` (${line}행)` : '')); this.line = line; }
}

function stripComment(line) {
  let q = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; continue; }
    if (c === '#') return line.slice(0, i);
  }
  return line;
}

function splitLines(src) {
  const out = [];
  const raw = String(src).replace(/\r\n?/g, '\n').split('\n');
  raw.forEach((text, idx) => {
    const clean = stripComment(text);
    if (!clean.trim()) return;
    const m = clean.match(/^[ \t]*/)[0].replace(/\t/g, '    ');
    out.push({ indent: m.length, text: clean.trim(), line: idx + 1 });
  });
  return out;
}

function pyLex(text, line) {
  const toks = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(text[i + 1] || ''))) {
      let j = i;
      while (j < text.length && /[0-9]/.test(text[j])) j++;
      if (text[j] === '.') { j++; while (j < text.length && /[0-9]/.test(text[j])) j++; }
      if (/[eE]/.test(text[j] || '') && /[0-9+-]/.test(text[j + 1] || '')) { j += 2; while (j < text.length && /[0-9]/.test(text[j])) j++; }
      toks.push({ t: 'num', v: Number(text.slice(i, j)), line }); i = j; continue;
    }
    const pre = text[i];
    if ((pre === 'f' || pre === 'F') && (text[i + 1] === '"' || text[i + 1] === "'")) {
      // f-string 은 중괄호를 그대로 둔 문자열로 본다
      const quote = text[i + 1];
      const end = text.indexOf(quote, i + 2);
      if (end < 0) throw new PyErr('따옴표를 닫아 주세요', line);
      toks.push({ t: 'str', v: text.slice(i + 2, end), line }); i = end + 1; continue;
    }
    if (c === '"' || c === "'") {
      const quote = c === '"' ? '"' : "'";
      let j = i + 1, out = '';
      while (j < text.length && !(text[j] === quote && text[j - 1] !== '\\')) {
        if (text[j] === '\\') {
          const e = text[j + 1];
          out += e === 'n' ? '\n' : e === 't' ? '\t' : e === '\\' ? '\\' : e === '"' ? '"' : e === "'" ? "'" : e;
          j += 2;
        } else { out += text[j]; j++; }
      }
      if (j >= text.length) throw new PyErr('따옴표를 닫아 주세요', line);
      toks.push({ t: 'str', v: out, line }); i = j + 1; continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < text.length && /[A-Za-z0-9_]/.test(text[j])) j++;
      toks.push({ t: 'id', v: text.slice(i, j), line }); i = j; continue;
    }
    const three = ['**=', '//='];
    const two = ['==', '!=', '<=', '>=', '+=', '-=', '*=', '/=', '%=', '//', '**', '<<', '>>'];
    const t3 = three.find((o) => text.startsWith(o, i));
    if (t3) { toks.push({ t: 'op', v: t3.slice(0, 2), line }); i += 3; continue; }
    const t2 = two.find((o) => text.startsWith(o, i));
    if (t2) { toks.push({ t: 'op', v: t2, line }); i += 2; continue; }
    if ('+-*/%<>=!()[]{}.,:'.includes(c)) { toks.push({ t: 'op', v: c, line }); i++; continue; }
    throw new PyErr(`파이썬에서 알 수 없는 글자 '${c}'`, line);
  }
  return toks;
}

class EP {
  constructor(toks) { this.t = toks; this.i = 0; }
  peek(k = 0) { return this.t[Math.min(this.i + k, this.t.length - 1)] || { t: 'eof', v: '' }; }
  next() { return this.t[this.i++] || { t: 'eof', v: '' }; }
  is(v, k = 0) { const t = this.peek(k); return (t.t === 'op' || t.t === 'id') && t.v === v; }
  eat(v) { if (this.is(v)) { this.i++; return true; } return false; }
  expect(v) { if (!this.eat(v)) throw new PyErr(`'${v}' 가 있어야 해요`, this.peek().line); }
}

function parsePyExpr(text, line) {
  const p = new EP(pyLex(text, line));
  const e = parseOr(p);
  if (p.i < p.t.length) throw new PyErr(`식을 다 읽지 못했어요: '${p.peek().v}'`, p.peek().line || line);
  return e;
}

function parseOr(p) {
  let a = parseAnd(p);
  while (p.is('or')) { const line = p.next().line; const b = parseAnd(p); a = { k: 'logic', op: 'or', a, b, line }; }
  return a;
}
function parseAnd(p) {
  let a = parseNot(p);
  while (p.is('and')) { const line = p.next().line; const b = parseNot(p); a = { k: 'logic', op: 'and', a, b, line }; }
  return a;
}
function parseNot(p) {
  if (p.is('not')) { const line = p.next().line; return { k: 'un', op: 'not', a: parseNot(p), line }; }
  return parseCmp(p);
}
function parseCmp(p) {
  let a = parseAdd(p);
  while (['==', '!=', '<', '>', '<=', '>='].some((o) => p.is(o))) {
    const op = p.next().v;
    const b = parseAdd(p);
    a = { k: 'bin', op, a, b, line: a.line };
  }
  return a;
}
function parseAdd(p) {
  let a = parseMul(p);
  while (p.is('+') || p.is('-')) { const op = p.next().v; const b = parseMul(p); a = { k: 'bin', op, a, b, line: a.line }; }
  return a;
}
function parseMul(p) {
  let a = parseUnary(p);
  while (['*', '/', '//', '%'].some((o) => p.is(o))) { const op = p.next().v; const b = parseUnary(p); a = { k: 'bin', op, a, b, line: a.line }; }
  return a;
}
function parseUnary(p) {
  if (p.is('-')) { const line = p.next().line; return { k: 'un', op: '-', a: parseUnary(p), line }; }
  if (p.is('+')) { p.next(); return parseUnary(p); }
  return parsePower(p);
}
function parsePower(p) {
  const a = parsePostfix(p);
  if (p.is('**')) { const line = p.next().line; return { k: 'bin', op: '**', a, b: parseUnary(p), line }; }
  return a;
}
function parsePostfix(p) {
  let node = parseAtom(p);
  for (;;) {
    if (p.is('(')) {
      p.next();
      const args = [], kwargs = {};
      while (!p.is(')')) {
        if (p.peek().t === 'id' && p.peek(1).t === 'op' && p.peek(1).v === '=') {
          const key = p.next().v; p.next(); kwargs[key] = parseOr(p);
        } else args.push(parseOr(p));
        if (!p.eat(',')) break;
      }
      p.expect(')');
      if (node.k === 'name') node = { k: 'call', name: node.id, args, kwargs, line: node.line };
      else if (node.k === 'member') node = { k: 'mcall', obj: node.obj, name: node.name, args, kwargs, line: node.line };
      else throw new PyErr('이 값은 함수가 아니에요', node.line);
      continue;
    }
    if (p.is('.')) {
      p.next();
      if (p.peek().t !== 'id') throw new PyErr('점(.) 뒤에 이름이 필요해요', p.line);
      node = { k: 'member', obj: node, name: p.next().v, line: node.line };
      continue;
    }
    if (p.is('[')) {
      p.next();
      const idx = parseOr(p);
      p.expect(']');
      node = { k: 'index', obj: node, idx, line: node.line };
      continue;
    }
    break;
  }
  return node;
}
function parseAtom(p) {
  const t = p.peek();
  if (t.t === 'num') { p.next(); return { k: 'num', v: t.v, line: t.line }; }
  if (t.t === 'str') { p.next(); return { k: 'str', v: t.v, line: t.line }; }
  if (t.t === 'id') {
    p.next();
    if (t.v === 'True') return { k: 'num', v: 1, line: t.line };
    if (t.v === 'False') return { k: 'num', v: 0, line: t.line };
    if (t.v === 'None') return { k: 'num', v: 0, line: t.line };
    return { k: 'name', id: t.v, line: t.line };
  }
  if (t.t === 'op' && t.v === '(') { p.next(); const e = parseOr(p); p.expect(')'); return e; }
  if (t.t === 'op' && t.v === '[') {
    p.next();
    const items = [];
    while (!p.is(']')) { items.push(parseOr(p)); if (!p.eat(',')) break; }
    p.expect(']');
    return { k: 'list', items, line: t.line };
  }
  throw new PyErr(`식을 읽을 수 없어요 ('${t.v || '끝'}' )`, t.line);
}

// ── 문장 ────────────────────────────────────────────────
class PP {
  constructor(lines) { this.lines = lines; this.i = 0; }
  get cur() { return this.lines[this.i]; }
  get eof() { return this.i >= this.lines.length; }
}

function splitAssign(text) {
  let depth = 0, q = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; continue; }
    if ('([{'.includes(c)) depth++;
    if (')]}'.includes(c)) depth--;
    if (depth === 0 && c === '=') {
      const prev = text[i - 1], next = text[i + 1];
      if (next === '=' || '=!<>+-*/%'.includes(prev)) continue;
      return { target: text.slice(0, i).trim(), op: '=', value: text.slice(i + 1).trim() };
    }
    if (depth === 0 && ['+=', '-=', '*=', '/='].includes(c + (text[i + 1] || ''))) {
      return { target: text.slice(0, i).trim(), op: c + '=', value: text.slice(i + 2).trim() };
    }
  }
  return null;
}

function parseSuite(p, indent) {
  const body = [];
  while (!p.eof && p.cur.indent >= indent) {
    if (p.cur.indent > indent) throw new PyErr('들여쓰기가 맞지 않아요', p.cur.line);
    body.push(parseStmt(p));
  }
  return body;
}

function bodyIndent(p, parentIndent) {
  if (p.eof || p.cur.indent <= parentIndent) throw new PyErr('들여쓴 줄이 필요해요', p.eof ? 0 : p.cur.line);
  return p.cur.indent;
}

function parseIfChain(p, indent, cond, line) {
  const body = parseSuite(p, bodyIndent(p, indent));
  let alt = null;
  if (!p.eof && p.cur.indent === indent) {
    if (p.cur.text === 'else:') {
      p.i++;
      alt = parseSuite(p, bodyIndent(p, indent));
    } else if (/^elif\s+.*:$/.test(p.cur.text)) {
      const eline = p.cur.line;
      const econd = parsePyExpr(p.cur.text.slice(5, -1).trim(), eline);
      p.i++;
      alt = [parseIfChain(p, indent, econd, eline)];
    }
  }
  return { k: 'if', cond, body, alt, line };
}

function parseStmt(p) {
  const ln = p.cur;
  const text = ln.text;
  const line = ln.line;

  if (/^if\s+.*:$/.test(text)) {
    const cond = parsePyExpr(text.slice(2, -1).trim(), line);
    p.i++;
    return parseIfChain(p, ln.indent, cond, line);
  }

  if (/^while\s+.*:$/.test(text)) {
    const cond = parsePyExpr(text.slice(5, -1).trim(), line);
    p.i++;
    const body = parseSuite(p, bodyIndent(p, ln.indent));
    return { k: 'while', cond, body, line };
  }

  if (/^for\s+\w+\s+in\s+.*:$/.test(text)) {
    p.i++;
    const m = text.match(/^for\s+(\w+)\s+in\s+(.*):$/);
    const iter = parsePyExpr(m[2].trim(), line);
    const body = parseSuite(p, bodyIndent(p, ln.indent));
    return { k: 'forin', name: m[1], iter, body, line };
  }

  if (/^def\s+\w+\s*\(.*\)\s*:$/.test(text)) {
    p.i++;
    const m = text.match(/^def\s+(\w+)\s*\((.*)\)\s*:$/);
    const params = m[2].trim() ? m[2].split(',').map((s) => s.trim().split('=')[0].trim()).filter(Boolean) : [];
    const body = parseSuite(p, bodyIndent(p, ln.indent));
    return { k: 'def', name: m[1], params, body, line };
  }

  if (/^(import|from)\b/.test(text)) { p.i++; return { k: 'block', body: [], line }; }
  if (text === 'pass') { p.i++; return { k: 'block', body: [], line }; }
  if (text === 'break') { p.i++; return { k: 'break', line }; }
  if (text === 'continue') { p.i++; return { k: 'continue', line }; }
  if (/^return\b/.test(text)) {
    p.i++;
    const rest = text.slice(6).trim();
    return { k: 'return', e: rest ? parsePyExpr(rest, line) : null, line };
  }
  if (text === 'else:' || /^elif\b/.test(text)) throw new PyErr('else/elif 앞에 if 가 없어요', line);
  if (/^(while|for|def|if)\b/.test(text) && !text.endsWith(':')) throw new PyErr('줄 끝에 콜론(:)이 필요해요', line);
  if (text.startsWith('@')) { p.i++; return { k: 'block', body: [], line }; }

  p.i++;
  const as = splitAssign(text);
  if (as) {
    const target = as.target;
    const val = parsePyExpr(as.value, line);
    if (/^[A-Za-z_]\w*$/.test(target)) {
      return { k: 'assign', target: { k: 'name', id: target, line }, op: as.op, e: val, line };
    }
    if (/^[A-Za-z_][\w.]*$/.test(target)) {
      const parts = target.split('.');
      let obj = { k: 'name', id: parts[0], line };
      for (let i = 1; i < parts.length - 1; i++) obj = { k: 'member', obj, name: parts[i], line };
      return { k: 'assign', target: { k: 'member', obj, name: parts[parts.length - 1], line }, op: as.op, e: val, line };
    }
    throw new PyErr('왼쪽에는 변수 이름이 와야 해요', line);
  }
  return { k: 'expr', e: parsePyExpr(text, line), line };
}

export function parsePython(src) {
  const lines = splitLines(src);
  const p = new PP(lines);
  const program = [];
  while (!p.eof) program.push(parseStmt(p));
  return { lang: 'python', program };
}
