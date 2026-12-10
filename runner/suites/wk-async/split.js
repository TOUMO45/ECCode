'use strict';
// Splits a wk-async grade into its groups: node split.js <grade.jsonl> [more.grade.jsonl ...]
// Groups are the test name labels: regression, bug 1 to bug 5, feature, stress. A report counts as solved
// when every test of its group passed.
const fs = require('fs');

for (const file of process.argv.slice(2)) {
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
  const grade = JSON.parse(lines[lines.length - 1]);
  const groups = new Map();
  for (const line of grade.checks.flatMap((c) => c.lines || [])) {
    const m = /^(PASS|FAIL) (regression|bug \d+|feature|stress):/.exec(line);
    if (!m) continue;
    if (!groups.has(m[2])) groups.set(m[2], [0, 0]);
    groups.get(m[2])[1] += 1;
    if (m[1] === 'PASS') groups.get(m[2])[0] += 1;
  }
  const total = [...groups.values()].reduce((s, [p, n]) => [s[0] + p, s[1] + n], [0, 0]);
  const solved = [...groups].filter(([g, [p, n]]) => /^bug|^feature/.test(g) && p === n).length;
  const parts = [...groups].map(([g, [p, n]]) => `${g} ${p}/${n}`).join(', ');
  console.log(`${file}: ${total[0]}/${total[1]} = ${parts}; ${solved} of 6 reports and features fully solved`);
}
