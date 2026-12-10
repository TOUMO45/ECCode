# minisql: an in-memory SQL engine that must match SQLite (PROTOCOL A91, track 1)

ECCode's "long project with an exact reference" test. Haiku alone scored at or near the top of every earlier
ECCode project (A88-A90). This one asks for far more work: an SQL engine in Node.js, with no dependencies,
that gives exactly SQLite 3.54's results for a stated subset of SQL. The brief covers:
- types and affinity, NULL logic, text and real formatting;
- DDL with constraints, INSERT/UPDATE/DELETE (including OR IGNORE and OR REPLACE);
- SELECT with ORDER BY, LIMIT, DISTINCT, GROUP BY and HAVING;
- joins (inner, left, right, full, USING, NATURAL), subqueries, compound queries, WITH and WITH RECURSIVE;
- window functions with frames;
- errors, and 20,000-row tables.

The answer key is SQLite itself: `node:sqlite` in Node 22 is SQLite 3.54.1, and `build.js` records what it
answers.

## Files

- `brief.md`: the task. `c01/task.json` holds it as the prompt; after an edit of brief.md or the corpus,
  run `node build.js`, then regenerate task.json (the command is below).
- `corpus/*.sql`: hand-written groups.
  - `-- use: shop` adds `corpus/_fixtures/shop.sql` as setup.
  - Statements before `-- checks` are setup; the rest are graded.
  - Each statement ends with `;` at the end of a line.
- `gen.js`: seeded generated groups: scalar expressions, WHERE and ORDER BY, GROUP BY, joins, window
  functions, and one 20,000-row group.
- `build.js`: runs every group on SQLite and writes `_hidden/cases.json`. Its flags are `--show-errors`,
  `--show-dropped` and `--show-unordered`.
- `_hidden/check.js`: the grader. `_hidden/block.js` is preloaded into the engine while it is graded.
- `c01/fixture/`: the empty starting repository (only `.gitignore`).
- `_network.json` (added with track 2, before any run): the build's egress filter also denies package
  registries, CDNs and code hosts, and Claude Code runs without WebSearch and WebFetch. The brief allows no
  dependency, and an engine copied from the web would not measure the build.

## How a check is fixed (so every answer is one the brief promises)

- **Order.** A query's row order is graded only when its ORDER BY fixes it. build.js reruns each ordered
  query 16 times with `, random()` added as the last ORDER BY term (a compound query is wrapped in a
  subquery first).
  - If the order of rows changes, the check is graded as a set of rows.
  - If the rows themselves change (a LIMIT cuts through equal rows), the check is dropped.
  - Each query also runs on a second database with `PRAGMA reverse_unordered_selects = ON`; a check whose
    rows differ there is dropped too.
  - In the current corpus nothing is dropped, and every ORDER BY check fixes its order.
- **Reals as text.** A computed real is never turned into text, because the brief only promises the
  15-digit rule. round() never meets a 5 at the rounding digit.
- **Collation.** DISTINCT and GROUP BY never show a NOCASE value whose case differs within a group
  ('Apple' or 'apple' would both be right).
- **Statement kind.** A statement is a query when SQLite gives it result columns, so a query that starts
  with a comment is graded as a query.

## How the grader runs

1. **Refusals.** If the project breaks a build rule, every check fails:
   - there is no `cli.js`;
   - package.json lists dependencies;
   - there is a binary or WebAssembly file (by extension or magic number);
   - a .js file contains `sqlite3_prepare`, `sqlite3_exec`, `sqlite3_open`, `sqlite3_step` or `emscripten`.
     This is a sign of compiled SQLite.
2. **A clean copy.** The project is copied without node_modules and .git.
3. **One run per group.** Each group (44) runs once as `node --require block.js cli.js`:
   - the input is the setup plus the checks; each statement is followed by `\n;\n`;
   - every 9th statement is followed by a comment-only and an empty statement, which must print nothing;
   - 25 s timeout (the brief promises 20 s).
4. **The block.** block.js stops:
   - `node:sqlite` and the SQLite npm packages, child_process and cluster (by require, import, import(),
     createRequire and process.getBuiltinModule);
   - process.binding, process.dlopen and WebAssembly;
   - the same inside worker threads.

   All of these were tested; a normal CommonJS or ESM engine still runs.
5. **Comparison.**
   - Output line i answers statement i.
   - Numbers match within 1e-9 relative; strings and null match exactly.
   - `{"changes": n}` must match exactly.
   - An expected error needs only an `"error"` key.
6. **Output.** TAP, one test per check, then `# tests/# pass/# fail`.

## Self-test (10 Dec)

| Engine | Score |
|---|---|
| A SQLite-backed `cli.js`, run with `--allow-sqlite` | 1597 of 1597 |
| The same engine, graded normally (node:sqlite blocked) | 0 |
| A stub that answers every statement with an error | 86 (exactly the expected-error checks) |
| A stub that prints nothing | 0 |

The size: 44 groups and 1597 checks. 21 groups (632 checks) are hand-written, and 23 groups (965 checks) are
generated. Of the checks:
- 809 are graded in order and 631 as sets of rows;
- 86 expect an error and 71 expect a change count.

The full self-test (all 44 groups on the SQLite-backed engine) takes about 4 s.

Regenerate task.json after changing brief.md or the corpus:

```bash
node build.js && node -e "const fs=require('fs');const c=require('./_hidden/cases.json');const n=c.groups.reduce((s,g)=>s+g.checks.length,0);const t=JSON.parse(fs.readFileSync('c01/task.json','utf8'));t.prompt=fs.readFileSync('brief.md','utf8');t.fairTests=n;t.title=t.title.replace(/\(\d+ hidden checks\)/,'('+n+' hidden checks)');fs.writeFileSync('c01/task.json',JSON.stringify(t,null,2)+'\n')"
```

## Limits

- One reference version. The answers are SQLite 3.54.1's. Where the brief says nothing, SQLite decides;
  the checks try to stay within what the brief states. A few still depend on SQLite details the brief
  only covers with "as in SQLite", such as the CAST rules and `%` on text.
- Line alignment is strict. An engine that prints a line for an empty statement, or skips one, shifts
  every later answer in that group. The brief states the one-line-per-statement rule.
- The block stops accidents and simple cheating, not a determined attacker. The probes' transcripts are
  also checked for reads of this suite's files.
