'use strict';
// Builds c01/fixture from _reference: node build-fixture.js
// The fixture is the reference with the planted causes of the four tickets put back (bugs.js).
const fs = require('fs');
const path = require('path');
const bugs = require('./bugs');

const here = __dirname;
const SKIP = new Set(['node_modules']);

/** Copies `from` to `to` (a new directory) and plants the bugs whose ids are in `plant`. */
function materialize(from, to, plant = bugs.map((b) => b.id), skip = SKIP) {
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true, filter: (src) => !skip.has(path.relative(from, src).split(path.sep).join('/')) });
  for (const bug of bugs) {
    if (!plant.includes(bug.id)) continue;
    const file = path.join(to, bug.file);
    const text = fs.readFileSync(file, 'utf8');
    const at = text.indexOf(bug.fixed);
    if (at < 0 || text.indexOf(bug.fixed, at + 1) >= 0) throw new Error(`${bug.id}: the fixed text must occur exactly once in ${bug.file}`);
    fs.writeFileSync(file, text.replace(bug.fixed, bug.buggy));
  }
}

module.exports = { materialize };

if (require.main === module) {
  const out = path.join(here, 'c01', 'fixture');
  materialize(path.join(here, '_reference'), out);
  console.log(`wrote ${path.relative(here, out)} with ${bugs.length} planted causes`);
}
