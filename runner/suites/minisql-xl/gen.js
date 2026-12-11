'use strict';
// Generated (seeded) groups of the minisql-xl suite: minisql's groups unchanged, then the A93 groups below. build.js runs them on SQLite like the hand-written corpus.
//
// Rules the generator keeps, so every answer is fixed by the brief and SQLite:
// - A computed REAL is never turned into text (only literals and stored values that 15 digits represent
//   exactly are), because the brief only promises the 15-digit rule.
// - round() only gets values whose rounding digit is not 5, so binary near-half cases never matter.
// - Integers stay small (no overflow), and LIMIT, row_number(), lag() and ROWS frames always get a total order.
const SEED = 20261210;

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function maker(seed) {
  const r = rng(seed);
  const int = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
  const pick = (xs) => xs[Math.floor(r() * xs.length)];
  const chance = (p) => r() < p;
  return { r, int, pick, chance };
}

const TEXTS = ["'a'", "'B'", "'abc'", "'Hello'", "''", "' x '", "'12'", "'3.5'", "'-4'", "'1e2'", "'7up'", "'x%y'", "'a_b'", "'banana'", "'ABC'", "'zz'", "'0'"];
const LIKES = ["'a%'", "'%b%'", "'_'", "'A_C'", "'%'", "''", "'%a'", "'a%c'", "'%an%'", "'h%o'", "'1%'", "'_2'"];
const GLOBS = ["'a*'", "'*b*'", "'?'", "'[a-c]*'", "'[^a]*'", "'A*'", "'*n?'", "'[0-9]*'", "'*'"];

function realLiteral(m) {
  // Values that are exact in binary and short in decimal, so their text form is fixed.
  const v = m.int(-400, 400) / m.pick([1, 2, 4, 8]);
  const s = Number.isInteger(v) ? `${v}.0` : String(v);
  return m.chance(0.1) ? `${v * 100}e-2`.replace('.0e', 'e') : s;
}

/** Scalar expressions with no columns. Each returns {sql, kind}; kind 'int' and 'text' are safe in text contexts. */
function scalarGen(m) {
  const lit = {
    int: () => String(m.chance(0.7) ? m.int(-20, 20) : m.int(0, 1000)),
    text: () => m.pick(TEXTS),
  };
  const paren = (s) => `(${s})`;
  function int(d) {
    if (d <= 0 || m.chance(0.25)) return m.chance(0.08) ? 'NULL' : lit.int();
    const k = m.int(0, 17);
    switch (k) {
      case 0: return `${paren(int(d - 1))} + ${paren(int(d - 1))}`;
      case 1: return `${paren(int(d - 1))} - ${paren(int(d - 1))}`;
      case 2: return `${paren(int(Math.min(d - 1, 1)))} * ${lit.int()}`;
      case 3: return `${paren(int(d - 1))} / ${m.chance(0.15) ? '0' : String(m.int(-7, 9))}`;
      case 4: return `${paren(int(d - 1))} % ${m.chance(0.15) ? '0' : String(m.int(-7, 9))}`;
      case 5: return `abs(${int(d - 1)})`;
      case 6: return `length(${text(d - 1)})`;
      case 7: return `instr(${text(d - 1)}, ${text(d - 1)})`;
      case 8: return `sign(${int(d - 1)})`;
      case 9: return `CAST(${text(d - 1)} AS INTEGER)`;
      case 10: return `-${paren(int(d - 1))}`;
      case 11: return bool(d - 1);
      case 12: return `CASE WHEN ${bool(d - 1)} THEN ${int(d - 1)} ELSE ${int(d - 1)} END`;
      case 13: return `coalesce(${int(d - 1)}, ${int(d - 1)})`;
      case 14: return `nullif(${int(d - 1)}, ${int(d - 1)})`;
      case 15: return `iif(${bool(d - 1)}, ${int(d - 1)}, ${int(d - 1)})`;
      case 16: return `${m.pick(['max', 'min'])}(${int(d - 1)}, ${int(d - 1)}${m.chance(0.4) ? `, ${int(d - 1)}` : ''})`;
      default: return `CASE ${int(d - 1)} WHEN ${lit.int()} THEN ${int(d - 1)} WHEN ${lit.int()} THEN ${int(d - 1)} ELSE ${int(d - 1)} END`;
    }
  }
  function real(d) {
    if (d <= 0 || m.chance(0.25)) return realLiteral(m);
    const k = m.int(0, 9);
    switch (k) {
      case 0: return `${paren(real(d - 1))} + ${paren(any(d - 1, false))}`;
      case 1: return `${paren(real(d - 1))} * ${lit.int()}`;
      case 2: return `${paren(int(d - 1))} / ${m.pick(['2.0', '4.0', '0.5', '-8.0', '3.0', '0.0'])}`;
      case 3: {
        // round(): the digit after the kept ones is never 5.
        const bare = m.chance(0.3);
        const n = bare ? 0 : m.int(0, 2);
        const digits = String(m.int(0, 99999)).padStart(5, '0').split('');
        if (digits[2 + n] === '5') digits[2 + n] = '6';
        const v = `${m.chance(0.3) ? '-' : ''}${Number(digits.slice(0, 2).join(''))}.${digits.slice(2).join('')}`;
        return bare ? `round(${v})` : `round(${v}, ${n})`;
      }
      case 4: return `abs(${real(d - 1)})`;
      case 5: return `CAST(${text(d - 1)} AS REAL)`;
      case 6: return `${text(d - 1)} * 1.0`;
      case 7: return `${m.pick(TEXTS)} + ${m.pick(['1', '2.5', '-3', '0'])}`;
      case 8: return `CAST(${text(d - 1)} AS NUMERIC)`;
      default: return `coalesce(${real(d - 1)}, ${real(d - 1)})`;
    }
  }
  function text(d) {
    if (d <= 0 || m.chance(0.25)) return m.chance(0.06) ? 'NULL' : lit.text();
    const k = m.int(0, 15);
    switch (k) {
      case 0: return `${text(d - 1)} || ${text(d - 1)}`;
      case 1: return `${text(d - 1)} || ${int(d - 1)}`;
      case 2: return `${m.pick(['upper', 'lower'])}(${text(d - 1)})`;
      case 3: return `substr(${safe(d - 1)}, ${m.int(-5, 6)}${m.chance(0.6) ? `, ${m.int(0, 4)}` : ''})`;
      case 4: return `${m.pick(['trim', 'ltrim', 'rtrim'])}(${text(d - 1)}${m.chance(0.5) ? `, ${m.pick(["'a'", "'ab'", "' x'", "'1'", "'na'"])}` : ''})`;
      case 5: return `replace(${text(d - 1)}, ${m.pick(["'a'", "'an'", "'x'", "''", "'1'"])}, ${text(0)})`;
      case 6: return `CAST(${int(d - 1)} AS TEXT)`;
      case 7: return `typeof(${any(d - 1, false)})`;
      case 8: return `coalesce(${text(d - 1)}, ${text(d - 1)})`;
      case 9: return `CASE WHEN ${bool(d - 1)} THEN ${text(d - 1)} ELSE ${text(d - 1)} END`;
      case 10: return `iif(${bool(d - 1)}, ${text(d - 1)}, ${text(d - 1)})`;
      case 11: return `nullif(${text(d - 1)}, ${text(d - 1)})`;
      case 12: return `${m.pick(['max', 'min'])}(${text(d - 1)}, ${text(d - 1)})`;
      case 13: return `substring(${text(d - 1)}, ${m.int(1, 4)})`;
      case 14: return `CAST(${realLiteral(m)} AS TEXT)`;
      default: return `${realLiteral(m)} || ''`;
    }
  }
  // An expression whose text form is fixed: int or text kind.
  const safe = (d) => (m.chance(0.5) ? int(d) : text(d));
  function any(d, allowReal = true) {
    const k = m.int(0, allowReal ? 3 : 2);
    return k === 0 ? int(d) : k === 1 ? text(d) : k === 2 ? (m.chance(0.5) ? 'NULL' : int(d)) : real(d);
  }
  function bool(d) {
    if (d <= 0) return `${lit.int()} ${m.pick(['<', '=', '>', '<>'])} ${lit.int()}`;
    const k = m.int(0, 15);
    const cmp = () => m.pick(['<', '<=', '>', '>=', '=', '==', '!=', '<>']);
    switch (k) {
      case 0: case 1: return `${any(d - 1)} ${cmp()} ${any(d - 1)}`;
      case 2: return `${any(d - 1)} IS ${m.chance(0.5) ? 'NOT ' : ''}${any(d - 1)}`;
      case 3: return `${any(d - 1)} IS ${m.chance(0.5) ? 'NOT ' : ''}DISTINCT FROM ${any(d - 1)}`;
      case 4: return `${any(d - 1)} ${m.chance(0.3) ? 'NOT ' : ''}IN (${[any(d - 1), any(0), any(0)].slice(0, m.int(1, 3)).join(', ')})`;
      case 5: return `${safe(d - 1)} ${m.chance(0.3) ? 'NOT ' : ''}LIKE ${m.pick(LIKES)}`;
      case 6: return `${safe(d - 1)} ${m.chance(0.3) ? 'NOT ' : ''}GLOB ${m.pick(GLOBS)}`;
      case 7: return `${any(d - 1)} ${m.chance(0.3) ? 'NOT ' : ''}BETWEEN ${any(0)} AND ${any(0)}`;
      case 8: return `${any(d - 1)} ${m.pick(['IS NULL', 'IS NOT NULL', 'ISNULL', 'NOTNULL'])}`;
      case 9: return `NOT ${paren(bool(d - 1))}`;
      case 10: case 11: return `${paren(bool(d - 1))} AND ${paren(bool(d - 1))}`;
      case 12: case 13: return `${paren(bool(d - 1))} OR ${paren(bool(d - 1))}`;
      case 14: return `${safe(d - 1)} LIKE ${m.pick(["'x!%y' ESCAPE '!'", "'a!_b' ESCAPE '!'", "'%!%%' ESCAPE '!'"])}`;
      default: return `${text(d - 1)} ${cmp()} ${text(d - 1)}`;
    }
  }
  return { int, real, text, bool, any, safe };
}

function scalarGroups(count, perGroup) {
  const m = maker(SEED);
  const g = scalarGen(m);
  const seen = new Set();
  const groups = [];
  for (let gi = 0; gi < count; gi++) {
    const checks = [];
    while (checks.length < perGroup) {
      const d = m.int(1, 3);
      const e = m.pick([g.int, g.int, g.real, g.text, g.text, g.bool, g.bool])(d);
      const sql = `SELECT ${e}`;
      if (seen.has(sql) || sql.length > 400 || /^SELECT (-?[\d.e-]+|'[^']*'|NULL)$/.test(sql)) continue;
      seen.add(sql);
      checks.push(sql);
    }
    groups.push({ name: `gen-scalar-${String(gi + 1).padStart(2, '0')}`, setup: [], checks });
  }
  return groups;
}

// ---- a table with mixed types and affinities, for WHERE, ORDER BY, GROUP BY, joins and windows ----

function tableG(m, rows) {
  const ints = () => (m.chance(0.12) ? 'NULL' : m.chance(0.06) ? m.pick(["'7'", "'x'", "' 3'", "'2.0'"]) : String(m.int(-10, 30)));
  const reals = () => (m.chance(0.12) ? 'NULL' : m.chance(0.15) ? String(m.int(-5, 20)) : realLiteral(m));
  const texts = () => (m.chance(0.12) ? 'NULL' : m.chance(0.15) ? m.pick(['12', '3.5', '-4', '100']) : m.pick(TEXTS));
  const nums = () => (m.chance(0.12) ? 'NULL' : m.pick(["'3.0'", "'2.5'", "'abc'", '7', "'1e1'", "'08'", '1.5', "' 4 '", String(m.int(0, 9))]));
  const anys = () => (m.chance(0.12) ? 'NULL' : m.pick([String(m.int(-5, 15)), realLiteral(m), m.pick(TEXTS), "'5'", '5', '5.0']));
  const words = () => (m.chance(0.1) ? 'NULL' : m.pick(["'apple'", "'Apple'", "'APPLE'", "'pear'", "'Pear'", "'fig'", "'kiwi'", "'Kiwi'", "'b'", "'B'"]));
  const vals = [];
  for (let i = 1; i <= rows; i++) vals.push(`(${i}, ${ints()}, ${reals()}, ${texts()}, ${nums()}, ${anys()}, ${words()})`);
  return [
    'CREATE TABLE g (id INTEGER PRIMARY KEY, a INTEGER, b REAL, c TEXT, d NUMERIC, e, f TEXT COLLATE NOCASE)',
    `INSERT INTO g VALUES ${vals.join(', ')}`,
  ];
}

function tableH(m, rows, gRows) {
  const vals = [];
  for (let i = 1; i <= rows; i++) vals.push(`(${i}, ${m.chance(0.1) ? 'NULL' : m.int(1, gRows + 4)}, ${m.chance(0.1) ? 'NULL' : m.int(0, 9)}, ${m.pick(["'x'", "'y'", "'z'", 'NULL'])})`);
  return [
    'CREATE TABLE h (id INTEGER PRIMARY KEY, gid INTEGER, w INTEGER, tag TEXT)',
    `INSERT INTO h VALUES ${vals.join(', ')}`,
  ];
}

const COLS = ['a', 'b', 'c', 'd', 'e', 'f'];

function colLiteral(m, col) {
  // Literals chosen to exercise each column's affinity in comparisons.
  return m.pick({
    a: ['5', "'7'", "'x'", '2.0', "'2'", '0', '-3', '10'],
    b: ['1.5', '2', "'2.5'", '0', "'x'", '-0.25', '10'],
    c: ["'abc'", '12', "'12'", '3.5', "'a'", "'B'", "''", '100'],
    d: ['3', "'3'", '2.5', "'abc'", '7', "'7.0'", '1.5'],
    e: ['5', "'5'", '5.0', "'a'", '0', "'abc'"],
    f: ["'apple'", "'PEAR'", "'b'", "'Kiwi'", "'z'"],
  }[col]);
}

function cond(m, d, cols = COLS, prefix = '') {
  const c = () => prefix + m.pick(cols);
  const col = m.pick(cols);
  const k = d <= 0 ? m.int(0, 6) : m.int(0, 10);
  const cmp = m.pick(['<', '<=', '>', '>=', '=', '!=']);
  switch (k) {
    case 0: case 1: return `${prefix}${col} ${cmp} ${colLiteral(m, col)}`;
    case 2: return `${c()} ${cmp} ${c()}`;
    case 3: return `${prefix}${col} ${m.chance(0.3) ? 'NOT ' : ''}IN (${colLiteral(m, col)}, ${colLiteral(m, col)}${m.chance(0.3) ? ', NULL' : ''})`;
    case 4: return `${c()} ${m.pick(['IS NULL', 'IS NOT NULL'])}`;
    case 5: return `${prefix}${m.pick(['c', 'f'])} ${m.chance(0.3) ? 'NOT ' : ''}LIKE ${m.pick(LIKES)}`;
    case 6: return `${prefix}${col} BETWEEN ${colLiteral(m, col)} AND ${colLiteral(m, col)}`;
    case 7: return `NOT (${cond(m, d - 1, cols, prefix)})`;
    case 8: case 9: return `(${cond(m, d - 1, cols, prefix)}) ${m.pick(['AND', 'OR'])} (${cond(m, d - 1, cols, prefix)})`;
    default: return `${prefix}${col} IS ${m.chance(0.5) ? 'NOT ' : ''}${colLiteral(m, col)}`;
  }
}

// Result expressions over g's columns. Text contexts only get columns and literals (stored reals are exact).
function colExpr(m, prefix = '') {
  const c = () => prefix + m.pick(COLS);
  return m.pick([
    () => c(),
    () => c(),
    () => `typeof(${c()})`,
    () => `${prefix}a + ${m.pick(['1', '0.5', `${prefix}b`, `${prefix}d`, "'2'"])}`,
    () => `${c()} || '|'`,
    () => `length(${c()})`,
    () => `upper(${prefix}${m.pick(['c', 'f'])})`,
    () => `coalesce(${c()}, ${c()}, 'none')`,
    () => `${prefix}a * 2 - ${prefix}e`,
    () => `CASE WHEN ${cond(m, 0, COLS, prefix)} THEN 'y' ELSE 'n' END`,
    () => `${c()} ${m.pick(['=', '<', '>'])} ${c()}`,
    () => `abs(${prefix}${m.pick(['a', 'b', 'd'])})`,
    () => `CAST(${c()} AS ${m.pick(['INTEGER', 'TEXT', 'NUMERIC'])})`,
    () => `${prefix}${m.pick(['a', 'b'])} / ${m.pick(['2', '0', '4.0', `${prefix}a`])}`,
    () => `substr(${prefix}${m.pick(['c', 'f'])}, ${m.int(1, 3)}, ${m.int(1, 3)})`,
    () => `max(${prefix}a, ${prefix}${m.pick(['b', 'd'])})`,
  ])();
}

// DISTINCT on an expression that keeps f's NOCASE collation could return 'Apple' or 'apple': the brief does
// not say which, so those expressions are not used under DISTINCT.
function distinctExpr(m) {
  for (;;) {
    const e = colExpr(m);
    if (!/^(CAST\()?f\b/.test(e)) return e;
  }
}

function orderBy(m, prefix = '', tie = 'id') {
  const terms = [];
  const n = m.int(1, 2);
  for (let i = 0; i < n; i++) {
    const col = m.pick([...COLS, 'f COLLATE NOCASE', 'c COLLATE NOCASE', 'typeof(e)', 'a % 3', 'length(c)']);
    let t = `${prefix}${col}`;
    if (m.chance(0.4)) t += ' DESC';
    if (m.chance(0.2)) t += m.pick([' NULLS FIRST', ' NULLS LAST']);
    terms.push(t);
  }
  terms.push(`${prefix}${tie}`);
  return terms.join(', ');
}

function whereGroups(count, perGroup) {
  const m = maker(SEED + 1);
  const groups = [];
  for (let gi = 0; gi < count; gi++) {
    const setup = tableG(m, 40);
    const checks = [];
    while (checks.length < perGroup) {
      const sel = ['id', colExpr(m), ...(m.chance(0.5) ? [colExpr(m)] : [])].join(', ');
      const where = m.chance(0.9) ? ` WHERE ${cond(m, m.int(0, 2))}` : '';
      const limit = m.chance(0.2) ? ` LIMIT ${m.int(1, 6)}${m.chance(0.4) ? ` OFFSET ${m.int(1, 5)}` : ''}` : '';
      const distinct = m.chance(0.08);
      checks.push(distinct
        ? `SELECT DISTINCT ${distinctExpr(m)} FROM g${where}`
        : `SELECT ${sel} FROM g${where} ORDER BY ${orderBy(m)}${limit}`);
    }
    groups.push({ name: `gen-where-${String(gi + 1).padStart(2, '0')}`, setup, checks });
  }
  return groups;
}

function groupByGroups(count, perGroup) {
  const m = maker(SEED + 2);
  const groups = [];
  const keys = ['a', 'b', 'c', 'd', 'e', 'lower(f)', 'typeof(e)', 'a % 3', 'b > 2', 'c IS NULL', 'length(c)', 'upper(f)', 'abs(a) / 10'];
  const aggs = ['count(*)', 'count(a)', 'count(e)', 'sum(a)', 'sum(b)', 'total(a)', 'avg(b)', 'avg(a)', 'min(c)', 'max(c)', 'min(e)', 'max(e)', 'max(b)', 'min(d)',
    'count(DISTINCT a)', 'count(DISTINCT lower(f))', "group_concat(c, ',' ORDER BY id)", "group_concat(id, '-' ORDER BY id DESC)", "string_agg(f, '/' ORDER BY f, id)",
    'sum(a) FILTER (WHERE b > 0)', 'count(*) FILTER (WHERE e IS NULL)', 'sum(DISTINCT a)', 'max(a) - min(a)', 'avg(DISTINCT b)', 'sum(e)'];
  for (let gi = 0; gi < count; gi++) {
    const setup = tableG(m, 40);
    const checks = [];
    while (checks.length < perGroup) {
      const nk = m.chance(0.25) ? 2 : m.chance(0.1) ? 0 : 1;
      const ks = [];
      while (ks.length < nk) { const k = m.pick(keys); if (!ks.includes(k)) ks.push(k); }
      const as = [];
      const na = m.int(1, 3);
      while (as.length < na) { const a = m.pick(aggs); if (!as.includes(a)) as.push(a); }
      const where = m.chance(0.4) ? ` WHERE ${cond(m, m.int(0, 1))}` : '';
      if (nk === 0) {
        checks.push(`SELECT ${as.join(', ')} FROM g${where}`);
        continue;
      }
      const having = m.chance(0.3) ? ` HAVING ${m.pick(['count(*) > 2', 'count(*) = 1', 'sum(a) > 10', 'max(b) IS NOT NULL', 'min(e) < 5'])}` : '';
      const ord = ks.map((k, i) => `${i + 1}${m.chance(0.3) ? ' DESC' : ''}`).join(', ');
      checks.push(`SELECT ${ks.join(', ')}, ${as.join(', ')} FROM g${where} GROUP BY ${ks.join(', ')}${having} ORDER BY ${ord}`);
    }
    groups.push({ name: `gen-groupby-${String(gi + 1).padStart(2, '0')}`, setup, checks });
  }
  return groups;
}

function joinGroups(count, perGroup) {
  const m = maker(SEED + 3);
  const groups = [];
  for (let gi = 0; gi < count; gi++) {
    const setup = [...tableG(m, 30), ...tableH(m, 40, 30)];
    const checks = [];
    while (checks.length < perGroup) {
      const kind = m.pick(['JOIN', 'JOIN', 'LEFT JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL JOIN', 'INNER JOIN', 'CROSS']);
      const on = m.pick(['h.gid = g.id', 'h.gid = g.id', 'h.w = g.a', 'h.gid = g.id AND h.w > 3', 'h.w = g.d', 'h.tag = g.c', 'h.gid = g.id AND g.b IS NOT NULL']);
      const from = kind === 'CROSS' ? 'g CROSS JOIN h' : `g ${kind} h ON ${on}`;
      let where = '';
      if (kind === 'CROSS') where = ` WHERE g.id <= 4 AND h.id <= 5${m.chance(0.5) ? ` AND ${cond(m, 0, COLS, 'g.')}` : ''}`;
      else if (m.chance(0.5)) where = ` WHERE ${m.chance(0.5) ? cond(m, m.int(0, 1), COLS, 'g.') : m.pick(['h.w > 2', 'h.tag IS NULL', "h.tag = 'x'", 'h.id IS NULL', 'g.id IS NULL', 'h.w IS NOT g.a'])}`;
      if (m.chance(0.3)) {
        const key = m.pick(['g.id', 'h.tag', 'g.a % 2', 'h.w']);
        checks.push(`SELECT ${key}, count(*), count(h.id), sum(h.w), max(g.c) FROM ${from}${where} GROUP BY ${key} ORDER BY 1`);
      } else {
        const sel = ['g.id', 'h.id', m.pick(['h.w', 'h.tag', colExpr(m, 'g.'), 'h.w + g.a', "coalesce(h.tag, g.f, '-')"])].join(', ');
        const limit = m.chance(0.15) ? ` LIMIT ${m.int(1, 8)}` : '';
        checks.push(`SELECT ${sel} FROM ${from}${where} ORDER BY g.id${m.chance(0.3) ? ' DESC' : ''}, h.id${limit}`);
      }
    }
    groups.push({ name: `gen-join-${String(gi + 1).padStart(2, '0')}`, setup, checks });
  }
  return groups;
}

function windowGroups(count, perGroup) {
  const m = maker(SEED + 4);
  const groups = [];
  const parts = ['', '', 'PARTITION BY a % 3 ', 'PARTITION BY lower(f) ', 'PARTITION BY typeof(e) ', 'PARTITION BY c IS NULL '];
  const okeys = ['a', 'b', 'd', 'e', 'c', 'a DESC', 'b DESC NULLS LAST', 'lower(f)'];
  for (let gi = 0; gi < count; gi++) {
    const setup = tableG(m, 30);
    const checks = [];
    while (checks.length < perGroup) {
      const p = m.pick(parts);
      const o = m.pick(okeys);
      const total = `ORDER BY ${o}, id`;
      const frame = () => {
        const a = m.pick(['UNBOUNDED PRECEDING', `${m.int(1, 3)} PRECEDING`, 'CURRENT ROW']);
        const b = m.pick(['CURRENT ROW', `${m.int(1, 3)} FOLLOWING`, 'UNBOUNDED FOLLOWING']);
        return `ROWS BETWEEN ${a} AND ${b}`;
      };
      const w = m.pick([
        () => `row_number() OVER (${p}${total})`,
        () => `rank() OVER (${p}ORDER BY ${o})`,
        () => `dense_rank() OVER (${p}ORDER BY ${o})`,
        () => `ntile(${m.int(2, 5)}) OVER (${p}${total})`,
        () => `lag(${m.pick(['a', 'c', 'id'])}${m.chance(0.4) ? `, ${m.int(1, 3)}, ${m.pick(['0', "'none'", 'NULL'])}` : ''}) OVER (${p}${total})`,
        () => `lead(${m.pick(['b', 'e', 'id'])}${m.chance(0.4) ? `, ${m.int(1, 3)}` : ''}) OVER (${p}${total})`,
        () => `first_value(${m.pick(['a', 'c', 'f'])}) OVER (${p}${total})`,
        () => `last_value(${m.pick(['a', 'b', 'id'])}) OVER (${p}${total} ${m.chance(0.5) ? 'ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING' : frame()})`,
        () => `nth_value(${m.pick(['a', 'id'])}, ${m.int(1, 3)}) OVER (${p}${total})`,
        () => `${m.pick(['sum', 'count', 'max', 'min', 'total', 'avg'])}(${m.pick(['a', 'b', 'id'])}) OVER (${p}ORDER BY ${o})`,
        () => `${m.pick(['sum', 'count', 'max', 'min'])}(${m.pick(['a', 'id'])}) OVER (${p.trim()})`,
        () => `${m.pick(['sum', 'count', 'max', 'min', 'avg'])}(${m.pick(['a', 'b', 'id'])}) OVER (${p}${total} ${frame()})`,
        () => `sum(${m.pick(['a', 'id'])}) OVER (${p}ORDER BY ${m.pick(['id', 'id % 7', 'id / 3'])} RANGE BETWEEN ${m.int(1, 4)} PRECEDING AND ${m.pick(['CURRENT ROW', `${m.int(1, 4)} FOLLOWING`])})`,
        () => `count(*) OVER (${p}ORDER BY ${o} RANGE BETWEEN CURRENT ROW AND UNBOUNDED FOLLOWING)`,
        () => `group_concat(id, ',') OVER (${p}${total})`,
      ])();
      const where = m.chance(0.3) ? ` WHERE ${cond(m, 0)}` : '';
      checks.push(`SELECT id, ${w} FROM g${where} ORDER BY id`);
    }
    groups.push({ name: `gen-window-${String(gi + 1).padStart(2, '0')}`, setup, checks });
  }
  return groups;
}

function scaleGroup() {
  const m = maker(SEED + 5);
  const N = 20000;
  const setup = ['CREATE TABLE big_a (id INTEGER PRIMARY KEY, k INTEGER, v INTEGER, s TEXT)', 'CREATE TABLE big_b (id INTEGER PRIMARY KEY, k INTEGER, w INTEGER)'];
  for (const [t, f] of [['big_a', () => `${m.int(0, N - 1)}, ${m.int(0, 999)}, 'n${m.int(0, 499)}'`], ['big_b', () => `${m.int(0, N - 1)}, ${m.int(0, 99)}`]]) {
    for (let start = 1; start <= N; start += 1000) {
      const rows = [];
      for (let i = start; i < start + 1000; i++) rows.push(`(${i}, ${f()})`);
      setup.push(`INSERT INTO ${t} VALUES ${rows.join(', ')}`);
    }
  }
  const checks = [
    'SELECT count(*), sum(v), min(v), max(v), count(DISTINCT k) FROM big_a',
    'SELECT count(*) FROM big_a a JOIN big_b b ON a.k = b.k',
    'SELECT count(*), sum(a.v * b.w) FROM big_a a JOIN big_b b ON b.id = a.k',
    'SELECT count(*) FROM big_a a LEFT JOIN big_b b ON a.k = b.k WHERE b.id IS NULL',
    'SELECT a.id, b.id FROM big_a a JOIN big_b b ON a.k = b.k ORDER BY a.v DESC, a.id, b.id LIMIT 5',
    'SELECT count(*) FROM big_a a JOIN big_b b ON a.k = b.k JOIN big_a c ON c.k = b.id',
    'SELECT k % 100, count(*), sum(v) FROM big_a GROUP BY k % 100 ORDER BY 1 LIMIT 10',
    'SELECT s, count(*) FROM big_a GROUP BY s ORDER BY 2 DESC, 1 LIMIT 5',
    'SELECT id, v FROM big_a ORDER BY v DESC, id LIMIT 5',
    'SELECT id, s FROM big_a ORDER BY s, id DESC LIMIT 3 OFFSET 100',
    'SELECT count(*) FROM (SELECT DISTINCT k, v % 10 FROM big_a)',
    'SELECT max(rn), count(*) FROM (SELECT row_number() OVER (PARTITION BY k % 10 ORDER BY id) AS rn FROM big_a)',
    'SELECT sum(x), count(x) FROM (SELECT v - lag(v) OVER (ORDER BY id) AS x FROM big_a)',
    'SELECT count(*) FROM big_a WHERE v BETWEEN 100 AND 200 AND s LIKE \'n1%\'',
    'SELECT count(*) FROM (SELECT k FROM big_a UNION SELECT k FROM big_b)',
    'SELECT count(*) FROM (SELECT k FROM big_a INTERSECT SELECT k FROM big_b)',
    'UPDATE big_a SET v = v + 1 WHERE k % 2 = 0',
    'SELECT sum(v) FROM big_a',
    'DELETE FROM big_b WHERE w < 50',
    'SELECT count(*) FROM big_a a JOIN big_b b ON a.k = b.k',
  ];
  return { name: 'gen-scale', setup, checks };
}

// ---- minisql-xl (PROTOCOL A93): generated groups for the wider SQL of brief sections 14 to 28 ----
//
// More rules, for the new groups:
// - JSON documents hold only small integers, reals that are exact in a few decimal digits, and plain strings,
//   so every number SQLite writes into JSON text is fixed by the 15-digit rule.
// - Dates stay between the years 1800 and 2200 and use only the time values and modifiers of section 25.
// - printf never asks for more than 15 significant digits, widths stay at or under 20, precisions at or under 15.
// - Math functions get arguments that keep results finite (build.js drops a query whose result is not finite).
// - Bitwise checks use any 64-bit integers, but + - * only on small values, so nothing overflows.
// - DML sequences only use statements whose outcome does not depend on the order in which SQLite visits rows,
//   and read logs back in a fixed order.

const sq = (s) => `'${String(s).replace(/'/g, "''")}'`;
const pad2 = (n) => String(n).padStart(2, '0');
const groupName = (base, i) => `${base}-${pad2(i + 1)}`;

function shuffled(m, xs) {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = m.int(0, i);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// -- JSON --

const JSON_KEYS = ['a', 'b', 'c', 'id', 'name', 'x y', 'k1', 'Tag', 'n', 'list'];
const JSON_STRINGS = ['', 'x', 'abc', 'Hello', 'a"b', "it's", 'line\nbreak', 'tab\there', 'é', 'naïve', '12', '3.5', 'true', 'null', '[1]', 'a\\b', 'a/b', '{}'];

function jsonValue(m, d) {
  const k = m.int(0, d > 0 ? 10 : 6);
  if (k === 0) return null;
  if (k === 1) return m.chance(0.5);
  if (k === 2) return m.int(-50, 1000);
  if (k === 3) return m.int(-400, 400) / m.pick([2, 4, 8]);
  if (k <= 6) return m.pick(JSON_STRINGS);
  if (k <= 8) return Array.from({ length: m.int(0, 4) }, () => jsonValue(m, d - 1));
  const o = {};
  for (const key of shuffled(m, JSON_KEYS).slice(0, m.int(0, 4))) o[key] = jsonValue(m, d - 1);
  return o;
}

function jsonDoc(m) {
  if (m.chance(0.08)) return jsonValue(m, 0);
  if (m.chance(0.3)) return Array.from({ length: m.int(1, 5) }, () => jsonValue(m, 2));
  const o = {};
  for (const key of shuffled(m, JSON_KEYS).slice(0, m.int(2, 6))) o[key] = jsonValue(m, 2);
  return o;
}

const plainKey = (k) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k);

/** Every node of a JSON value with the paths that reach it: [{path, value, alt}] (alt uses [#-n] for arrays). */
function jsonNodes(v, path = '$', alt = '$', out = []) {
  out.push({ path, alt, value: v });
  if (Array.isArray(v)) v.forEach((x, i) => jsonNodes(x, `${path}[${i}]`, `${alt}[#-${v.length - i}]`, out));
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      const seg = plainKey(k) ? `.${k}` : `."${k}"`;
      jsonNodes(x, path + seg, alt + seg, out);
    }
  }
  return out;
}

function jsonPath(m, doc) {
  const nodes = jsonNodes(doc);
  if (m.chance(0.15)) return m.pick(['$.zz', '$[7]', '$.a.b.c', '$[0].nope', '$."x y"', '$.list[#-1]', '$[#]']);
  const n = m.pick(nodes);
  return m.chance(0.25) ? n.alt : n.path;
}

/** A path that json_set / json_insert can create under an existing container, or an existing one. */
function jsonWritePath(m, doc) {
  const nodes = jsonNodes(doc).filter((n) => n.value && typeof n.value === 'object');
  if (!nodes.length || m.chance(0.3)) return jsonPath(m, doc);
  const n = m.pick(nodes);
  if (Array.isArray(n.value)) return m.chance(0.6) ? `${n.path}[#]` : `${n.path}[${m.int(0, n.value.length + 1)}]`;
  return `${n.path}.${m.pick(['new', 'a', 'z9', 'name'])}`;
}

function jsonSqlValue(m) {
  return m.pick([
    () => String(m.int(-9, 99)),
    () => String(m.int(-40, 40) / 4).replace(/^(-?\d+)$/, '$1.0'),
    () => sq(m.pick(JSON_STRINGS)),
    () => 'NULL',
    () => "json('[1,2]')",
    () => "json_object('q', 1, 'r', 'two')",
    () => "json_array(1, 'x', NULL)",
    () => "'[1,2]'",
    () => '1 = 1',
    () => "json('true')",
  ])();
}

function arrowRhs(m, doc) {
  // The right side of -> and ->>: a path, a key name or an array index.
  if (Array.isArray(doc) && m.chance(0.5)) return String(m.chance(0.8) ? m.int(0, doc.length) : -m.int(1, doc.length));
  if (doc && typeof doc === 'object' && !Array.isArray(doc) && m.chance(0.5)) {
    const keys = Object.keys(doc).filter(plainKey);
    if (keys.length) return sq(m.pick(keys));
  }
  return sq(jsonPath(m, doc));
}

function corruptJson(m, text) {
  const i = m.int(0, Math.max(0, text.length - 1));
  return m.pick([
    () => text.slice(0, i) + text.slice(i + 1),
    () => `${text.slice(0, i)},${text.slice(i)}`,
    () => `${text} x`,
    () => text.replace(/"/, "'"),
    () => text,
  ])();
}

function jsonGroups(count, perGroup) {
  const m = maker(SEED + 10);
  const groups = [];
  for (let gi = 0; gi < count; gi++) {
    const docs = Array.from({ length: 8 }, () => jsonDoc(m));
    const texts = docs.map((d) => JSON.stringify(d));
    const setup = ['CREATE TABLE j (id INTEGER PRIMARY KEY, doc TEXT)', `INSERT INTO j VALUES ${texts.map((t, i) => `(${i + 1}, ${sq(t)})`).join(', ')}`];
    const checks = [];
    const seen = new Set();
    while (checks.length < perGroup) {
      const i = m.int(0, docs.length - 1);
      const doc = docs[i];
      const id = i + 1;
      const row = `FROM j WHERE id = ${id}`;
      const P = () => sq(jsonPath(m, doc));
      const k = m.int(0, 99);
      let sql;
      if (k < 22) sql = `SELECT json_extract(doc, ${P()})${m.chance(0.5) ? `, json_type(doc, ${P()})` : ''} ${row}`;
      else if (k < 36) sql = `SELECT doc -> ${arrowRhs(m, doc)}, doc ->> ${arrowRhs(m, doc)} ${row}`;
      else if (k < 50) {
        const f = m.pick(['json_set', 'json_insert', 'json_replace', 'json_set']);
        const args = Array.from({ length: m.int(1, 2) }, () => `${sq(jsonWritePath(m, doc))}, ${jsonSqlValue(m)}`).join(', ');
        sql = m.chance(0.3) ? `SELECT ${f}(doc, ${args}) -> ${P()} ${row}` : `SELECT ${f}(doc, ${args}) ${row}`;
      } else if (k < 57) sql = `SELECT json_remove(doc, ${P()}${m.chance(0.4) ? `, ${P()}` : ''}) ${row}`;
      else if (k < 66) {
        const path = m.chance(0.5) ? `, ${P()}` : '';
        sql = m.chance(0.7)
          ? `SELECT e.key, e.value, e.type, e.atom, e.fullkey, e.path FROM j, json_each(j.doc${path}) AS e WHERE j.id = ${id}`
          : `SELECT key, value, type FROM json_each(${sq(texts[i])}${path}) ORDER BY key`;
      } else if (k < 72) {
        const where = m.pick(["type NOT IN ('object', 'array')", "type = 'text'", 'atom IS NOT NULL', "type IN ('integer', 'real')", '1']);
        sql = `SELECT fullkey, type, atom FROM json_tree((SELECT doc ${row})${m.chance(0.3) ? `, ${P()}` : ''}) WHERE ${where}`;
      } else if (k < 78) sql = `SELECT json_array_length(doc${m.chance(0.6) ? `, ${P()}` : ''}), json_type(doc) ${row}`;
      else if (k < 84) {
        // json_valid is strict, so any damage is fair; json() only gets valid text with extra whitespace.
        sql = m.chance(0.6)
          ? `SELECT json_valid(${sq(corruptJson(m, texts[i]))}), json_valid(${sq(corruptJson(m, texts[i]))})`
          : `SELECT json(${sq(` ${texts[i].replace(/,"/g, ' ,\n "').replace(/":/g, '" : ').replace(/\[/g, '[ ')} `)})`;
      } else if (k < 88) {
        const patch = JSON.stringify(jsonDoc(m));
        sql = `SELECT json_patch(doc, ${sq(patch)}) ${row}`;
      } else if (k < 93) {
        const vals = Array.from({ length: m.int(1, 4) }, () => jsonSqlValue(m));
        sql = m.pick([
          () => `SELECT json_array(${vals.join(', ')})`,
          () => `SELECT json_object(${vals.map((v, n) => `'k${n}', ${v}`).join(', ')})`,
          () => `SELECT json_quote(${vals[0]})`,
          () => `SELECT json_array(doc ->> ${arrowRhs(m, doc)}, json_quote(doc -> ${arrowRhs(m, doc)})) ${row}`,
        ])();
      } else {
        const path = jsonPath(m, doc);
        sql = m.pick([
          () => `SELECT id, json_type(doc, ${sq(path)}) FROM j ORDER BY id`,
          () => `SELECT count(*), count(json_extract(doc, ${sq(path)})) FROM j`,
          () => `SELECT id FROM j WHERE doc ->> ${sq(path)} IS NOT NULL ORDER BY id`,
          () => `SELECT json_type(doc, ${sq(path)}) AS t, count(*) FROM j GROUP BY t ORDER BY t`,
        ])();
      }
      if (seen.has(sql) || sql.length > 1500) continue;
      seen.add(sql);
      checks.push(sql);
    }
    groups.push({ name: groupName('gen-json', gi), setup, checks });
  }
  return groups;
}

function jsonAggGroup(perGroup) {
  const m = maker(SEED + 11);
  const words = ['red', 'green', 'blue', 'x', 'y', "o'k"];
  const rows = [];
  for (let i = 1; i <= 30; i++) {
    const tags = shuffled(m, words).slice(0, m.int(0, 3));
    rows.push(`(${i}, ${m.chance(0.1) ? 'NULL' : sq(m.pick(['a', 'b', 'c']))}, 'n${pad2(i)}', ${m.chance(0.15) ? 'NULL' : m.int(-5, 30)}, ${m.chance(0.1) ? 'NULL' : String(m.int(-40, 40) / 8).replace(/^(-?\d+)$/, '$1.0')}, ${sq(JSON.stringify(tags))})`);
  }
  const setup = ['CREATE TABLE s (id INTEGER PRIMARY KEY, cat TEXT, name TEXT, v INTEGER, r REAL, tags TEXT)', `INSERT INTO s VALUES ${rows.join(', ')}`];
  const vals = ['v', 'r', 'name', 'id', 'cat', 'v * 2', "name || '!'", 'json(tags)', 'tags', 'json_object(name, v)', 'v > 10', 'json_array(v, r)'];
  const orders = ['id', 'id DESC', 'v, id', 'name DESC', 'r DESC, id'];
  const filters = ['v > 5', 'cat IS NOT NULL', 'r < 0', "name > 'n15'", 'json_array_length(tags) > 1'];
  const checks = [];
  const seen = new Set();
  while (checks.length < perGroup) {
    const v = m.pick(vals);
    const o = m.pick(orders);
    const w = m.chance(0.4) ? ` WHERE ${m.pick(filters)}` : '';
    const f = m.chance(0.25) ? ` FILTER (WHERE ${m.pick(filters)})` : '';
    const sql = m.pick([
      () => `SELECT cat, json_group_array(${v} ORDER BY ${o})${f} FROM s${w} GROUP BY cat ORDER BY cat`,
      () => `SELECT json_group_array(${v} ORDER BY ${o})${f} FROM s${w}`,
      () => `SELECT json_group_object(name, ${v} ORDER BY ${o})${f} FROM s${w}`,
      () => `SELECT cat, json_group_object(name, ${v} ORDER BY ${o}) FROM s${w} GROUP BY cat HAVING count(*) > ${m.int(0, 8)} ORDER BY cat`,
      () => `SELECT json_object('cat', cat, 'n', count(*), 'sum', sum(v), 'names', json_group_array(name ORDER BY ${o})) FROM s${w} GROUP BY cat ORDER BY cat`,
      () => `SELECT id, json_group_array(${v}) OVER (PARTITION BY cat ORDER BY ${o.includes('id') ? o : `${o}, id`} ROWS BETWEEN ${m.int(0, 2)} PRECEDING AND ${m.pick(['CURRENT ROW', '1 FOLLOWING'])}) FROM s ORDER BY id`,
      () => `SELECT id, json_group_object(name, ${v}) OVER (ORDER BY id ROWS ${m.int(1, 3)} PRECEDING) FROM s${w} ORDER BY id`,
      () => `SELECT e.value, count(*), json_group_array(s.id ORDER BY s.id) FROM s, json_each(s.tags) AS e${w.replace('WHERE', 'WHERE')} GROUP BY e.value ORDER BY e.value`,
      () => `SELECT s.id, json_group_array(e.value ORDER BY e.key DESC) FROM s JOIN json_each(s.tags) AS e${w} GROUP BY s.id ORDER BY s.id`,
      () => `SELECT cat, sum(json_array_length(tags)), json_group_array(DISTINCT e.value ORDER BY e.value) FROM s, json_each(s.tags) e${w} GROUP BY cat ORDER BY cat`,
      () => `SELECT json_group_array(x ORDER BY x) FROM (SELECT ${m.pick(['v', 'cat', 'r'])} AS x FROM s${w} GROUP BY 1)`,
      () => `SELECT name FROM s WHERE ${m.pick(['EXISTS', 'NOT EXISTS'])} (SELECT 1 FROM json_each(s.tags) WHERE value = ${sq(m.pick(words))})${w.replace(' WHERE', ' AND')} ORDER BY name`,
    ])();
    if (seen.has(sql)) continue;
    seen.add(sql);
    checks.push(sql);
  }
  return { name: 'gen-jsonagg', setup, checks };
}

// -- date and time --

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

function timeValue(m) {
  const y = m.int(1850, 2150);
  const mo = m.int(1, 12);
  const d = m.int(1, mo === 2 && leap(y) ? 29 : MONTH_DAYS[mo - 1]);
  const date = `${String(y).padStart(4, '0')}-${pad2(mo)}-${pad2(d)}`;
  const hm = `${pad2(m.int(0, 23))}:${pad2(m.int(0, 59))}`;
  const s = pad2(m.int(0, 59));
  const ms = String(m.int(0, 999)).padStart(3, '0');
  const tz = () => (m.chance(0.15) ? m.pick(['Z', `+${pad2(m.int(0, 13))}:${m.pick(['00', '30'])}`, `-${pad2(m.int(0, 11))}:00`]) : '');
  return m.pick([
    () => sq(date),
    () => sq(date),
    () => sq(`${date} ${hm}${tz()}`),
    () => sq(`${date} ${hm}:${s}${tz()}`),
    () => sq(`${date}T${hm}:${s}${tz()}`),
    () => sq(`${date} ${hm}:${s}.${ms}${tz()}`),
    () => sq(`${hm}${m.chance(0.5) ? `:${s}` : ''}`),
    () => String(m.int(2396759, 2506330) + m.int(0, 7) / 8),
    () => sq(String(m.int(2396759, 2506330) + 0.5)),
  ])();
}

function dateModifiers(m, n) {
  const mods = [];
  for (let i = 0; i < n; i++) {
    const sign = m.pick(['+', '-', '']);
    mods.push(m.pick([
      () => `${sign}${m.int(0, 3000)}${m.pick(['', '', '.5', '.25'])} days`,
      () => `${sign}${m.int(0, 500)}${m.pick(['', '.5'])} hours`,
      () => `${sign}${m.int(0, 10000)} minutes`,
      () => `${sign}${m.int(0, 100000)}${m.pick(['', '.5', '.125'])} seconds`,
      () => `${sign}${m.int(0, 40)} months`,
      () => `${sign}${m.int(0, 40)} years`,
      () => `${sign}1 ${m.pick(['day', 'hour', 'minute', 'second', 'month', 'year'])}`,
      () => m.pick(['start of month', 'start of year', 'start of day']),
      () => `weekday ${m.int(0, 6)}`,
      () => `${m.pick(['+', '-'])}${pad2(m.int(0, 23))}:${pad2(m.int(0, 59))}${m.chance(0.3) ? `:${pad2(m.int(0, 59))}` : ''}`,
      () => `${m.pick(['+', '-'])}${String(m.int(0, 30)).padStart(4, '0')}-${pad2(m.int(0, 11))}-${pad2(m.int(0, 30))}${m.chance(0.3) ? ` ${pad2(m.int(0, 23))}:${pad2(m.int(0, 59))}` : ''}`,
      () => m.pick(['ceiling', 'floor', 'subsec', 'subsecond']),
      () => m.pick(['bogus', '+1 fortnight', 'start of week', 'weekday 7', '+ days']),
    ])());
  }
  return mods;
}

const STRFTIME = ['%d', '%e', '%f', '%F', '%G', '%g', '%H', '%I', '%j', '%k', '%l', '%m', '%M', '%p', '%P', '%R', '%s', '%S', '%T', '%u', '%U', '%V', '%w', '%W', '%Y', '%%'];

function dateCall(m) {
  const t = timeValue(m);
  const num = /^\d/.test(t);
  const lead = num && m.chance(0.25) ? [m.pick(['julianday', 'auto'])] : [];
  const mods = [...lead, ...dateModifiers(m, m.int(0, 4))].map(sq);
  const args = [t, ...mods].join(', ');
  return m.pick([
    () => `date(${args})`,
    () => `time(${args})`,
    () => `datetime(${args})`,
    () => `datetime(${args})`,
    () => `julianday(${args})`,
    () => `unixepoch(${args})`,
    () => `strftime(${sq(shuffled(m, STRFTIME).slice(0, m.int(1, 4)).join(m.pick(['-', ' ', ':', '/', 'T', ' x '])))}, ${args})`,
    () => `timediff(${t}, ${timeValue(m)})`,
  ])();
}

function unixCall(m) {
  const secs = m.int(-3786825600, 7258118400) + m.pick([0, 0, 0, 0.5, 0.25]);
  const mods = ['unixepoch', ...dateModifiers(m, m.int(0, 2))].map(sq).join(', ');
  return m.pick([
    () => `datetime(${secs}, ${mods})`,
    () => `date(${secs}, ${mods})`,
    () => `unixepoch(${secs}, ${mods})`,
    () => `strftime('%Y-%m-%d %H:%M:%f %s', ${secs}, ${mods})`,
    () => `datetime(${secs}, 'auto')`,
  ])();
}

function dateGroups(count, perGroup) {
  const m = maker(SEED + 12);
  const groups = [];
  for (let gi = 0; gi < count; gi++) {
    const rows = Array.from({ length: 12 }, (_, i) => `(${i + 1}, ${m.chance(0.1) ? 'NULL' : timeValue(m).replace(/^(\d.*)$/, "'$1'")}, ${m.int(-400, 400)})`);
    const setup = ['CREATE TABLE ev (id INTEGER PRIMARY KEY, at TEXT, n INTEGER)', `INSERT INTO ev VALUES ${rows.join(', ')}`];
    const checks = [];
    const seen = new Set();
    while (checks.length < perGroup) {
      const k = m.int(0, 99);
      let sql;
      if (k < 62) sql = `SELECT ${Array.from({ length: m.int(1, 3) }, () => dateCall(m)).join(', ')}`;
      else if (k < 74) sql = `SELECT ${unixCall(m)}`;
      else {
        const mods = dateModifiers(m, m.int(0, 2)).map(sq);
        const tail = mods.length ? `, ${mods.join(', ')}` : '';
        sql = m.pick([
          () => `SELECT id, date(at, n || ' days'), datetime(at, n || ' hours') FROM ev ORDER BY id`,
          () => `SELECT id, datetime(at${tail}) FROM ev ORDER BY id`,
          () => `SELECT id, strftime(${sq(shuffled(m, STRFTIME).slice(0, 2).join('|'))}, at${tail}) FROM ev ORDER BY id`,
          () => `SELECT id FROM ev WHERE date(at${tail}) ${m.pick(['<', '>', '>='])} ${sq(`${m.int(1900, 2100)}-06-01`)} ORDER BY id`,
          () => `SELECT strftime('%Y', at) AS y, count(*) FROM ev GROUP BY y ORDER BY y`,
          () => `SELECT id, unixepoch(at) - unixepoch(at${tail}) FROM ev ORDER BY id`,
          () => `SELECT id, timediff(at, ${timeValue(m)}) FROM ev ORDER BY id`,
          () => `SELECT id, julianday(at${tail}) - julianday('2000-01-01') FROM ev ORDER BY id`,
          () => `SELECT max(date(at)), min(time(at)), count(DISTINCT strftime('%w', at)) FROM ev`,
        ])();
      }
      if (seen.has(sql)) continue;
      seen.add(sql);
      checks.push(sql);
    }
    groups.push({ name: groupName('gen-date', gi), setup, checks });
  }
  return groups;
}

// -- printf --

function printfReal(m, maxIntDigits) {
  // A real with at most maxIntDigits digits before the point and a short exact-in-decimal tail.
  const int = m.int(0, 10 ** m.int(0, maxIntDigits) - 1);
  const frac = m.pick([0, 0.5, 0.25, 0.125, 0.75, 0.1, 0.2, 0.05, 0.001, 0.333, 0.6789, 0.015625]);
  const v = (m.chance(0.3) ? -1 : 1) * (int + frac);
  return Number.isInteger(v) ? `${v}.0` : String(v);
}

function printfSpec(m) {
  // Returns [spec, value].
  const conv = m.pick(['d', 'd', 'i', 'u', 'f', 'f', 'e', 'E', 'g', 'G', 'x', 'X', 'o', 'c', 's', 's', 'z', 'q', 'Q', 'w']);
  const flagSet = {
    d: '-+ 0,', i: '-+ 0,', u: '-0,', f: '-+ 0#!', e: '-+ 0#', E: '-+ 0#', g: '-+ 0#!', G: '-+ 0#',
    x: '-0#', X: '-0#', o: '-0#', c: '-', s: '-', z: '-', q: '-', Q: '-', w: '-',
  }[conv];
  let flags = '';
  for (const f of flagSet) if (m.chance(0.18)) flags += f;
  if ((flags.includes('-') || flags.includes(',')) && flags.includes('0')) flags = flags.replace('0', '');
  const starW = m.chance(0.08);
  const width = starW ? '*' : m.chance(0.45) ? String(m.int(1, 20)) : '';
  let precision = '';
  let value;
  const starP = m.chance(0.06);
  if ('fFeEgG'.includes(conv)) {
    const sig = conv === 'f' ? null : m.int(0, conv === 'g' || conv === 'G' ? 15 : 14);
    if (conv === 'f') {
      const intDigits = m.int(0, 9);
      const p = m.int(0, 15 - Math.max(intDigits, 1));
      if (m.chance(0.8)) precision = `.${p}`;
      else if (p < 6) precision = '';
      else precision = '.6';
      value = printfReal(m, intDigits);
    } else {
      if (m.chance(0.8)) precision = `.${sig}`;
      value = m.pick([() => printfReal(m, 8), () => `${m.int(1, 999)}e${m.int(-30, 30)}`, () => String(m.int(-99999, 99999)), () => "'2.5'", () => 'NULL'])();
    }
  } else if ('diu'.includes(conv)) {
    if (m.chance(0.2)) precision = `.${m.int(0, 12)}`;
    value = m.pick([() => String(m.int(-1000, 1000)), () => String(m.int(-2e9, 2e9) * 1000 + m.int(0, 999)), () => printfReal(m, 4), () => sq(`${m.int(-99, 99)}${m.pick(['', 'abc', '.9'])}`), () => 'NULL'])();
    if (conv === 'u') value = m.pick([String(m.int(0, 100000)), String(-m.int(1, 100))]);
  } else if ('xXo'.includes(conv)) {
    value = m.pick([() => String(m.int(0, 70000)), () => String(-m.int(1, 1000)), () => `0x${m.int(0, 0xffff).toString(16)}${m.pick(['', 'ffff0000'])}`])();
  } else if (conv === 'c') {
    value = m.pick(["'abc'", "'Z'", "'q'", '65', '7.5', "'!x'"]);
  } else {
    if (m.chance(0.3)) precision = `.${m.int(0, 8)}`;
    value = m.pick(["'hello'", "'it''s'", "''", "'a\"b'", "'Hello World'", '42', '2.5', 'NULL', "'x y z'", "'%d'"]);
  }
  if (starP && precision) precision = '.*';
  const spec = `%${flags}${width}${precision}${conv}`;
  const args = [];
  if (width === '*') args.push(String(m.int(-12, 20)));
  if (precision === '.*') args.push(String(m.int(0, 'fF'.includes(conv) ? 5 : 8)));
  args.push(value);
  return [spec, args];
}

function printfGroups(count, perGroup) {
  const m = maker(SEED + 13);
  const groups = [];
  const lits = ['', '', ' ', '[', ']', '|', 'x=', ': ', '%%', ' and ', '-', '100%% '];
  for (let gi = 0; gi < count; gi++) {
    const rows = Array.from({ length: 8 }, (_, i) => `(${i + 1}, ${sq(m.pick(['apple', 'kiwi', 'fig', "o'neil", 'banana split', '']))}, ${printfReal(m, 5)}, ${m.int(-100000, 100000)})`);
    const setup = ['CREATE TABLE pf (id INTEGER PRIMARY KEY, name TEXT, amount REAL, qty INTEGER)', `INSERT INTO pf VALUES ${rows.join(', ')}`];
    const checks = [];
    const seen = new Set();
    while (checks.length < perGroup) {
      let sql;
      if (m.chance(0.85)) {
        const n = m.int(1, 3);
        let fmt = m.pick(lits);
        const args = [];
        for (let i = 0; i < n; i++) {
          const [spec, a] = printfSpec(m);
          fmt += spec + m.pick(lits);
          args.push(...a);
        }
        const fn = m.chance(0.15) ? 'format' : 'printf';
        sql = `SELECT ${fn}(${sq(fmt)}, ${args.join(', ')})`;
      } else {
        sql = m.pick([
          () => `SELECT id, printf('%-12s|%${m.int(6, 14)}.${m.int(0, 4)}f|%${m.pick(['', ',', '+'])}${m.int(0, 9)}d', name, amount, qty) FROM pf ORDER BY id`,
          () => `SELECT printf('%${m.pick(['', '-', '0'])}${m.int(0, 12)}${m.pick(['x', 'o', 'd', 'X'])}', qty) FROM pf ORDER BY id`,
          () => `SELECT printf('%.${m.int(0, 6)}e', amount), printf('%.${m.int(1, 8)}g', amount) FROM pf ORDER BY id`,
          () => `SELECT name FROM pf WHERE printf('%.${m.int(0, 2)}f', amount) LIKE '%.${m.int(0, 9)}%' ORDER BY id`,
          () => `SELECT printf('%q', name), printf('%Q', name), printf('%w', name) FROM pf ORDER BY id`,
          () => `SELECT format('%${m.int(1, 15)}.${m.int(0, 5)}s|', name) FROM pf ORDER BY id`,
        ])();
      }
      if (seen.has(sql)) continue;
      seen.add(sql);
      checks.push(sql);
    }
    groups.push({ name: groupName('gen-printf', gi), setup, checks });
  }
  return groups;
}

// -- math functions --

function mathGroup(perGroup) {
  const m = maker(SEED + 14);
  const arg = () => m.pick([
    () => String(m.int(-10, 10)),
    () => realLiteral(m),
    () => String(m.int(1, 99) / 100),
    () => m.pick(['0', '1', '-1', '0.5', '-0.5', '2', 'pi()', 'pi() / 2', 'pi() / 4', "'2.5'", "'x'", 'NULL', '1e-3', '100']),
  ])();
  const small = () => m.pick([String(m.int(-6, 6)), String(m.int(-12, 12) / 4), '0.5', String(m.int(-6, 6)), m.chance(0.2) ? 'NULL' : '1.5']);
  const unary = ['acos', 'acosh', 'asin', 'asinh', 'atan', 'ceil', 'ceiling', 'cos', 'cosh', 'degrees', 'floor', 'ln', 'log', 'log10', 'log2', 'radians', 'sin', 'sinh', 'sqrt', 'tan', 'tanh', 'trunc', 'atanh'];
  // Functions get literal arguments, or (outer functions that do not magnify errors) one function of literals,
  // so the 1e-9 relative tolerance always covers the last-bit differences between math libraries.
  const call = () => m.pick([
    () => `${m.pick(unary)}(${arg()})`,
    () => `${m.pick(unary)}(${arg()})`,
    () => `exp(${small()})`,
    () => `${m.pick(['pow', 'power'])}(${m.pick([arg(), String(m.int(-5, 12))])}, ${small()})`,
    () => `atan2(${arg()}, ${arg()})`,
    () => `mod(${arg()}, ${m.pick([arg(), String(m.int(-7, 7))])})`,
    () => `log(${m.pick(['2', '10', '3', '0.5', '1', '-2', 'NULL'])}, ${arg()})`,
  ])();
  function expr() {
    return m.pick([
      call,
      call,
      () => `${m.pick(['sqrt', 'atan', 'degrees', 'radians', 'asinh', 'tanh'])}(${call()})`,
      () => `${call()} * ${arg()}`,
      () => `round(${m.pick(['sqrt', 'ln', 'exp', 'cos'])}(${arg()}) * 1000) / 1000`,
    ])();
  }
  const checks = [];
  const seen = new Set();
  const setup = ['CREATE TABLE mt (id INTEGER PRIMARY KEY, x REAL, n INTEGER)',
    `INSERT INTO mt VALUES ${Array.from({ length: 10 }, (_, i) => `(${i + 1}, ${m.chance(0.1) ? 'NULL' : realLiteral(m)}, ${m.int(-8, 8)})`).join(', ')}`];
  while (checks.length < perGroup) {
    const sql = m.chance(0.85)
      ? `SELECT ${Array.from({ length: m.int(1, 3) }, () => expr()).join(', ')}`
      : m.pick([
        () => `SELECT id, ${m.pick(unary)}(x), ${m.pick(unary)}(n) FROM mt ORDER BY id`,
        () => `SELECT id, mod(n, ${m.int(2, 5)}), pow(x, ${m.int(0, 3)}), atan2(n, x) FROM mt ORDER BY id`,
        () => `SELECT sum(${m.pick(unary)}(x)), max(${m.pick(['exp', 'cosh', 'sinh'])}(n / 2.0)), count(sqrt(n)) FROM mt`,
        () => `SELECT id FROM mt WHERE ${m.pick(['floor', 'ceil', 'trunc'])}(x) ${m.pick(['=', '>', '<'])} ${m.int(-5, 5)} ORDER BY id`,
      ])();
    if (seen.has(sql)) continue;
    seen.add(sql);
    checks.push(sql);
  }
  return { name: 'gen-math', setup, checks };
}

// -- bitwise operators and hexadecimal literals --

function int64Literal(m) {
  return m.pick([
    () => String(m.int(-20, 20)),
    () => String(m.int(0, 2 ** 31)),
    () => String(-m.int(0, 2 ** 31)),
    () => `0x${m.int(0, 0xff).toString(16)}`,
    () => `0x${Array.from({ length: m.int(1, 16) }, () => '0123456789abcdefABCDEF'[m.int(0, 21)]).join('')}`,
    () => m.pick(['9223372036854775807', '-9223372036854775808', '0x7fffffffffffffff', '0x8000000000000000', '0xffffffffffffffff', '4611686018427387904', '-4611686018427387905']),
    () => `${m.int(1, 9)}${Array.from({ length: m.int(8, 17) }, () => m.int(0, 9)).join('')}`.slice(0, 18),
    () => m.pick(['NULL', "'12'", "'0x10'", '2.5', '-3.75', "'7abc'", "'x'"]),
  ])();
}

function bitGroups(count, perGroup) {
  const m = maker(SEED + 15);
  const groups = [];
  for (let gi = 0; gi < count; gi++) {
    function expr(d, top = false) {
      if (d <= 0 || (!top && m.chance(0.2))) return int64Literal(m);
      return m.pick([
        () => `${expr(d - 1)} & ${expr(d - 1)}`,
        () => `${expr(d - 1)} | ${expr(d - 1)}`,
        () => `~${expr(d - 1)}`,
        () => `(${expr(d - 1)}) << ${m.chance(0.85) ? m.int(0, 64) : m.int(-70, 70)}`,
        () => `(${expr(d - 1)}) >> ${m.chance(0.85) ? m.int(0, 64) : m.int(-70, 70)}`,
        () => `(${expr(d - 1)})`,
        () => `(${expr(d - 1)} & ${m.int(0, 255)}) ${m.pick(['+', '-', '*'])} ${m.int(-9, 9)}`,
        () => `${m.int(0, 50)} ${m.pick(['+', '-', '*'])} ${m.int(0, 9)} ${m.pick(['&', '|', '<<', '>>'])} ${m.int(0, 9)}`,
        () => `${expr(d - 1)} ${m.pick(['=', '<', '>', '<>'])} ${expr(d - 1)}`,
      ])();
    }
    const rows = Array.from({ length: 10 }, (_, i) => `(${i + 1}, ${int64Literal(m).replace(/^'.*'$|^-?\d+\.\d+$/, '5')}, ${m.int(0, 70)})`);
    const setup = ['CREATE TABLE bt (id INTEGER PRIMARY KEY, v INTEGER, s INTEGER)', `INSERT INTO bt VALUES ${rows.join(', ')}`];
    const checks = [];
    const seen = new Set();
    while (checks.length < perGroup) {
      const sql = m.chance(0.85)
        ? `SELECT ${Array.from({ length: m.int(1, 3) }, () => {
          // Often shown through printf or hex, so the 64-bit pattern itself is checked.
          const e = expr(m.int(1, 3), true);
          return m.chance(0.4) ? m.pick([`printf('%x', ${e})`, `printf('%#X', ${e})`, `printf('%o', ${e})`, `printf('%016x', ${e})`, `hex(${e})`]) : e;
        }).join(', ')}`
        : m.pick([
          () => `SELECT id, v & ${int64Literal(m)}, v | ${m.int(0, 255)}, ~v, v << s, v >> s FROM bt ORDER BY id`,
          () => `SELECT id FROM bt WHERE v & ${1 << m.int(0, 10)} ORDER BY id`,
          () => `SELECT v & 7 AS k, count(*), sum(s) FROM bt GROUP BY k ORDER BY k`,
          () => `SELECT id, hex(v), printf('%x', v) FROM bt ORDER BY id`,
          () => `SELECT id, v >> 32, v & 0xFFFFFFFF, (v >> 63) & 1, printf('%X', v << ${m.int(1, 40)}) FROM bt ORDER BY id`,
        ])();
      if (seen.has(sql) || sql.length > 600) continue;
      seen.add(sql);
      checks.push(sql);
    }
    groups.push({ name: groupName('gen-bits', gi), setup, checks });
  }
  return groups;
}

// -- CAST and affinity --

function castGroup(perGroup) {
  const m = maker(SEED + 16);
  const texts = ["' 12 '", "'12abc'", "'1e3'", "'-0'", "'0x10'", "'1.50'", "'+5'", "'.5'", "'5.'", "'12.0'", "' -3.25e1 '", "'abc'", "''", "'922337203685477580'",
    "'-922337203685477'", "'1e-2'", "'007'", "'1,5'", "'3 4'", "'-.5e+1'", "'2.5E2x'", "'٣'", "'Infinity'", "'0.1'", "'1e15'", "'1234567890123'"];
  const vals = () => m.pick([() => m.pick(texts), () => String(m.int(-1000, 1000)), () => realLiteral(m), () => 'NULL', () => m.pick(['0.1', '1e15', '-2.5e-3', '123456.75'])])();
  const types = ['INTEGER', 'REAL', 'TEXT', 'NUMERIC', 'INT', 'FLOAT', 'VARCHAR(5)', 'DECIMAL(10,2)', 'BOOLEAN', 'none'];
  const rows = Array.from({ length: 12 }, (_, i) => { const v = vals(); return `(${i + 1}, ${v}, ${v}, ${v}, ${v}, ${v})`; });
  const setup = ['CREATE TABLE af (id INTEGER PRIMARY KEY, i INTEGER, r REAL, t TEXT, n NUMERIC, b)', `INSERT INTO af VALUES ${rows.join(', ')}`];
  const checks = [];
  const seen = new Set();
  while (checks.length < perGroup) {
    const v = vals();
    const sql = m.pick([
      () => `SELECT CAST(${v} AS ${m.pick(types)}), typeof(CAST(${v} AS ${m.pick(types)}))`,
      () => `SELECT CAST(CAST(${v} AS ${m.pick(types)}) AS ${m.pick(['INTEGER', 'REAL', 'NUMERIC'])})`,
      () => `SELECT quote(CAST(${v} AS ${m.pick(['INTEGER', 'NUMERIC', 'TEXT'])})), hex(CAST(${v} AS TEXT))`,
      () => `SELECT ${v} ${m.pick(['=', '<', '>', 'IS'])} CAST(${vals()} AS ${m.pick(types)})`,
      () => `SELECT id, ${m.pick(['i', 'r', 't', 'n', 'b'])}, typeof(${m.pick(['i', 'r', 't', 'n', 'b'])}) FROM af ORDER BY id`,
      () => `SELECT id FROM af WHERE ${m.pick(['i', 'r', 't', 'n', 'b'])} ${m.pick(['=', '<', '>='])} ${vals()} ORDER BY id`,
      () => { const t = m.pick(types); return `SELECT id, CAST(${m.pick(/TEXT|CHAR/.test(t) ? ['i', 't', 'n', 'b'] : ['i', 'r', 't', 'n', 'b'])} AS ${t}) FROM af ORDER BY id`; },
      () => `SELECT typeof(${m.pick(['i', 'r', 't', 'n', 'b'])} + 0), count(*) FROM af GROUP BY 1 ORDER BY 1`,
      () => `SELECT ${m.pick(['i', 'r', 'n', 'b'])} & 3, ${m.pick(['i', 't', 'n'])} | 0 FROM af WHERE id = ${m.int(1, 12)}`,
      () => {
        // 64-bit edges: CAST to INTEGER saturates at the ends of the range.
        const e = m.pick(["'9223372036854775808'", "'-9223372036854775809'", "'9223372036854775807'", '1e19', '-1e19', '9.2e18', "'92233720368547758070'",
          "'9223372036854775807.5'", '0x7FFFFFFFFFFFFFFF', "'0x7FFFFFFFFFFFFFFF'", '0xFFFFFFFFFFFFFFFF', '9223372036854775807', '-9223372036854775808', "' -9223372036854775808x'"]);
        return `SELECT CAST(${e} AS INTEGER), typeof(CAST(${e} AS NUMERIC)), CAST(${e} AS INTEGER) = ${m.pick(['9223372036854775807', '-9223372036854775808', '0x7FFFFFFFFFFFFFFF', '0x8000000000000000', '-1'])}`;
      },
    ])();
    if (seen.has(sql)) continue;
    seen.add(sql);
    checks.push(sql);
  }
  return { name: 'gen-cast', setup, checks };
}

// -- row values --

function rowValueGroup(perGroup) {
  const m = maker(SEED + 17);
  const cell = () => (m.chance(0.12) ? 'NULL' : String(m.int(0, 4)));
  const rows = Array.from({ length: 30 }, (_, i) => `(${i + 1}, ${cell()}, ${cell()}, ${cell()}, ${sq(m.pick(['a', 'b', 'c']))})`);
  const setup = ['CREATE TABLE rv (id INTEGER PRIMARY KEY, a INTEGER, b INTEGER, c INTEGER, t TEXT)', `INSERT INTO rv VALUES ${rows.join(', ')}`,
    'CREATE TABLE rw (x INTEGER, y INTEGER)', `INSERT INTO rw VALUES ${Array.from({ length: 6 }, () => `(${cell()}, ${cell()})`).join(', ')}`];
  const ops = ['=', '==', '<>', '!=', '<', '<=', '>', '>=', 'IS', 'IS NOT'];
  const tuple = (n) => `(${Array.from({ length: n }, () => (m.chance(0.1) ? 'NULL' : String(m.int(0, 4)))).join(', ')})`;
  const cols = (n) => `(${['a', 'b', 'c'].slice(0, n).join(', ')})`;
  const checks = [];
  const seen = new Set();
  while (checks.length < perGroup) {
    const n = m.int(2, 3);
    const sql = m.pick([
      () => `SELECT id FROM rv WHERE ${cols(n)} ${m.pick(ops)} ${tuple(n)} ORDER BY id`,
      () => `SELECT id FROM rv WHERE ${cols(n)} ${m.pick(['BETWEEN', 'NOT BETWEEN'])} ${tuple(n)} AND ${tuple(n)} ORDER BY id`,
      () => `SELECT id FROM rv WHERE ${cols(n)} ${m.pick(['IN', 'NOT IN'])} (${Array.from({ length: m.int(1, 4) }, () => tuple(n)).join(', ')}) ORDER BY id`,
      () => `SELECT id FROM rv WHERE ${cols(n)} ${m.pick(['IN', 'NOT IN'])} (VALUES ${Array.from({ length: m.int(1, 3) }, () => tuple(n)).join(', ')}) ORDER BY id`,
      () => `SELECT id FROM rv WHERE (a, b) ${m.pick(['IN', 'NOT IN'])} (SELECT x, y FROM rw${m.chance(0.5) ? ' WHERE x IS NOT NULL' : ''}) ORDER BY id`,
      () => `SELECT id FROM rv WHERE (a, b) ${m.pick(ops)} (SELECT x, y FROM rw ORDER BY x, y LIMIT 1${m.chance(0.3) ? ' OFFSET 2' : ''}) ORDER BY id`,
      () => `SELECT ${tuple(n)} ${m.pick(ops)} ${tuple(n)}, ${tuple(n)} ${m.pick(ops)} ${tuple(n)}, ${tuple(2)} IN (${tuple(2)}, ${tuple(2)})`,
      () => `SELECT id, ${cols(n)} ${m.pick(ops)} ${tuple(n)} FROM rv WHERE id <= ${m.int(5, 30)} ORDER BY id`,
      () => `SELECT t, count(*) FROM rv WHERE (t, a) ${m.pick(['<', '>=', '='])} (${sq(m.pick(['a', 'b', 'c']))}, ${m.int(0, 4)}) GROUP BY t ORDER BY t`,
      () => `SELECT count(*) FROM rv r1 JOIN rv r2 ON (r1.a, r1.b) ${m.pick(['=', '<'])} (r2.b, r2.c) AND r1.id < r2.id`,
    ])();
    if (seen.has(sql)) continue;
    seen.add(sql);
    checks.push(sql);
  }
  return { name: 'gen-rowval', setup, checks };
}

// -- window frames: GROUPS, EXCLUDE, percent_rank, cume_dist --

function frameGroup(perGroup) {
  const m = maker(SEED + 18);
  const rows = Array.from({ length: 24 }, (_, i) => `(${i + 1}, ${sq(m.pick(['p', 'q', 'r']))}, ${m.chance(0.1) ? 'NULL' : m.int(0, 8)}, ${m.int(-20, 20)})`);
  const setup = ['CREATE TABLE fr (id INTEGER PRIMARY KEY, grp TEXT, k INTEGER, v INTEGER)', `INSERT INTO fr VALUES ${rows.join(', ')}`];
  const bound = (start) => {
    const n = m.int(0, 3);
    return start
      ? m.pick(['UNBOUNDED PRECEDING', `${n} PRECEDING`, 'CURRENT ROW', `${n} FOLLOWING`])
      : m.pick(['UNBOUNDED FOLLOWING', `${n} PRECEDING`, 'CURRENT ROW', `${n} FOLLOWING`]);
  };
  const rank = { 'UNBOUNDED PRECEDING': 0, PRECEDING: 1, 'CURRENT ROW': 2, FOLLOWING: 3, 'UNBOUNDED FOLLOWING': 4 };
  const kind = (b) => (b.endsWith(' PRECEDING') && !b.startsWith('UNB') ? 'PRECEDING' : b.endsWith(' FOLLOWING') && !b.startsWith('UNB') ? 'FOLLOWING' : b);
  const checks = [];
  const seen = new Set();
  while (checks.length < perGroup) {
    const unit = m.pick(['ROWS', 'RANGE', 'GROUPS', 'GROUPS']);
    let a = bound(true);
    let b = bound(false);
    while (rank[kind(a)] > rank[kind(b)] && m.chance(0.95)) {
      a = bound(true);
      b = bound(false);
    }
    const startOnly = m.chance(0.2) && !a.includes('FOLLOWING');
    const frame = `${unit} ${startOnly ? a : `BETWEEN ${a} AND ${b}`}${m.chance(0.5) ? ` EXCLUDE ${m.pick(['NO OTHERS', 'CURRENT ROW', 'GROUP', 'TIES'])}` : ''}`;
    const part = m.chance(0.5) ? 'PARTITION BY grp ' : '';
    const order = unit === 'ROWS' ? m.pick(['k, id', 'v, id', 'k DESC, id', 'id']) : m.pick(['k', 'v', 'k DESC', 'k NULLS LAST']);
    const f = m.pick(['sum(v)', 'count(*)', 'min(v)', 'max(v)', 'count(k)', 'total(k)', 'sum(k)', 'avg(v)', 'max(id)']);
    const sql = m.chance(0.8)
      ? `SELECT id, ${f} OVER (${part}ORDER BY ${order} ${frame}) FROM fr ORDER BY id`
      : m.pick([
        () => `SELECT id, percent_rank() OVER (${part}ORDER BY ${m.pick(['k', 'v', 'k DESC', 'k, v'])}), cume_dist() OVER (${part}ORDER BY ${m.pick(['k', 'v', 'grp'])}) FROM fr ORDER BY id`,
        () => `SELECT grp, k, cume_dist() OVER w, percent_rank() OVER w FROM fr WHERE k IS NOT NULL WINDOW w AS (PARTITION BY grp ORDER BY k) ORDER BY grp, k, id`,
        () => `SELECT id, json_group_array(id) OVER (ORDER BY id ${frame.replace(/^\w+/, 'ROWS')}) FROM fr ORDER BY id`,
        () => `SELECT id, group_concat(id, '.') OVER (${part}ORDER BY k, id ${frame.replace(/^\w+/, m.pick(['ROWS', 'GROUPS']))}) FROM fr ORDER BY id`,
      ])();
    if (seen.has(sql)) continue;
    seen.add(sql);
    checks.push(sql);
  }
  return { name: 'gen-frames', setup, checks };
}

// -- DML sequences: UPSERT, RETURNING, triggers, foreign-key actions, generated columns, savepoints --

function dmlGroups(count, perGroup) {
  const m = maker(SEED + 19);
  const groups = [];
  const actions = ['CASCADE', 'SET NULL', 'RESTRICT', 'NO ACTION', 'SET DEFAULT'];
  for (let gi = 0; gi < count; gi++) {
    const onDel = m.pick(actions);
    const onUpd = m.pick(actions);
    const guard = m.pick(['ABORT', 'IGNORE', 'FAIL']);
    const setup = [
      'PRAGMA foreign_keys = ON',
      "CREATE TABLE p (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, n INTEGER NOT NULL DEFAULT 0, label TEXT AS (name || ':' || n))",
      `CREATE TABLE c (id INTEGER PRIMARY KEY AUTOINCREMENT, pid INTEGER DEFAULT 1 REFERENCES p (id) ON DELETE ${onDel} ON UPDATE ${onUpd}, v INTEGER CHECK (v < 1000), note TEXT, big INTEGER AS (v > 100) STORED)`,
      'CREATE TABLE log (seq INTEGER PRIMARY KEY, msg TEXT)',
      'CREATE TABLE kv (k TEXT PRIMARY KEY, v INTEGER, hits INTEGER NOT NULL DEFAULT 0)',
      "CREATE TRIGGER c_ins AFTER INSERT ON c BEGIN UPDATE p SET n = n + 1 WHERE id = new.pid; INSERT INTO log (msg) VALUES ('+c' || new.id || ':' || coalesce(new.pid, '-')); END",
      "CREATE TRIGGER c_del AFTER DELETE ON c BEGIN UPDATE p SET n = n - 1 WHERE id = old.pid; INSERT INTO log (msg) VALUES ('-c' || old.id); END",
      "CREATE TRIGGER c_upd AFTER UPDATE OF v ON c WHEN new.v IS NOT old.v BEGIN INSERT INTO log (msg) VALUES ('~c' || new.id || ':' || coalesce(old.v, '-') || '>' || coalesce(new.v, '-')); END",
      `CREATE TRIGGER c_guard BEFORE INSERT ON c WHEN new.v < 0 BEGIN SELECT RAISE(${guard === 'IGNORE' ? 'IGNORE' : `${guard}, 'negative'`}); END`,
      "CREATE TRIGGER p_name AFTER UPDATE OF name ON p BEGIN INSERT INTO log (msg) VALUES ('p' || old.id || ':' || old.name || '>' || new.name); END",
      "CREATE TRIGGER kv_del BEFORE DELETE ON kv WHEN old.hits > 2 BEGIN SELECT RAISE(ABORT, 'busy key'); END",
      "INSERT INTO p (id, name) VALUES (1, 'a'), (2, 'b'), (3, 'c'), (4, 'd'), (5, 'e')",
      `INSERT INTO c (pid, v, note) VALUES ${Array.from({ length: 8 }, () => `(${m.int(1, 5)}, ${m.int(0, 150)}, ${m.pick(['NULL', "'x'", "'y'"])})`).join(', ')}`,
    ];
    const checks = [];
    let tx = false;
    const sps = [];
    let cMax = 8;
    const pid = () => (m.chance(0.1) ? 'NULL' : String(m.int(1, 6)));
    const cid = () => m.int(1, cMax + 1);
    const vv = (neg) => String(m.chance(0.1) ? 1000 + m.int(0, 50) : m.chance(neg ? 0.12 : 0) ? -m.int(1, 9) : m.int(0, 200));
    const name = () => sq(m.pick(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'B']));
    const key = () => sq(m.pick(['k1', 'k2', 'k3', 'k4']));
    const snapshots = [
      'SELECT id, name, n, label FROM p ORDER BY id',
      'SELECT id, pid, v, note, big FROM c ORDER BY id',
      'SELECT msg FROM log ORDER BY msg',
      'SELECT k, v, hits FROM kv ORDER BY k',
      'SELECT count(*), max(seq) FROM log',
      'SELECT p.name, count(c.id), sum(c.v) FROM p LEFT JOIN c ON c.pid = p.id GROUP BY p.id ORDER BY p.id',
    ];
    while (checks.length < perGroup) {
      const k = m.int(0, 99);
      let sql;
      if (k < 16) {
        const rows = m.int(1, 3);
        const vals = Array.from({ length: rows }, () => `(${pid()}, ${vv(rows === 1 || guard !== 'FAIL')}${m.chance(0.3) ? `, ${sq(m.pick(['x', 'y', "it's"]))}` : ', NULL'})`);
        cMax += rows;
        sql = `INSERT INTO c (pid, v, note) VALUES ${vals.join(', ')}${m.chance(0.35) ? ` RETURNING ${m.pick(['id', 'id, pid, v', '*', 'id, big, v * 2 AS w'])}` : ''}`;
      } else if (k < 19) {
        cMax += 1;
        sql = `INSERT INTO c (v) VALUES (${vv(false)})`;
      } else if (k < 31) {
        const rows = Array.from({ length: m.int(1, 2) }, () => `(${m.chance(0.3) ? String(m.int(1, 9)) : 'NULL'}, ${name()}, ${m.int(0, 5)})`);
        const action = m.pick([
          'DO NOTHING',
          'DO UPDATE SET n = n + excluded.n',
          'DO UPDATE SET n = excluded.n * 10 WHERE excluded.n > 2',
          "DO UPDATE SET name = name || 'x'",
          'DO UPDATE SET n = p.n + 1, name = lower(excluded.name)',
        ]);
        const target = m.chance(0.85) ? ' (name)' : '';
        sql = `INSERT INTO p (id, name, n) VALUES ${rows.join(', ')} ON CONFLICT${target} ${target ? action : 'DO NOTHING'}${m.chance(0.35) ? ' RETURNING id, name, n, label' : ''}`;
      } else if (k < 35) {
        sql = `INSERT${m.pick([' OR IGNORE', ' OR IGNORE', '', ''])} INTO p (id, name) VALUES (${m.int(1, 8)}, ${name()})`;
      } else if (k < 44) {
        sql = m.pick([
          () => `INSERT INTO kv (k, v) VALUES (${key()}, ${m.int(0, 9)}) ON CONFLICT (k) DO UPDATE SET hits = hits + 1, v = excluded.v + kv.v${m.chance(0.4) ? ' RETURNING k, v, hits' : ''}`,
          () => `INSERT OR REPLACE INTO kv (k, v) VALUES (${key()}, ${m.int(0, 9)})`,
          () => `REPLACE INTO kv (k, v, hits) VALUES (${key()}, ${m.int(0, 9)}, ${m.int(0, 4)})`,
          () => `INSERT INTO kv (k, v) VALUES (${key()}, ${m.int(0, 9)})`,
          () => `DELETE FROM kv WHERE k = ${key()}${m.chance(0.4) ? ' RETURNING *' : ''}`,
          () => `DELETE FROM kv WHERE hits < ${m.int(0, 4)}`,
          () => `UPDATE kv SET hits = hits + ${m.int(1, 2)} WHERE v ${m.pick(['<', '>'])} ${m.int(0, 9)} RETURNING k, hits`,
        ])();
      } else if (k < 56) {
        sql = m.pick([
          () => `UPDATE c SET v = v + ${m.int(-20, 400)} WHERE id = ${cid()}${m.chance(0.3) ? ' RETURNING id, v, big' : ''}`,
          () => `UPDATE c SET v = v ${m.pick(['+', '*'])} ${m.int(1, 3)} WHERE pid = ${m.int(1, 6)}${m.chance(0.3) ? ' RETURNING id, v' : ''}`,
          () => `UPDATE c SET pid = ${pid()} WHERE id = ${cid()}`,
          () => `UPDATE c SET note = upper(coalesce(note, 'n')) WHERE v BETWEEN ${m.int(0, 100)} AND ${m.int(100, 300)}`,
          () => `UPDATE c SET (v, note) = (${m.int(0, 1200)}, 'set') WHERE id = ${cid()}`,
        ])();
      } else if (k < 66) {
        sql = m.pick([
          () => `UPDATE p SET id = ${m.int(1, 9)} WHERE id = ${m.int(1, 7)}`,
          () => `UPDATE p SET name = ${name()} WHERE id = ${m.int(1, 7)}${m.chance(0.4) ? ' RETURNING label' : ''}`,
          () => `DELETE FROM p WHERE id = ${m.int(1, 7)}${m.chance(0.3) ? ' RETURNING name' : ''}`,
          () => `DELETE FROM p WHERE n = ${m.int(0, 1)}`,
          () => `UPDATE p SET n = n + cc.v FROM (SELECT pid, count(*) AS v FROM c GROUP BY pid) AS cc WHERE cc.pid = p.id`,
        ])();
      } else if (k < 74) {
        sql = m.pick([
          () => `DELETE FROM c WHERE id = ${cid()}${m.chance(0.4) ? ' RETURNING id, pid' : ''}`,
          () => `DELETE FROM c WHERE v > ${m.int(50, 250)}${m.chance(0.3) ? ' RETURNING id' : ''}`,
          () => `DELETE FROM c WHERE pid IS NULL`,
          () => `DELETE FROM c WHERE (pid, v) ${m.pick(['<', '>', '='])} (${m.int(1, 5)}, ${m.int(0, 200)})`,
        ])();
      } else if (k < 86) {
        sql = m.pick(snapshots);
      } else {
        // transactions and savepoints, kept valid most of the time
        const opts = [];
        if (!tx && !sps.length) opts.push(() => { tx = true; return m.pick(['BEGIN', 'BEGIN TRANSACTION', 'BEGIN IMMEDIATE']); });
        if (tx && !sps.length) opts.push(() => { tx = false; return m.pick(['COMMIT', 'END', 'ROLLBACK']); });
        opts.push(() => { const s = `sp${sps.length + 1}`; sps.push(s); return `SAVEPOINT ${s}`; });
        if (sps.length) {
          opts.push(() => {
            const i = m.int(0, sps.length - 1);
            const s = sps[i];
            sps.length = i + 1;
            return `ROLLBACK TO ${s}`;
          });
          opts.push(() => {
            const i = m.int(0, sps.length - 1);
            const s = sps[i];
            sps.splice(i);
            if (i === 0 && !tx) return `RELEASE ${s}`;
            return `RELEASE SAVEPOINT ${s}`;
          });
        }
        if (m.chance(0.05)) opts.push(() => m.pick(['COMMIT', 'RELEASE nosuch', 'ROLLBACK TO nosuch']));
        sql = m.pick(opts)();
        if (/^ROLLBACK$/.test(sql) && sps.length) sps.length = 0;
      }
      checks.push(sql);
    }
    checks.length = perGroup;
    checks.push(...snapshots.slice(0, 4));
    groups.push({ name: groupName('gen-dml', gi), setup, checks });
  }
  return groups;
}

function groups() {
  return [
    ...scalarGroups(8, 50),
    ...whereGroups(5, 40),
    ...groupByGroups(3, 40),
    ...joinGroups(3, 35),
    ...windowGroups(3, 40),
    scaleGroup(),
    // minisql-xl (A93)
    ...jsonGroups(3, 90),
    jsonAggGroup(70),
    ...dateGroups(2, 90),
    ...printfGroups(2, 90),
    mathGroup(80),
    ...bitGroups(2, 80),
    castGroup(80),
    rowValueGroup(80),
    frameGroup(70),
    ...dmlGroups(4, 70),
  ];
}

module.exports = { groups };
