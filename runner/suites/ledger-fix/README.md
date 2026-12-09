# ledger-fix: an existing service, 10 reported bugs and 3 new features (PROTOCOL A90)

ECCode's "existing codebase" project. In A89, Claude Haiku 5.5 alone scored 95 of 95 on ledger-brief, a clear
brief for a new service. Here the model does not start from an empty folder: it gets a working ledger service
(the ledger-brief reference, about 900 lines) with its API docs and its own passing test suite, plus:

- **10 bug reports** written as support tickets and team messages. Each says what people saw, not where the
  cause is. The 10 bugs were planted in the code on purpose: a fee rounded half up with floating point; an
  exchange that checks funds without the fee; idempotency keys that ignore the body; history pages by offset;
  reversed withdrawals that still count toward the daily limit; expired holds that still block money; a
  statement window that includes its end; PATCH that ignores `null`; a frozen check placed after the funds
  check; reversals without the funds rule.
- **3 new features**: batch transfers (all or nothing, with the failing item's index), a history filter by
  type (with cursors), and closing an account while moving its money to another account.

Graded by 134 hidden tests (`_hidden/tests/`):
- the 95 ledger-brief tests, unchanged: everything that already worked must keep working;
- `bugs.test.js` (19): the behaviour each report describes, as `docs/API.md` already documents it;
- `features.test.js` (20): the three new features, as the prompt specifies them.

Files:
- `c01/fixture/`: the starting codebase (code with the bugs, `docs/API.md`, `test/`, README). Its own `npm test`
  passes 19 of 19: the bugs got past it, as real bugs do.
- `prompt.md`: the task (reports and features). `c01/task.json` holds it as the prompt; regenerate it after an
  edit.
- `_reference/`: the fixed service with the three features. It passes all 134 hidden tests and the
  fixture's own 19.

**Baseline.** The unchanged fixture scores 89 of 134: 84 of the 95 old tests, 2 of the 19 bug tests and 3 of
the 20 feature tests. The 11 old tests it fails each test a reported bug (bugs 1-10), so no test grades a bug
that was not reported.

**Fairness.** Every hidden test checks a rule written in `docs/API.md` or in the prompt. A bug report never
names its cause, but the rule it breaks is in the docs, and the prompt says the docs win.

**Limit.** ECCode wrote the code, the bugs, the reports and the tests. It is not an outside benchmark.
