'use strict';
// Splits a ledger-fix grade into its three parts: node split.js <grade.jsonl> [more.grade.jsonl ...]
// Old tests are the 95 ledger-brief tests; "bug N: ..." are bugs.test.js; "A: ", "B: ", "C: " are features.test.js.
const fs = require('fs');

for (const file of process.argv.slice(2)) {
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
  const grade = JSON.parse(lines[lines.length - 1]);
  const parts = { old: [0, 0], bugs: [0, 0], features: [0, 0] };
  for (const line of grade.checks.flatMap((c) => c.lines || [])) {
    const m = /^(PASS|FAIL) (.*)$/.exec(line);
    if (!m) continue;
    const part = /^bug \d+:/.test(m[2]) ? 'bugs' : /^[ABC]: /.test(m[2]) ? 'features' : 'old';
    parts[part][1] += 1;
    if (m[1] === 'PASS') parts[part][0] += 1;
  }
  const total = Object.values(parts).reduce((s, [p, n]) => [s[0] + p, s[1] + n], [0, 0]);
  console.log(`${file}: ${total[0]}/${total[1]} = old ${parts.old.join('/')}, bugs ${parts.bugs.join('/')}, features ${parts.features.join('/')}`);
}
