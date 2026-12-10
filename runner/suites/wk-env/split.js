'use strict';
// Splits a wk-env grade by machine: node split.js <grade.jsonl> [more.grade.jsonl ...]
// (regrade.js --out writes the grade; each machine A-L has 8 tests, "repository: " has 2.)
const fs = require('fs');

for (const file of process.argv.slice(2)) {
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
  const grade = JSON.parse(lines[lines.length - 1]);
  const by = {};
  for (const line of grade.checks.flatMap((c) => c.lines || [])) {
    const m = /^(PASS|FAIL) (.*)$/.exec(line);
    if (!m) continue;
    const k = (/^env ([A-Z]) /.exec(m[2]) || [])[1] || 'repo';
    by[k] = by[k] || [0, 0];
    by[k][1] += 1;
    if (m[1] === 'PASS') by[k][0] += 1;
  }
  const total = Object.values(by).reduce((s, [p, n]) => [s[0] + p, s[1] + n], [0, 0]);
  console.log(`${file}: ${total[0]}/${total[1]} = ${Object.entries(by).map(([k, [p, n]]) => `${k} ${p}/${n}`).join(', ')}`);
}
