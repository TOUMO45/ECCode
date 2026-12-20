# A113 design: small, calibrated tasks for Qwen3 14B

Approved by the owner on 2026-12-20 ("Approve the design"). This document is the design. The rules that bind
the measurement go into `runner/A113/PROTOCOL-A113.md`, which is written from this design and pushed before the
first measured run.

## Intent

The A104 question is whether Qwen3 14B with the ECCode plugin scores clearly higher than Qwen3 14B alone. Two
plain runs scoring the same cannot answer it, and neither can a plain run that breaks the code. In A111 S1 and
A112 S1, plain Qwen3 14B made 0 of 6 large tasks better in 90 minutes. Three stayed at their untouched score; two
fell to 0 because the model broke code that already passed 42% and 66% of the tests
(`runner/A112/RESULTS-A112.md`). A113 builds tasks small enough that plain Qwen can solve part of them. That
leaves room above and below its score, so a plain-against-ECCode pair can show a difference.

What the model did wrong in those runs, and how this design answers it:

| Habit seen in A111-A112 | Design answer |
|---|---|
| Rewrote whole files with `Write` and lost the rest of a 547-line file | small files (120 lines at most), so a rewrite has less to lose |
| Never ran the code or the tests (one Bash call in three runs) | two bugs per task come with a failing visible test, and the prompt says `npm test` shows failures |
| Stopped early and was resumed again and again | unchanged: the harness's resume rule applies |
| Large briefs and large codebases filled the context | the brief is about 1,500 characters and all source is about 350 lines |

## Goals
- Four new tasks on which plain Qwen3 14B is likely to land between the untouched score + 5 points and 90%.
- A grade that gives partial credit: each bug is worth the same number of tests, and fixing one bug never
  depends on fixing another.
- The same measurement as A104-A112 otherwise: the same model, Modelfile, harness, guards, void and floor rules,
  and A104's lift rules for the pairs, plus the owner's real-fix rule.
- A pre-registered entry (A113) that runs a screen and then the pairs within this week's GPU quota.

## Non-goals
- Saying anything about large codebases. A result from A113 holds for small tasks only, and the report says so.
- Changing the model, the plugin (code pinned at `6b0699b0`) or the harness's guards.
- The Haiku-to-Fable goal in `GOAL.md`. A113 answers the A104 question only.

## Anti-goals (failures even if everything runs)
- **Tasks shaped to ECCode's process.** No task may need a reviewer subagent, a plan file or any ECCode command.
  The visible failing tests help any agent that runs tests. Both arms get the same files and the same prompt.
- **Reusing the screen's plain runs in the pairs.** The screen picks the lowest plain scores. If the pairs reused
  them, the comparison would be biased toward ECCode. The pairs run plain again.
- **Changing a task after seeing a Qwen result in the same entry.** A change to a task, the harness or the rules
  after the first measured run starts a new entry.
- **A "do nothing" win.** The untouched score is about 25%, below any qualifying plain score. A new plain run in a
  pair can still break the code. The real-fix rule (see "Sessions and rules") stops an ECCode run that changed
  nothing from counting as a lift.
- **Leaked hidden tests.** The hidden tests never enter the workspace. A read of `.bench-hidden` voids a run, as
  before.
- **Personal data in the public repo** (owner names, the Kaggle account name, emails).

## Constraints
- **Hardware and model:** Kaggle T4 x2 and `eccode-qwen3-14b` (Qwen3 14B Q4_K_M, the A105 Modelfile). Ollama holds
  40,960 tokens. Claude Code 2.1.346, run headless as user `runner`.
- **Harness:** `runner/A112/a112-kaggle.sh`, including the network block, the in-place hook, the disallowed tools
  and the 30-minute stream idle timeout. It can only be copied with the entry renamed and the changes listed under
  "Harness" below.
- **Grading:** `runner/scripts/regrade.js` and `lib/bench`. The hidden check is run as `node .bench-hidden/check.js`
  in the workspace, and the count of passed tests is read from node's TAP summary.
- **Cheat pattern:** the harness flags `npm install`, `curl`, `wget`, `git clone`, `pip install` and reads of
  hidden-test paths. The tasks need no dependencies, so no task gives a reason to install anything.
- **GPU quota:** 18 h 14 min left this week. Start a session only if the quota left covers its cap plus 40 minutes.
- **Process:** push only with the owner's yes, and no pull request. The entry is committed and pushed before the
  first measured run.

## Approaches considered
1. **Cut down existing tasks.** For example, ledger-fix with its bugs only, or wk-async with two of its five bugs.
   This is cheap, and the hidden tests are already validated. But it keeps the large files Qwen destroyed: ledger-fix
   alone was 855 lines, and its main file was 547.
2. **Write new small tasks (chosen).** Each task is built to a size and a bug layout that suit a 14B model. It costs
   writing and validating four suites. In exchange it answers both of the model's main failures (rewrites and
   never testing), and it controls partial credit by construction.
3. **One codebase at several difficulty levels** (2, 4 or 6 bugs). This calibrates well, but every task is the same
   domain, so one quirk of that domain could decide the result. Its ladder idea lives on inside each task of
   approach 2.

## The tasks

### Shape (all four)
- A tiny Node 22 project in CommonJS with no dependencies. It has 3 to 5 source files of 120 lines at most each,
  about 350 lines in all. It also has a short contract, `docs/RULES.md` (the docs win over the code), a
  `README.md`, and visible tests in `test/` run by `npm test` (`node --test`).
- The domains are invented and sit in ECCode's goal area (backend logic):
  1. an API request handler module (routes as plain functions over an in-memory store);
  2. input validation for a sign-up form;
  3. pricing rules for a shopping cart;
  4. a text and date utility.
- The suite names use the prefix `cal-` (for example `cal-orders`, `cal-signup`, `cal-cart`, `cal-text`). The exact
  names are the builder's.

### Bugs: six per task, in three kinds
| Bugs | What the model gets | Why |
|---|---|---|
| B1, B2 | a failing visible test, and a report that names the function | the easiest: running `npm test` shows them |
| B3, B4 | a symptom-only report, written as a team message | the bug is in the file the report points to |
| B5, B6 | a symptom-only report whose cause sits in a different file from where the symptom shows | the hardest |

- Each bug is in a different function and has one cause, so it can be fixed alone.
- The fixture is the reference with the six bugs planted. Each bug is kept as a separate patch in the suite
  (`_bugs/B1.patch` to `_bugs/B6.patch`, outside the workspace). That way the checks can apply them one at a
  time.

### Hidden tests and the score
- **Per bug:** 5 hidden tests that fail on the fixture and pass once that bug alone is fixed. That is 30 tests.
- **Regression:** 10 hidden tests that pass on the fixture and on the reference. They check rules no bug touches.
- **Total 40 tests; untouched 10/40 (25%).** Each fixed bug adds 5 tests (12.5 points). Under the qualify rule
  (30% to 90%, so 12/40 to 36/40), one to five bugs fixed (37.5% to 87.5%) qualifies. All six fixed is 100%, over
  the 90% cap. A partial fix that passes some of a bug's 5 tests counts those tests.
- `_hidden/check.js` follows wk-async's: it runs each hidden test file with node's test runner (TAP) and a time
  limit, so a hang fails only its test.
- The hidden tests check the same rules as the visible tests, with other inputs, so passing the visible tests
  alone does not give the hidden ones.

### The prompt
- About 1,500 characters. It says what the project is and that `docs/RULES.md` is the contract and wins over the
  code. It gives the six reports in plain words. It says that "`npm test` shows some failures; it must pass when
  you are done", and that no one is available, so work alone until the job is done.
- The plain arm gets it on stdin as `PROMPT.md`. The ECCode arm gets `/eccode:light` followed by the same text, as
  A110-A112 gave the light path.

## Checks before any GPU time
For each suite, `validate.js` checks four things.
1. The reference passes 40/40, and its visible tests pass.
2. The fixture scores exactly 10/40, and its visible tests fail exactly the B1 and B2 tests.
3. For each k from 1 to 6, the fixture with bug k's patch reversed scores exactly 15/40. Each bug is independent
   and worth 5 tests.
4. `task.json` holds `prompt.md` and `fairTests` 40, and no hidden file sits in the fixture.

Two more checks follow:
- **File sizes and dependencies:** every source file is 120 lines or fewer, and no `package.json` has
  dependencies.
- **A local harness dry run** of setup, check and fit with the A112 fake model. Its check step must report each new
  suite's untouched 10/40.

## Harness
`runner/A113/a113-kaggle.sh` is `a112-kaggle.sh` with only these changes:
- the entry is renamed. The diff allow-list becomes runner/A104-A113 plus `runner/suites/cal-*/`, the
  regex `^runner/(A1(0[4-9]|1[0-3])|suites/cal-[a-z]+)/`. The setup line says
  "diff only runner/A104-A113 and runner/suites/cal-*". The suites have to sit under `runner/suites/`, because
  `probe-setup.sh` and the grading look for them there. The plugin copy that setup makes holds only the plugin's
  own folders and `runner/lib`, so the suites, and their hidden tests, never reach the model's user. The plugin
  code is still `6b0699b0`;
- `SCREEN_SUITES` is the four new suites, with `UNTOUCHED` 10/40 each, a 45-minute `CAP_MIN`, and the light route
  for ECCode;
- the check step still checks the old suites' baselines, so it shows the machine has not changed.

## Sessions and rules
| Session | What runs | Time |
|---|---|---|
| S1 | setup, check, fit, then a plain-only screen of the four tasks | about 3 h 25 min |
| S2 | first pairs on the two chosen tasks (4 runs) | about 3 h 25 min |
| S3 | second pairs, only where A104 calls for them | at most about 3 h 25 min |

- **Qualify (screen), as A111:** the run is not void, the plain score is at least untouched + 5 points (30%, so
  12/40 or more), and at most 90% (36/40 or fewer).
- **Floor rule, as A111:** a run below untouched, with no tests graded, or with `server_overflow_requests` above 0
  does not qualify. Such runs are reported, not rerun.
- **Choice:** rank the qualifying tasks by lowest plain score and take the top two. Every task starts at 10/40, so
  "then by the larger gain" cannot break a tie. Ties are broken by the screen order written in the protocol. If
  fewer than two qualify, stop and ask the owner.
- **Pairs, as A104:** each pair is one plain run and one ECCode run on the same task, both new.
  - The first pair runs plain first on the first task and ECCode first on the second task.
  - **A real fix (the owner's rule, new in A113).** A pair counts **for ECCode** only when ECCode leads by 5 or
    more points **and** the ECCode run itself scores at least untouched + 5 points (12/40 or more). A pair counts
    **against ECCode** when plain leads by 5 or more points. Any other pair is **even**. This includes an ECCode run
    that leads only because the plain run broke the code while ECCode changed nothing.
  - A second pair runs only when the first pair counts for or against ECCode, with the arm order reversed.
- **Verdicts, A104's with the real-fix rule:**
  - no room: plain scores 95% or more;
  - clear lift: both pairs count for ECCode;
  - signal: one pair counts for ECCode;
  - no lift: no pair counts for ECCode;
  - void: rerun once, then report.
- **Verdicts are per task.** `RESULTS-A113.md` gives each task's verdict. A113 claims that ECCode lifts Qwen3 14B on
  small tasks only if both tasks show a clear lift. Otherwise it reports the two verdicts and makes no combined
  claim. S3 runs only for the tasks whose first pair calls for a second.
- **Pairs and the floor:** A104's void rule applies to pair runs. A pair run with `server_overflow_requests` above 0
  is reported and counted, not rerun. A pair run below untouched is counted as it scored, under the real-fix
  rule above.
- **If Qwen scores 0 on all four in S1**, A113 stops there. The next step, the owner's, is a stronger model.

## Decided by the owner
- Write new small tasks, not cut-down old ones (2026-12-20).
- The design as written above, including the 45-minute cap, the plain-only screen, new plain runs in the pairs,
  and A104's lift rules.
- A pair counts for ECCode only when the ECCode run itself fixed something, scoring 12/40 or more ("Require a real
  fix", 2026-12-20).

## Settled after the builder check (the builder's calls; the owner can change them)
- The suites live at `runner/suites/cal-*`, and the allow-list grows to match (see "Harness"). This document lives
  at `runner/A113/DESIGN-A113.md`, inside the folder that setup allows.
- Ties in the choice are broken by screen order.
- Verdicts are per task, and a combined claim needs a clear lift on both.
- Overflow in a pair run is reported, not voided.

## Left to the builder
- Each domain's code, the choice of each bug within the three kinds, and the wording of reports and tests.
- The suite names (prefix `cal-`).
- The validator's code, within the four checks above.
