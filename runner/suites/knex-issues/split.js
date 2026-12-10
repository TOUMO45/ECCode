'use strict';
// Splits a knex-issues grade into its parts: node split.js <grade.jsonl> [more.grade.jsonl ...]
// "regression: ..." tests check that existing behavior did not change; "bug N: ..." and "feature X: ..." check
// the reports in prompt.md.
const fs = require('fs');

for (const file of process.argv.slice(2)) {
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
  const grade = JSON.parse(lines[lines.length - 1]);
  const parts = { regression: [0, 0], bugs: [0, 0], features: [0, 0] };
  const perItem = {};
  for (const line of grade.checks.flatMap((c) => c.lines || [])) {
    const m = /^(PASS|FAIL) ((regression|bug \d+|feature [A-Z]): .*)$/.exec(line);
    if (!m) continue;
    const part = m[3] === 'regression' ? 'regression' : m[3].startsWith('bug') ? 'bugs' : 'features';
    parts[part][1] += 1;
    if (m[1] === 'PASS') parts[part][0] += 1;
    if (part !== 'regression') {
      perItem[m[3]] = perItem[m[3]] || [0, 0];
      perItem[m[3]][1] += 1;
      if (m[1] === 'PASS') perItem[m[3]][0] += 1;
    }
  }
  const total = Object.values(parts).reduce((s, [p, n]) => [s[0] + p, s[1] + n], [0, 0]);
  const solved = Object.entries(perItem).filter(([, [p, n]]) => p === n).map(([k]) => k);
  console.log(`${file}: ${total[0]}/${total[1]} = regression ${parts.regression.join('/')}, bugs ${parts.bugs.join('/')}, features ${parts.features.join('/')}; fully solved ${solved.length}/${Object.keys(perItem).length}: ${solved.join(', ') || '-'}`);
}
