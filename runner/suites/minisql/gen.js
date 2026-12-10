'use strict';
// Generated (seeded) groups of the minisql suite. build.js runs them on SQLite like the hand-written corpus.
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

function groups() {
  return [
    ...scalarGroups(8, 50),
    ...whereGroups(5, 40),
    ...groupByGroups(3, 40),
    ...joinGroups(3, 35),
    ...windowGroups(3, 40),
    scaleGroup(),
  ];
}

module.exports = { groups };
