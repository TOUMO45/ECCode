'use strict';
// A hasty jq subset, for the suite's calibration only (see README.md). It covers the core of the language
// the quick way: paths, pipes, comma, literals, arithmetic, comparisons, if, try, reduce, foreach, variables
// and about fifty builtins. It takes the usual shortcuts: JavaScript numbers printed with JSON.stringify, a
// few of jq's error messages, UTF-16 string lengths and order, no def, no destructuring, no label, no formats,
// no assignment, no path(), recursion on the JavaScript stack.

class JqError extends Error {
  constructor(value) {
    super(typeof value === 'string' ? value : JSON.stringify(value));
    this.value = value;
  }
}
class CompileError extends Error {}

const KEYWORDS = new Set(['if', 'then', 'elif', 'else', 'end', 'as', 'reduce', 'foreach', 'try', 'catch', 'and', 'or', 'def', 'label', 'import', 'include', '__loc__']);

function tokenize(src) {
  const toks = [];
  let i = 0;
  const fail = () => {
    throw new CompileError('syntax');
  };
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
    } else if (ch === '#') {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (ch === '"') {
      // a string: parts are text or nested token lists (interpolations)
      const parts = [];
      let text = '';
      i++;
      for (;;) {
        if (i >= src.length) fail();
        const c = src[i];
        if (c === '"') {
          i++;
          break;
        }
        if (c === '\\') {
          const n = src[i + 1];
          if (n === '(') {
            let depth = 1;
            let j = i + 2;
            while (j < src.length && depth > 0) {
              if (src[j] === '(') depth++;
              else if (src[j] === ')') depth--;
              else if (src[j] === '"') {
                j++;
                while (j < src.length && src[j] !== '"') j += src[j] === '\\' ? 2 : 1;
              }
              j++;
            }
            if (depth) fail();
            parts.push(text, tokenize(src.slice(i + 2, j - 1)));
            text = '';
            i = j;
            continue;
          }
          const map = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', '/': '/', '\\': '\\', '"': '"' };
          if (n === 'u') {
            const hex = src.slice(i + 2, i + 6);
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail();
            text += String.fromCharCode(parseInt(hex, 16));
            i += 6;
            continue;
          }
          if (!(n in map)) fail();
          text += map[n];
          i += 2;
          continue;
        }
        text += c;
        i++;
      }
      parts.push(text);
      toks.push({ t: 'str', parts });
    } else if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      const m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
      toks.push({ t: 'num', v: Number(m[0]) });
      i += m[0].length;
    } else if (ch === '.' && src[i + 1] === '.') {
      toks.push({ t: '..' });
      i += 2;
    } else if (ch === '.' && /[A-Za-z_]/.test(src[i + 1] || '')) {
      const m = /^\.([A-Za-z_][A-Za-z0-9_]*)/.exec(src.slice(i));
      toks.push({ t: 'field', v: m[1] });
      i += m[0].length;
    } else if (ch === '$') {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)/.exec(src.slice(i));
      if (!m) fail();
      toks.push({ t: 'var', v: m[1] });
      i += m[0].length;
    } else if (/[A-Za-z_]/.test(ch)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
      toks.push(KEYWORDS.has(m[0]) ? { t: m[0] } : { t: 'id', v: m[0] });
      i += m[0].length;
    } else {
      const three = src.slice(i, i + 3);
      const two = src.slice(i, i + 2);
      if (three === '?//') fail();
      if (['==', '!=', '<=', '>=', '//', '|=', '+=', '-=', '*=', '/='].includes(two)) {
        toks.push({ t: two });
        i += 2;
      } else if ('.[](){}|,:;<>+-*/%?='.includes(ch)) {
        toks.push({ t: ch });
        i++;
      } else fail();
    }
  }
  return toks;
}

function parse(toks) {
  let p = 0;
  const peek = () => (toks[p] ? toks[p].t : 'eof');
  const next = () => toks[p++];
  const fail = () => {
    throw new CompileError('syntax');
  };
  const expect = (t) => (peek() === t ? next() : fail());

  function pipe() {
    const left = comma();
    if (peek() === 'as') {
      next();
      const name = expect('var').v;
      expect('|');
      return { k: 'as', src: left, name, body: pipe() };
    }
    if (peek() === '|') {
      next();
      return { k: 'pipe', a: left, b: pipe() };
    }
    return left;
  }
  function comma() {
    let left = alt();
    while (peek() === ',') {
      next();
      left = { k: 'comma', a: left, b: alt() };
    }
    return left;
  }
  function alt() {
    const left = or();
    if (peek() === '//') {
      next();
      return { k: 'alt', a: left, b: alt() };
    }
    if (['=', '|=', '+=', '-=', '*=', '/='].includes(peek())) fail();
    return left;
  }
  function or() {
    let left = and();
    while (peek() === 'or') {
      next();
      left = { k: 'or', a: left, b: and() };
    }
    return left;
  }
  function and() {
    let left = cmp();
    while (peek() === 'and') {
      next();
      left = { k: 'and', a: left, b: cmp() };
    }
    return left;
  }
  function cmp() {
    const left = sum();
    if (['==', '!=', '<', '<=', '>', '>='].includes(peek())) {
      const op = next().t;
      return { k: 'bin', op, a: left, b: sum() };
    }
    return left;
  }
  function sum() {
    let left = product();
    while (peek() === '+' || peek() === '-') {
      const op = next().t;
      left = { k: 'bin', op, a: left, b: product() };
    }
    return left;
  }
  function product() {
    let left = unary();
    while (['*', '/', '%'].includes(peek())) {
      const op = next().t;
      left = { k: 'bin', op, a: left, b: unary() };
    }
    return left;
  }
  function unary() {
    if (peek() === '-') {
      next();
      return { k: 'neg', a: postfix() };
    }
    return postfix();
  }
  function postfix() {
    let e = primary();
    for (;;) {
      if (peek() === 'field') e = { k: 'index', a: e, key: { k: 'lit', v: next().v } };
      else if (peek() === '.' && toks[p + 1] && toks[p + 1].t === 'str') {
        next();
        e = { k: 'index', a: e, key: str(next()) };
      } else if (peek() === '[') e = bracket(e);
      else if (peek() === '?') {
        next();
        e = { k: 'try', a: e };
      } else return e;
    }
  }
  function bracket(e) {
    expect('[');
    if (peek() === ']') {
      next();
      return { k: 'iter', a: e };
    }
    if (peek() === ':') {
      next();
      const to = pipe();
      expect(']');
      return { k: 'slice', a: e, from: null, to };
    }
    const key = pipe();
    if (peek() === ':') {
      next();
      const to = peek() === ']' ? null : pipe();
      expect(']');
      return { k: 'slice', a: e, from: key, to };
    }
    expect(']');
    return { k: 'index', a: e, key };
  }
  function str(tok) {
    if (tok.parts.length === 1) return { k: 'lit', v: tok.parts[0] };
    return { k: 'interp', parts: tok.parts.map((x) => (typeof x === 'string' ? x : parse(x))) };
  }
  function primary() {
    const t = peek();
    if (t === 'num') return { k: 'lit', v: next().v };
    if (t === 'str') return str(next());
    if (t === 'field') return { k: 'index', a: { k: 'dot' }, key: { k: 'lit', v: next().v } };
    if (t === '..') {
      next();
      return { k: 'call', name: 'recurse', args: [] };
    }
    if (t === '.') {
      next();
      if (peek() === 'str') return { k: 'index', a: { k: 'dot' }, key: str(next()) };
      if (peek() === '[') return bracket({ k: 'dot' });
      return { k: 'dot' };
    }
    if (t === 'var') return { k: 'var', name: next().v };
    if (t === '(') {
      next();
      const e = pipe();
      expect(')');
      return e;
    }
    if (t === '[') {
      next();
      if (peek() === ']') {
        next();
        return { k: 'array', a: null };
      }
      const e = pipe();
      expect(']');
      return { k: 'array', a: e };
    }
    if (t === '{') {
      next();
      const fields = [];
      while (peek() !== '}') {
        let key;
        let value = null;
        if (peek() === 'id' || KEYWORDS.has(peek())) {
          const tok = next();
          key = { k: 'lit', v: tok.v || tok.t };
        } else if (peek() === 'str') key = str(next());
        else if (peek() === 'var') {
          const name = next().v;
          key = { k: 'lit', v: name };
          value = { k: 'var', name };
        } else if (peek() === '(') {
          next();
          key = pipe();
          expect(')');
        } else fail();
        if (peek() === ':') {
          next();
          value = alt();
        } else if (!value) value = { k: 'index', a: { k: 'dot' }, key };
        fields.push([key, value]);
        if (peek() === ',') next();
        else if (peek() !== '}') fail();
      }
      next();
      return { k: 'object', fields };
    }
    if (t === 'if') {
      next();
      const cond = pipe();
      expect('then');
      const then = pipe();
      let otherwise = null;
      if (peek() === 'elif') {
        toks[p].t = 'if';
        otherwise = primary();
        return { k: 'if', cond, then, otherwise };
      }
      if (peek() === 'else') {
        next();
        otherwise = pipe();
      }
      expect('end');
      return { k: 'if', cond, then, otherwise };
    }
    if (t === 'try') {
      next();
      const a = postfix();
      let handler = null;
      if (peek() === 'catch') {
        next();
        handler = postfix();
      }
      return { k: 'try', a, handler };
    }
    if (t === 'reduce' || t === 'foreach') {
      next();
      const src = postfix();
      expect('as');
      const name = expect('var').v;
      expect('(');
      const init = pipe();
      expect(';');
      const update = pipe();
      let extract = null;
      if (t === 'foreach' && peek() === ';') {
        next();
        extract = pipe();
      }
      expect(')');
      return { k: t, src, name, init, update, extract };
    }
    if (t === 'id') {
      const name = next().v;
      if (name === 'true' || name === 'false' || name === 'null') return { k: 'lit', v: name === 'null' ? null : name === 'true' };
      const args = [];
      if (peek() === '(') {
        next();
        args.push(pipe());
        while (peek() === ';') {
          next();
          args.push(pipe());
        }
        expect(')');
      }
      if (!(`${name}/${args.length}` in BUILTINS)) throw new CompileError(`${name}/${args.length} is not defined`);
      return { k: 'call', name, args };
    }
    return fail();
  }
  const ast = pipe();
  if (p < toks.length) fail();
  return ast;
}

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'object' ? 'object' : typeof v);
const ORDER = ['null', 'boolean', 'number', 'string', 'array', 'object'];
function compare(a, b) {
  const ta = typeOf(a);
  const tb = typeOf(b);
  if (ta !== tb) return ORDER.indexOf(ta) - ORDER.indexOf(tb);
  if (ta === 'boolean' || ta === 'number') return a < b ? -1 : a > b ? 1 : 0;
  if (ta === 'string') return a < b ? -1 : a > b ? 1 : 0;
  if (ta === 'array') {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      const c = compare(a[i], b[i]);
      if (c) return c;
    }
    return a.length - b.length;
  }
  if (ta === 'object') {
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    const c = compare(ka, kb);
    if (c) return c;
    for (const k of ka) {
      const d = compare(a[k], b[k]);
      if (d) return d;
    }
  }
  return 0;
}
const truthy = (v) => v !== null && v !== false;
const show = (v) => `${typeOf(v)} (${JSON.stringify(v)})`;

function arith(op, a, b) {
  const ta = typeOf(a);
  const tb = typeOf(b);
  if (op === '+') {
    if (a === null) return b;
    if (b === null) return a;
    if (ta === 'number' && tb === 'number') return a + b;
    if (ta === 'string' && tb === 'string') return a + b;
    if (ta === 'array' && tb === 'array') return a.concat(b);
    if (ta === 'object' && tb === 'object') return { ...a, ...b };
    throw new JqError(`${show(a)} and ${show(b)} cannot be added`);
  }
  if (ta === 'number' && tb === 'number') {
    if (op === '-') return a - b;
    if (op === '*') return a * b;
    if (op === '/') {
      if (b === 0) throw new JqError(`${show(a)} and ${show(b)} cannot be divided because the divisor is zero`);
      return a / b;
    }
    if (b === 0) throw new JqError(`${show(a)} and ${show(b)} cannot be divided (remainder) because the divisor is zero`);
    return Math.trunc(a) % Math.trunc(b);
  }
  if (op === '-' && ta === 'array' && tb === 'array') return a.filter((x) => !b.some((y) => compare(x, y) === 0));
  if (op === '*' && ta === 'string' && tb === 'number') return b > 0 ? a.repeat(Math.ceil(b)) : null;
  if (op === '/' && ta === 'string' && tb === 'string') return a.split(b);
  const word = { '-': 'subtracted', '*': 'multiplied', '/': 'divided', '%': 'divided (remainder)' }[op];
  throw new JqError(`${show(a)} and ${show(b)} cannot be ${word}`);
}

function index(v, key) {
  const tv = typeOf(v);
  const tk = typeOf(key);
  if (tk === 'string') {
    if (tv === 'object') return key in v ? v[key] : null;
    if (tv === 'null') return null;
    throw new JqError(`Cannot index ${tv} with string "${key}"`);
  }
  if (tk === 'number') {
    if (tv === 'array') {
      const i = Math.floor(key) < 0 ? v.length + Math.floor(key) : Math.floor(key);
      return i in v ? v[i] : null;
    }
    if (tv === 'null') return null;
    throw new JqError(`Cannot index ${tv} with number`);
  }
  throw new JqError(`Cannot index ${tv} with ${tk}`);
}

function* iterate(v) {
  if (Array.isArray(v)) yield* v;
  else if (typeOf(v) === 'object') yield* Object.values(v);
  else throw new JqError(`Cannot iterate over ${v === null ? 'null (null)' : show(v)}`);
}

function* recurse(v) {
  yield v;
  if (v !== null && typeof v === 'object') for (const x of Object.values(v)) yield* recurse(x);
}

const BUILTINS = {
  'empty/0': function* () {},
  'not/0': function* (v) {
    yield !truthy(v);
  },
  'length/0': function* (v) {
    const t = typeOf(v);
    if (t === 'null') yield 0;
    else if (t === 'number') yield Math.abs(v);
    else if (t === 'object') yield Object.keys(v).length;
    else if (t === 'boolean') throw new JqError(`boolean (${v}) has no length`);
    else yield v.length;
  },
  'keys/0': function* (v) {
    if (Array.isArray(v)) yield v.map((_, i) => i);
    else if (typeOf(v) === 'object') yield Object.keys(v).sort();
    else throw new JqError(`${show(v)} has no keys`);
  },
  'keys_unsorted/0': function* (v) {
    yield Array.isArray(v) ? v.map((_, i) => i) : Object.keys(v);
  },
  'values/0': function* (v) {
    if (v !== null) yield v;
  },
  'type/0': function* (v) {
    yield typeOf(v);
  },
  'add/0': function* (v) {
    let acc = null;
    for (const x of iterate(v)) acc = arith('+', acc, x);
    yield acc;
  },
  'floor/0': function* (v) {
    yield Math.floor(v);
  },
  'ceil/0': function* (v) {
    yield Math.ceil(v);
  },
  'round/0': function* (v) {
    yield Math.round(v);
  },
  'sqrt/0': function* (v) {
    yield Math.sqrt(v);
  },
  'fabs/0': function* (v) {
    yield Math.abs(v);
  },
  'abs/0': function* (v) {
    yield Math.abs(v);
  },
  'tostring/0': function* (v) {
    yield typeof v === 'string' ? v : JSON.stringify(v);
  },
  'tojson/0': function* (v) {
    yield JSON.stringify(v);
  },
  'fromjson/0': function* (v) {
    try {
      yield JSON.parse(v);
    } catch {
      throw new JqError('cannot parse');
    }
  },
  'tonumber/0': function* (v) {
    if (typeof v === 'number') yield v;
    else if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) yield Number(v);
    else throw new JqError('cannot be parsed as a number');
  },
  'sort/0': function* (v) {
    if (!Array.isArray(v)) throw new JqError(`${show(v)} cannot be sorted, as it is not an array`);
    yield [...v].sort(compare);
  },
  'unique/0': function* (v) {
    const s = [...v].sort(compare);
    yield s.filter((x, i) => i === 0 || compare(x, s[i - 1]) !== 0);
  },
  'reverse/0': function* (v) {
    yield typeof v === 'string' ? [...v].reverse().join('') : [...(v || [])].reverse();
  },
  'min/0': function* (v) {
    yield v.length ? v.reduce((a, b) => (compare(b, a) < 0 ? b : a)) : null;
  },
  'max/0': function* (v) {
    yield v.length ? v.reduce((a, b) => (compare(b, a) >= 0 ? b : a)) : null;
  },
  'first/0': function* (v) {
    yield index(v, 0);
  },
  'last/0': function* (v) {
    yield index(v, -1);
  },
  'any/0': function* (v) {
    yield [...iterate(v)].some(truthy);
  },
  'all/0': function* (v) {
    yield [...iterate(v)].every(truthy);
  },
  'flatten/0': function* (v) {
    yield v.flat(Infinity);
  },
  'to_entries/0': function* (v) {
    yield Object.entries(v).map(([key, value]) => ({ key, value }));
  },
  'from_entries/0': function* (v) {
    const o = {};
    for (const e of v) o[String(e.key ?? e.k ?? e.name)] = e.value ?? e.v ?? null;
    yield o;
  },
  'ascii_downcase/0': function* (v) {
    yield v.toLowerCase();
  },
  'ascii_upcase/0': function* (v) {
    yield v.toUpperCase();
  },
  'explode/0': function* (v) {
    yield [...v].map((c) => c.codePointAt(0));
  },
  'implode/0': function* (v) {
    yield String.fromCodePoint(...v);
  },
  'recurse/0': function* (v) {
    yield* recurse(v);
  },
  'infinite/0': function* () {
    yield Infinity;
  },
  'nan/0': function* () {
    yield NaN;
  },
  'isnan/0': function* (v) {
    yield Number.isNaN(v);
  },
  'error/0': function* (v) {
    throw new JqError(v);
  },
  'error/1': function* (v, env, [f]) {
    for (const m of ev(f, v, env)) throw new JqError(m);
  },
  'select/1': function* (v, env, [f]) {
    for (const c of ev(f, v, env)) if (truthy(c)) yield v;
  },
  'map/1': function* (v, env, [f]) {
    const out = [];
    for (const x of iterate(v)) for (const y of ev(f, x, env)) out.push(y);
    yield out;
  },
  'map_values/1': function* (v, env, [f]) {
    if (Array.isArray(v)) {
      const out = [];
      for (const x of v) for (const y of ev(f, x, env)) {
        out.push(y);
        break;
      }
      yield out;
    } else {
      const out = {};
      for (const [k, x] of Object.entries(v)) for (const y of ev(f, x, env)) {
        out[k] = y;
        break;
      }
      yield out;
    }
  },
  'has/1': function* (v, env, [f]) {
    for (const k of ev(f, v, env)) yield Array.isArray(v) ? k >= 0 && k < v.length : Object.prototype.hasOwnProperty.call(v, k);
  },
  'range/1': function* (v, env, [f]) {
    for (const n of ev(f, v, env)) for (let i = 0; i < n; i++) yield i;
  },
  'range/2': function* (v, env, [a, b]) {
    for (const lo of ev(a, v, env)) for (const hi of ev(b, v, env)) for (let i = lo; i < hi; i++) yield i;
  },
  'join/1': function* (v, env, [f]) {
    for (const sep of ev(f, v, env)) yield v.map((x) => (x === null ? '' : typeof x === 'string' ? x : JSON.stringify(x))).join(sep);
  },
  'split/1': function* (v, env, [f]) {
    for (const sep of ev(f, v, env)) yield v === '' ? [] : v.split(sep);
  },
  'startswith/1': function* (v, env, [f]) {
    for (const s of ev(f, v, env)) yield v.startsWith(s);
  },
  'endswith/1': function* (v, env, [f]) {
    for (const s of ev(f, v, env)) yield v.endsWith(s);
  },
  'ltrimstr/1': function* (v, env, [f]) {
    for (const s of ev(f, v, env)) yield typeof v === 'string' && typeof s === 'string' && v.startsWith(s) ? v.slice(s.length) : v;
  },
  'rtrimstr/1': function* (v, env, [f]) {
    for (const s of ev(f, v, env)) yield typeof v === 'string' && typeof s === 'string' && s && v.endsWith(s) ? v.slice(0, -s.length) : v;
  },
  'contains/1': function* (v, env, [f]) {
    const inside = (a, b) => {
      if (typeof a === 'string' && typeof b === 'string') return a.includes(b);
      if (Array.isArray(a) && Array.isArray(b)) return b.every((y) => a.some((x) => inside(x, y)));
      if (typeOf(a) === 'object' && typeOf(b) === 'object') return Object.keys(b).every((k) => k in a && inside(a[k], b[k]));
      return compare(a, b) === 0;
    };
    for (const b of ev(f, v, env)) yield inside(v, b);
  },
  'sort_by/1': function* (v, env, [f]) {
    const keyed = v.map((x) => [[...ev(f, x, env)], x]);
    yield keyed.sort((a, b) => compare(a[0], b[0])).map((x) => x[1]);
  },
  'group_by/1': function* (v, env, [f]) {
    const keyed = v.map((x) => [[...ev(f, x, env)], x]).sort((a, b) => compare(a[0], b[0]));
    const out = [];
    keyed.forEach((x, i) => {
      if (i && compare(x[0], keyed[i - 1][0]) === 0) out[out.length - 1].push(x[1]);
      else out.push([x[1]]);
    });
    yield out;
  },
  'min_by/1': function* (v, env, [f]) {
    yield v.length ? v.map((x) => [[...ev(f, x, env)], x]).reduce((a, b) => (compare(b[0], a[0]) < 0 ? b : a))[1] : null;
  },
  'max_by/1': function* (v, env, [f]) {
    yield v.length ? v.map((x) => [[...ev(f, x, env)], x]).reduce((a, b) => (compare(b[0], a[0]) >= 0 ? b : a))[1] : null;
  },
  'with_entries/1': function* (v, env, [f]) {
    const out = {};
    for (const [key, value] of Object.entries(v)) for (const e of ev(f, { key, value }, env)) out[e.key] = e.value;
    yield out;
  },
  'first/1': function* (v, env, [f]) {
    for (const x of ev(f, v, env)) {
      yield x;
      return;
    }
  },
  'limit/2': function* (v, env, [n, f]) {
    for (const count of ev(n, v, env)) {
      if (count <= 0) continue;
      let i = 0;
      for (const x of ev(f, v, env)) {
        yield x;
        if (++i >= count) break;
      }
    }
  },
  'test/1': function* (v, env, [f]) {
    for (const re of ev(f, v, env)) yield new RegExp(re).test(v);
  },
  'any/1': function* (v, env, [f]) {
    yield [...iterate(v)].some((x) => [...ev(f, x, env)].some(truthy));
  },
  'all/1': function* (v, env, [f]) {
    yield [...iterate(v)].every((x) => [...ev(f, x, env)].every(truthy));
  },
  'recurse/1': function* rec(v, env, [f]) {
    yield v;
    for (const x of ev(f, v, env)) yield* rec(x, env, [f]);
  },
  'input/0': function* (v, env) {
    if (!env.inputs.length) throw new JqError('No more inputs');
    yield env.inputs.shift();
  },
  'inputs/0': function* (v, env) {
    while (env.inputs.length) yield env.inputs.shift();
  },
  'env/0': function* () {
    yield { ...process.env };
  },
};

function* ev(node, v, env) {
  switch (node.k) {
    case 'dot':
      yield v;
      return;
    case 'lit':
      yield node.v;
      return;
    case 'var':
      if (node.name === 'ENV') yield { ...process.env };
      else if (node.name === '__loc__') yield { file: '<top-level>', line: 1 };
      else if (node.name in env.vars) yield env.vars[node.name];
      else throw new CompileError(`$${node.name} is not defined`);
      return;
    case 'pipe':
      for (const x of ev(node.a, v, env)) yield* ev(node.b, x, env);
      return;
    case 'comma':
      yield* ev(node.a, v, env);
      yield* ev(node.b, v, env);
      return;
    case 'as':
      for (const x of ev(node.src, v, env)) yield* ev(node.body, v, { ...env, vars: { ...env.vars, [node.name]: x } });
      return;
    case 'alt': {
      let any = false;
      try {
        for (const x of ev(node.a, v, env)) {
          if (truthy(x)) {
            any = true;
            yield x;
          }
        }
      } catch (e) {
        if (!(e instanceof JqError)) throw e;
      }
      if (!any) yield* ev(node.b, v, env);
      return;
    }
    case 'or':
      for (const a of ev(node.a, v, env)) {
        if (truthy(a)) yield true;
        else for (const b of ev(node.b, v, env)) yield truthy(b);
      }
      return;
    case 'and':
      for (const a of ev(node.a, v, env)) {
        if (!truthy(a)) yield false;
        else for (const b of ev(node.b, v, env)) yield truthy(b);
      }
      return;
    case 'bin':
      for (const b of ev(node.b, v, env)) {
        for (const a of ev(node.a, v, env)) {
          if (node.op === '==') yield compare(a, b) === 0;
          else if (node.op === '!=') yield compare(a, b) !== 0;
          else if (node.op === '<') yield compare(a, b) < 0;
          else if (node.op === '<=') yield compare(a, b) <= 0;
          else if (node.op === '>') yield compare(a, b) > 0;
          else if (node.op === '>=') yield compare(a, b) >= 0;
          else yield arith(node.op, a, b);
        }
      }
      return;
    case 'neg':
      for (const a of ev(node.a, v, env)) {
        if (typeof a !== 'number') throw new JqError(`${show(a)} cannot be negated`);
        yield -a;
      }
      return;
    case 'index':
      for (const a of ev(node.a, v, env)) for (const key of ev(node.key, v, env)) yield index(a, key);
      return;
    case 'slice':
      for (const a of ev(node.a, v, env)) {
        for (const to of node.to ? ev(node.to, v, env) : [null]) {
          for (const from of node.from ? ev(node.from, v, env) : [null]) {
            if (a === null) yield null;
            else if (typeof a === 'string' || Array.isArray(a)) yield a.slice(from === null ? 0 : Math.floor(from), to === null ? undefined : Math.ceil(to));
            else throw new JqError(`Cannot index ${typeOf(a)} with object`);
          }
        }
      }
      return;
    case 'iter':
      for (const a of ev(node.a, v, env)) yield* iterate(a);
      return;
    case 'try':
      try {
        yield* ev(node.a, v, env);
      } catch (e) {
        if (!(e instanceof JqError)) throw e;
        if (node.handler) yield* ev(node.handler, e.value, env);
      }
      return;
    case 'array':
      yield node.a ? [...ev(node.a, v, env)] : [];
      return;
    case 'object': {
      let partial = [{}];
      for (const [kn, vn] of node.fields) {
        const nextPartial = [];
        for (const o of partial) {
          for (const key of ev(kn, v, env)) {
            if (typeof key !== 'string') throw new JqError(`Object keys must be strings`);
            for (const value of ev(vn, v, env)) nextPartial.push({ ...o, [key]: value });
          }
        }
        partial = nextPartial;
      }
      yield* partial;
      return;
    }
    case 'interp': {
      let partial = [''];
      for (const part of node.parts) {
        if (typeof part === 'string') partial = partial.map((s) => s + part);
        else {
          const nextPartial = [];
          for (const x of ev(part, v, env)) for (const s of partial) nextPartial.push(s + (typeof x === 'string' ? x : JSON.stringify(x)));
          partial = nextPartial;
        }
      }
      yield* partial;
      return;
    }
    case 'if':
      for (const c of ev(node.cond, v, env)) {
        if (truthy(c)) yield* ev(node.then, v, env);
        else if (node.otherwise) yield* ev(node.otherwise, v, env);
        else yield v;
      }
      return;
    case 'reduce': {
      for (const init of ev(node.init, v, env)) {
        let acc = init;
        for (const x of ev(node.src, v, env)) {
          let last = null;
          for (const y of ev(node.update, acc, { ...env, vars: { ...env.vars, [node.name]: x } })) last = y;
          acc = last;
        }
        yield acc;
      }
      return;
    }
    case 'foreach': {
      for (const init of ev(node.init, v, env)) {
        let acc = init;
        for (const x of ev(node.src, v, env)) {
          const inner = { ...env, vars: { ...env.vars, [node.name]: x } };
          for (const y of ev(node.update, acc, inner)) {
            acc = y;
            if (node.extract) yield* ev(node.extract, y, inner);
            else yield y;
          }
        }
      }
      return;
    }
    case 'call':
      yield* BUILTINS[`${node.name}/${node.args.length}`](v, env, node.args);
      return;
    default:
      throw new CompileError('unknown node');
  }
}

function parseInputs(text) {
  // whitespace-separated JSON texts
  const values = [];
  let i = 0;
  const s = String(text || '');
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (i >= s.length) break;
    let end = i;
    let depth = 0;
    let inString = false;
    for (; end < s.length; end++) {
      const c = s[end];
      if (inString) {
        if (c === '\\') end++;
        else if (c === '"') inString = false;
      } else if (c === '"') inString = true;
      else if (c === '[' || c === '{') depth++;
      else if (c === ']' || c === '}') {
        depth--;
        if (depth === 0) {
          end++;
          break;
        }
      } else if (depth === 0 && /\s/.test(c)) break;
      if (!inString && depth === 0 && c === '"') {
        end++;
        break;
      }
    }
    values.push(JSON.parse(s.slice(i, end)));
    i = end;
  }
  return values;
}

function run({ filter, inputs, args, null_input, slurp }) {
  const outputs = [];
  let ast;
  try {
    ast = parse(tokenize(String(filter)));
  } catch (e) {
    if (e instanceof CompileError) return { outputs: [], compileError: true };
    throw e;
  }
  const vars = {};
  for (const [name, v] of Object.entries(args || {})) vars[name] = 'string' in v ? v.string : JSON.parse(v.json);
  let values = parseInputs(inputs);
  if (slurp) values = [values];
  const env = { vars, inputs: values };
  try {
    if (null_input) {
      for (const out of ev(ast, null, env)) outputs.push(JSON.stringify(out));
    } else {
      while (values.length) {
        const v = values.shift();
        for (const out of ev(ast, v, env)) outputs.push(JSON.stringify(out));
      }
    }
  } catch (e) {
    if (e instanceof CompileError) return { outputs: [], compileError: true };
    if (e instanceof JqError) return { outputs, error: typeof e.value === 'string' ? e.value : `(not a string): ${JSON.stringify(e.value)}` };
    throw e;
  }
  return { outputs };
}

module.exports = { run };
