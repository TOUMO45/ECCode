'use strict';
// A project map made by a script, not the model (PROTOCOL A55): routes, database tables, and the
// element ids and classes each view and browser script uses. It goes into the check, slice and
// checkfix tasks, so the model reads fewer files and uses the app's real names.

const fs = require('fs');
const path = require('path');

const SKIP = new Set(['node_modules', '.git', '.eccode', '.eccode-qa', 'dist', 'build', 'coverage', 'test', 'tests']);
const SERVER = /\.(c|m)?js$|\.ts$/;
const VIEW = /\.(pug|ejs|hbs|html?|jsx|tsx|vue|svelte)$/;

function files(root) {
  const out = [];
  const walk = (dir, rel) => {
    let es = [];
    try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of es) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(path.join(dir, e.name), r); } else if (e.isFile()) out.push(r);
    }
  };
  walk(root, '');
  return out.sort();
}

const read = (root, f) => { try { const t = fs.readFileSync(path.join(root, f), 'utf8'); return t.length > 400000 ? '' : t; } catch { return ''; } };

/** Routes an Express-style server declares: "GET /api/orders  (routes/orders.js)". */
function routes(root, list) {
  const out = [];
  for (const f of list.filter((x) => SERVER.test(x) && !/^public\/|\/public\//.test(x))) {
    const t = read(root, f);
    for (const m of t.matchAll(/\b(?:app|router|r|api|[a-z]+Router)\.(get|post|put|patch|delete|all|use)\(\s*(['"`])([^'"`]+)\2/g)) {
      if (m[1] === 'use' && !m[3].startsWith('/')) continue;
      out.push(`${m[1] === 'use' ? 'USE' : m[1].toUpperCase()} ${m[3]}  (${f})`);
    }
  }
  return [...new Set(out)];
}

/** Tables from CREATE TABLE statements, with their columns. */
function tables(root, list) {
  const out = [];
  for (const f of list.filter((x) => /\.(c|m)?js$|\.ts$|\.sql$/.test(x))) {
    const t = read(root, f);
    for (const m of t.matchAll(/CREATE TABLE(?: IF NOT EXISTS)?\s+["`]?(\w+)["`]?\s*\(/gi)) {
      // The column list up to the matching parenthesis.
      let depth = 1;
      let i = m.index + m[0].length;
      const startAt = i;
      while (i < t.length && depth > 0) { if (t[i] === '(') depth += 1; else if (t[i] === ')') depth -= 1; i += 1; }
      const body = t.slice(startAt, i - 1).replace(/--[^\n]*/g, '').replace(/\([^()]*\)/g, '');
      const cols = body.split(',').map((c) => c.trim().split(/\s+/)[0].replace(/["`]/g, '')).filter((c) => /^\w+$/.test(c) && !/^(PRIMARY|FOREIGN|UNIQUE|CHECK|CONSTRAINT)$/i.test(c));
      out.push(`${m[1]}(${cols.join(', ')})  (${f})`);
    }
  }
  return [...new Set(out)];
}

/** The ids and classes a view or browser script uses. */
function namesIn(text, kind) {
  const ids = new Set();
  const classes = new Set();
  const add = (set, s) => { for (const n of String(s).split(/\s+/)) if (/^[A-Za-z_][\w-]*$/.test(n)) set.add(n); };
  if (kind === 'pug') {
    for (const m of text.matchAll(/^\s*[\w-]*((?:[.#][\w-]+)+)/gm)) for (const p of m[1].matchAll(/([.#])([\w-]+)/g)) (p[1] === '#' ? ids : classes).add(p[2]);
  }
  for (const m of text.matchAll(/\bid\s*=\s*["'`]([^"'`$#{}]+)["'`]/g)) add(ids, m[1]);
  for (const m of text.matchAll(/\bclass(?:Name)?\s*=\s*["'`]([^"'`]+)["'`]/g)) add(classes, m[1].replace(/\$\{[^}]*\}|#\{[^}]*\}|<%[^%]*%>|\{\{[^}]*\}\}/g, ' '));
  for (const m of text.matchAll(/(?:querySelector(?:All)?|closest|matches|\$)\(\s*["'`]([^"'`]+)["'`]/g)) {
    const bare = m[1].replace(/"[^"]*"|'[^']*'/g, '');
    for (const p of bare.matchAll(/([.#])([A-Za-z_][\w-]*)/g)) (p[1] === '#' ? ids : classes).add(p[2]);
  }
  for (const m of text.matchAll(/classList\.(?:add|toggle|remove|contains)\(\s*["'`]([\w-]+)["'`]/g)) classes.add(m[1]);
  for (const m of text.matchAll(/getElementById\(\s*["'`]([\w-]+)["'`]/g)) ids.add(m[1]);
  return { ids: [...ids], classes: [...classes] };
}

/** Every id and class used anywhere in the views and browser scripts (a set each). */
function allNames(root, list = files(root)) {
  const ids = new Set();
  const classes = new Set();
  for (const f of list.filter((x) => VIEW.test(x) || /(^|\/)public\/.*\.js$|\.css$/.test(x))) {
    const t = read(root, f);
    const n = f.endsWith('.css') ? cssNames(t) : namesIn(t, f.endsWith('.pug') ? 'pug' : 'html');
    n.ids.forEach((x) => ids.add(x));
    n.classes.forEach((x) => classes.add(x));
  }
  return { ids, classes };
}

function cssNames(text) {
  const ids = new Set();
  const classes = new Set();
  const sel = text.replace(/\{[^}]*\}/g, ' ').replace(/"[^"]*"|'[^']*'/g, '');
  for (const p of sel.matchAll(/([.#])([A-Za-z_][\w-]*)/g)) (p[1] === '#' ? ids : classes).add(p[2]);
  return { ids: [...ids], classes: [...classes] };
}

/** The map as text, at most `max` characters. */
function projectMap(root, max = 5000) {
  const list = files(root);
  const parts = [];
  const r = routes(root, list);
  if (r.length) parts.push(`Routes:\n${r.slice(0, 60).map((x) => `  ${x}`).join('\n')}`);
  const t = tables(root, list);
  if (t.length) parts.push(`Tables:\n${t.slice(0, 20).map((x) => `  ${x}`).join('\n')}`);
  const views = list.filter((x) => VIEW.test(x) || /(^|\/)public\/.*\.js$/.test(x));
  const vl = [];
  for (const f of views) {
    const n = namesIn(read(root, f), f.endsWith('.pug') ? 'pug' : 'html');
    if (!n.ids.length && !n.classes.length) continue;
    vl.push(`  ${f}: ${n.ids.map((x) => `#${x}`).concat(n.classes.map((x) => `.${x}`)).slice(0, 40).join(' ')}`);
  }
  if (vl.length) parts.push(`Ids and classes used by each view and browser script:\n${vl.join('\n')}`);
  let text = parts.join('\n\n');
  if (text.length > max) text = `${text.slice(0, max)}\n  ... (cut)`;
  return text;
}

module.exports = { projectMap, routes, tables, namesIn, allNames, cssNames, files };
