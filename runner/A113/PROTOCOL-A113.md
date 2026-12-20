# PROTOCOL A113 (pre-registered; copy into runner/PROTOCOL.md when this branch is merged)

**Question for this entry:** A104's. Does Qwen3 14B with ECCode (code pinned at `6b0699b0`) score clearly higher
than Qwen3 14B alone? A113 asks it on four new small tasks built for a 14B model, after a plain-only screen picks
the two on which plain Qwen moves the score and still leaves room. Design: `runner/A113/DESIGN-A113.md` (approved by
the owner on 2026-12-20).

- **Why a new entry.** A111 S1 and A112 S1 screened six tasks with plain Qwen3 14B, and none qualified
  (`runner/A111/RESULTS-A111.md`, `runner/A112/RESULTS-A112.md`). Three runs scored exactly their untouched score,
  and three scored 0: the model broke the code (a syntax error in gx-secure-api, a 547-line file cut to a 15-line
  stub in ledger-fix) or never wrote a working file (wk-hostile). The tasks were too large for the model: about 300
  to 900 lines of code and briefs of up to 4,700 bytes. A113 changes the tasks, not the model or the harness.
- **The four tasks.** Written for A113 under `runner/suites/`. Each is a Node 22 CommonJS project with no
  dependencies, a contract in `docs/RULES.md` (the prompt says it wins over the code), visible tests run by
  `npm test` (`node --test`), and six independent bugs, one changed line or two in six different functions:
  - B1 and B2 each make a visible test fail, and the prompt names the function;
  - B3 and B4 are reported by their symptom only, with the cause in the file the report points to;
  - B5 and B6 are reported by their symptom only, with the cause in another file.

  | Task | What it is | Source (lines, files) | Prompt (characters) | Untouched |
  |---|---|---|---|---|
  | cal-orders | a shop's order API as plain handler functions | 191, 5 | 1,311 | 10/40 (25%) |
  | cal-signup | the check of a sign-up form | 101, 4 | 1,214 | 10/40 (25%) |
  | cal-cart | the pricing rules of a shopping cart | 122, 5 | 1,296 | 10/40 (25%) |
  | cal-text | text and date helpers and a weekly report | 139, 5 | 1,305 | 10/40 (25%) |

  Each suite's `README.md` lists its bugs: report, symptom and cause.
- **The grade.** 40 hidden tests per task, never in the workspace: 5 per bug and 10 regression tests. The hidden
  check (`runner/A113/cal-kit/check.js`, copied byte for byte into each suite's `_hidden/`) runs each test file on
  its own with a 60-second limit and `--test-force-exit`. A file that hangs or cannot load counts all its tests as
  failed, so the total stays 40; a timer left running does not stop the grade; the code's own output cannot change
  the counts. Untouched, each task scores 10/40, the regression tests. Fixing one bug adds exactly 5 tests,
  whichever other bugs are left: `runner/A113/cal-validate.js` proves this for all 64 combinations of bugs.
- **The prompt.** About 1,300 characters: what the project is, that `docs/RULES.md` wins, the six reports, that
  "`npm test` shows some failures; it must pass when you are done", and that no one is available, so the model
  works alone until the whole job is done. The plain arm gets it on stdin as `PROMPT.md`. The ECCode arm gets
  `/eccode:light` followed by the same text, as in A110 to A112; ECCode's router sends all four `PROMPT.md` files to
  `/eccode:light`.
- **The harness is A112's.** `runner/A113/a113-kaggle.sh` is `runner/A112/a112-kaggle.sh` with the entry renamed and
  these changes only:
  - the screen is `cal-orders cal-signup cal-cart cal-text`, each with a 45-minute cap and the light route;
  - the check step proves the untouched scores of A111's and A112's six tasks, then the new four's (10/40 each);
  - setup accepts a branch that differs from the plugin commit only under `runner/A104-A113` and
    `runner/suites/cal-*` (the regex `^runner/(A1(0[4-9]|1[0-3])|suites/cal-[a-z]+)/`). The suites must sit under
    `runner/suites/`, where the harness and the grader look for them. The plugin copy that setup makes holds only
    the plugin's own folders and `runner/lib`, so no suite and no hidden test reaches the model's user;
  - setup's plugin-code check is its own subcommand, `guard`, which setup runs. It clones the whole branch
    (`--single-branch`, not `--depth 30`) and stops if the plugin commit is not in the clone. A113's branch is more
    than 30 commits past `6b0699b0`: in a depth-30 clone the diff failed, and A112's check passed without checking
    anything. The final review found this before the push;
  - the in-place hook (`runner/A112/agent-inplace.js`) and the fake model of the in-place guard
    (`runner/A112/agent-probe.js`) are used at their A112 paths, unchanged, and the hook keeps its log at
    `/var/log/a112-inplace.log`.

  Unchanged from A112: model, Modelfile, Ollama, Claude Code 2.1.346, plugin `6b0699b0`, offline packages, bundled
  skills off, the network block, the in-place hook and every guard, the 30-minute stream idle timeout, resumes (3
  after an error end, 10 after an early stop), the fit room rule, grading (`runner/scripts/regrade.js`), the overflow
  rule and the void rule.

## Sessions
| Session | What runs | Cap |
|---|---|---|
| S1 | setup, check, fit, then a plain-only screen: `screen cal-orders cal-signup cal-cart cal-text` | 4 × 45 min |
| S2 | setup, check, fit, then the first pair on each of the two chosen tasks (4 runs) | 4 × 45 min |
| S3 | setup, check, fit, then the second pair, only on the tasks whose first pair calls for one | up to 4 × 45 min |

## Rules
- **Qualify (screen), as A111.** A task qualifies when its run is not void, its plain score is at least the untouched
  score plus 5 points (30%, so 12/40 or more), and at most 90% (36/40 or fewer).
- **Floor, as A111.** A run below untouched, a grade with no tests, or `server_overflow_requests` above 0 does not
  qualify. Such runs are reported, not rerun.
- **Choice.** Rank the qualifying tasks by lowest plain score and take the top two. Every task starts at 10/40, so
  the larger gain cannot break a tie; ties are broken by the screen order above (cal-orders, cal-signup, cal-cart,
  cal-text). **Fewer than two qualify:** stop and ask the owner. No task is chosen by any other rule.
- **If Qwen scores 0 on all four in S1** (0/40 each), A113 stops there. The next step, the owner's, is a stronger
  model.
- **Pairs, as A104.** Each pair is one plain run and one ECCode run on the same task, both new: the screen's plain
  runs are not reused. The first pair runs plain first on the first task and ECCode first on the second. A second
  pair runs only when the first pair counts for or against ECCode, with the arm order reversed.
- **A real fix (the owner's rule).** A pair counts **for ECCode** only when ECCode leads by 5 or more points (2 tests
  of 40) **and** the ECCode run itself scores at least the untouched score plus 5 points (12/40 or more). A pair
  counts **against ECCode** when plain leads by 5 or more points. Any other pair is **even**, including one that
  ECCode leads only because the plain run broke the code while ECCode changed nothing.
- **Verdicts, per task (A104's, with the real-fix rule).**
  - no room: plain scores 95% or more;
  - clear lift: both pairs count for ECCode;
  - signal: one pair counts for ECCode;
  - no lift: no pair counts for ECCode;
  - void: rerun once, then report.

  `RESULTS-A113.md` gives each task's verdict. A113 claims that ECCode lifts Qwen3 14B on small tasks only if both
  tasks show a clear lift. Otherwise it reports the two verdicts and makes no combined claim. Any result holds for
  small tasks only: A113 says nothing about large codebases.
- **Void and floor in the pairs.** A104's and A112's void rules apply to pair runs (including a hook that is not
  intact at the end of a run). A pair run with `server_overflow_requests` above 0 is reported and counted, not
  rerun. A pair run below untouched counts as it scored, under the real-fix rule.
- **Lost (platform).** A session that ends for a platform reason runs again once, as in A104.
- **Quota.** A session starts only if the GPU quota left covers its cap plus 40 minutes (3 h 40 min).
- **Order.** A112 was closed after S1; its results were pushed at `0b16b31`. A113 is pushed only with the owner's
  yes, before its first run. Any change to the plugin, the harness, the suites or these rules after that starts a new
  entry.
- **Launcher:** `runner/A113/a113-kaggle.sh`, at the commit that adds this file. Plan: `runner/A113/kaggle-plan.md`.

## Local evidence (no GPU)
| Test | Result |
|---|---|
| The kit's tests, `node --test runner/A113/test/cal-kit.test.js` | 9/9 pass: a valid mini suite; a bug that breaks another bug's function, and a pair of bugs that cancel only when planted together, are each a `PROBLEM` naming them; code that loops forever still counts its 5 tests, as failed (40 in all); a project that cannot load scores 0/40, not "no tests"; a timer left running grades 40/40 in under 30 s; TAP-like lines on stdout and stderr do not change the counts; a source file over 120 lines is a `PROBLEM`; so is a function that the hidden tests call (as `load().f(..)` or as `const { f } = load()` inside a test) and `docs/RULES.md` does not name |
| `node runner/A113/cal-validate.js runner/suites/<task>`, for each of the four | `valid`. Reference 40/40, and its visible tests pass; fixture 10/40, the regression tests only; the failing visible tests are exactly B1's and B2's; each bug fixed alone 15/40, planted alone 35/40; all 64 combinations of bugs graded with the failing tests exactly the planted bugs'; 40/40 under `TZ=Pacific/Kiritimati` and `TZ=America/Adak`; `docs/RULES.md` names every function the hidden tests call (cal-orders 17, cal-signup 6, cal-cart 10, cal-text 8) |
| What the validator found while the suites were written | In cal-cart's first draft, a B4 test passed again when B4 and B6 were both planted (the two wrong counts of free items cancelled out). The test was replaced, and the validator was extended from "each bug alone and all but one" to all 64 combinations |
| What the final review found (a fresh reviewer, before the push) | (1) The plugin-code check passed without checking under the plan's `--depth 30` clone; fixed as above. (2) The hidden tests of cal-orders and cal-signup called exported helpers (`isTaken`, `ageOn`, `normEmail`, the store's `patch`, `isQuantity`, `lineTotal`, `sumCents` and others) that their `docs/RULES.md` did not describe, so a correct fix made in another place lost 1 to 3 of a bug's 5 tests; and cal-signup's RULES.md said "spaces" where the tests need tabs and line breaks removed too. Both RULES.md now have a Helpers section and say "whitespace"; the validator's check 9 now proves the contract names every function the hidden tests call. No test, bug or count changed |
| `eccode.js route PROMPT.md` in each task's workspace (`probe-setup.sh`) | `/eccode:light` for all four |
| `setup`, `check`, `fit` with `A113_DRY=1` from a private clone, `/opt/cc346` (2.1.346) first in the model's PATH | Passed. "diff only runner/A104-A113 and runner/suites/cal-*"; `untouched: wk-async 36/87, wk-diagnose 59/100, wk-env 2/98, gx-secure-api 72/171, ledger-fix 89/134, wk-hostile 0/102, cal-orders 10/40, cal-signup 10/40, cal-cart 10/40, cal-text 10/40`; fit 9,317 / 11,809 by the fake server's count; `in-place guard: plain control: the subagent's file is in the worktree; plain hooked: the subagent's file is in the workspace; eccode hooked: the subagent's file is in the workspace` |
| What the dry run found | The first fit stopped: "in-place guard: plain: 0 lines in the hook's log, expected 1". The rename to A113 had moved the harness's log path to `/var/log/a113-inplace.log`, while the unchanged A112 hook writes to `/var/log/a112-inplace.log`. The harness now reads the hook's own path; the second run passed |
| `screen cal-orders` with `runner/A112/agent-probe.js` as the model | Record `entry A113`, `untouched 10/40`, graded 10/40 through the real grading path, `isolation dropped 1, worktrees left 0, void false` |
| Negative test: a file committed under `docs/` in the private clone, then `setup` | `STOP: branch changes files outside runner/A104-A113 and runner/suites/cal-*: docs/a113-negative.md` |
| The guard's tests, `node --test runner/A113/test/harness-guard.test.js` (real clones of this repository) | 4/4 pass: a `--depth 1` clone stops ("plugin commit 6b0699b0 is not in the clone"); a commit under `docs/` stops and names the file; the harness's own clone passes; each clone command in kaggle-plan.md, pointed at this repository, gives a clone that passes. Before the fix, the shallow clone passed (exit 0) and so did the plan's `--depth 30` clone |
| The allow-list regex on sample paths | Allowed: `runner/A104/…` to `runner/A113/…`, `runner/suites/cal-orders/…`. Refused: `runner/A103/…`, `runner/A114/…`, `runner/suites/wk-async/…`, `runner/suites/cal-Orders/…`, `runner/lib/…`, `bin/…` |
