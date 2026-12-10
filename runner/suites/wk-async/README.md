# wk-async: concurrency and time (PROTOCOL A92, weak point W3)

A brownfield task for the A92 weakness battery. The model gets `quayline`, a small in-process work queue for
Node 22 (about 900 lines with its docs and tests), and the task in `prompt.md`: five bug reports written as team
messages, and one new feature. The domain and the code are invented for this suite.

The queue has a concurrency limit, per-attempt timeouts, retries with backoff, priorities, idempotency keys
(one unsettled task per key, and a stored value reused for `resultTtlMs`), cancellation with an `AbortSignal`,
`drain()` and `close()`, and an injectable clock. `docs/SEMANTICS.md` is its contract, and the prompt says the
docs win over the code.

## The weak point, and why the task needs it

W3 is reasoning about interleavings: what happens when a timer, a late answer, a cancellation and a new call
meet. Each planted bug is that kind of bug, and each report gives only the symptom:

| Report | Symptom | Cause in the code |
|---|---|---|
| 1 | under load a few payments ran twice | a key counts as in flight only from its task's start, not from `add()`: a second call while the first is queued makes a second task |
| 2 | after some timeouts the queue runs fewer tasks at once | the slot is freed when the function settles, not when the attempt ends: a hung function keeps its slot after its timeout |
| 3 | a cancelled task still ran its retry | cancelling during the backoff settles the task but leaves the retry timer armed, and the timer does not check the state |
| 4 | close() sometimes never resolves | cancelling a queued task takes a fast path that rejects it but skips the bookkeeping drain() and close() wait on |
| 5 | a payment ran twice at the same moment, just after the result window | the expiry timer of an old stored value runs late and deletes the key entry of the newer task in flight |

The feature, `group`, makes tasks of one group run one at a time. It touches the same rules: a group is freed
when the attempt ends (also on a timeout with a hung function), a retrying task does not hold its group, and a
busy group must not block the tasks behind it.

What a hasty engineer misses:
- fixing report 2 by freeing the slot in the timeout handler, so that a late answer frees it a second time;
- fixing report 1 without freeing the key when a queued keyed task is cancelled (report 4's path);
- report 5 entirely: it needs the clock rule that timers may run late, and a timer that deletes "by key"
  instead of "its own entry";
- in the feature, head-of-line blocking, or a group freed only when the function settles.

## Grading

87 hidden tests in `_hidden/tests/`, run by `_hidden/check.js` with node's test runner (TAP):

| Group | Tests | On the fixture | What it checks |
|---|---|---|---|
| regression | 36 | pass | the documented rules the starting code already follows |
| bug 1 to bug 5 | 6, 7, 5, 4, 3 | fail | the rule each report breaks, and its other consequences |
| feature | 11 | fail | the `group` option as the prompt states it |
| stress | 15 | fail | seeded random interleavings, 5 families x 3 tests x 50 seeds |

- Every test is deterministic. The queue gets a fake clock (`kit.js`): time moves only when a test says so, and
  `jump()` moves `now()` without running the due timers, as a busy process does (section 11 of the docs allows
  late timers). Promise jobs run through `setImmediate` flushes. Task functions return deferreds that the test
  settles in the order it wants.
- The stress families are keys, timeouts (functions that hang or answer late), cancellation, mixed (with late
  timers and close() mid-run) and groups. After each step they check what an outside observer can see: never
  more attempts hold a slot than the limit (and `stats().running` agrees), one unsettled task per key (a joined
  or reused call never runs its function, and gets the same outcome), every accepted task settles once with an
  outcome its attempts allow, a settled task's function is never called again, a cancelled task rejects at once,
  `drain()`/`close()` resolve only when idle and do resolve, and two attempts of a group never overlap.
- Each test runs in its own worker thread with a time limit (5 s, 20 s for stress), so a hang, an endless loop
  or a crash fails only that test. Once a test of a file hangs, the later ones of that file get 3 s. A pump
  that loops forever on a busy group fails only its 13 group tests, in about 30 s.
- A normal run takes about 3 s.

`node split.js <grade.jsonl>` splits a grade by group. `_hidden/tests/stress-driver.js` documents what each seed
does and checks.

## Baseline and validation

`node validate.js`:
1. the fixture's own `npm test` passes (15 tests);
2. the fixture graded as the benchmark grades it: 36/87, every regression test passes, every other test fails;
3. `_reference/` passes 87/87, twice, and its own `npm test` (21 tests);
4. names are unique and labelled; `c01/task.json` holds `prompt.md` and `fairTests` 87.

`node mutants.js` (about 1 minute) checks that the tests tell right from wrong:
- Each planted bug put back alone into the reference fails its own bug group and some stress tests, and
  nothing else except where the rules overlap:
  - bug 2's mutant fails 2 group tests;
  - bug 4's fails one group test (close() after a cancel) and the regression test "a keyed task cancelled
    while queued frees its key", which the fixture passes only because of bug 1.
- So do the half-fixes above: a double slot release, a slot freed on timeout but not on cancel, a fast path that
  forgets the key, head-of-line blocking, a group freed when the function settles, and a retry that holds its
  group.
- Seven valid variants pass 87/87:
  - bug 5 fixed only by dropping the old timer when a stored value expires;
  - joined calls get a derived promise;
  - `close()` is async;
  - the attempt is aborted before the task settles;
  - stored values have no expiry timer at all;
  - the retry timer checks the state instead of being cleared;
  - `drain()` shares one promise.

## Fairness

- Every test checks a rule written in `docs/SEMANTICS.md` (sections 2-11) or in the prompt's feature text, or a
  direct consequence of one.
- Where the docs could be read two ways, the text was made exact rather than the test loosened:
  - the order of `add()`'s decisions;
  - "finite" numbers;
  - `undefined` meaning "left out";
  - late timers;
  - a joined call ignoring its signal and group.
- The stress checks about `drain()` and `close()` look only at tasks, not at joined calls, because the docs
  promise the order only for tasks.

## Limits

- ECCode wrote the code, the bugs, the reports and the tests; it is not an outside benchmark.
- The tests see the queue from outside. An attempt "ends", for them, when the test settles it or its signal
  aborts. A queue that frees a slot on timeout without aborting the signal would break section 4 and fail.
- The stress families find the planted bugs and the half-fixes above. Other wrong code may pass them, though the
  targeted tests cover each rule too.
