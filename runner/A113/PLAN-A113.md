# A113 Implementation Plan: four small, calibrated tasks for Qwen3 14B

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build four small suites (`runner/suites/cal-*`) with six independent bugs each and a 40-test grade, a validator that proves their properties, and the A113 harness, protocol and Kaggle plan, all checked locally before any GPU time.

**Architecture:** A shared kit, in `runner/A113/`, holds the canonical hidden check (`cal-kit/check.js`, copied byte-for-byte into each suite's `_hidden/`), the fixture builder and the validator. Each suite is a reference project plus six bug patches. The fixture is the reference with all six patches applied, and the validator proves the counts and the independence. The harness is `a112-kaggle.sh` renamed, with the suite lists, caps and allow-list changed.

**Tech Stack:** Node 22, CommonJS, `node:test` with the TAP reporter, `git apply`, bash. No npm dependencies.

**Spec:** `runner/A113/DESIGN-A113.md`. This plan lives in `runner/A113/`, not `docs/superpowers/plans/`, because setup stops on any change outside `runner/A104-A113` and `runner/suites/cal-*`.

## Global Constraints
- Node 22, CommonJS, no `dependencies` or `devDependencies` in any `package.json`.
- Each fixture source file (`index.js`, `src/*.js`) is 120 lines at most. All source is about 350 lines (400 at most).
- `docs/RULES.md` is the contract, and the prompt says it wins over the code.
- Hidden grade: 6 bugs × 5 tests + 10 regression tests = 40. Untouched 10/40. `fairTests` 40.
- B1 and B2 each have a failing visible test. B3 and B4 have symptom-only reports, with the cause in the file the report points to. B5 and B6 have symptom-only reports, with the cause in another file.
- Each bug is in a different function, and each can be fixed alone. The validator proves this both ways.
- The prompt is about 1,500 characters (1,800 at most). It says "`npm test` shows some failures; it must pass when you are done" and that no one is available, so the model works alone until the whole job is done.
- Dates use UTC only. Results must not depend on `TZ`.
- Suite names are `cal-orders`, `cal-signup`, `cal-cart` and `cal-text`, screened in that order. The order breaks ties.
- The harness allow-list regex is `^runner/(A1(0[4-9]|1[0-3])|suites/cal-[a-z]+)/`. The plugin code stays `6b0699b0`.
- Commits: author `Claude <noreply@anthropic.com>`, with the session's trailer lines. No personal names or the Kaggle account name. Push only with the owner's yes.

## Review Focus
1. **Code under test that hangs** (an endless loop in a model's fix): the grade must still report 40 tests. That file's tests count as failed, and the other files are graded normally. → Task 1, `hang`.
2. **A project that cannot be loaded** (a syntax error or a deleted file, as gx-secure-api and ledger-fix had in A112): 0/40, with the total still 40, not "no tests graded". → Task 1, `syntax`.
3. **A timer left running** (ledger-fix's model added a `setInterval`): passing tests count as passed, and the run does not time out. → Task 1, `timer`.
4. **Noise on stdout** (wk-hostile's model logged every step), including lines that look like TAP: the counts do not change. → Task 1, `noise`.
5. **Time zone:** each suite's reference scores 40/40 under `TZ=Pacific/Kiritimati` and `TZ=America/Adak` too. → validator check 8, run in Tasks 2-5.

---

### Task 1: The shared kit (check, fixture builder, validator)

**Files:**
- Create: `runner/A113/cal-kit/check.js`, the canonical hidden check
- Create: `runner/A113/cal-kit/load.js`, the canonical test helper, copied into each suite's `_hidden/tests/`
- Create: `runner/A113/cal-make-fixture.js`
- Create: `runner/A113/cal-validate.js`
- Test: `runner/A113/test/cal-kit.test.js`, which builds mini suites in temp dirs

**Interfaces:**
- Produces:
  - `check.js` (run as `node .bench-hidden/check.js` in the project root):
    - For each `*.test.js` in `.bench-hidden/tests`, in sorted order, it runs `node --test --test-force-exit --test-reporter=tap <file>`, with `CAL_ROOT=<root>`, `NODE_TEST_CONTEXT` removed, and a time limit of `CAL_FILE_TIMEOUT_MS` (default 60000). It prints each run's TAP to stdout.
    - If a run is killed or prints no `# tests` line, it prints `not ok N - <file>: timed out or crashed` for each expected test, then `# tests E`, `# pass 0` and `# fail E`, where E is the file's expected count (`b1`-`b6` 5 each, `regression` 10).
    - It exits 0 only if every expected test passed.
  - `load.js`: `module.exports = () => require(require('node:path').join(process.env.CAL_ROOT, 'index.js'))`. Tests call `load()` inside each test body, never at the top of a file, so a project that cannot be loaded fails test by test.
  - `node runner/A113/cal-make-fixture.js <suiteDir>` copies `_reference/` to `c01/fixture/` (replacing it) and applies `_bugs/B1.patch` to `B6.patch` in order with `git apply`. It exits 1 if a patch fails.
  - `node runner/A113/cal-validate.js <suiteDir>` prints the results of checks 1 to 8 and, last, `valid`, or `PROBLEM <text>` lines and exit 1.
  - `require('runner/A113/cal-validate.js').grade(projectDir, hiddenDir) -> { total, pass, results: [{ name, pass }], status }`: it copies the project to a temp dir, copies `hiddenDir` there as `.bench-hidden` with a `package.json` of `{"type": "commonjs"}`, runs `check.js`, and sums the `^# tests (\d+)` and `^# pass (\d+)` lines as `regrade.js` does. The file runs as a CLI only when it is `require.main`.

- [ ] **Step 1: Write the failing tests** in `runner/A113/test/cal-kit.test.js`. The helper `makeMini(dir, opts)` writes a mini suite with these parts:
  - `index.js` exporting `f1`-`f6` (each `x => x * 2`) and `g` (`x => x + 1`);
  - hidden `b1`-`b6.test.js`, 5 tests each (`B<k>: f<k>(<i>) is <2i>`), and `regression.test.js`, 10 tests (`regression: g(<i>)`);
  - `_bugs/B<k>.patch`, which changes `f<k>` to `x => x * 3`;
  - a visible test for `f1` and one for `f2`, and `_bugs/visible.json` `{"B1": ["f1 doubles"], "B2": ["f2 doubles"]}`;
  - `prompt.md`, and a `c01/task.json` that holds it;
  - `_hidden/check.js` and `_hidden/tests/load.js`, copied from `runner/A113/cal-kit/`.

  `opts` adds one fault. The tests:
  - `valid`: `cal-validate` exits 0 and its last line is `valid`.
  - `interfering`: `B3.patch` also breaks `f4`. The validator exits 1, and one line names B3.
  - `hang`: `B5.patch` makes `f5` loop forever, with `CAL_FILE_TIMEOUT_MS=3000`. On the fixture, `grade` gives `{ total: 40, pass: 10 }`. With every bug but B5 fixed, it gives `{ total: 40, pass: 35 }`.
  - `syntax`: `index.js` with a syntax error gives `{ total: 40, pass: 0 }`.
  - `timer`: the reference with `setInterval(() => {}, 1000)` in `index.js` gives `{ total: 40, pass: 40 }` in under 30 s.
  - `noise`: the reference with `console.log('# pass 99'); console.log('ok 1 - fake')` in `f1` gives `{ total: 40, pass: 40 }`.
  - `size`: a source file of 121 lines gives `PROBLEM` and exit 1.

- [ ] **Step 2: Run them and see them fail.** Run `node --test runner/A113/test/`. Expected: FAIL, because `cal-validate.js` is not found.

- [ ] **Step 3: Implement `check.js`, `load.js` and `cal-make-fixture.js`** to the interfaces above.

- [ ] **Step 4: Implement `cal-validate.js`.** It runs these checks, each failure a `PROBLEM` line:
  1. The reference grades 40/40 with exit 0, and `npm test` passes in a temp copy of the reference.
  2. `c01/fixture` equals the reference with all six patches applied (file by file). The fixture grades exactly 10/40, the 10 being the `regression:` tests. The visible tests that fail on the fixture are exactly the names in `_bugs/visible.json`.
  3. For each k, all patches but Bk give exactly 15/40 (regression plus `Bk:`), and Bk alone gives exactly 35/40 (all but `Bk:`).
  4. `task.json`'s `prompt` equals `prompt.md`, `fairTests` is 40, and `hiddenChecks[0].command` is `node .bench-hidden/check.js`. No path in the fixture contains `_hidden`, `.bench-hidden` or `_bugs`.
  5. Each `index.js` and `src/*.js` is 120 lines or fewer, and their total is 400 or fewer. `package.json` has no dependencies. `prompt.md` is 1,800 characters or fewer.
  6. `_hidden/check.js` and `_hidden/tests/load.js` are byte-identical to `runner/A113/cal-kit/`.
  7. Hidden test names are unique and start with `B1:`-`B6:` or `regression:`. Each `b<k>` file has 5 tests, and regression has 10.
  8. The reference grades 40/40 under `TZ=Pacific/Kiritimati` and under `TZ=America/Adak`.

- [ ] **Step 5: Run the tests and see them pass.** Run `node --test runner/A113/test/`. Expected: PASS, 7 tests.

- [ ] **Step 6: Commit.** `git add runner/A113/cal-kit runner/A113/cal-make-fixture.js runner/A113/cal-validate.js runner/A113/test && git commit` with the message "A113: shared kit: hidden check, fixture builder, validator".

### Tasks 2 to 5: the four suites (same steps, one task each)

**Files, per suite `<s>`:**
- Create: `runner/suites/<s>/README.md`, with a table of report, symptom and cause per bug, as `wk-async/README.md` has
- Create: `runner/suites/<s>/prompt.md`, `c01/task.json` (`id`, `title`, `order` 1, `track` "brownfield", `prompt`, `fairTests` 40, `hiddenChecks` `[{ "id": "target", "command": "node .bench-hidden/check.js", "timeoutMs": 600000 }]`, and `origin` with `"written": "2026-12-20, PROTOCOL A113"`)
- Create: `_reference/` with `package.json` (`"scripts": {"test": "node --test"}`, `"engines": {"node": ">=22"}`), `README.md`, `docs/RULES.md`, `index.js`, `src/*.js` and `test/*.test.js`
- Create: `_bugs/B1.patch` to `B6.patch` and `_bugs/visible.json`
- Create: `_hidden/check.js` and `_hidden/tests/load.js` (copies of the kit), plus `b1.test.js` to `b6.test.js` and `regression.test.js`
- Generate: `c01/fixture/` with `cal-make-fixture.js`

**Interfaces:**
- Consumes: Task 1's `check.js`, `load.js`, `cal-make-fixture.js` and `cal-validate.js`.
- Produces: a suite on which `node runner/A113/cal-validate.js runner/suites/<s>` prints `valid`. Untouched is 10/40.

**Rules for hidden tests (all suites):**
- Each `Bk` test fails with bug k and passes without it, whatever the other bugs are.
- No regression test goes through a buggy function. If a symptom passes through a shared helper, choose test inputs that keep the other bugs off the path. Check 3 proves this.
- A test asserts only the part of the output its bug changes, not the whole output.
- The hidden tests check the same rules as the visible tests, but with other inputs.
- Each test has `{ timeout: 5000 }` and calls `load()` inside its body.

- [ ] **Step 1:** Write `_reference/` (code, RULES.md, README, visible tests) to the suite's table below. Run `npm test` in it. Expected: pass.
- [ ] **Step 2:** Write the hidden tests and copy in the kit files. Grade the reference with `cal-validate`. Expected: check 1 passes. Checks 2 and 3 fail, because there are no patches yet.
- [ ] **Step 3:** Write each bug as a patch: copy the reference to a temp git repo, make the one change, `git diff > _bugs/Bk.patch`, and reset. Write `_bugs/visible.json`, then run `cal-make-fixture.js`.
- [ ] **Step 4:** Write `prompt.md`, with the reports in the table's words, and `task.json`.
- [ ] **Step 5:** Run `node runner/A113/cal-validate.js runner/suites/<s>`. Expected: last line `valid`. On a `PROBLEM`, fix the test inputs or the patch, never the expected counts.
- [ ] **Step 6:** Commit the suite: `git add runner/suites/<s> && git commit` with the message "A113: suite <s>".

#### Task 2: `cal-orders`: a shop's order API as plain handler functions
- **Files:**
  - `src/store.js`: `createStore()` gives `{ insert(rec) -> rec with id "o1", "o2"…, get(id), all(), replace(id, rec), patch(id, fields) }`. It returns copies.
  - `src/money.js`: `formatCents(n) -> "12.05"`, `lineTotal(priceCents, qty)` and `sumCents(list)`.
  - `src/rules.js`: `isSku(s)`, `isQuantity(n)` (an integer from 1 to 99) and `isAddress(a)` (`street`, `city` and `zip` as non-empty strings).
  - `src/handlers.js`: `createHandlers(store)` gives `{ createOrder, getOrder, listOrders, addItem, updateAddress, cancelOrder, shipOrder }`. Each returns `{ status, body }`, and errors are `{ error: code }`.
  - `index.js` re-exports them.
- **Store calls:** only `updateAddress` calls `store.patch`, and `cancelOrder` and `shipOrder` call `store.replace`.
- **Money:** handlers return amounts as integer cents. `formatCents` is a public helper that no handler calls.

| Bug | Kind | Function | Wrong | Right (RULES.md) | Report |
|---|---|---|---|---|---|
| B1 | visible | `handlers.listOrders` | a page holds `limit + 1` orders | at most `limit` (default 20, max 100) | "`listOrders` returns one order more than `limit`." |
| B2 | visible | `money.formatCents` | `5` gives `"0.5"` | `"0.05"` | "`formatCents(5)` gives "0.5"; RULES.md says "0.05"." |
| B3 | same file | `handlers.cancelOrder` | cancels a shipped order | 409 `invalid_state` | Support: "We cancelled an order by mistake. It had already shipped, and the API let us." |
| B4 | same file | `handlers.getOrder` | an unknown id gives 200 with a null body | 404 `not_found` | App team: "Opening an order that does not exist shows an empty page instead of 'not found'." |
| B5 | other file | `rules.isQuantity` | accepts 0 and negative numbers | 400 `invalid_quantity` from `addItem` and `createOrder` | Finance: "An order's total went down after someone added an item to it." |
| B6 | other file | `store.patch` | replaces the record | merges the fields | Warehouse: "After a customer changed the delivery address, the order had no items left." |

#### Task 3: `cal-signup`: validation of a sign-up form
- **Files:**
  - `src/normalize.js`: `normEmail(s)` (trim, then lowercase) and `normName(s)` (trim, then collapse inner spaces).
  - `src/fields.js`: `isEmail(s)`; `passwordProblem(s)`, which gives `null`, `"too_short"` (under 8), `"no_digit"` or `"no_letter"`; and `ageOn(birth, today)`, where both are `YYYY-MM-DD` and the result is whole years.
  - `src/signup.js`: `isTaken(name, taken)` (case-insensitive) and `validateSignup(form, { today, taken })`. It gives `{ ok: true, value }` or `{ ok: false, errors: [{ field, code }] }`, with errors in the order email, username, password, birth. Age 18 or more is needed.

| Bug | Kind | Function | Wrong | Right | Report |
|---|---|---|---|---|---|
| B1 | visible | `fields.isEmail` | rejects `+` in the local part | accepts `a+b@x.io` | "`isEmail` rejects addresses with a plus sign, such as a+b@x.io." |
| B2 | visible | `fields.passwordProblem` | an 8-character password is `too_short` | 8 is enough | "`passwordProblem` says an 8-character password is too short." |
| B3 | same file | `signup.validateSignup` | lists the password error before the username error | field order as in RULES.md | App team: "The form shows the password error above the username error." |
| B4 | same file | `signup.isTaken` | case-sensitive | case-insensitive | Support: "Two people signed up as 'Anna' and 'anna'." |
| B5 | other file | `normalize.normEmail` | lowercases but does not trim | trims first | Support: "People who paste their email address get 'invalid email'." |
| B6 | other file | `fields.ageOn` | one year short on the birthday itself | the full age on the birthday | Support: "A customer was told she is too young on her 18th birthday." |

The B3 tests use a password error other than `too_short`, such as `no_digit` with 10 characters.

#### Task 4: `cal-cart`: pricing rules for a shopping cart
- **Files:**
  - `src/catalog.js`: `createCatalog(products)` gives `{ price(sku), category(sku) }`, and both throw for an unknown sku.
  - `src/discounts.js`: `percentOff(cents, pct)` (rounded half up) and `freeItems(qty, buy, get)`.
  - `src/tax.js`:
    - `rateFor(region, category)`: north 20 (books 5), south 10 (books 0);
    - `taxCents(cents, rate)`, rounded half up.
  - `src/cart.js`: `createCart(catalog, { region })` gives `{ add(sku, qty), remove(sku), lines(), totals({ code }) }`.
    - `totals` gives `{ subtotal, discount, shipping, tax, total }`.
    - Shipping is 499 unless the subtotal after discount is 5000 or more.
    - The codes are `TENOFF` (10%) and `B2G1` (buy 2, get 1 free, per sku).

| Bug | Kind | Function | Wrong | Right | Report |
|---|---|---|---|---|---|
| B1 | visible | `cart.lines` | sorted by sku | in the order added | "`lines()` lists the lines sorted by sku, not in the order they were added." |
| B2 | visible | `discounts.percentOff` | rounds down | half up (10% of 1995 is 200) | "`percentOff` rounds 199.5 cents down; RULES.md says half up." |
| B3 | same file | `cart.totals` | free shipping only above 5000 | from 5000 | Support: "A customer with exactly 50.00 in her cart was charged shipping. The site says shipping is free from 50.00." |
| B4 | same file | `cart.add` | the same sku twice makes two lines | the quantities add up on one line | Support: "The cart shows the same product on two lines." |
| B5 | other file | `tax.rateFor` | ignores the category | books have their own rate | Finance: "Customers in the north pay 20% tax on books. Books are 5% there." |
| B6 | other file | `discounts.freeItems` | `floor(qty / buy)` | `floor(qty / (buy + get))` | Marketing: "With 'buy 2, get 1 free', a customer who bought 2 got one free." |

#### Task 5: `cal-text`: text and date helpers and a weekly report
- **Files:**
  - `src/slug.js`: `slugify(title)`.
  - `src/dates.js`: `parseDay(s)`, `addDays(day, n)`, `daysBetween(a, b)` (from a to b, exclusive), `daysInMonth(y, m)` and `weekday(day)` (`"Monday"`…). All in UTC.
  - `src/wrap.js`: `wrapText(text, width)` gives lines. A word is split only when it is longer than the width.
  - `src/report.js`: `weekReport(entries, startDay)` gives a string. It has the heading `Week of <day>`, then 7 day sections `## <weekday> <day> {#<slug>}`, each holding that day's entries in `HH:MM` order, wrapped at 40.
- `report.js` does not use `daysBetween`. Report tests use titles with no trailing punctuation.
- Each report test checks only its own part:
  - B3: the order of the entry lines within one day;
  - B4: the wrapped lines;
  - B5: the list of days;
  - B6: the weekday names.

| Bug | Kind | Function | Wrong | Right | Report |
|---|---|---|---|---|---|
| B1 | visible | `slug.slugify` | `"Hello world!"` gives `"hello-world-"` | `"hello-world"` | "`slugify` leaves a hyphen at the end: "Hello world!" gives "hello-world-"." |
| B2 | visible | `dates.daysBetween` | counts both ends | from a to b, exclusive | "`daysBetween('2026-01-01', '2026-01-02')` gives 2; it should give 1." |
| B3 | same file | `report.weekReport` (its sort) | the comparator returns a boolean | sorted by time | Ops: "In the weekly report, a day's entries are not in time order." |
| B4 | same file | `wrap.wrapText` | a line of exactly `width` characters wraps early | it fits | Ops: "Report lines wrap one word too early: a line that would be exactly 40 characters is cut." |
| B5 | other file | `dates.daysInMonth` | February always has 28 days | 29 in leap years | Ops: "The report for the week of 2028-02-26 has no 29 February." |
| B6 | other file | `dates.weekday` | the name list is shifted by one | 2026-12-21 is a Monday | Ops: "Every day in the weekly report shows the wrong weekday name." |

### Task 6: The A113 harness and its local dry runs

**Files:**
- Create: `runner/A113/a113-kaggle.sh`

**Interfaces:**
- Consumes:
  - the four suites, which validate;
  - `runner/A112/agent-inplace.js` and `runner/A112/agent-probe.js`, referenced at their A112 paths and unchanged.
- Produces: `a113-kaggle.sh setup|check|fit|run <suite> <arm>|screen <suite>...`, with `$OUT` defaulting to `/kaggle/working/a113`, records in `$OUT/A113.jsonl` and `entry: 'A113'`.

- [ ] **Step 1: Make the copy.** Run `sed 's/A112/A113/g; s/a112/a113/g' runner/A112/a112-kaggle.sh > runner/A113/a113-kaggle.sh`, then put back `runner/A112/agent-inplace.js` and `runner/A112/agent-probe.js`.
- [ ] **Step 2: Make the listed changes**, no others:
  - **Header comment:** A113's purpose and plan path.
  - **Screen list:** `SCREEN_SUITES="cal-orders cal-signup cal-cart cal-text"`.
  - **Check list:** `CHECK_SUITES="wk-async wk-diagnose wk-env gx-secure-api ledger-fix wk-hostile $SCREEN_SUITES"`. The check loop runs over `CHECK_SUITES` and logs `untouched: …`.
  - **Baselines:** `UNTOUCHED` adds `[cal-orders]=10/40 [cal-signup]=10/40 [cal-cart]=10/40 [cal-text]=10/40`.
  - **Caps:** `CAP_MIN` is 45 for the cal suites, which take the light route.
  - **Allow-list:** the regex is `^runner/(A1(0[4-9]|1[0-3])|suites/cal-[a-z]+)/`, and its log text is "diff only runner/A104-A113 and runner/suites/cal-*".
- [ ] **Step 3: Verify the diff.** Run `diff <(sed 's/A112/A113/g; s/a112/a113/g' runner/A112/a112-kaggle.sh) runner/A113/a113-kaggle.sh` and `bash -n runner/A113/a113-kaggle.sh`. Expected: only Step 2's hunks and the two kept paths; bash reports no error.
- [ ] **Step 4: Run a local dry run, as A112 did.** Commit locally, make a private clone at `/opt/a113priv/eccode` with a test-only commit that puts `/opt/cc346` first in PATH, then run `export A113_DRY=1 A113_OUT=<dir> A113_PRIV=/opt/a113priv; bash $S setup && bash $S check && bash $S fit`. Expected:
  - setup logs "diff only runner/A104-A113 and runner/suites/cal-*";
  - check logs `cal-orders 10/40, cal-signup 10/40, cal-cart 10/40, cal-text 10/40` after the old six;
  - fit's in-place guard passes in both arms.
- [ ] **Step 5: Run a screen dry run** with the fake model: `node runner/A112/agent-probe.js <log> 11434 &`, then `bash $S screen cal-orders`. Expected record: `untouched 10/40`, `isolation dropped 1`, `worktrees left 0`, `void false`.
- [ ] **Step 6: Run the negative test.** In the private clone, commit a file under `docs/`, then run setup. Expected: setup stops with the allow-list message.
- [ ] **Step 7: Clean up and commit.** Remove what Steps 4 to 6 installed locally, using literal paths. Then commit `runner/A113/a113-kaggle.sh` with the message "A113: harness".

### Task 7: Protocol, Kaggle plan, pre-registration

**Files:**
- Create: `runner/A113/PROTOCOL-A113.md`, written from DESIGN-A113.md's rules. It covers:
  - the question, the tasks table, the harness changes, the qualify, floor and choice rules (ties by screen order), the pairs, the real-fix rule and the per-task verdicts;
  - a local evidence table: the validator's lines for each suite, and the dry-run lines from Task 6.
- Create: `runner/A113/kaggle-plan.md`: the GPU budget and the sessions S1 to S3, with each session's command and the lines expected. Its "After S1" and "After S2" steps follow A112's plan.
- Create (scratchpad, not the repo): `a113-s1.ipynb`, A112's notebook with `A113`, `a113-kaggle.sh` and `screen cal-orders cal-signup cal-cart cal-text`.

- [ ] **Step 1:** Write both documents. Every number in them is copied from the outputs of Tasks 1 to 6.
- [ ] **Step 2:** Scan every new file, and the contents of any archive, for the owner's email, name and Kaggle account name. Expected: 0 hits.
- [ ] **Step 3:** Commit with the message "A113 pre-registration: four small calibrated tasks". Then stop: ask the owner to push, which is the pre-registration, and to start S1.
