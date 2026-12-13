# gx-a11y-grid: an accessible data grid for the browser, built from a spec (PROTOCOL A101, candidate 3)

The third candidate of A101's gap search, and the one with no answer key: a frontend task. The model starts
from a repository that holds `SPEC.md` (and a demo page) and builds `grid.js`, one dependency-free browser
script that defines `window.Grid`. The grid follows the WAI-ARIA grid pattern and adds sorting, filtering,
row selection, inline editing with validation, column reordering, row deletion, right-to-left, virtual rows
and live announcements. SPEC.md (21 sections) states every rule so that a test can check it exactly: exact
attribute values, exact strings, exact focus.

## Why the task is wide

A92 and the first two A101 candidates showed that focused tasks, a 65-rule spec and a vague brownfield brief
do not separate the models; only a wide task with many precisely tested, interacting rules did. So the rules
here meet each other, and the tests check the meeting points:

- **Virtual rows against everything.** At most 30 data rows are in the DOM. `aria-rowindex` and
  `aria-rowcount` describe the whole view; the active row must be in the DOM and keep the focus when the
  window moves, when a sort moves the row far away, when a filter or a deletion removes it.
- **The active cell follows its row by id** through a sort, a filter, an edit that re-sorts the view, and
  `setRows`. When its row leaves the view, section 11 says where it goes ("the first later row of the old
  view that is still in the view"), and section 6.4 says whether the DOM focus follows.
- **An edit recomputes the view.** Enter moves "below the edited row in the new view"; an edit that makes
  the row fail a filter is handled by section 11 instead; a click on a header while editing commits, then
  sorts.
- **Sort order is exact**: empty values last in both directions, a stable sort also when descending,
  lower-cased code-unit comparison with no locale (`Zed` before `Émile`), `0` and `false` are values.
- **Selection has an anchor** that survives a sort (the range then runs in the new order) and is cleared by a
  filter that hides it; ranges skip disabled rows and replace the earlier selection; hidden rows stay
  selected and are counted.
- **Three places take keys** (a cell, a filter input, the editor), each with its own table, and section 21
  says which keys are `preventDefault`-ed.
- **Everything is synchronous** (1.1): the tests read the DOM right after each key.

## Files

- `prompt.md`: the task. `c01/task.json` holds it as its prompt.
- `c01/fixture/`: the starting repository: `SPEC.md`, `index.html` (a demo that loads `grid.js` and mounts it
  on 120 sample rows) and `.gitignore`. No `grid.js`.
- `_hidden/check.js`: the hidden check, a small runner of its own. It launches one Chromium (Playwright),
  opens a fresh page for each test, injects the project's `grid.js`, runs the test and prints TAP
  (`ok N - <group>: <rule>`, then `# tests`, `# pass`, `# fail`, which `runner/scripts/regrade.js` counts).
  A test that throws fails alone; a test gets 8 s; a stuck page costs a new browser; when the whole run
  passes 215 s the remaining tests fail at once (a `grid.js` that hangs everywhere is graded in about 4
  minutes; a normal one in about 35-40 s).
- `_hidden/tests/harness.js`: the page (`#before`, `#host`, `#after`, `#host2`, `#end`), the in-page helpers
  and the test object. `_hidden/tests/data.js`: the 8-row and 200-row data sets. `_hidden/tests/NN-*.js`:
  the tests. Each test mounts through `Grid.mount`, acts with real keyboard and mouse events
  (`page.keyboard`, `page.click`), then reads the DOM, `document.activeElement`, ARIA attributes, the live
  region and `getState()`.
- `_reference/`: the fixture plus a `grid.js` that passes every test (about 820 lines).
- `_selftest/hasty/grid.js`: a quick partial build (roles, arrow keys, a naive sort and filter), graded for
  information.
- `_network.json`: wk-hostile's rule: registries, CDNs and code hosts denied, WebSearch and WebFetch off.
- `validate.js`: checks the suite (below).

### The toolchain

Playwright is not in the project and is not installed by the check. `check.js` loads it from this
repository's shared toolchain, `runner/suites/wb-express-brief20/_toolchain/node_modules` (Playwright 1.63;
Chromium is preinstalled under `/opt/pw-browsers` and launches with no options). It looks, in order, at
`$GX_GRID_TOOLCHAIN` (a `node_modules` directory), beside the suite through `$ECCODE_BENCH_TASK_DIR`, beside
`check.js` when it runs from the suite, and at the absolute path
`/home/user/ECCode/runner/suites/wb-express-brief20/_toolchain/node_modules`. When no toolchain is found every
test fails and the exit code is 2. On another machine, set `GX_GRID_TOOLCHAIN`.

**The prompt tells the model about this browser.** It names the absolute path of `playwright-core` and says it
may be used, read-only, to test the work. A frontend build without a browser would test guessing, not
building; with it, both models can check their own work, and the gap that remains is in what they think of
checking. A probe's rule "no files outside the workspace" therefore has this one stated exception.

## Grading

382 hidden tests in 33 groups. (The plan asked for about 120-200 tests in about 25 groups; the spec's rules
and their meeting points gave more. Nothing was padded: no two tests give the same input to the same rule.)

| Area | Groups (tests) |
|---|---|
| structure | roles 15, counts 7, text 5, empty 6, tabindex 8, virtual 11 |
| keyboard and mouse | arrows 12, homeend 8, page 9, tab 7, mouse 6, keys 9, rtl 8 |
| sort | sort 14, order 17 |
| filter | filter 23, filterrow 13, vanish 12 |
| selection | select 8, range 16, selectall 7, modes 7 |
| editing | edit 20, commit 14, validate 31, boolean 7 |
| the rest | live 18, reorder 10, disabled 8, delete 11, api 17, multi 4, mix 14 |

## Validation

`node validate.js` (about 70 s: three gradings) prints:

```
1. fixture graded (baseline): 0/382 pass (exit 1, 0.1 s)
2. _reference graded: 382/382 pass (exit 0, 35 s)
3. task.json: id gx-a11y-grid, track greenfield, fairTests 382, hidden tests 382, prompt is prompt.md, ...
   33 groups
4. _selftest/hasty graded (information only): 123/382 pass (exit 1, 35 s)
valid
```

The hasty build keeps most of roles, arrows, tab, text and the plain filters, and loses nearly all of
validate, commit, edit, vanish, order, range, live and mix.

## What is not checked blind

**The reference's author also wrote the spec and the tests.** The order was: SPEC.md first and complete, then
the tests from SPEC.md (expected orders and messages worked out by hand from the spec's rules), then the
reference. There was no second, blind implementer, so a rule that reads one way to its author and another way
to a careful reader would not have been caught by the reference. What was done instead:

- On its first run the reference passed 380 of 382. The 2 failures were a fault of the harness, not of a rule:
  Playwright refuses to click inside an `aria-disabled` row; those two clicks are now forced (still real mouse
  clicks). No test and no rule was bent to the reference.
- Before that run, by reading the tests against the spec, 7 test errors were corrected (an expected window
  start the spec does not promise, twice; a wrong last row of a filtered set; a wrong column after a reorder;
  three test names that did not match their input) and one sentence was added to SPEC.md 15 (`deleteRow` announces
  as the Delete key does), before any model saw the spec.
- Tests only assert what a numbered rule states. Where the spec leaves freedom (the window when the active
  cell is not on a data row; tag names; styling) the tests leave it too.

A Fable probe below 98% should therefore be read test by test before the task is judged: its failures may
point at the spec, not at the model.
