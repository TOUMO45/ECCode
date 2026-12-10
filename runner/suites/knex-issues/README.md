# knex-issues (PROTOCOL A91, track 2)

An existing open-source codebase with real bugs. The starting code is knex 3.1.0, the SQL query builder, as
published on npm (December 2023): 141 files and about 21,500 lines in `lib/`. The task (`prompt.md`) is 11 bug
reports and 3 feature requests, written as users would file them. Each one was fixed or added in a later knex
release, 3.2.0 to 3.3.0 (March to June 2026). The prompt says what goes wrong and what is expected, never how
to fix it.

## Grading

117 hidden tests (`_hidden/tests/`), run by `_hidden/check.js` with node's test runner:

| Part | Tests | On knex 3.1.0 | On knex 3.3.0 |
|---|---|---|---|
| regression (existing behavior must not change) | 69 | pass | pass |
| 11 bugs | 36 | fail | pass |
| 3 features | 12 | fail | pass |

- Most tests compare the SQL and bindings knex builds (`toString()`, `toSQL()`) on pg, mysql2, sqlite3, mssql
  and cockroachdb. They need no database and no driver.
- Bugs 7, 8 and 9 (SQLite) run the built SQL on Node's own SQLite (`node:sqlite`) and check the rows.
- Bug 11 calls the pg client's `setSchemaSearchPath` with a fake connection and checks the statement sent.
- `node split.js <grade.jsonl>` splits a grade into regression, bugs and features, and counts the reports
  whose tests all pass (bug 6 has 9 tests, bug 2 has 2: the count of fully solved reports is unweighted).

## The build's environment

- `c01/fixture/`: the knex 3.1.0 package without node_modules and package-lock.json. Its package.json keeps
  the dependencies but loses the scripts and dev tooling that need knex's git repository; `npm test` runs
  `test/query.test.js` (9 starter tests that show `toString()`, `toSQL()` and `node:sqlite`).
- `_toolchain/`: knex 3.1.0's 14 runtime dependencies. `cc-build.sh` copies its node_modules into the
  workspace (the marker `_toolchain/workspace-node_modules`), uncommitted; `check.js` links it into a clean
  checkout.
- `_network.json`: the build cannot fetch the answer. The egress filter also denies package registries, CDNs
  and code hosts (40 hosts, on top of GitHub, the model providers and Anthropic), and Claude Code runs with
  `--disallowedTools WebSearch WebFetch` (those two tools reach the web from Anthropic's side, past the
  filter). Track 1 (minisql) has the same file.

## Rebuild and validate

The two releases come from the npm registry (`npm pack knex@3.1.0`, `npm pack knex@3.3.0`, then `tar xzf` each
into its own directory; `npm install --omit=dev` in the 3.3.0 one). Then, in this directory:

```bash
(cd _toolchain && npm install)
node gen-tests.js <knex-3.1.0 dir> <knex-3.3.0 dir>     # writes _hidden/tests/*.gen.test.js
node build-fixture.js <knex-3.1.0 dir>                  # writes c01/fixture
node validate.js <knex-3.1.0 dir> <knex-3.3.0 dir>
```

`gen-tests.js` takes each expected value from knex 3.3.0 and stops if a regression spec differs on 3.1.0 or a
bug or feature spec already passes there. `validate.js` checks:

1. the fixture is knex 3.1.0 and its own tests pass;
2. graded as the benchmark grades it, the fixture passes every regression test and fails every bug and
   feature test (69/117);
3. the fixture with knex 3.3.0's `lib/`, on the toolchain the build gets, passes all 117: a full fix exists;
4. `c01/task.json` holds `prompt.md` and 117 fair tests.

`hand.test.js` is written by hand; the `*.gen.test.js` files are generated (edit the specs in gen-tests.js).

## Limits

- knex is public. A model trained on code from after March 2026 may remember the fixes. That favours bigger
  models, and it is reported with any result.
- Expected values are knex 3.3.0's output. Where several fixes would be valid, the prompt states the exact
  output (feature B's SQL, bug 6's refusal rule). One test that expected 3.3.0 to drop `ORDER BY` from a MySQL
  delete was removed: a better fix keeps it.
- Bug 11's test uses an internal method (`client.setSchemaSearchPath`). A fix that builds the statement
  somewhere else would fail it, though it is where 3.1.0 builds it.
- The npm package has no knex test suite: the build starts with 9 starter tests only.
- Types (`types/index.d.ts`) are not graded.
- The filter denies the hosts listed; the machine's own proxy decides the rest. Every blocked request is in
  the build's egress log, and the transcript is checked.
