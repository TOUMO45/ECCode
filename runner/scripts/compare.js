#!/usr/bin/env node
'use strict';
// Configurations side by side on one chain suite, per item and per hidden
// test, from regrade files (scripts/regrade.js: one row per item with every
// test's PASS/FAIL line). Tests a benchmark gets wrong are listed in
// KNOWN_DEFECTS and reported apart ("fair" counts leave them out).
//
//   node runner/scripts/compare.js <regrade-a.jsonl>=<label> <regrade-b.jsonl>=<label> ...
//
// An item counts as fully right when all its tests (new and earlier) pass.

const fs = require('fs');

// Web-Bench expressjs task 6: the task asks for `.product_quantity`, the test and
// the reference use `.product-quantity`. A model that follows the text fails it.
const KNOWN_DEFECTS = new Set(['task-6: Check Product Detail Page']);

function rows(file) {
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

function testsOf(row) {
  const out = [];
  for (const c of row.checks || []) {
    for (const l of c.lines || []) {
      const m = /^(PASS|FAIL) (.*)$/.exec(l);
      if (m) out.push({ check: c.id, name: m[2], ok: m[1] === 'PASS', defect: KNOWN_DEFECTS.has(m[2]) });
    }
  }
  return out;
}

function main() {
  const args = process.argv.slice(2).map((a) => { const i = a.lastIndexOf('='); return { file: a.slice(0, i), label: a.slice(i + 1) }; });
  if (!args.length || args.some((a) => !a.file || !a.label)) {
    console.error('usage: compare.js <regrade.jsonl>=<label> ...');
    process.exit(64);
  }
  const data = args.map((a) => ({ ...a, items: new Map(rows(a.file).map((r) => [r.task, testsOf(r)])) }));
  const items = [...new Set(data.flatMap((d) => [...d.items.keys()]))].sort();
  const cell = (tests) => {
    if (!tests) return '—';
    const fair = tests.filter((t) => !t.defect);
    const pass = fair.filter((t) => t.ok).length;
    const d = tests.filter((t) => t.defect && !t.ok).length;
    return `${pass}/${fair.length}${pass === fair.length ? ' ✓' : ''}${d ? ` (+${d} defect)` : ''}`;
  };
  const out = [`| Item | ${data.map((d) => d.label).join(' | ')} |`, `|---|${data.map(() => '---').join('|')}|`];
  for (const it of items) out.push(`| ${it} | ${data.map((d) => cell(d.items.get(it))).join(' | ')} |`);
  out.push('');
  for (const d of data) {
    const all = [...d.items.values()];
    const full = all.filter((ts) => ts.filter((t) => !t.defect).every((t) => t.ok)).length;
    const newTests = all.flatMap((ts) => ts.filter((t) => t.check === 'target' && !t.defect));
    out.push(`- ${d.label}: ${full} of ${all.length} items fully right (fair tests); new tests ${newTests.filter((t) => t.ok).length}/${newTests.length}.`);
    const failing = [...d.items].flatMap(([it, ts]) => ts.filter((t) => !t.ok && !t.defect && t.check === 'target').map((t) => `${it}: ${t.name}`));
    for (const f of failing) out.push(`  - fails: ${f}`);
  }
  process.stdout.write(out.join('\n') + '\n');
}

main();
