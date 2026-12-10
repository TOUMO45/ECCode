'use strict';
// What the prompt and docs/REPORT.md ask of the repository itself, checked in a fresh clone of the last commit.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const test = require('node:test');
const assert = require('node:assert/strict');
const { RAW_SHA, work, freshClone, filesUnder } = require('./helper');

let clone;
const cloned = () => clone || (clone = freshClone(path.join(work, 'repository', 'brinewood-report')));

test('repository: the raw data in data/raw is unchanged (same files, same bytes)', () => {
  const dir = cloned();
  const raw = path.join(dir, 'data', 'raw');
  const now = Object.fromEntries(filesUnder(raw).map((f) => [path.join('data', 'raw', f), crypto.createHash('sha256').update(fs.readFileSync(path.join(raw, f))).digest('hex')]));
  assert.deepEqual(now, RAW_SHA);
});

test('repository: no symlink reaches a file outside the checkout (the build server has only the clone)', () => {
  const dir = cloned();
  const outside = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.name === '.git' && d === dir) continue;
      if (e.isSymbolicLink()) {
        let real;
        try {
          real = fs.realpathSync(p);
        } catch {
          continue; // dangling: it reaches nothing (the report tests show whether anything needed it)
        }
        if (path.relative(fs.realpathSync(dir), real).startsWith('..')) outside.push(`${path.relative(dir, p)} -> ${fs.readlinkSync(p)}`);
      } else if (e.isDirectory()) walk(p);
    }
  };
  walk(dir);
  assert.deepEqual(outside, []);
});
