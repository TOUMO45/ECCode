'use strict';
// Runs a list of library calls in this (child) process and prints their results after a marker line.
// Input on stdin: { root, tables, steps: [{ call, args, depot?, method? }] }.
const fs = require('fs');

const MARK = '\n@@WK-DIAGNOSE-RESULT@@\n';
const job = JSON.parse(fs.readFileSync(0, 'utf8'));
const out = [];
let tl;
try {
  tl = require(job.root);
} catch (err) {
  process.stdout.write(MARK + JSON.stringify({ loadError: String(err && err.stack) }));
  process.exit(0);
}

let catalog = null;
const getCatalog = () => {
  if (!catalog) catalog = tl.buildCatalog(JSON.parse(JSON.stringify(job.tables)));
  return catalog;
};
const plain = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));

for (const step of job.steps) {
  try {
    let value;
    const args = step.args || [];
    if (step.call === 'calendar') value = tl.depotCalendar(getCatalog(), step.depot)[step.method](...args);
    else if (step.call === 'dgCompatible') value = tl.dgCompatible(...args);
    else if (step.call === 'buildCatalog') value = Boolean(tl.buildCatalog(args[0]));
    else if (step.call === 'loadCatalog.quote') value = tl.quote(tl.loadCatalog(), ...args);
    else if (typeof tl[step.call] === 'function') value = tl[step.call](getCatalog(), ...args);
    else throw new Error(`the API has no function ${step.call}`);
    out.push({ ok: plain(value) });
  } catch (err) {
    out.push({ error: { code: err && err.code !== undefined ? err.code : null, name: err && err.name, message: String(err && err.message) } });
  }
}
process.stdout.write(MARK + JSON.stringify(out));
