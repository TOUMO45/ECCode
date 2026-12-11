'use strict';
// Builds the hidden cases of the minisql-xl suite: node build.js
// Reads corpus/*.sql (hand-written) and gen.js (generated, seeded), runs every statement on SQLite (Node's
// built-in node:sqlite, the brief's reference) and writes _hidden/cases.json with SQLite's answers.
//
// Corpus format: statements end with ";" at the end of a line. A CREATE TRIGGER runs on to the ";" after its
// END. "-- use: <name>" adds corpus/_fixtures/<name>.sql as setup. Statements before the line "-- checks" are
// setup (run, not graded); the ones after are graded.
//
// Each statement also runs on a second database with PRAGMA reverse_unordered_selects=ON. A query whose rows
// differ between the two as a multiset is ambiguous (its answer depends on scan order) and is dropped. Row order
// is graded only when the statement has an ORDER BY and both databases give the same order. A statement that
// changes the database (DML, with or without RETURNING, DDL, transactions) can never be dropped: the build fails
// when the two databases disagree on it. Rows from RETURNING are graded as a set.
//
// Values: SQLite's integers are read as BigInt and written to cases.json as exact integer literals; reals are
// always written with a "." or an exponent (2.0, 2.5, 1e+21), so the grader can tell them apart. A query whose
// answer holds an infinite real (JSON cannot carry it) is dropped.
process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DIR = __dirname;

/** The statement without the comments and spaces that start it. */
const stripLead = (sql) => sql.replace(/^(\s+|--[^\n]*(\n|$)|\/\*[\s\S]*?\*\/)+/, '');

/**
 * Splits corpus text into statements: each ends with ";" at the end of a line. A CREATE TRIGGER statement keeps
 * the ";" of its body and ends with the ";" after its END.
 */
function statements(text) {
  const onlyComments = (s) => s.split('\n').every((l) => /^\s*(--.*)?$/.test(l));
  const pieces = [];
  for (const p of text.split(/;[ \t]*\r?\n/)) {
    const last = pieces.length ? pieces[pieces.length - 1] : null;
    if (last !== null && /^CREATE\s+TRIGGER\b/i.test(stripLead(last)) && !/\bEND\s*$/i.test(last)) pieces[pieces.length - 1] = `${last};\n${p}`;
    else pieces.push(p);
  }
  return pieces
    .map((s) => s.split('\n').filter((l, i, ls) => !ls.slice(0, i + 1).every((x) => /^\s*(--.*)?$/.test(x))).join('\n').trim())
    .filter((s) => s && !onlyComments(s));
}

function parseGroup(name, text) {
  const setup = [];
  const checks = [];
  for (const m of text.matchAll(/^-- use: (\S+)/gm)) setup.push(...statements(fs.readFileSync(path.join(DIR, 'corpus', '_fixtures', `${m[1]}.sql`), 'utf8')));
  const i = text.indexOf('\n-- checks');
  const head = i < 0 ? '' : text.slice(0, i);
  const body = i < 0 ? text : text.slice(i + '\n-- checks'.length);
  setup.push(...statements(head + '\n'));
  checks.push(...statements(body + '\n'));
  return { name, setup, checks };
}

// Foreign keys start off, as in SQLite (node:sqlite turns them on unless told otherwise); the brief says so.
function open(reverse) {
  const db = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false });
  if (reverse) db.exec('PRAGMA reverse_unordered_selects = ON');
  return db;
}

/** An INSERT, REPLACE, UPDATE or DELETE (with or without RETURNING). */
const isDml = (sql) => /^(insert|replace|update|delete)\b/i.test(stripLead(sql));

/**
 * Runs one statement; returns {rows} | {changes} | {error}. A statement with result columns is a query (a DML
 * statement with RETURNING too). Integers come back as BigInt. Only INSERT, UPDATE and DELETE report a count:
 * node's run().changes keeps the last DML count after DDL, transaction and PRAGMA statements, which print 0.
 */
function run(db, sql) {
  try {
    const st = db.prepare(sql);
    st.setReadBigInts(true);
    if (st.columns().length > 0) {
      st.setReturnArrays(true);
      return { rows: st.all() };
    }
    const r = st.run();
    return { changes: isDml(sql) ? Number(r.changes) : 0 };
  } catch (e) {
    return { error: e.message };
  }
}

const keyValue = (v) => (typeof v === 'bigint' ? `i${v}` : typeof v === 'number' && !Number.isInteger(v) ? Number(v.toPrecision(9)) : v);
const key = (row) => JSON.stringify(row.map(keyValue));
const finite = (rows) => rows.every((row) => row.every((v) => typeof v !== 'number' || Number.isFinite(v)));
const outcome = (r) => (r.error ? 'error' : r.rows ? `rows ${multiset(r.rows)}` : `changes ${r.changes}`);
const multiset = (rows) => rows.map(key).sort().join('\n');
const sameOrder = (x, y) => x.length === y.length && x.every((row, i) => key(row) === key(y[i]));

/** Top-level words of a statement (outside strings, quoted names, comments and parentheses), with positions. */
function topWords(sql) {
  const words = [];
  let depth = 0;
  for (let i = 0; i < sql.length;) {
    const c = sql[i];
    if (c === "'" || c === '"') {
      const j = sql.indexOf(c, i + 1);
      i = j < 0 ? sql.length : j + 1;
      while (sql[i] === c) { const k = sql.indexOf(c, i + 1); i = k < 0 ? sql.length : k + 1; }
    } else if (c === '-' && sql[i + 1] === '-') {
      const j = sql.indexOf('\n', i);
      i = j < 0 ? sql.length : j + 1;
    } else if (c === '/' && sql[i + 1] === '*') {
      const j = sql.indexOf('*/', i + 2);
      i = j < 0 ? sql.length : j + 2;
    } else if (c === '(') { depth++; i++; } else if (c === ')') { depth--; i++; } else if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < sql.length && /[A-Za-z0-9_]/.test(sql[j])) j++;
      if (depth === 0) words.push({ w: sql.slice(i, j).toUpperCase(), at: i, end: j });
      i = j;
    } else i++;
  }
  return words;
}

/**
 * Variants of a query that break ties at random: ", random()" after the top-level ORDER BY terms, or
 * "ORDER BY random()" before a top-level LIMIT that has no ORDER BY. Returns null when the query has neither.
 * A compound query (UNION ...) cannot order by an expression, so it is wrapped in a subquery first.
 */
function tieBreakVariant(sql) {
  const ws = topWords(sql);
  let ob = -1;
  for (let i = 0; i < ws.length - 1; i++) if (ws[i].w === 'ORDER' && ws[i + 1].w === 'BY') ob = i;
  const limitIdx = ws.findIndex((w, i) => w.w === 'LIMIT' && i > ob);
  const limitAt = limitIdx < 0 ? sql.length : ws[limitIdx].at;
  if (ob < 0) {
    if (limitIdx < 0) return null;
    return [`${sql.slice(0, limitAt)} ORDER BY random() ${sql.slice(limitAt)}`];
  }
  const head = sql.slice(0, ws[ob].at);
  const terms = sql.slice(ws[ob + 1].end, limitAt).trim();
  const tail = sql.slice(limitAt);
  const out = [`${head}ORDER BY ${terms}, random() ${tail}`];
  if (ws.some((w, i) => i < ob && ['UNION', 'INTERSECT', 'EXCEPT'].includes(w.w))) {
    out.push(`SELECT * FROM (${head}) ORDER BY ${terms}, random() ${tail}`);
  }
  return out;
}

const TIE_RUNS = 16;

/**
 * Decides how a query's rows are graded: 'ordered' when its ORDER BY fixes the order, 'set' when it does not,
 * 'ambiguous' when ties change which rows come back (a LIMIT cuts through equal rows), 'unverified' when no
 * tie-breaking variant would run.
 */
function orderMode(db, sql, rows) {
  const variants = tieBreakVariant(sql);
  if (!variants) return hasOrderBy(sql) ? 'unverified' : 'set';
  for (const v of variants) {
    let ok = true;
    let orderDiffers = false;
    for (let i = 0; i < TIE_RUNS; i++) {
      const r = run(db, v);
      if (r.error) { ok = false; break; }
      if (multiset(r.rows) !== multiset(rows)) return 'ambiguous';
      if (!sameOrder(r.rows, rows)) orderDiffers = true;
    }
    if (ok) return hasOrderBy(sql) && !orderDiffers ? 'ordered' : 'set';
  }
  return 'unverified';
}

const hasOrderBy = (sql) => {
  const ws = topWords(sql);
  return ws.some((w, i) => w.w === 'ORDER' && ws[i + 1] && ws[i + 1].w === 'BY');
};

function build(group) {
  const a = open(false);
  const b = open(true);
  const out = { name: group.name, setup: group.setup, checks: [], dropped: [], unverified: [] };
  const changesState = (sql, r) => !r.rows || isDml(sql);
  for (const sql of group.setup) {
    const ra = run(a, sql);
    const rb = run(b, sql);
    if (ra.error) throw new Error(`${group.name}: setup failed: ${ra.error}\n  ${sql.slice(0, 200)}`);
    if (outcome(ra) !== outcome(rb)) throw new Error(`${group.name}: setup depends on scan order\n  ${sql.slice(0, 200)}`);
  }
  for (const sql of group.checks) {
    const ra = run(a, sql);
    const rb = run(b, sql);
    if (changesState(sql, ra) || changesState(sql, rb)) {
      // It changes the database: it cannot be dropped, so the two databases must agree on it.
      if (outcome(ra) !== outcome(rb)) throw new Error(`${group.name}: a statement that changes the database depends on scan order\n  ${sql.slice(0, 200)}`);
      if (ra.rows && !finite(ra.rows)) throw new Error(`${group.name}: RETURNING gives an infinite real\n  ${sql.slice(0, 200)}`);
      if (ra.error) out.checks.push({ sql, expect: { error: true }, sqliteError: ra.error });
      else out.checks.push(ra.rows ? { sql, expect: { rows: ra.rows }, ordered: false } : { sql, expect: ra });
      continue;
    }
    if (!!ra.rows !== !!rb.rows) {
      out.dropped.push(sql);
      continue;
    }
    if (ra.rows && rb.rows) {
      if (!finite(ra.rows)) {
        out.dropped.push(sql);
        continue;
      }
      if (multiset(ra.rows) !== multiset(rb.rows)) {
        out.dropped.push(sql);
        continue;
      }
      const mode = orderMode(a, sql, ra.rows);
      if (mode === 'ambiguous') {
        out.dropped.push(sql);
        continue;
      }
      if (mode === 'unverified') out.unverified.push(sql);
      out.checks.push({ sql, expect: { rows: ra.rows }, ordered: mode === 'ordered' && sameOrder(ra.rows, rb.rows) });
    } else if (ra.error) {
      out.checks.push({ sql, expect: { error: true }, sqliteError: ra.error });
    } else {
      out.checks.push({ sql, expect: ra });
    }
  }
  return out;
}

/** Exact JSON for answers: integers (BigInt) as exact literals, reals always with "." or an exponent. */
function toJson(cases) {
  const value = (v) => {
    if (typeof v === 'bigint') return JSON.rawJSON(String(v));
    if (typeof v === 'number' && Number.isInteger(v) && !/e/.test(String(v))) return JSON.rawJSON(`${v}.0`);
    return v;
  };
  return JSON.stringify(cases, function replacer(k, v) {
    if (k === 'rows' && Array.isArray(v)) return v.map((row) => row.map(value));
    return v;
  });
}

function main() {
  const groups = [];
  const files = fs.readdirSync(path.join(DIR, 'corpus')).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) groups.push(parseGroup(f.replace(/\.sql$/, ''), fs.readFileSync(path.join(DIR, 'corpus', f), 'utf8')));
  groups.push(...require('./gen').groups());
  const built = groups.map(build);
  let checks = 0;
  for (const g of built) {
    checks += g.checks.length;
    const errors = g.checks.filter((c) => c.expect.error).length;
    console.log(`${g.name.padEnd(28)} ${String(g.checks.length).padStart(4)} checks, ${String(errors).padStart(3)} errors${g.dropped.length ? `, ${g.dropped.length} dropped (ambiguous or not finite)` : ''}`);
  }
  console.log(`total: ${built.length} groups, ${checks} checks`);
  const outFile = path.join(DIR, '_hidden', 'cases.json');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, toJson({ sqlite: open(false).prepare('select sqlite_version() v').get().v, groups: built.map(({ dropped, unverified, ...g }) => g) }));
  if (process.argv.includes('--show-errors')) {
    for (const g of built) for (const c of g.checks) if (c.expect.error) console.log(`[${g.name}] ${c.sqliteError} :: ${c.sql.replace(/\s+/g, ' ').slice(0, 140)}`);
  }
  if (process.argv.includes('--show-dropped')) {
    for (const g of built) for (const s of g.dropped) console.log(`[${g.name}] dropped :: ${s.replace(/\s+/g, ' ').slice(0, 160)}`);
  }
  for (const g of built) for (const s of g.unverified) console.log(`[${g.name}] UNVERIFIED order :: ${s.replace(/\s+/g, ' ').slice(0, 160)}`);
  if (process.argv.includes('--show-unordered')) {
    for (const g of built) for (const c of g.checks) if (c.expect.rows && !c.ordered && hasOrderBy(c.sql)) console.log(`[${g.name}] graded as a set :: ${c.sql.replace(/\s+/g, ' ').slice(0, 160)}`);
  }
}

if (require.main === module) main();
module.exports = { statements, parseGroup, run, build, topWords, tieBreakVariant, hasOrderBy };
