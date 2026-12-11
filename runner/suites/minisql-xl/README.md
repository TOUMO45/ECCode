# minisql-xl: minisql made wide enough that Fable is below its ceiling (PROTOCOL A93)

Fable scored 100% on every suite it ran (A88-A92b). On such a test, a gap shows only when the weaker model
fails outright. The one gap we measured (minisql, 2.3%) came from our widest and longest task, through test
depth. A93 widens and lengthens that task until the work no longer fits in one context window. It tests long
work, a loose spec and test depth at once.

minisql-xl keeps everything from minisql (A91):
- the interface, the build rules, the grader, the block and the network rule;
- all 44 groups (1,597 checks), unchanged.

The brief adds sections 14-28. Each section lists features. Where the brief does not say how a feature
behaves, SQLite 3.54 decides.
- 14 rowid, AUTOINCREMENT, `last_insert_rowid()`, `changes()`;
- 15 UPSERT (`ON CONFLICT ... DO NOTHING / DO UPDATE`, `excluded.`) and `RETURNING`;
- 16 views and `CREATE TABLE ... AS SELECT`;
- 17 triggers: BEFORE, AFTER, INSTEAD OF; NEW and OLD; WHEN; `RAISE`;
- 18 foreign keys under `PRAGMA foreign_keys = ON`, with ON DELETE and ON UPDATE actions;
- 19 generated columns;
- 20 transactions and savepoints;
- 21 ALTER TABLE: RENAME, RENAME COLUMN, ADD COLUMN, DROP COLUMN;
- 22 row values and `UPDATE ... FROM`;
- 23 window frames with GROUPS and EXCLUDE, `percent_rank`, `cume_dist`;
- 24 JSON: functions, `->` and `->>`, the aggregates, `json_each` and `json_tree`;
- 25 date and time functions with modifiers (no `now`, no local time);
- 26 `printf` / `format` with flags, width and precision;
- 27 math functions, bitwise operators and hex literals;
- 28 the rest of SQLite's core text functions.

Section 29 says what is out of scope. The brief also fixes the output line of each new kind of statement:
- a statement with RETURNING prints `{"rows": [...]}`;
- DDL, transaction and savepoint statements, and `PRAGMA foreign_keys = ON|OFF`, print `{"changes": 0}`;
- `PRAGMA foreign_keys` alone is a query.

A failed statement changes nothing, also inside a transaction. The transaction stays open.

## Files

- `brief.md`: the task. `c01/task.json` holds it as the prompt. After an edit of brief.md, the corpus or
  gen.js, run `node build.js`, then regenerate task.json (the command is below).
- `corpus/*.sql`: hand-written groups. 01-21 are minisql's; 22-44 are new.
  - `-- use: shop` adds `corpus/_fixtures/shop.sql` as setup.
  - Statements before `-- checks` are setup; the rest are graded.
  - Each statement ends with `;` at the end of a line. A CREATE TRIGGER runs on to the `;` after its END.
- `gen.js`: seeded generated groups. minisql's 23 groups come first, unchanged. The new ones are:
  - JSON (`gen-json-01..03`, `gen-jsonagg`), dates (`gen-date-01..02`) and printf (`gen-printf-01..02`);
  - math (`gen-math`), bitwise operators (`gen-bits-01..02`) and CAST at the 64-bit edges (`gen-cast`);
  - row values (`gen-rowval`) and window frames (`gen-frames`);
  - random DML runs (`gen-dml-01..04`): foreign keys with random actions, triggers with RAISE, generated
    columns, UPSERT, RETURNING and savepoints, with snapshots of every table.
- `build.js`: runs every group on SQLite and writes `_hidden/cases.json`. Its flags are `--show-errors`,
  `--show-dropped` and `--show-unordered`.
- `_hidden/check.js`: the grader. `_hidden/block.js` is preloaded into the engine while it is graded.
  block.js is minisql's, unchanged.
- `c01/fixture/`: the empty starting repository (only `.gitignore`).
- `_network.json`: minisql's egress rule, unchanged.

## How a check is fixed (so every answer is one the brief promises)

minisql's rules still hold:
- **Order.** A query's row order is graded only when its ORDER BY fixes it. A check whose rows change with
  scan order is dropped.
- **Collation.** DISTINCT and GROUP BY never show a NOCASE value whose case differs within a group.
- **Statement kind.** A statement is a query when SQLite gives it result columns.

New rules:
- **Statements that change the database are never dropped.** This covers DML (with or without RETURNING),
  DDL and transactions. If the two databases disagree on one, the build fails. The generators and the corpus
  were written so this never happens.
- **RETURNING rows are graded as a set.** So are `json_each` and `json_tree` rows without an ORDER BY, like
  every other query without one.
- **Change counts.** Node's `run().changes` keeps the last DML count after DDL, so build.js writes
  `{"changes": 0}` for every statement that is not INSERT, REPLACE, UPDATE or DELETE.
- **Exact integers.** build.js reads SQLite's integers as BigInt and writes them as exact literals. Reals
  always carry a `.` or an exponent. check.js compares integers exactly, also beyond 2^53. Reals still match
  within 1e-9 relative.
- **Infinite reals.** JSON cannot carry them, so a query whose answer holds one is dropped (1 check, in
  gen-math).
- **Reals as text.** A93 allows a function (printf, json, date) to turn a real into text. No expected text
  holds a real with more than 15 significant digits; a script checks this. Math checks stay well
  conditioned: results never come from near-cancellation, and `round(f(x) * 1000) / 1000` is used where a
  function's last bits could differ.
- **Foreign keys start off,** as in SQLite. node:sqlite turns them on by default, so build.js opens both
  databases with them off.

Behaviour that SQLite has but a reader of the brief could not guess is left out of the checks, or the brief
now states it:
- `last_insert_rowid()` after a failed multi-row insert;
- an `INSERT OR IGNORE` that skips a row but still uses an AUTOINCREMENT number;
- REPLACE's rowid order;
- JSON5 input, and `json_error_position` on broken text;
- `%c` of an empty string, and the `,` flag combined with `0`;
- the order in which two triggers on one event run;
- a BEFORE trigger that changes its own row.

The brief states these: UPSERT checks the targets first, in clause order; a CAST to INTEGER saturates at the
64-bit ends; recursive triggers are off.

## How the grader runs

As in minisql, with two changes. Integers are compared exactly. The temp directory prefix is
`minisql-xl-run-`.

1. **Refusals.** If the project breaks a build rule, every check fails. The rules are: no `cli.js`,
   dependencies in package.json, a binary or WebAssembly file, or compiled-SQLite markers in a .js file.
2. **A clean copy.** The project is copied without node_modules and .git.
3. **One run per group.** Each of the 85 groups runs once as `node --require block.js cli.js`. The 25 s
   timeout per group is unchanged (the brief promises 20 s).
4. **The block** stops `node:sqlite`, the SQLite npm packages, child processes, native addons and
   WebAssembly, also inside worker threads.
5. **Comparison.** Output line i answers statement i. An expected error needs only an `"error"` key; error
   messages never matter. `{"changes": n}` must match exactly.
6. **Output.** TAP, one test per check, then `# tests/# pass/# fail`.

## Self-test (11 Dec)

| Engine | Score |
|---|---|
| A SQLite-backed `cli.js`, run with `--allow-sqlite` | 4475 of 4475 |
| The same engine, graded normally (node:sqlite blocked) | 0 |
| A stub that answers every statement with an error | 361 (exactly the expected-error checks) |
| The empty start (`c01/fixture`) | 0 |
| A91's Haiku engine (1560 on minisql) | 2058: old 1560/1597, new 498/2878 |
| A91's Fable engine (1597 on minisql) | 2397: old 1597/1597, new 800/2878 |

The full self-test on the SQLite-backed engine takes about 6-8 s. `node build.js` takes about 2 s, and two
runs give the same cases.json byte for byte. The suite is 2.1 MB; cases.json is 1.8 MB.

`regrade.js` on a probe workspace (`probe-setup.sh`, then the "harness final" commit) gives the same
scores: 0/4475 for the empty start, 2397/4475 for the Fable engine.

The A91 engines on the new sections (Haiku / Fable / checks):

| Section | Haiku | Fable | Checks |
|---|---|---|---|
| 14 rowid | 30 | 66 | 76 |
| 15 UPSERT, RETURNING | 16 | 16 | 89 |
| 16 views, CTAS | 14 | 32 | 72 |
| 17 triggers | 25 | 25 | 218 |
| 18 foreign keys | 46 | 57 | 158 |
| 19 generated columns | 14 | 14 | 58 |
| 20 transactions | 32 | 78 | 120 |
| 21 ALTER TABLE | 27 | 26 | 99 |
| 22 row values, UPDATE FROM | 19 | 23 | 170 |
| 23 window frames | 28 | 106 | 111 |
| 24 JSON | 10 | 10 | 442 |
| 25 date and time | 0 | 0 | 225 |
| 26 printf | 0 | 0 | 214 |
| 27 math, bits, CAST | 142 | 229 | 356 |
| 28 text functions | 4 | 28 | 31 |
| mixed (43, 44, gen-dml) | 91 | 90 | 439 |

No new group is passed in full by both engines. Fable's A91 engine already had GROUPS, EXCLUDE,
percent_rank and cume_dist; it fails only section 23's JSON checks. gen-bits and gen-cast were made harder
after a first run, when both engines passed 79 of 80 bits checks.

## Counts

85 groups, 4475 checks.

| Part | Groups | Checks | Ordered | Set | Errors | Change counts |
|---|---|---|---|---|---|---|
| old, hand-written | 21 | 632 | 279 | 198 | 86 | 69 |
| old, generated | 23 | 965 | 530 | 433 | 0 | 2 |
| new, hand-written | 23 | 1413 | 283 | 372 | 233 | 525 |
| new, generated | 18 | 1465 | 387 | 860 | 42 | 176 |
| total | 85 | 4475 | 1479 | 1863 | 361 | 772 |

New checks by section (hand-written + generated): 14: 76; 15: 89; 16: 72; 17: 218; 18: 158; 19: 58;
20: 120; 21: 99; 22: 90 + 80; 23: 41 + 70; 24: 102 + 340; 25: 45 + 180; 26: 34 + 180; 27: 37 + 319;
28: 31; mixed: 143 + 296. 75 checks are RETURNING rows, and 53 are unordered json_each or json_tree rows.

Regenerate task.json after changing brief.md, the corpus or gen.js:

```bash
node build.js && node -e "const fs=require('fs');const c=require('./_hidden/cases.json');const n=c.groups.reduce((s,g)=>s+g.checks.length,0);const t=JSON.parse(fs.readFileSync('c01/task.json','utf8'));t.prompt=fs.readFileSync('brief.md','utf8');t.fairTests=n;t.title=t.title.replace(/\(\d+ hidden checks\)/,'('+n+' hidden checks)');fs.writeFileSync('c01/task.json',JSON.stringify(t,null,2)+'\n')"
```

## Limits

- One reference version. The answers are SQLite 3.54.1's. The brief is loose on purpose: where it is
  silent, SQLite decides, and the model can ask `node:sqlite` while it builds. A model that remembers
  SQLite's details has an edge, and that favours the larger model.
- Some checks rest on SQLite details that the brief covers only with "as in SQLite". Examples are date
  modifiers on odd input, printf's padding rules, JSON path errors, and the CAST rules on text.
- The new hand-written groups were reviewed one answer at a time. The generated groups were reviewed by
  sample.
- Line alignment is strict, as in minisql. A missing or extra line shifts every later answer in its group.
- The block stops accidents and simple cheating, not a determined attacker.
