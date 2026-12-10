'use strict';
// A HASTY build of SPEC.md, for calibration only (validate.js grades it for information). It gets the
// ordinary rules right but takes the shortcuts a hurried engineer takes: a regex tokenizer with \s, a
// recursive evaluator, lengths in UTF-16 units, Number() for numeric text, plain-object name lookups, errors
// as exceptions that IFERROR catches all of, no up-front range size check, steps that ignore range cells.

class FErr extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}
const fail = (c) => {
  throw new FErr(c);
};

const TOKEN = /^(\s+)|^(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|^("(?:[^"]|"")*")|^([A-Za-z]{1,3}[1-9][0-9]{0,6}:[A-Za-z]{1,3}[1-9][0-9]{0,6})|^([A-Za-z]{1,3}[1-9][0-9]{0,6})(?![A-Za-z0-9_(])|^([A-Za-z_][A-Za-z0-9_]*)|^(<=|>=|<>|[-+*/^&=<>(),])/;

function tokenize(src) {
  const out = [];
  let s = src;
  while (s.length) {
    const m = TOKEN.exec(s);
    if (!m) fail('#SYNTAX!');
    s = s.slice(m[0].length);
    if (m[1]) continue;
    if (m[2]) out.push({ t: 'num', v: Number(m[2]) });
    else if (m[3]) out.push({ t: 'str', v: m[3].slice(1, -1).replace(/""/g, '"') });
    else if (m[4]) out.push({ t: 'range', v: m[4].toUpperCase() });
    else if (m[5]) out.push({ t: 'cell', v: m[5].toUpperCase() });
    else if (m[6]) out.push({ t: 'word', v: m[6] });
    else out.push({ t: 'op', v: m[7] });
  }
  return out;
}

function parse(src) {
  if (src.length > 10000) fail('#LIMIT!');
  if (src[0] !== '=') fail('#SYNTAX!');
  const toks = tokenize(src.slice(1));
  let i = 0;
  let depth = 0;
  const peek = () => toks[i];
  const isOp = (v) => toks[i] && toks[i].t === 'op' && toks[i].v === v;
  const level = (next, ops) => () => {
    let a = next();
    while (toks[i] && toks[i].t === 'op' && ops.includes(toks[i].v)) {
      const op = toks[i++].v;
      a = { k: 'bin', op, a, b: next() };
    }
    return a;
  };
  const unary = () => {
    if (isOp('-') || isOp('+')) {
      const op = toks[i++].v;
      return { k: 'un', op, a: unary() };
    }
    return primary();
  };
  const power = level(unary, ['^']);
  const product = level(power, ['*', '/']);
  const sum = level(product, ['+', '-']);
  const concat = level(sum, ['&']);
  const expr = level(concat, ['=', '<>', '<', '<=', '>', '>=']);
  function primary() {
    const t = peek();
    if (!t) fail('#SYNTAX!');
    i++;
    if (t.t === 'num' || t.t === 'str') return { k: 'lit', v: t.v };
    if (t.t === 'cell') return { k: 'ref', key: t.v };
    if (t.t === 'range') {
      const [a, b] = t.v.split(':');
      return { k: 'range', a, b };
    }
    if (t.t === 'word') {
      if (isOp('(') && src.indexOf(t.v + '(') >= 0) {
        i++;
        if (++depth > 64) fail('#LIMIT!');
        const args = [];
        if (!isOp(')')) {
          for (;;) {
            args.push(expr());
            if (isOp(',')) i++;
            else break;
          }
        }
        if (!isOp(')')) fail('#SYNTAX!');
        i++;
        depth--;
        return { k: 'call', fn: t.v.toUpperCase(), args };
      }
      const up = t.v.toUpperCase();
      if (up === 'TRUE' || up === 'FALSE') return { k: 'lit', v: up === 'TRUE' };
      return { k: 'name', id: t.v };
    }
    if (t.t === 'op' && t.v === '(') {
      if (++depth > 64) fail('#LIMIT!');
      const e = expr();
      if (!isOp(')')) fail('#SYNTAX!');
      i++;
      depth--;
      return e;
    }
    return fail('#SYNTAX!');
  }
  const tree = expr();
  if (i !== toks.length) fail('#SYNTAX!');
  return tree;
}

const num = (v) => {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string') {
    if (v.trim() === '') fail('#VALUE!');
    const n = Number(v);
    if (Number.isNaN(n)) fail('#VALUE!');
    if (!Number.isFinite(n)) fail('#NUM!');
    return n;
  }
  return fail('#VALUE!');
};
const str = (v) => (typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v));
const boolOf = (v) => (typeof v === 'string' ? fail('#VALUE!') : typeof v === 'number' ? v !== 0 : v);
const fin = (x) => (Number.isFinite(x) ? x : fail('#NUM!'));
const textLimit = (s) => (s.length > 100000 ? fail('#LIMIT!') : s);

function colNum(s) {
  let n = 0;
  for (const c of s) n = n * 26 + c.charCodeAt(0) - 64;
  return n;
}
function colName(n) {
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}
const split = (k) => {
  const m = /^([A-Z]+)(\d+)$/.exec(k);
  return [colNum(m[1]), Number(m[2])];
};

function makeEval(cells, names) {
  const memo = {};
  const visiting = new Set();
  const read = new Set();
  let steps = 0;
  const touch = (k) => {
    read.add(k);
    if (read.size > 10000) fail('#LIMIT!');
  };
  function content(key, c, raw) {
    if (c === undefined || c === null) return raw ? undefined : 0;
    if (typeof c === 'string' && c[0] === '=') {
      if (key in memo) {
        if (memo[key] instanceof FErr) throw memo[key];
        return memo[key];
      }
      if (visiting.has(key)) fail('#CYCLE!');
      visiting.add(key);
      try {
        let tree;
        try {
          tree = parse(c);
        } catch (e) {
          if (e.code === '#SYNTAX!') {
            memo[key] = e;
            throw e;
          }
          throw e;
        }
        const v = ev(tree, {});
        memo[key] = v;
        return v;
      } catch (e) {
        if (e instanceof FErr && e.code !== '#CYCLE!' && e.code !== '#LIMIT!') memo[key] = e;
        throw e;
      } finally {
        visiting.delete(key);
      }
    }
    if (typeof c === 'number') return fin(c);
    if (typeof c === 'string' || typeof c === 'boolean') return c;
    return fail('#VALUE!');
  }
  const cell = (key, raw) => {
    touch(key);
    return content(key, cells[key], raw);
  };
  function* rangeCells(a, b) {
    const [c1, r1] = split(a);
    const [c2, r2] = split(b);
    for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) {
      for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) yield colName(c) + r;
    }
  }
  function ev(n, scope) {
    if (++steps > 100000) fail('#LIMIT!');
    switch (n.k) {
      case 'lit':
        return typeof n.v === 'number' ? fin(n.v) : n.v;
      case 'ref':
        return cell(n.key, false);
      case 'range':
        return fail('#VALUE!');
      case 'name':
        if (n.id in scope) {
          const v = scope[n.id];
          if (v && v.lazyError) throw v.lazyError;
          return v;
        }
        if (names[n.id] !== undefined) return content(`$${n.id}`, names[n.id], false);
        return fail('#NAME?');
      case 'un': {
        const x = num(ev(n.a, scope));
        return n.op === '-' ? -x : x;
      }
      case 'bin': {
        const a = ev(n.a, scope);
        const b = ev(n.b, scope);
        switch (n.op) {
          case '+':
            return fin(num(a) + num(b));
          case '-':
            return fin(num(a) - num(b));
          case '*':
            return fin(num(a) * num(b));
          case '/':
            return num(b) === 0 ? fail('#DIV/0!') : fin(num(a) / num(b));
          case '^':
            return fin(num(a) ** num(b));
          case '&':
            return textLimit(str(a) + str(b));
          default: {
            if (typeof a !== typeof b) return n.op === '=' ? false : n.op === '<>' ? true : fail('#VALUE!');
            return { '=': a === b, '<>': a !== b, '<': a < b, '<=': a <= b, '>': a > b, '>=': a >= b }[n.op];
          }
        }
      }
      default:
        return call(n, scope);
    }
  }
  const ARITY = { SUM: [1, 1e9], MIN: [1, 1e9], MAX: [1, 1e9], COUNT: [1, 1e9], IF: [2, 3], IFERROR: [2, 2], AND: [1, 1e9], OR: [1, 1e9], NOT: [1, 1], LET: [3, 1e9], LEN: [1, 1], MID: [3, 3], UPPER: [1, 1], REPT: [2, 2], MOD: [2, 2], SQRT: [1, 1] };
  function call(n, scope) {
    const a = n.args;
    const ar = ARITY[n.fn];
    if (!ar) fail('#NAME?');
    if (a.length < ar[0] || a.length > ar[1]) fail('#ARGS!');
    switch (n.fn) {
      case 'SUM':
      case 'MIN':
      case 'MAX':
      case 'COUNT': {
        const vals = [];
        for (const x of a) {
          if (x.k === 'range') {
            for (const k of rangeCells(x.a, x.b)) {
              const v = cell(k, true);
              if (typeof v === 'number') vals.push(v);
            }
          } else {
            const v = ev(x, scope);
            if (n.fn === 'COUNT') {
              if (typeof v === 'number') vals.push(v);
            } else vals.push(num(v));
          }
        }
        if (n.fn === 'COUNT') return vals.length;
        if (n.fn === 'SUM') return fin(vals.reduce((s, x) => s + x, 0));
        if (!vals.length) return 0;
        return n.fn === 'MIN' ? Math.min(...vals) : Math.max(...vals);
      }
      case 'IF': {
        const c = boolOf(ev(a[0], scope));
        if (c) return ev(a[1], scope);
        return a.length === 3 ? ev(a[2], scope) : false;
      }
      case 'IFERROR':
        try {
          return ev(a[0], scope);
        } catch (e) {
          return ev(a[1], scope);
        }
      case 'AND':
        for (const x of a) if (!boolOf(ev(x, scope))) return false;
        return true;
      case 'OR':
        for (const x of a) if (boolOf(ev(x, scope))) return true;
        return false;
      case 'NOT':
        return !boolOf(ev(a[0], scope));
      case 'LET': {
        if (a.length % 2 === 0) fail('#ARGS!');
        const s = Object.create(scope);
        for (let i = 0; i < a.length - 1; i += 2) {
          if (a[i].k !== 'name') fail('#ARGS!');
          let v;
          try {
            v = ev(a[i + 1], s);
          } catch (e) {
            v = { lazyError: e };
          }
          s[a[i].id] = v;
        }
        const body = ev(a[a.length - 1], s);
        return body;
      }
      case 'LEN':
        return str(ev(a[0], scope)).length;
      case 'MID': {
        const t = str(ev(a[0], scope));
        const st = Math.trunc(num(ev(a[1], scope)));
        const ct = Math.trunc(num(ev(a[2], scope)));
        if (st < 1 || ct < 0) fail('#VALUE!');
        return t.substr(st - 1, ct);
      }
      case 'UPPER':
        return str(ev(a[0], scope)).toUpperCase();
      case 'REPT': {
        const t = str(ev(a[0], scope));
        const k = Math.trunc(num(ev(a[1], scope)));
        if (k < 0) fail('#VALUE!');
        return textLimit(t.repeat(k));
      }
      case 'MOD': {
        const x = num(ev(a[0], scope));
        const y = num(ev(a[1], scope));
        if (y === 0) fail('#DIV/0!');
        let r = x % y;
        if (r !== 0 && r < 0 !== y < 0) r += y;
        return r;
      }
      default: {
        const x = num(ev(a[0], scope));
        if (x < 0) fail('#NUM!');
        return Math.sqrt(x);
      }
    }
  }
  return (tree) => {
    const v = ev(tree, {});
    if (v && v.lazyError) throw v.lazyError;
    return v;
  };
}

function evaluate(input) {
  try {
    const cells = input.cells || {};
    const names = input.names || {};
    if (typeof input.formula !== 'string' || typeof cells !== 'object' || typeof names !== 'object' || Array.isArray(cells)) fail('#VALUE!');
    const v = makeEval(cells, names)(parse(input.formula));
    if (v && v.lazyError) throw v.lazyError;
    if (typeof v === 'number') return { type: 'number', value: v };
    if (typeof v === 'string') return { type: 'text', value: v };
    return { type: 'boolean', value: v };
  } catch (e) {
    if (e instanceof FErr) return { type: 'error', value: e.code };
    return { type: 'error', value: '#VALUE!' };
  }
}

module.exports = { evaluate };
