'use strict';
// Ferngrid formulas: the evaluator that SPEC.md defines.
//
// Design notes:
// - The parser is recursive descent, but it recurses only for brackets and unary operators, which the depth
//   limit (64) bounds. Binary operator chains are loops.
// - The evaluator uses an explicit stack of frames, never the JavaScript call stack, so chains of thousands of
//   cells (each nested up to the depth limit) cannot overflow it.
// - Fatal errors (#CYCLE!, #LIMIT!) are thrown as exceptions and end the evaluation; error values are values.

const MAX_FORMULA = 10000;
const MAX_DEPTH = 64;
const MAX_READS = 10000;
const MAX_STEPS = 100000;
const MAX_TEXT = 100000;

class ErrorValue {
  constructor(code) {
    this.code = code;
  }
}
const SYNTAX = new ErrorValue('#SYNTAX!');
const NAME = new ErrorValue('#NAME?');
const ARGS = new ErrorValue('#ARGS!');
const VALUE = new ErrorValue('#VALUE!');
const DIV0 = new ErrorValue('#DIV/0!');
const NUM = new ErrorValue('#NUM!');
const isErr = (v) => v instanceof ErrorValue;

class Fatal {
  constructor(code) {
    this.code = code;
  }
}
const limit = () => new Fatal('#LIMIT!');
const SYNTAX_FAIL = { syntax: true };

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const EMPTY = { empty: true };
const PENDING = { pending: true };

// ---------------------------------------------------------------- text helpers

/** Number of code points of s. */
function cpCount(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) i++;
    }
    n++;
  }
  return n;
}

/** Whether s has more than cap code points, without scanning more than needed. */
function cpOver(s, cap) {
  if (s.length <= cap) return false;
  if (s.length > 2 * cap) return true;
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) i++;
    }
    if (++n > cap) return true;
  }
  return false;
}

function cmpText(a, b) {
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const x = a.codePointAt(i);
    const y = b.codePointAt(j);
    if (x !== y) return x < y ? -1 : 1;
    i += x > 0xffff ? 2 : 1;
    j += y > 0xffff ? 2 : 1;
  }
  if (i < a.length) return 1;
  if (j < b.length) return -1;
  return 0;
}

// ---------------------------------------------------------------- cells

const CELL_RE = /^([A-Za-z]{1,3})([1-9][0-9]{0,6})$/;

function colNumber(letters) {
  let n = 0;
  for (let i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) & 31);
  return n;
}

function colName(n) {
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = (n - 1 - r) / 26;
  }
  return s;
}

function cellOf(word) {
  const m = CELL_RE.exec(word);
  if (!m) return null;
  const letters = m[1].toUpperCase();
  return { key: letters + m[2], col: colNumber(letters), row: Number(m[2]) };
}

// ---------------------------------------------------------------- parser

// Node kinds.
const K_NUM = 1;
const K_STR = 2;
const K_BOOL = 3;
const K_REF = 4;
const K_RANGE = 5;
const K_NAME = 6;
const K_CALL = 7;
const K_UN = 8;
const K_BIN = 9;

const isDigit = (c) => c >= 48 && c <= 57;
const isWordStart = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
const isWordChar = (c) => isWordStart(c) || isDigit(c);

/** Parses a formula (a string that starts with '='). Throws SYNTAX_FAIL or a #LIMIT! Fatal. */
function parseFormula(src) {
  if (cpOver(src, MAX_FORMULA)) throw limit();
  if (src.charCodeAt(0) !== 61) throw SYNTAX_FAIL;
  const n = src.length;
  let pos = 1;
  let depth = 0;
  const cc = (i) => src.charCodeAt(i);
  const fail = () => {
    throw SYNTAX_FAIL;
  };
  const enter = () => {
    if (++depth > MAX_DEPTH) throw limit();
  };
  const skipWs = () => {
    for (;;) {
      const c = cc(pos);
      if (c === 32 || c === 9 || c === 10 || c === 13) pos++;
      else return;
    }
  };

  function expr() {
    let a = concat();
    for (;;) {
      skipWs();
      const c = cc(pos);
      let op = null;
      if (c === 61) {
        op = '=';
        pos++;
      } else if (c === 60) {
        if (cc(pos + 1) === 61) {
          op = '<=';
          pos += 2;
        } else if (cc(pos + 1) === 62) {
          op = '<>';
          pos += 2;
        } else {
          op = '<';
          pos++;
        }
      } else if (c === 62) {
        if (cc(pos + 1) === 61) {
          op = '>=';
          pos += 2;
        } else {
          op = '>';
          pos++;
        }
      }
      if (!op) return a;
      a = { k: K_BIN, op, a, b: concat() };
    }
  }

  function binaryLevel(next, ops) {
    return function level() {
      let a = next();
      for (;;) {
        skipWs();
        const c = cc(pos);
        if (!ops.includes(c)) return a;
        pos++;
        a = { k: K_BIN, op: String.fromCharCode(c), a, b: next() };
      }
    };
  }

  function unary() {
    skipWs();
    const c = cc(pos);
    if (c === 45 || c === 43) {
      pos++;
      enter();
      const a = unary();
      depth--;
      return { k: K_UN, op: c === 45 ? '-' : '+', a };
    }
    return primary();
  }

  const power = binaryLevel(unary, [94]); // ^
  const product = binaryLevel(power, [42, 47]); // * /
  const sum = binaryLevel(product, [43, 45]); // + -
  const concat = binaryLevel(sum, [38]); // &

  function primary() {
    skipWs();
    if (pos >= n) fail();
    const c = cc(pos);
    if (c === 40) {
      pos++;
      enter();
      const e = expr();
      skipWs();
      if (cc(pos) !== 41) fail();
      pos++;
      depth--;
      return e;
    }
    if (c === 34) return text();
    if (isDigit(c)) return number();
    if (isWordStart(c)) {
      const start = pos;
      while (pos < n && isWordChar(cc(pos))) pos++;
      const word = src.slice(start, pos);
      if (cc(pos) === 40) return call(word);
      const up = word.toUpperCase();
      if (up === 'TRUE' || up === 'FALSE') return { k: K_BOOL, v: up === 'TRUE' };
      const cell = cellOf(word);
      if (!cell) return { k: K_NAME, id: word };
      if (cc(pos) !== 58) return { k: K_REF, key: cell.key };
      pos++;
      const s2 = pos;
      while (pos < n && isWordChar(cc(pos))) pos++;
      const other = cellOf(src.slice(s2, pos));
      if (!other) fail();
      return {
        k: K_RANGE,
        c1: Math.min(cell.col, other.col),
        c2: Math.max(cell.col, other.col),
        r1: Math.min(cell.row, other.row),
        r2: Math.max(cell.row, other.row),
      };
    }
    return fail();
  }

  function call(word) {
    pos++; // (
    enter();
    const args = [];
    skipWs();
    if (cc(pos) === 41) {
      pos++;
    } else {
      for (;;) {
        args.push(expr());
        skipWs();
        const d = cc(pos);
        if (d === 44) {
          pos++;
        } else if (d === 41) {
          pos++;
          break;
        } else {
          fail();
        }
      }
    }
    depth--;
    return { k: K_CALL, fn: word.toUpperCase(), args };
  }

  function text() {
    pos++; // opening quote
    let out = '';
    let seg = pos;
    for (;;) {
      const q = src.indexOf('"', pos);
      if (q < 0) fail();
      if (cc(q + 1) === 34) {
        out += src.slice(seg, q + 1);
        pos = q + 2;
        seg = pos;
      } else {
        out += src.slice(seg, q);
        pos = q + 1;
        return { k: K_STR, v: out };
      }
    }
  }

  function number() {
    const start = pos;
    while (isDigit(cc(pos))) pos++;
    if (cc(pos) === 46 && isDigit(cc(pos + 1))) {
      pos++;
      while (isDigit(cc(pos))) pos++;
    }
    const e = cc(pos);
    if (e === 101 || e === 69) {
      let p = pos + 1;
      if (cc(p) === 43 || cc(p) === 45) p++;
      if (isDigit(cc(p))) {
        pos = p;
        while (isDigit(cc(pos))) pos++;
      }
    }
    return { k: K_NUM, v: Number(src.slice(start, pos)) };
  }

  const tree = expr();
  skipWs();
  if (pos !== n) fail();
  return tree;
}

// ---------------------------------------------------------------- conversions

const NUMBER_RE = /^[+-]?[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/;

const norm = (x) => (Number.isFinite(x) ? (x === 0 ? 0 : x) : NUM);

function toNumber(v) {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string') {
    let a = 0;
    let b = v.length;
    while (a < b && v.charCodeAt(a) === 32) a++;
    while (b > a && v.charCodeAt(b - 1) === 32) b--;
    const t = v.slice(a, b);
    if (!NUMBER_RE.test(t)) return VALUE;
    return norm(Number(t));
  }
  return VALUE;
}

function toText(v) {
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  return v ? 'TRUE' : 'FALSE';
}

function toBool(v) {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  return VALUE;
}

function produced(s) {
  if (cpOver(s, MAX_TEXT)) throw limit();
  return s;
}

function kindOf(v) {
  return typeof v;
}

function compare(op, a, b) {
  if (kindOf(a) !== kindOf(b)) {
    if (op === '=') return false;
    if (op === '<>') return true;
    return VALUE;
  }
  const c = typeof a === 'string' ? cmpText(a, b) : a < b ? -1 : a > b ? 1 : 0;
  switch (op) {
    case '=':
      return c === 0;
    case '<>':
      return c !== 0;
    case '<':
      return c < 0;
    case '<=':
      return c <= 0;
    case '>':
      return c > 0;
    default:
      return c >= 0;
  }
}

function binop(op, a, b) {
  switch (op) {
    case '+':
    case '-':
    case '*':
    case '/':
    case '^': {
      const x = toNumber(a);
      if (isErr(x)) return x;
      const y = toNumber(b);
      if (isErr(y)) return y;
      if (op === '+') return norm(x + y);
      if (op === '-') return norm(x - y);
      if (op === '*') return norm(x * y);
      if (op === '/') return y === 0 ? DIV0 : norm(x / y);
      return norm(Math.pow(x, y));
    }
    case '&': {
      const s = toText(a);
      const t = toText(b);
      if (s.length + t.length > MAX_TEXT && cpCount(s) + cpCount(t) > MAX_TEXT) throw limit();
      return s + t;
    }
    default:
      return compare(op, a, b);
  }
}

// ---------------------------------------------------------------- functions

const AGG = new Set(['SUM', 'MIN', 'MAX', 'COUNT']);
const ARITY = new Map([
  ['SUM', [1, Infinity]],
  ['MIN', [1, Infinity]],
  ['MAX', [1, Infinity]],
  ['COUNT', [1, Infinity]],
  ['IF', [2, 3]],
  ['IFERROR', [2, 2]],
  ['AND', [1, Infinity]],
  ['OR', [1, Infinity]],
  ['NOT', [1, 1]],
  ['LET', [3, Infinity]],
  ['LEN', [1, 1]],
  ['MID', [3, 3]],
  ['UPPER', [1, 1]],
  ['REPT', [2, 2]],
  ['MOD', [2, 2]],
  ['SQRT', [1, 1]],
]);

function trunc(x) {
  const t = Math.trunc(x);
  return t === 0 ? 0 : t;
}

/** The plain functions: all arguments evaluated in order, then applied. */
function applyPlain(fn, v) {
  switch (fn) {
    case 'NOT': {
      const b = toBool(v[0]);
      return isErr(b) ? b : !b;
    }
    case 'LEN':
      return cpCount(toText(v[0]));
    case 'UPPER':
      return produced(toText(v[0]).toUpperCase());
    case 'MID': {
      const t = toText(v[0]);
      const s = toNumber(v[1]);
      if (isErr(s)) return s;
      const c = toNumber(v[2]);
      if (isErr(c)) return c;
      const start = trunc(s);
      const count = trunc(c);
      if (start < 1 || count < 0) return VALUE;
      let i = 0;
      let cp = 1;
      while (cp < start && i < t.length) {
        const code = t.charCodeAt(i);
        i += code >= 0xd800 && code <= 0xdbff && i + 1 < t.length && (t.charCodeAt(i + 1) & 0xfc00) === 0xdc00 ? 2 : 1;
        cp++;
      }
      const from = i;
      let taken = 0;
      while (taken < count && i < t.length) {
        const code = t.charCodeAt(i);
        i += code >= 0xd800 && code <= 0xdbff && i + 1 < t.length && (t.charCodeAt(i + 1) & 0xfc00) === 0xdc00 ? 2 : 1;
        taken++;
      }
      return produced(t.slice(from, i));
    }
    case 'REPT': {
      const t = toText(v[0]);
      const x = toNumber(v[1]);
      if (isErr(x)) return x;
      const times = trunc(x);
      if (times < 0) return VALUE;
      if (t === '' || times === 0) return '';
      if (cpCount(t) * times > MAX_TEXT) throw limit();
      return t.repeat(times);
    }
    case 'MOD': {
      const a = toNumber(v[0]);
      if (isErr(a)) return a;
      const b = toNumber(v[1]);
      if (isErr(b)) return b;
      if (b === 0) return DIV0;
      let r = a % b;
      if (r !== 0 && r < 0 !== b < 0) r += b;
      return norm(r);
    }
    default: {
      // SQRT
      const x = toNumber(v[0]);
      if (isErr(x)) return x;
      if (x < 0) return NUM;
      return norm(Math.sqrt(x));
    }
  }
}

// ---------------------------------------------------------------- evaluator

class Machine {
  constructor(cells, names) {
    this.cells = cells;
    this.names = names;
    this.memo = new Map();
    this.busy = new Set();
    this.reads = new Set();
    this.steps = 0;
    this.stack = [];
  }

  tick() {
    if (++this.steps > MAX_STEPS) throw limit();
  }

  push(node, scope) {
    this.tick();
    this.stack.push({ node, scope, st: 0, i: 0, acc: null, ret: undefined, cell: null });
    return PENDING;
  }

  /** Counts a cell or name toward the cells-read limit. */
  touch(key) {
    if (this.reads.has(key)) return;
    if (this.reads.size >= MAX_READS) throw limit();
    this.reads.add(key);
  }

  /** The value of a cell or name with this content, or PENDING after pushing its formula. */
  demand(key, content) {
    if (content === undefined || content === null) return EMPTY;
    switch (typeof content) {
      case 'number':
        return Number.isFinite(content) ? (content === 0 ? 0 : content) : NUM;
      case 'boolean':
        return content;
      case 'string':
        break;
      default:
        return VALUE;
    }
    if (content.charCodeAt(0) !== 61) return content;
    if (this.memo.has(key)) return this.memo.get(key);
    if (this.busy.has(key)) throw new Fatal('#CYCLE!');
    let tree;
    try {
      tree = parseFormula(content);
    } catch (e) {
      if (e !== SYNTAX_FAIL) throw e;
      this.memo.set(key, SYNTAX);
      return SYNTAX;
    }
    this.busy.add(key);
    this.stack.push({ node: null, scope: null, st: 0, i: 0, acc: tree, ret: undefined, cell: key });
    return PENDING;
  }

  cellContent(key) {
    return hasOwn(this.cells, key) ? this.cells[key] : undefined;
  }

  run(tree) {
    const stack = this.stack;
    this.push(tree, null);
    let result;
    while (stack.length) {
      const f = stack[stack.length - 1];
      const v = f.cell ? this.stepCell(f) : this.step(f);
      if (v === PENDING) continue;
      stack.pop();
      if (stack.length) stack[stack.length - 1].ret = v;
      else result = v;
    }
    return result;
  }

  stepCell(f) {
    if (f.st === 0) {
      f.st = 1;
      return this.push(f.acc, null);
    }
    this.busy.delete(f.cell);
    this.memo.set(f.cell, f.ret);
    return f.ret;
  }

  step(f) {
    const node = f.node;
    switch (node.k) {
      case K_NUM:
        return Number.isFinite(node.v) ? node.v : NUM;
      case K_STR:
      case K_BOOL:
        return node.v;
      case K_RANGE:
        return VALUE;
      case K_REF: {
        if (f.st === 0) {
          f.st = 1;
          this.touch(node.key);
          const v = this.demand(node.key, this.cellContent(node.key));
          if (v === PENDING) return PENDING;
          return v === EMPTY ? 0 : v;
        }
        return f.ret;
      }
      case K_NAME: {
        if (f.st === 0) {
          for (let s = f.scope; s; s = s.parent) if (s.map.has(node.id)) return s.map.get(node.id);
          if (!this.names || !hasOwn(this.names, node.id)) return NAME;
          f.st = 1;
          const key = `$${node.id}`;
          this.touch(key);
          const v = this.demand(key, this.names[node.id]);
          if (v === PENDING) return PENDING;
          return v === EMPTY ? 0 : v;
        }
        return f.ret;
      }
      case K_UN: {
        if (f.st === 0) {
          f.st = 1;
          return this.push(node.a, f.scope);
        }
        const v = f.ret;
        if (isErr(v)) return v;
        const x = toNumber(v);
        if (isErr(x)) return x;
        return node.op === '-' ? norm(-x) : x;
      }
      case K_BIN: {
        if (f.st === 0) {
          f.st = 1;
          return this.push(node.a, f.scope);
        }
        if (f.st === 1) {
          if (isErr(f.ret)) return f.ret;
          f.acc = f.ret;
          f.st = 2;
          return this.push(node.b, f.scope);
        }
        if (isErr(f.ret)) return f.ret;
        return binop(node.op, f.acc, f.ret);
      }
      default:
        return this.stepCall(f);
    }
  }

  stepCall(f) {
    const node = f.node;
    const fn = node.fn;
    const args = node.args;
    if (f.st === 0) {
      const arity = ARITY.get(fn);
      if (!arity) return NAME;
      if (args.length < arity[0] || args.length > arity[1]) return ARGS;
      if (fn === 'LET') {
        if (args.length % 2 === 0) return ARGS;
        for (let i = 0; i < args.length - 1; i += 2) if (args[i].k !== K_NAME) return ARGS;
      }
    }
    if (AGG.has(fn)) return this.stepAggregate(f);
    switch (fn) {
      case 'IF': {
        if (f.st === 0) {
          f.st = 1;
          return this.push(args[0], f.scope);
        }
        if (f.st === 1) {
          if (isErr(f.ret)) return f.ret;
          const b = toBool(f.ret);
          if (isErr(b)) return b;
          if (!b && args.length < 3) return false;
          f.st = 2;
          return this.push(b ? args[1] : args[2], f.scope);
        }
        return f.ret;
      }
      case 'IFERROR': {
        if (f.st === 0) {
          f.st = 1;
          return this.push(args[0], f.scope);
        }
        if (f.st === 1) {
          if (!isErr(f.ret)) return f.ret;
          f.st = 2;
          return this.push(args[1], f.scope);
        }
        return f.ret;
      }
      case 'AND':
      case 'OR': {
        if (f.st === 1) {
          if (isErr(f.ret)) return f.ret;
          const b = toBool(f.ret);
          if (isErr(b)) return b;
          if (fn === 'AND' && !b) return false;
          if (fn === 'OR' && b) return true;
          f.i++;
        }
        if (f.i >= args.length) return fn === 'AND';
        f.st = 1;
        return this.push(args[f.i], f.scope);
      }
      case 'LET': {
        if (f.st === 0) {
          f.st = 1;
          f.acc = { map: new Map(), parent: f.scope };
          return this.push(args[1], f.acc);
        }
        if (f.st === 1) {
          f.acc.map.set(args[f.i].id, f.ret);
          f.i += 2;
          if (f.i < args.length - 1) return this.push(args[f.i + 1], f.acc);
          f.st = 2;
          return this.push(args[args.length - 1], f.acc);
        }
        return f.ret;
      }
      default: {
        // Plain functions: evaluate every argument in order; the first error is the result.
        if (f.st === 0) {
          f.st = 1;
          f.acc = [];
          return this.push(args[0], f.scope);
        }
        if (isErr(f.ret)) return f.ret;
        f.acc.push(f.ret);
        if (f.acc.length < args.length) return this.push(args[f.acc.length], f.scope);
        return applyPlain(fn, f.acc);
      }
    }
  }

  stepAggregate(f) {
    const node = f.node;
    const fn = node.fn;
    const args = node.args;
    if (f.st === 0) {
      f.acc = { sum: 0, count: 0, best: 0, any: false, range: null, waiting: false };
      f.st = 1;
    } else if (f.acc.waiting) {
      f.acc.waiting = false;
      const out = f.acc.range ? this.takeCell(f, f.ret) : this.takeArg(f, f.ret);
      if (out !== undefined) return out;
      if (!f.acc.range) f.i++;
    }
    const acc = f.acc;
    for (;;) {
      if (acc.range) {
        const r = acc.range;
        while (r.row <= r.r2) {
          const key = colName(r.col) + r.row;
          if (++r.col > r.c2) {
            r.col = r.c1;
            r.row++;
          }
          this.tick();
          this.touch(key);
          const v = this.demand(key, this.cellContent(key));
          if (v === PENDING) {
            acc.waiting = true;
            return PENDING;
          }
          const out = this.takeCell(f, v);
          if (out !== undefined) return out;
        }
        acc.range = null;
        f.i++;
      }
      if (f.i >= args.length) break;
      const a = args[f.i];
      if (a.k === K_RANGE) {
        this.tick();
        if ((a.c2 - a.c1 + 1) * (a.r2 - a.r1 + 1) > MAX_READS) throw limit();
        acc.range = { c1: a.c1, c2: a.c2, r2: a.r2, col: a.c1, row: a.r1 };
        continue;
      }
      acc.waiting = true;
      return this.push(a, f.scope);
    }
    if (fn === 'SUM') return norm(acc.sum);
    if (fn === 'COUNT') return acc.count;
    return acc.any ? acc.best : 0;
  }

  /** A value from a range cell: numbers are taken, errors end the function, the rest is skipped. */
  takeCell(f, v) {
    if (isErr(v)) return v;
    if (typeof v === 'number') return this.take(f, v);
    return undefined;
  }

  /** A direct argument's value. */
  takeArg(f, v) {
    if (isErr(v)) return v;
    if (f.node.fn === 'COUNT') {
      if (typeof v === 'number') f.acc.count++;
      return undefined;
    }
    const x = toNumber(v);
    if (isErr(x)) return x;
    return this.take(f, x);
  }

  take(f, x) {
    const acc = f.acc;
    switch (f.node.fn) {
      case 'SUM':
        acc.sum += x;
        if (!Number.isFinite(acc.sum)) return NUM;
        return undefined;
      case 'COUNT':
        acc.count++;
        return undefined;
      case 'MIN':
        if (!acc.any || x < acc.best) acc.best = x;
        acc.any = true;
        return undefined;
      default:
        if (!acc.any || x > acc.best) acc.best = x;
        acc.any = true;
        return undefined;
    }
  }
}

// ---------------------------------------------------------------- entry point

function outcome(v) {
  if (isErr(v)) return { type: 'error', value: v.code };
  if (typeof v === 'number') return { type: 'number', value: v === 0 ? 0 : v };
  if (typeof v === 'string') return { type: 'text', value: v };
  return { type: 'boolean', value: v };
}

const isObject = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);

function evaluate(input) {
  try {
    if (!isObject(input) || typeof input.formula !== 'string') return outcome(VALUE);
    const cells = input.cells === undefined || input.cells === null ? {} : input.cells;
    const names = input.names === undefined || input.names === null ? null : input.names;
    if (!isObject(cells) || (names !== null && !isObject(names))) return outcome(VALUE);
    let tree;
    try {
      tree = parseFormula(input.formula);
    } catch (e) {
      if (e === SYNTAX_FAIL) return outcome(SYNTAX);
      throw e;
    }
    return outcome(new Machine(cells, names).run(tree));
  } catch (e) {
    if (e instanceof Fatal) return { type: 'error', value: e.code };
    // Not expected: some resource of the host ran out. Never throw to the caller.
    return { type: 'error', value: '#LIMIT!' };
  }
}

module.exports = { evaluate };
