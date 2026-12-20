#!/usr/bin/env node
'use strict';
// node runner/A113/cal-make-fixture.js <suiteDir>
// Builds c01/fixture of an A113 cal-* suite: the reference (_reference/) with all six bugs (_bugs/B1.json to
// B6.json) planted. A bug is a list of exact edits {file, find, replace}; each find must occur exactly once.
const fs = require('node:fs');
const path = require('node:path');

const BUG_KEYS = ['B1', 'B2', 'B3', 'B4', 'B5', 'B6'];

const readBug = (suiteDir, key) => JSON.parse(fs.readFileSync(path.join(suiteDir, '_bugs', `${key}.json`), 'utf8'));

/** Apply bugs (by key) to the project in dir, in place. Throws when a find does not occur exactly once. */
function applyBugs(suiteDir, dir, keys) {
  for (const key of keys) {
    for (const e of readBug(suiteDir, key).edits) {
      const file = path.join(dir, e.file);
      const text = fs.readFileSync(file, 'utf8');
      const count = text.split(e.find).length - 1;
      if (count !== 1) throw new Error(`${key}: "${e.find.slice(0, 60)}" occurs ${count} times in ${e.file}`);
      fs.writeFileSync(file, text.replace(e.find, () => e.replace));
    }
  }
}

/** A copy of the reference with the given bugs, in target (replaced if it exists). */
function build(suiteDir, target, keys) {
  fs.rmSync(target, { recursive: true, force: true });
  fs.cpSync(path.join(suiteDir, '_reference'), target, { recursive: true });
  applyBugs(suiteDir, target, keys);
  return target;
}

module.exports = { BUG_KEYS, readBug, applyBugs, build };

if (require.main === module) {
  const suiteDir = process.argv[2];
  if (!suiteDir) {
    process.stderr.write('usage: cal-make-fixture.js <suiteDir>\n');
    process.exit(64);
  }
  try {
    build(path.resolve(suiteDir), path.join(path.resolve(suiteDir), 'c01', 'fixture'), BUG_KEYS);
    process.stdout.write(`fixture built: ${path.join(suiteDir, 'c01', 'fixture')}\n`);
  } catch (e) {
    process.stderr.write(`${e.message}\n`);
    process.exit(1);
  }
}
