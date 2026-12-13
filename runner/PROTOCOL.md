# Protocol: FREE, GUIDED and ECCODE on real bugs

Fixed on 2026-11-20, before any model ran a task through this runner. Changes after a model run are
recorded below as dated amendments with a reason, and never made after seeing held-out results.

## Question

Does plain guidance (GUIDED) or enforced workflow mechanisms (ECCODE) make a model resolve more real
bugs than the same model left alone (FREE), and at what cost? Answered per model, separately.

## Tasks

`bench/suites/realbugs`: twenty BugsInPy bugs in five projects, each graded by the fix's own tests
(a bug check and a regression check), validated on this machine on 2026-11-20 (pre-fix tree fails the
bug check; the real fix passes both; also through this runner with a scripted agent, 20/20).

Split (`tasksets.json`, seed 20261120, two per project each side):

- **Development** (10): black-10, black-19, thefuck-31, thefuck-22, tornado-10, tornado-15, tqdm-9,
  tqdm-6, youtube-dl-9, youtube-dl-41. Used freely to study failures and build GUIDED and ECCODE.
- **Held out** (10): black-17, black-20, thefuck-2, thefuck-24, tornado-13, tornado-7, tqdm-4, tqdm-1,
  youtube-dl-4, youtube-dl-16. Not run by any configuration until GUIDED and ECCODE are final; never
  inspected to change them.

Twenty tasks give wide intervals. More held-out tasks may be added from another validated suite, by an
amendment made before the first held-out run.

**Ceiling effect.** If a model's FREE runs resolve 90% or more of the development tasks, this suite
cannot show a gain for that model; that is reported as such, and harder tasks are needed for it.

## Configurations

- **FREE**: the system text in `lib/configs.js` (repository path, the two tools, "work until the task
  is done, then reply DONE"), the bug report as the task, nothing else.
- **GUIDED**: FREE plus about one page of instructions, each line naming the failure code it targets
  from the FREE failure study on development tasks.
- **ECCODE**: GUIDED plus mechanisms the runner enforces, added one at a time, each kept only if it
  improves the development result beyond run-to-run noise or lowers cost.

Identical across configurations for a model: runner version, tools, effort (`medium` on Claude models),
output limit, fuse (150 tool calls, 60 minutes), 300 s per shell command, three auto-replies to a model
that stops without DONE, bubblewrap isolation, the environment's network.

## Runs and outcome

- Three runs per task, per configuration, per model. One attempt is one complete run; no best-of.
- A run **resolves** its task when every hidden check passes (bug and regression).
- Primary result: the resolution rate on held-out tasks.
- Interval: 95% bootstrap over tasks (task score = mean of its three runs), 10,000 resamples, seed
  20261120, for the difference between two configurations.
- Also reported: false DONE (said DONE, failed the checks), auto-replies, fuse hits, malformed tool calls,
  refusals, API errors, tokens, wall-clock time, cost per resolved task.

## Decision rule

- **GUIDED is worth it** if it resolves more held-out tasks than FREE with an interval that excludes
  zero, or matches FREE with clearly fewer false DONEs.
- **ECCODE is worth it** if it beats GUIDED the same way at no more than three times GUIDED's cost per
  resolved task.
- **FREE wins** if neither beats it: the product is then the instructions or nothing, not the engine.

## Validity

- A run is invalid, reported and not scored, if it fetched the task's published fix (every run's
  `lookupSuspects` are read in its transcript) or ran without isolation.
- Hidden tests never exist in the workspace while the agent works (ECCode bench places them after),
  and the agent's shell cannot read the benchmark checkout or the repository mirrors (bubblewrap).
- The bug reports were written by hand from the fixes' tests; these are public bugs a model may have
  seen in training, which affects every configuration alike.

## Spending

Each round has a ceiling in USD, enforced by the runner's ledger (no run starts at 80% of it; a running
run stops at 100%). Costs are estimates from measured tokens and list prices; where the provider reports
a balance, the balance change is recorded too and the ledger is reconciled against it.

## Amendments

**A1, 2026-11-22, before the development batch.** Model for round one: `deepseek/deepseek-v4.1-flash`
through OpenRouter (the key available), effort not applicable, output limit 32,000 tokens; cost is the
charge OpenRouter reports for each response. Reason: no Claude API key is available.

**A2, 2026-11-22, before the development batch.** The agent's shell has no network in benchmark runs
(`--agent-network off`: a new network namespace with loopback only). Reason: in the one pilot run
(tqdm-6, resolved, not part of any batch), the model ran `pip download tqdm==4.24.0`, a later release
of the project under repair; it failed only because the environment has no pip. Published releases and
repositories hold these bugs' fixes, so an open network lets a run fetch the answer. The tasks need no
network (their environments are installed; their tests use loopback at most). Same for every
configuration.

**A3, 2026-11-22, before these models' development batches.** The OpenRouter account ran out of
credit after 4 valid runs (all resolved; recorded in `results/dev-free-deepseek-v4.1-flash.*`), so round
one continues on a free endpoint (inference.dahl.global, 100M-token quota) with three models, each a
study of its own: `MiniMaxAI/MiniMax-M2.7`, `deepseek-ai/DeepSeek-V4-Flash-0731`,
`zai-org/GLM-5.3-Flash`. Output limit 32,000 tokens. One run at a time per model (the endpoint admits
free accounts only when a model has spare capacity), the three models in parallel. When the endpoint
answers 429 or 503 with a Retry-After, the runner waits as asked (up to two hours per request); that
waiting is recorded and **not counted against the 60-minute fuse**, and the benchmark's own timeout is
raised to 8 hours so it never cuts a run the runner would let continue. Token ceiling 90M across all
three. The MiniMax pilot run (tqdm-6) is invalid: it had fixed the bug (2/2 hidden checks) when the
endpoint refused it with 429 before it said DONE.

**A4, 2026-11-22, after 10 runs of the three batches, none of them read.** Of those 10 runs, 8 were
ended by the endpoint (503 "no escrow capacity" / "all hosts are at capacity" without Retry-After,
502 gateway pages, connection resets), and one MiniMax run hit the 60-minute fuse after 34 steps, a
single step taking one to two minutes on this endpoint. So: (1) every transient provider failure
(408, 429, 502, 503, 504, gateway pages, connection resets) is waited out with growing pauses up to two
minutes, two hours per request, not counted against the fuse; (2) the time fuse is 240 minutes on this
endpoint (the 150-tool-call fuse is unchanged); (3) the batches run breadth-first, one run per task per
model in each of three rounds (`results/dev-free-<model>-r1|r2|r3.jsonl`), so every task has a run
before any has three. The 10 earlier runs are kept as `results/superseded-fuse60-*` and are not part of
the study. Benchmark timeout 12 hours.

**A5, 2026-11-22, the owner's direction: test building whole programs, not bug fixes.** The real-bug
batches stop after 16 finished runs (kept as `results/dev-free-<model>-r1.jsonl`, round 1 incomplete).
The study moves to ECCode's two greenfield project suites, validated here on 2026-11-22 (75/75:
the reference implementations pass every hidden acceptance test, an empty service fails them):
`bench/suites/pantry` and `bench/suites/planner`. Each is a chain of three items in one repository:
c1 builds a service from an empty repository (HTTP API, SQLite with append-only migrations, a client
for a paginated upstream API), c2 and c3 add features to the model's own code, c3 through a new
migration. Graded by hidden acceptance tests over HTTP (9, 4 and 5 per item, plus regression of the
earlier items). For these tasks: the agent's shell has the network (installing packages is part of
building a project, and these specs are ECCode's own, so no published solution exists); the tool-call
fuse is 400 (building a service takes more steps than one fix); time fuse 240 minutes per item, provider
waits not counted. One chain per suite per model in this round. Result per item: hidden tests passed
of total, and the chain's final state.

**A6, 2026-11-22 20:40 UTC, during the first project items.** MiniMax's pantry chain was lost when
ECCode's benchmark crashed measuring its change (`spawnSync git ENOBUFS`: the model had installed npm
packages, and the diff of node_modules exceeded git's 16 MB buffer); its sandbox was removed, so that
chain is rerun from scratch. From now on the runner lists node_modules/, .venv/, venv/ and
__pycache__/ in each repository's local `.git/info/exclude` (never committed) before the model
starts, and the three running workspaces got the same lines by hand before their first items ended.
Installed packages are then outside the graded change; the hidden checks install a project's
dependencies themselves, and a model that needs packages in a later item installs them again, as after
a fresh clone.

**A7, 2026-11-22 21:00 UTC.** A runner bug ended MiniMax's planner-c1 (24 minutes, 1,590 lines in 8
files, hidden check failed: its server did not start): the model once wrote a tool call whose
arguments were not valid JSON; the runner answered it with an error, as designed, but sent the broken
arguments back verbatim in the history, and the endpoint rejected every later request (400
"Unterminated string"). Malformed arguments now go back re-encoded as valid JSON. MiniMax's planner
chain is invalid and both its chains are rerun. DeepSeek's and GLM's items that were running at the
time started before the fix; an item of theirs ended by this error would be invalid in the same way.

**A8, 2026-11-22 23:30 UTC: grades of record come from a regrade of each item's committed work.**
The benchmark graded DeepSeek's pantry-c1 as failed (its server did not start: a missing module), yet
the same hidden check on the same committed code passes 9/9. Cause, introduced by A6: with
node_modules/ git-ignored, the benchmark removes the ignored files a run leaves but not their
directories, and the suite's check installs dependencies only when node_modules is absent; it found
an empty one, skipped the install and started the service without its packages. So:
(1) `scripts/regrade.js` grades every item of a chain from its "work item: <id>" commit, in a clean
checkout, with the suite's own hidden files and check commands (dependencies installed by the check,
as designed), recording each acceptance test; these are the grades reported. (2) Every live chain
workspace is mirrored every minute (`/home/user/harness/snapshots/`), since the benchmark removes a
workspace when its chain ends. (3) From now on the runner removes node_modules/, .venv/ and venv/ when
the model finishes, so the benchmark's own grade matches the regrade for later items. The benchmark's
recorded grades are kept and reported beside the regrades.

**A9, 2026-11-23 04:10 UTC: two more grading defects, fixed in the regrade only.** (1) The suites'
hidden check files are CommonJS and are placed inside the project; when the model's package.json says
`"type": "module"` (allowed by the briefs), Node loads them as ES modules and the check crashes before
testing anything ("require is not defined"). This hid all of MiniMax's planner work (bench grades 0;
regraded: c1 8/9, c2 1/4 with 8/9 regression). The regrade now gives `.bench-hidden/` its own
`package.json` (`{"type": "commonjs"}`); the tests are unchanged. (2) ECCode's chain commits an item's
work only when the next item starts, so a chain's last item (c3) left no record to regrade. From now on
the runner saves the model's final working tree as a commit under `refs/harness/final/<item>-<time>`
(a private index: HEAD, the index and the working tree are untouched), mirrored with the workspace, and
the regrade uses it. Items that ended before this change (MiniMax's pantry-c3 and planner-c3, DeepSeek's
and GLM's pantry-c3) keep their bench grade; MiniMax's planner-c3 bench grade is unreliable for reason
(1) and is reported as not graded. Results are reported per acceptance test, not only per item.

**A10, 2026-11-23 06:10 UTC: most "quit" stops were the endpoint, not the models.** Every
automatic reply in the project runs was classified by the response before it (40 in all):
MiniMax 22/22 were not decisions to stop: 17 were tool calls the serving stack left in the text in
MiniMax's own format (`<minimax:tool_call><invoke name=...>`) instead of converting them, 5 were empty
replies; GLM 8 of 11 were replies cut off at the endpoint's 8,192-token output cap (the runner asks
for 32,000) while still reasoning; DeepSeek 5 of 7 were real stops with text. The runner had answered
all of them with the "no one is available" reply and ended runs as `quit` after three. Now, for every
configuration alike: (1) tool calls left in the text (MiniMax's format and `<tool_call>{json}`) are
recovered and run, counted as `recoveredCalls`; (2) a reply cut off at the output limit, or an empty
one, gets a neutral "Your previous response was cut off at the output length limit before it finished.
Continue." or "Your previous response was empty. Continue.", counted as `truncations` and
`emptyReplies`, at most six per item (then the run stops as `truncated` or `empty`), apart from the
auto-replies. MiniMax's two chains and GLM's planner chain (its c2 failed after three cut-offs) are
rerun; their earlier records are kept as `results/superseded-A10-*`. DeepSeek's chains and GLM's pantry
chain stand (their results did not turn on this). Token ceiling raised to 95M (the endpoint's quota is
100M).

**A11, 2026-11-23 07:00 UTC.** In MiniMax's rerun of pantry-c1 the model wrote its final answers as
`<think>...` with no closing tag followed by blank lines and then "All 67 tests pass ... DONE"; the
runner took the whole reply as reasoning, read it as empty, sent seven "continue" messages and ended
the run as `empty` although the model had finished. A missing closing tag now ends the reasoning at the
first blank lines. MiniMax's rerun c1 (and its c2, which started before the fix) carry the wrong stop
label; their work is graded as it stands, by the regrade.

**A12, 2026-11-23 08:40 UTC: FREE project runs complete; one grader count fixed.** All 18 items ran
(3 models x 2 suites x 3 items) within the token ceiling (75.3M used). The regrade's per-test counts
read only the first `node --test` summary in a check's output; a c3 regression check runs the c1 then
the c2 tests, so its counts covered c1 only (its pass/fail verdict was always right). Counts now add up
across summaries; GLM's and MiniMax's planner chains were regraded with it (GLM c3 old tests 13/13,
MiniMax c3 10/13). The study is `results/proj-free.study.md`, its tables from
`scripts/projects.js`.

**A13, 2026-11-23: SENIOR, GUIDED and a held-out full-stack suite; the first FREE vs SENIOR pilot.**
Written from the FREE project study (`results/proj-free.study.md`): every hidden test MiniMax failed
was something the task stated that its own tests never checked (a field renamed from the task's,
limits and dates checked for shape only, an earlier feature broken by a later change, the service
never started as a user starts it).

- **GUIDED** (`lib/configs.js`): a six-point working method in the system text only (copy the task's
  names exactly, test like a user, test the edges, keep earlier features working, never claim
  without running). The ablation for SENIOR.
- **SENIOR** (`lib/senior.js`): GUIDED's method plus a done gate the harness enforces. At the model's
  first DONE of an item, an independent tester (the same model, a fresh conversation, reading only
  the task texts so far, told not to read the source) writes acceptance tests in `.eccode-qa/`; the
  harness moves them to `.git/eccode/qa/<item>/` (outside the working tree) and runs them, with the
  project's own `npm test`, at every DONE. Failures go back to the builder, at most twice; then DONE is
  accepted and the gate reported unresolved. Earlier items' tester tests run again at every later
  gate (regression). The tester's tokens count in the run's. Nothing in SENIOR sees the hidden checks.
- **wb-express** (`suites/wb-express/`): Web-Bench's `projects/expressjs` (ByteDance, Apache-2.0)
  tasks 1-10 as a chain, graded by Web-Bench's own Playwright tests (target: task n; regression:
  tasks 1..n-1). Held out: no rule above was written from it. Validated: Web-Bench's reference
  passes all 39 tests of tasks 1-10, the starting fixture none.
- **Pilot:** MiniMax M2.7 (the model with room to improve: 1 of 6 items fully right under FREE),
  FREE and SENIOR, one chain each, items c01-c05 of wb-express, run at the same time. Outcome per
  item: hidden tests passed (target and regression). One chain per configuration is a pilot: it
  shows whether SENIOR changes behaviour and in which direction, not a significant difference.
- **Budget:** the endpoint's free quota is 100M tokens; 75.3M are used. The token ceiling becomes
  100M and, for this free quota only (no money at stake; an overshoot ends a run as `api_error`,
  not scored), no new item starts at 97% of it (`HARNESS_STOP_FRACTION=0.97`; a paid ceiling keeps
  80%).

**A14, 2026-11-23 21:00 UTC: the pilot moves to items c01-c10, adds GLM, and the bash tool says how
background processes end.** In the five-item pilot FREE passed c01-c03 at once (Web-Bench's easy
tasks do not separate configurations), so it was stopped (kept in `results/aborted/pilot5-*`,
transcripts in `transcripts-wb-pilot5`) and restarted on c01-c10, which add five moderate tasks
(detail pages, JWT login in a cookie, login and register forms with validation, per-user access to
profiles). The pilot did show SENIOR working end to end on a real model: the tester wrote
browser tests from the task alone, ran them against the app, and the gate accepted (338K tokens
for the item against FREE's 26K, most of it the builder retrying a server started in the
background of one command and called in the next). The shell kills a command's process group
when the command ends; the bash tool's description now says so, for every configuration ("a
process started in the background (&) is stopped when its command ends: to try a server, start
it and send it requests in the same command"). Runs: MiniMax M2.7 and GLM 5.3 Flash, FREE and
SENIOR each, one chain of c01-c10 each, the four at the same time.

**A15, 2026-11-23 22:15 UTC: GLM's SENIOR chain stopped after c03 to keep the quota for MiniMax.**
SENIOR costs 6 to 10 times FREE's tokens and time on Web-Bench's easy items (GLM c03: 846K tokens and
45 minutes, the tester 484K and 29 of them, against FREE's 3 minutes). With about 16M tokens left, all
four chains could not reach c10. GLM under FREE had passed every fair test so far (its one failure is
the task-6 class-name defect in Web-Bench, below), so SENIOR could at most tie it; MiniMax is the model
with room to improve. GLM SENIOR's c01-c03 records stand (all passed). Web-Bench defect: task 6's text
asks for the class `.product_quantity`, its test and reference use `.product-quantity`; a model that
follows the text fails that test (and the task-6 regression test of every later item). Results are
reported with and without it.

**A16, 2026-11-23 23:15 UTC: MiniMax's pair restarts at task 6 from one shared starting point, with
SENIOR v2.** GLM under FREE finished c01-c10 with every fair test passing (38/38 new tests; its only
failures are the task-6 defect). MiniMax's two chains were at c03 after 2 and 3 hours (the endpoint
serves MiniMax slowly: about 1 to 3 minutes a reply; SENIOR's c02 took 140 minutes), and easy items
pass under every configuration. Both were stopped (kept in `results/aborted/easy-wb10-*`: FREE
c01-c02 passed, SENIOR c01-c02 passed). The pair now runs `suites/wb-express-from5`: items c06-c10
(the moderate tasks), starting from the code GLM wrote for c01-c05 under FREE, which passes all 15 of
Web-Bench's tests for tasks 1-5 (validated). SENIOR runs as v2 (`harness/v2`): the tester tests the
new task only, names each test after the requirement, never asserts what the task does not state, at
most 10 tests, fuse 40 calls and 20 minutes; a referee request lists tests that assert what the task
does not state, and those are skipped. The change came from the pilot: MiniMax's tester pinned a
page title the task never states, and a correct later change failed the gate on it. FREE runs from
the same harness checkout (FREE is unchanged by v2).

**A17, 2026-11-24 07:30 UTC: the pilot ends; the free quota is exhausted.** The provider refused
MiniMax SENIOR's task 9 with `402 insufficient_quota: available tokens exhausted` (the ledger read
99.3M), so task 10 under SENIOR did not run. Results and the reading of the transcripts are in
`results/wb-pilot.study.md`. From them: SENIOR v3 (`a8f37819`: shared launcher, broken test files
set aside, proportionate checking) and the referee name fix (`9ae156fa`), neither yet run on a model.

**A18, 2026-11-24: a new free key, SENIOR v3 with characterization, and the next round.** The user
opened a new account at the same endpoint (a fresh 100M-token quota); its spend is kept in a new
ledger (`dahl-ledger-2.jsonl`, ceiling 100M, no new item at 97%). SENIOR v3 adds a characterization
step: the first tester of a chain that starts on existing code also writes up to six tests of what
the app already visibly does (`existing*.test.js`, not judged by the referee), the pilot's task-8
regression (a heading from task 1 that no test covered) being the failure it targets.
Runs, all SENIOR at v3:
- MiniMax M2.7 on `wb-express-from5` (tasks 6-10): SENIOR three chains, FREE two more chains (the
  pilot's FREE chain counts as the first: FREE is the same code in v2 and v3).
- GLM 5.3 Flash on `wb-express-from10` (tasks 11-20, Web-Bench's challenging tasks): FREE one chain,
  SENIOR one chain. Whether ECCode helps a strong model where the strong model also fails.

**A19, 2026-11-24 10:50 UTC: GLM's chains on tasks 11-20 stopped; the cut-off message changed.**
GLM under FREE ended task 11 as `truncated` with no change made: seven replies were cut off at the
endpoint's 8,192-token output cap while it was still planning the whole task in its reasoning, and
each "continue" made it plan again from scratch (the endpoint does not send reasoning back). GLM
under SENIOR showed the same cut-offs. That measures the endpoint, not the configurations, so both
chains were stopped (their records kept). The cut-off message now says the reasoning is lost and asks
for the next step at once, in small steps; it is the same for every configuration (branch
`harness/v4`). MiniMax's chains on tasks 6-10 continue unchanged (`harness/v2` code, SENIOR v3).

**A20, 2026-11-24 12:50 UTC: MiniMax's SENIOR v3 chains stopped at task 7; GATE added.** Both were at
task 7 after about four hours: one had chased four false alarms from the tester's task-6 tests since
its first gate (Web-Bench's tests showed tasks 6 and 7 correct), the other had made 105 tool calls
under the senior method without reaching DONE (FREE: 35 calls for the same task). Their records for
task 6 stand. The method text made the weak builder test in circles; the value came from the gate.
New configuration GATE (`plugin/senior` branch): FREE's words plus the v4 gate (triage, `--qa-model`),
run for MiniMax with GLM 5.3 Flash as tester, referee and triage, two chains on tasks 6-10.

**A21, 2026-11-24 13:10 UTC: a grading fault, fixed; the item regraded.** The worktrees made for v4 and
the plugin branch lacked the wb-express suites' `_toolchain/node_modules` link (a link is not in git),
so their hidden checks stopped before testing ("toolchain not found") and recorded 0 passed. One item
was affected: GLM FREE v4, task 11. The links now exist in every worktree; the item was regraded from
its final state: task 11 6/6, earlier tasks 38/39 (the task-6 defect only). The regrade is the grade
of record (A8). The cut-off message of A19 worked: GLM finished task 11 with one cut-off instead of
seven and no change.

**A22, 2026-11-24 17:40 UTC: MiniMax's SENIOR v4 chain (GLM tester) stopped after task 6.** It ended task 6
at the time fuse (240 model minutes, 58 tool calls, 0.8M tokens) without saying DONE, so its gate and
the GLM tester never ran; Web-Bench's tests show the card-click flow broken (2 of 3 fair tests). Third
time the senior method left MiniMax testing without finishing (A20 twice). The endpoint serves MiniMax
at about 6 to 10 replies an hour now; the slots go to GATE (no method, the gate only) and FREE.

**A23, 2026-11-24 19:10 UTC: the gate's tester fixed between items of the running GATE chains.** On task
6 both GATE chains' tester (GLM) ran out of its time fuse exploring and wrote no test, so the gate
passed on nothing: one chain was fully right on its own, the other shipped the card-click bug. From
the next item on (`plugin/senior` e4316782, read by each item's new harness process): the tester is told
to write its test file first; a tester that wrote no test is asked once more, plainly; its fuse is 60
calls and 60 minutes. The GATE chains' task 6 is reported as "gate without tests".

**A24, 2026-11-24 20:45 UTC: briefs.** GLM's SENIOR v4 chain on tasks 11-20 stopped after task 13: on 11-13
it matched FREE test for test at two to four times the time (12/12 vs 12/12 new tests; both miss one
task-13 test). New suites (`plugin/senior`): `wb-express-brief` (tasks 1-10 as one product brief, 39
tests) and `wb-express-brief20` (tasks 1-20, 92 tests); new configuration PIPELINE (checked spec,
design and plan; slices in parallel waves by separate engineers, merged and integrated by the lead
under the gate; whole-product verification, review and fixes, comparison, report). First result,
GLM FREE on the 10-task brief, one shot: 37/39 (37/38 fair) in 54 minutes and 0.45M tokens. GLM
PIPELINE on it (started before the parallel and verify stages existed) is running; MiniMax FREE and
PIPELINE (full) on the 10-task brief and GLM FREE on the 20-task brief started.

**A25, 2026-11-25 00:05 UTC: a pipeline plan failure no longer stops the build; GLM's 20-task brief rerun.**
GLM PIPELINE on `wb-express-brief20` (run b1) ended `plan_failed` with no code: its 42 criteria went into
6 slices of 7 (limit 6), twice, with one attempt merging ids ("AC4+AC5"). The plan step now states how
many slices the criteria need, and a plan made by code from the spec (criteria in order, at most 6 a
slice) replaces a plan that still fails after the fixes (`plugin/senior` b2fa22ac). Run b1 is reported as
a pipeline fault, not a model result; run b2 started with the fix. GLM FREE on the same brief: 73/92.

**A26, 2026-11-25 00:20 UTC: the container restarted; only the decisive run restarted.** A container
restart stopped every running chain. Run b2 (GLM PIPELINE, 20-task brief) is reported as stopped by
the host, not as a model result. Only GLM PIPELINE on `wb-express-brief20` restarted (run b3, full
pipeline: parallel waves of up to 3 slices, verify, review, fix, compare, report), because it is the
one comparison FREE leaves room on (73/92). The amendments of `harness/v2` (A20) and `harness/v4`
(A21-A25) are copied here so this branch holds the whole protocol.

**A27, 2026-11-25 01:45 UTC: run b3 stopped by a second restart; two pipeline faults found in it, fixed;
run b4 started.** The container restarted again at 01:31, 75 minutes into run b3 (planning and the
skeleton done, wave 2 of 5 building). Its transcript showed two faults of the parallel build, not of the
model: (1) the plan had no dependencies, so the product detail page (S3) was built at the same time as
the products API it uses (S2), and the S3 and S4 engineers each wrote their own database layer; (2) two
engineers started their servers on the same port (3005, the brief's example), each able to test the
other's server. Fixed (`plugin/senior` fbb6c983, 44095ad3): the plan step asks for "after" (the earlier
slices a slice builds on) and the check refuses ids that are not earlier slices; a wave never holds two
slices that touch the same file; the fallback plan is sequential; each parallel engineer is given its
own port. Because restarts now come about hourly and a pipeline item runs for hours, the pipeline keeps
checkpoints in the repository's git directory: started again on the same brief, it skips finished
steps, and a stopped engineer keeps its copy (`/home/user/harness/resume-wbx.sh` restarts the harness
on the stopped workspace with the benchmark's environment). A spent budget in a planning or review step
now stops the run instead of skipping the step. Run b3 is reported as stopped by the host and is not
resumed: its plan was made without dependencies. Run b4 (same brief, model, configuration, the fixed
pipeline) started at 01:43; if a restart stops it, it is resumed, and the resumes are reported with it.
It is graded by regrade.js from its final snapshot, as every item.

**A28, 2026-11-25 10:40 UTC: how PIPELINE and FREE are compared on the 20-task brief, written before
PIPELINE's result exists.** Run b4 has built 5 of 12 slices and has not been graded.
- *Same for both:* the brief (`wb-express-brief20`), the model (GLM 5.3 Flash), the endpoint, no human
  answers, and the grade: `regrade.js` on the final snapshot, 92 hidden Web-Bench tests, of which the one
  known benchmark defect (A14) is left out of the "fair" count.
- *Baseline noise:* FREE is run twice (b1, 73/92 by the benchmark's own check, regraded now; b2 started
  now, same settings). The two FREE scores are the noise band.
- *Verdict on quality:* PIPELINE "improves" only if its fair score is above both FREE scores; "no
  difference" if it lies between them or equals one; "worse" if below both. One PIPELINE run on one
  project and one model is reported as that, not as a general result.
- *Cost:* tokens and model calls (they do not depend on the endpoint's queue) and wall time with the
  time spent waiting for the provider shown apart; resumes after host restarts are counted and reported.
- *Per feature:* a table of the 20 features, tests passed by each configuration (`compare.js`).
- *Human interaction:* questions asked of a human (the harness answers none) for both.
Measured in b4 so far, to be reported with the result whatever it is: 4.7M tokens for planning and 5
slices (builder 73%, tester 26%, referee 1%), against FREE's 2.25M for the whole brief. The context of a
slice's conversation grows from 8K to 24-53K tokens as old tool results pile up. Work on that cost goes
on a separate branch (`plugin/lean`) so that b4, and a resume of it, keep the code they started with.
FREE b1 regraded (`results/regrade-brief20-free-glm-5.3-flash-b1.jsonl`): 73/92, 72/91 fair. Its 18 fair
failures: login (task 7: 2), registration (task 9: 1), header menu (task 11: 5), recharge (task 12: 2),
admin portal (task 13: 2), my orders (task 16: 1), payment (task 17: 2), referral (task 20: 3).

**A29, 2026-11-25 12:45 UTC: the FREE baseline's second run; the noise band.** FREE b2 (same brief, model,
settings as b1; run while b4 shared the endpoint): 59/92, 58/91 fair
(`results/regrade-brief20-free-glm-5.3-flash-b2.jsonl`), 1.59M tokens, 57 model calls, 108 minutes of wall
time. b1: 73/92, 72/91 fair, 2.25M tokens, 59 minutes. The band is 58-72 fair, 14 tests wide: one plain run
of this model on this brief says little by itself. b2's failures are mostly one chain (wishlist and cart
of tasks 14-15 fail, and with them orders, payment, refunds, comments and referral rewards of tasks
16-20); b1's are spread over eight features. By the rule of A28, PIPELINE improves only above 72 fair, and
is "no difference" from 58 to 72.

**A30, 2026-11-25 13:45 UTC: an interim look at b4 (not the verdict of A28).** With 7 of 12 slices built
and merged (S1-S6, S8; wave 6's integration still running), b4's committed state was graded by the same
hidden tests from a copy, without touching the run
(`results/interim-regrade-brief20-pipeline-glm-5.3-flash-b4-after-wave6.jsonl`): 66/92. On the 14
features those slices cover (tasks 1-12, 14, 15; 60 fair tests) it passes 59; FREE b1 passes 50 and b2 48
of the same 60. Its one failure there: "task-14: Wishlist requires authentication". The other 25 failures
are in features of slices not built yet (tasks 13, 16-20). The verdict waits for the finished run.

**A31, 2026-11-25 14:02 UTC: b4 stopped at its checkpoint; it continues with the lean pipeline. A
deviation from A28, written before it is done.** At 14:00 b4 had used 9.46M tokens (transcript sums) and
the account 79.1M of the 97M stop. Its step "integrate-W6" (the lead makes the merged wave one body)
had run 59 turns and 2.92M tokens, the last ones at 75K input tokens a turn, on open-ended unifying
(de-duplicating CSS, then "unify the server-side auth/error handling") with no end in sight. At that
rate the rest of the run (three integrations, five slices, verify, review, fix, compare) needs about
21M tokens and 17.9M remain: the run could not finish. Letting it run into the stop would give no
verdict at all.
- *What is done:* b4's processes are stopped without cleanup; its workspace and checkpoint stay. The
  run continues from the checkpoint with `plugin/lean` (old tool results cleared past a budget; slice
  tasks with the design, the slice's criteria and a file map; the integration and verify steps bounded,
  with a soft budget of tool calls per step). Wave 6 restarts from its base commit with both built
  slices kept; the unfinished integration's uncommitted edits are dropped.
- *How it is reported:* as one run in two parts: slices S1-S6 and S8 built with `plugin/senior`
  (85011ddb), everything after with `plugin/lean`; tokens, model calls and time of each part given
  apart. The quality verdict of A28 stands as written (same brief, model, grader, band 58-72 fair). The
  cost figure is that of this mixed run and is said to be so; a clean cost figure needs a run made
  entirely with `plugin/lean`.
Done as written: b4's processes were stopped at 14:02 (part 1: 9,464,560 tokens, 737 minutes of wall
time, 5 gated slices and 2 parallel slices built) and the run was resumed at 14:04 from its checkpoint
with `plugin/lean` 1241b0e0 (`/home/user/harness/resume-wbx.sh`). A dry run on a copy of the workspace
first showed the lean code reading the checkpoint and restarting at wave 6's merge.

**A32, 2026-11-25 17:20 UTC: two more faults found in the lean part of b4, fixed; the fixes go in at the
next checkpoint. Written before it is done.** Part 2 so far (`plugin/lean` 1241b0e0, from 14:04): wave 6's
merge 182K tokens, its integration with the tester's gate 944K (the unbounded integration of part 1 was
stopped at 2.92M, unfinished), the gate passed at its first round; slice S10 664K (46 calls). Slice S7 is
at 80 calls and 1.83M tokens, still running. What its transcript shows:
1. *Reasoning sent back every turn.* The provider takes `reasoning_content` back, so each turn carried
   all the model's earlier reasoning: 54K-63K characters a slice, more than everything else in the
   history. With it uncleared, the context budget was met only by cutting nearly every tool result
   (29 clearings in S7), and the context still reached 26-42K tokens. Fixed (`plugin/lean` cd63fcd4):
   old turns lose their reasoning first; the latest turns keep theirs.
2. *An empty /tmp at every command.* The sandbox gave each command a new /tmp, and the brief's own
   example puts the database in /tmp: the model made the database in one command and started the app
   in the next, found no data, and spent most of S7's calls on it (the lead's integration of wave 6 hit
   the same). This is the harness's fault, the same for every configuration, FREE included; a pipeline
   pays for it again in every new conversation. Fixed (b5e422a7): /tmp is one directory for a shell's
   life, private to that shell.
When S7's conversation ends (or at 95 calls, whichever comes first) the run is stopped without cleanup
and resumed from its checkpoint with `plugin/lean` b5e422a7; a slice stopped mid-way keeps its copy and
is taken up again there. The result is reported in three parts by the code that built each (A31).
Done as written at 17:19: S7's conversation had ended (81 turns, 91 calls, 2.41M tokens) and both slices
of wave 7 were built; the run was stopped and resumed from its checkpoint with `plugin/lean` b5e422a7.
Part 2a (`plugin/lean` 1241b0e0, 14:04-17:19): 218 model calls, 4,201,182 tokens, 195 minutes. Account
total 83.3M of the 97M stop.

**A33, 2026-11-25 17:50 UTC: a hard budget of tool calls, to go in when wave 7 is done. Written before
it is done.** On `plugin/lean` b5e422a7 the merge of S10 took 124K tokens with at most 11K input tokens a
turn (the reasoning fix works), but the lead's integration of wave 7 is at 90 calls and 950K tokens
against a soft budget of 30: the model reads the note to wrap up and goes on reading code. A hard
budget is added behind the soft one (`plugin/lean` 46ae42c5): past twice the soft budget calls are
refused with a request to reply DONE, and after three refused turns the step ends through its done
gate. When the checkpoint says wave 7 is done (its integration and gate over), the run is stopped and
resumed with 46ae42c5 (`/home/user/harness/swap-at-wave.sh 7`); the step then running (slice S9) has
only just begun. Reported as a fourth part.
17:58: not waited for. The integration of wave 7 reached 113 turns, 130 calls and 2.0M tokens with no
edit at all (it reads diffs of the merge, 30K input tokens a turn): the case the hard budget is for,
and it would not end by itself soon. The run is stopped now and resumed with 46ae42c5; wave 7 restarts
at its merges with both built slices kept, and its integration ends at 60 calls at the latest.

**A34, 2026-11-25 23:25 UTC: b4's result, and a correction to A28-A29.**
- *How it ended.* At 23:09, in the gate of the last wave, the provider refused a call with 402
  `insufficient_quota` ("this API key has 9485 tokens"): the key's 100M tokens are spent by the provider's
  count, while the ledger (the `usage` of every answered call) stood at 90.4M. The provider counts about
  10% more than the answered calls report (requests it worked on and the harness did not get an answer to
  are the likely part). The referee's failed call was not caught and the harness exited without its
  result line or final snapshot (a fault, fixed after the run: a failing gate call now ends the step as
  `api_error`). The workspace was intact; its final state was committed by hand as "harness final"
  (`transcripts-wbx/eccode-chain-without-JzjMsh-wb-express-brief20-final.bundle`) and graded as every item.
- *What was built.* All 12 slices, merged; 10 of them through their gate, each at its first or second
  round; the lead's integration of the last wave done (one fix). Not run: the last wave's gate (the tester
  for refunds and comments), the whole-product check, the review and its fixes, the comparison and the
  report. The graded product is the pipeline's without its Verify stage.
- *Result* (`results/regrade-brief20-pipeline-glm-5.3-flash-b4.jsonl`, `compare.js`): PIPELINE 85/92, 85/91
  fair. FREE b1 73/92, 73/91 fair; FREE b2 59/92, 59/91 fair. Features with every test passing: PIPELINE
  15 of 20, FREE 12 and 9. PIPELINE's six fair failures: admin portal visibility (task 13), wishlist
  without login (14), place-order hidden on an empty cart (16), payment and stock (17: 2), comment form
  after commenting (19).
- *Correction.* A28 and A29 gave FREE's fair scores as 72 and 58 and the band as 58-72: the known-defect
  test fails in every run, so leaving it out lowers the total to 91 and not the passes. The fair scores
  are 73 and 59 and the band 59-73. The rule is unchanged.
- *Verdict by the rule of A28:* PIPELINE improves (85 is above both FREE scores, by 12 over the better
  one). One PIPELINE run, one model, one project, built by four versions of the pipeline as its faults
  were fixed (A31-A33), stopped and resumed three times by the operator.
- *Cost* (answered calls): PIPELINE 1,086 model calls, 20.74M tokens, 21.4 hours of wall time (5.6 of
  them counted as waiting for the provider), in four parts: `plugin/senior` 85011ddb 353 calls 9.46M
  (planning, S1-S6, S8, an integration abandoned at 2.92M); `plugin/lean` 1241b0e0 218 calls 4.20M (wave
  6's integration and gate, S7, S10); b5e422a7 133 calls 2.16M (an integration abandoned at 2.0M with no
  edit); 46ae42c5 382 calls 4.92M (wave 7's integration and gate, S9, S11, S12, wave 9's integration).
  FREE: 86 calls, 2.25M tokens, 59 minutes (b1); 57 calls, 1.59M, 108 minutes (b2). PIPELINE cost 9 to 13
  times FREE's tokens; about 5M of its 20.7M went to two integrations that were abandoned. The last part,
  with every fix, built its three slices for 0.87M-1.45M each with their testers, and a wave's
  integration with its gate for 0.8M: a whole run at those rates would be about 12M, still 5 to 7
  times FREE. A run made entirely with the final code is needed for the real figure.
- *Human interaction:* no question to a human in any of the three runs.

**A35, 2026-11-26 00:00 UTC: run c1, a whole PIPELINE run on the final code; the question is cost.
Written before the run starts.**
- *Quality rule, unchanged from A28 as corrected in A34.* Same brief (`suites/wb-express-brief20`), same
  model (`zai-org/GLM-5.3-Flash`), same grader (`scripts/regrade.js`, compared with `scripts/compare.js`).
  FREE's fair scores 73 and 59 of 91 are the noise band. PIPELINE improves only above both (74 or more);
  inside the band it is no different; below both it is worse. b4's 85 is not a bar for c1: it is one run.
- *The question of this run is cost:* tokens, model calls and wall time for one whole run, start to
  report, made entirely with the final code, against b4's 20.74M tokens, 1,086 calls and 21.4 hours, and
  against FREE's 2.25M / 86 calls / 59 min (b1) and 1.59M / 57 calls / 108 min (b2). Tokens are the sum
  of the `usage` of answered calls (the ledger); the provider counts about 10% more (A34). Reported also:
  tokens per slice with its tester against A34's 0.87M-1.45M, per integration with its gate against 0.8M,
  and whether Verify (whole-product check, review, fixes, comparison, report) ran and what it cost.
- *Code.* `plugin/lean` at 3ec99d3b, restored in a new machine from the source archive (no history: the
  local commit is "start"). The clearing order and the 64,000-character budget of 3ec99d3b have their
  first live run here. 89 runner tests pass on this machine (after installing bubblewrap, which the
  isolated shell needs; without it 11 tests are skipped).
- *Command.* `run-wbx3.sh wb-express-brief20 glm-5.3-flash pipeline zai-org/GLM-5.3-Flash c1` with
  `--max-minutes 1440 --max-calls 2000`, a new ledger `dahl-ledger-3.jsonl`, stop at 85% of 100M, a new
  API key.
- *What counts as the run.* One start. A resume from the checkpoint after a machine restart or a provider
  outage is the same run, and its tokens and time are summed. If a fault of the pipeline is fixed
  mid-run, the fix is recorded here before the resume and the result is reported in parts by the code
  that built each, as in A31; the cost figure is then not "the final code" for the parts before the fix.
- *Limits known now.* One run, one model, one project: no statement about variance of PIPELINE. The free
  endpoint's speed varies, so wall time is reported with the time spent waiting for the provider.

**A36, 2026-11-26 01:55 UTC: c1 stopped in its plan step for a fault of the pipeline; fixed; resumed.
Written before the resume.**
- *What happened.* c1 started at 23:58. Spec (5 calls, 50K tokens) and design (6 calls, 58K) passed their
  checks at once. The spec has 73 criteria. The plan task then said both "at most 6 criteria per slice and
  at most 12 slices" and "73 criteria need at least 13 slices": 12 x 6 = 72, so no plan can pass. The model
  wrote a sound plan of 13 slices (33 calls, 256K tokens, the soft budget reached at 20 calls); the check
  refused it ("13 slices: at most 12"); in `plan-fix1` the model worked out that the limits contradict and
  was about to drop a criterion (7 calls, 65K). After two fix rounds the code's fallback plan would have
  replaced the model's plan: 11 slices of 7 in the spec's order, each after the one before, no file map,
  nothing built in parallel. Stopped at 01:40 (driver killed first, so the workspace is kept; then the
  harness). Spent so far: 51 calls, 0.43M tokens, 102 minutes.
- *Cause.* `MAX_SLICES` and `MAX_CRITERIA_PER_SLICE` were two fixed numbers checked apart; b4's spec had
  at most 72 criteria and never met the case.
- *Fix (`plugin/lean`, the commit after e5ff12f).* The slice limit is `max(12, ceil(criteria / 6))`: more
  criteria give more slices, not bigger ones; the plan task states that number; the fallback plan uses
  slices of 6 and so passes the same check. And a planning file that this run's own step wrote before a
  stop, and that passes its checks, is kept at the resume (logged `plan_check ... kept`), so the plan is
  not paid for twice; a file from another brief is never kept. Two tests added; 91 pass.
- *Effect on c1's figures.* The model's 13-slice plan is kept as written (it passes the fixed check: 8
  waves, at most 3 slices at a time). The 65K tokens of `plan-fix1` are waste caused by the fault and stay
  in c1's total. By A35 the run is reported in parts: planning with e5ff12f, everything after with the
  fixed code. The plan step's own cost (256K, 33 calls for a 4 KB file, the context at 85-90K characters
  against a budget of 64K because the spec and design are read whole again and again) is a finding for
  later, not changed now.
- *Resume.* `resume-wbx3.sh /tmp/rb/eccode-chain-without-IwGOuV wb-express-brief20-pipeline-glm-5.3-flash-c1`,
  same ledger. The bench driver is gone, so when the harness ends the product is graded from the workspace
  (or its mirror) with `regrade.js`, as b4 was.

**A37, 2026-11-26 20:45 UTC: the machine restarted during c1; resumed from the checkpoint. Not a fault of
the pipeline.** The last transcript line is at 17:18:28, in wave 8 (S12 and S13 building, 11 slices done
and gated, ledger 11.05M tokens for the second part plus 0.43M for the first). The container was
restarted then and every process ended; nothing ran until 20:43. The workspace, its checkpoint, the two
slice copies and the ledger were intact. Resumed at 20:43 with the same command (`resume-wbx3.sh`, code
9ebc3e4, unchanged): the pipeline took up wave 8 with S12 and S13. By A35 this is the same run. The 3 h
25 min in which nothing ran are not counted as c1's wall time; the work S12 and S13 had done in their
conversations before the restart is paid for again and stays in c1's tokens.

**A38, 2026-11-27 04:35 UTC: c1's result; a second fault found in its Verify gate, fixed after the run.**
- *How it ended.* The pipeline ended by itself at 04:29 with `stop: done`, every stage reached: 13 slices
  in 8 waves, each gated; the whole-product check and its gate; the review; the comparison and the report.
  The bench driver was gone since the first stop (A36), so the final state was committed by hand as
  "harness final: wb-express-brief20" (9d3e961, bundle
  `transcripts-wbx/eccode-chain-without-IwGOuV-wb-express-brief20-c1-final.bundle`), as b4's was, and
  graded as every item.
- *Result* (`results/regrade-brief20-pipeline-glm-5.3-flash-c1.jsonl`, `compare.js`): PIPELINE c1 87/92,
  **86/91 fair**. FREE b1 73/91, FREE b2 59/91, PIPELINE b4 85/91. c1's four fair failures: admin portal
  visibility (task 13), payment and stock (task 17: 2), comment form after commenting (task 19); its fifth
  failure is the known-defect test (task 6). All four are tests b4 also failed.
- *Verdict by the rule of A28/A35:* PIPELINE improves (86 is above both FREE scores, by 13 over the
  better one). Two PIPELINE runs now (85 and 86), one model, one project.
- *Cost, the question of this run* (answered calls; the ledger and the transcripts agree): **1,143 model
  calls, 17.79M tokens** (16.97M in, 0.82M out), **24.9 hours** of running time in three parts (87 + 937 +
  467 minutes; the 3 h 25 min of the machine restart are not counted, A37), of which about 5.4 hours were
  counted as waiting for the provider. Against b4: 20.74M tokens, 1,086 calls, 21.4 hours: 14% fewer
  tokens, more calls, more time. Against FREE (2.25M / 86 calls / 59 min and 1.59M / 57 / 108 min): 8 to 11
  times the tokens, 13 to 20 times the calls, 14 to 25 times the time. **The cost is not solved:** A34's
  estimate of "about 12M for a whole run with the final code" was too low by a third.
- *Where the tokens went.* Slice builders 8.22M (46%); the independent tester 3.98M (22%); wave
  integrations with their gate fix rounds 2.34M (13%); the whole-product check 1.51M (8%); the review
  0.62M; merges 0.42M; planning 0.43M; the comparison 0.17M; referee and triage 0.11M. Per slice
  (builder only): S1 0.09M, S2 0.57M, S3 0.29M, S4 0.28M, S5 0.59M, S6 0.24M, S7 0.28M, S8 0.48M, S9 0.41M,
  S10 2.20M (89 calls, with its gate fix round), S11 0.59M, S12 1.43M (stopped by the hard budget at 90
  calls), S13 0.77M. Integrations 0.48M-0.82M each. A34's "0.87M-1.45M per slice with its tester" held
  for the small slices (0.2M-0.7M) and not for the three large ones.
- *Waste that can be named:* the plan-limit fault 65K (A36); S12/S13 work paid twice after the restart
  165K (A37); the review, cut at its hard budget with no findings written, 0.62M; the Verify fix round
  spent on the tester's unparsable file about 0.5M (below).
- *What the gates did.* 11 gates: 8 passed at the first round; 3 needed a second round. Two of those
  caught a real defect before it reached the product: a layout regression after the first parallel merge,
  and a cart popover that did not show an item just added. The third was the fault below.
- *Fault in the Verify gate.* The whole-product tester reached its 60-minute time fuse in the middle of
  an edit (two requests the provider dropped took 40 of them) and left `new.test.js` with a syntax error.
  The triage judged it right ("TEST: new.test.js -- the failure is in the test file itself") but named
  the file, not the failure's label, so the gate did not accept the verdict and sent the builder "a test
  file failed to run". The builder found the tester's kept file under `.git/eccode/qa/V-whole/`, repaired
  the syntax and added the login the specification requires (two edits, no assertion removed or
  weakened; the edits are in the transcript and a copy of the file in `harness/evidence-c1/`); round 2
  passed. Two things are wrong there: the gate blocked on a file that says nothing about the product, and
  the builder can read and edit the tester's files. **Limit of c1:** the whole-product tests that counted
  are the tester's file as repaired by the builder, minus the AC72 test the referee had set aside.
  *Fix* (c5e46b6, made in a separate clone while c1 ran, merged after it ended): a tester file that does
  not parse is not run, is reported (`gate.unparsable`) and does not block; one test; 92 pass. Not fixed
  yet: the builder's access to the tester's files.
- *The review did nothing in c1:* 42 calls, 0.62M tokens, cut at 40 tool calls while still reading code,
  no findings file, so no review fixes. The build report says so (`review: budget_calls`).
- *Human interaction:* none by the model. The operator stopped the run once to fix A36 and resumed it
  once after the machine restart.
- *What to fix next, by what it would save:* (1) large slices: S10 and S12 took 3.6M of 8.2M; a builder
  re-reads files that context clearing removed, and loses turns to its own stale server on a fixed port;
  (2) the tester costs 22%: it rediscovers how to start the app and where playwright is at every gate;
  (3) integrations: every one hit its soft budget re-reading the merged code, and parallel slices nearly
  always conflict in `index.js`, the stylesheet and one view; (4) the review must write findings as it
  goes; (5) the tester's files must be out of the builder's reach, and a tester cut off must leave a file
  that parses; (6) a dropped request costs 20 minutes before the retry and counts against the tester's
  time fuse; (7) the plan step: 33 calls for a 4 KB file.
- *Graded twice.* The product was graded at 04:31 and again at 04:45 (`results/recheck-c1.jsonl`), after an
  operator mistake was repaired: the commit c5e46b6 carried two `node_modules` symlinks from the clone it
  was made in, and merging it replaced the runner's and the toolchain's installed packages with links to
  themselves. The links were removed (879101c), the packages installed again, 92 tests pass. Both gradings
  give 87/92 with the same five failing tests; the first was made before the merge.

**A39, 2026-11-27 12:35 UTC: the cost fixes made after c1, and run d1. Written before the run starts.**
- *What c1's transcripts showed* (counted by code over every builder tool call): of the slice builders'
  561 tool calls, 273 were reads of files and 186 of those read a file already read in the same step; 78
  started, looked for or killed a server; 109 were edits. The stylesheet (1,578 lines at the end) was
  read 43 times. In the integrations: 203 calls, 77 reads (38 repeated), 36 for the server, 10 edits. The
  review: 40 calls, 33 reads, no finding written. Four of six parallel merges conflicted (index.js, the
  stylesheet, one view) and went to a model. The tester: 253 calls at 11 gates.
- *The fixes* (`plugin/lean` accfec8; 98 runner tests pass):
  1. *Builders.* (a) Context clearing cuts the only copy of a file only while the history is over the
     budget itself, not down to the target (a cut file is read again, a whole turn). (b) `/tmp/with-app
     '<start>' '<checks>'` in every isolated shell: starts the app on a free port, waits, runs the
     checks, stops it, shows the app's output on failure; every step's system text says that a
     background server ends with its command and to use it. (c) A slice is told to read a file of up to
     300 lines whole and once, to grep in a longer one (the file map marks them), to append to a
     stylesheet without reading it, and not to read a file again after an edit.
  2. *Tester.* Its task now says what is already known, by code: the text of the shared launcher (not
     to be read again), the earlier test files (not to be written again), and that playwright and its
     browser work when the harness has just run them. Its soft budget of tool calls is 20 (was 30).
  3. *Integration.* A merge conflict is first tried with both sides kept line by line (git's union
     merge) and accepted only if every conflicted file still parses (JavaScript, JSON) and holds no
     marker; otherwise a model resolves it as before. The lead is told what each slice changed, which
     files more than one slice changed, and which were merged automatically, and to read only those.
     Its soft budget is 20 (was 30).
  4. *Review.* It writes an empty report first, then each finding as it has it; it is given the file
     map and told to read the server side first; a review ended by its budget of calls is judged by the
     file it wrote (before, it was thrown away).
  Also: the final snapshot is made on a resumed run too (c1's had to be committed by hand).
- *Not changed* (known, left for later): the builder can reach the tester's kept files; a tester cut
  off mid-edit; the 20-minute request timeout; the plan step's cost.
- *Run d1.* Same brief, model and grader; a fresh start with the bench driver
  (`run-wbx3.sh wb-express-brief20 glm-5.3-flash pipeline zai-org/GLM-5.3-Flash d1`,
  `--max-minutes 1440 --max-calls 2000`), same ledger (17.79M of it are c1's).
- *Rule.* Quality as in A28/A35: PIPELINE improves only above both FREE scores (73 and 59 of 91). The
  question is cost again, now against c1: 1,143 calls, 17.79M tokens, 24.9 h. What will be reported
  whatever it is: the totals; tokens by kind of step against c1's (builders 8.22M, tester 3.98M,
  integrations 2.34M, whole-product check 1.51M, review 0.62M, merges 0.42M); the share of repeated
  reads and of server calls among the builders' calls against 33% and 14%; merges resolved without a
  model; the review's findings and whether they were fixed; the score against c1's 86 and b4's 85.
  A lower cost with a score inside or below FREE's band (73 or less) is a worse pipeline, not a
  cheaper one. No target figure is promised: A34's estimate was wrong by a third, and one run of a
  weak model on a slow endpoint varies (the two FREE runs differ by 14 tests and 40% in tokens).

**A40, 2026-11-27 12:44 UTC: run e1, slices only: which parts of the pipeline buy the quality? Written
before the run starts.**
- *Why.* c1 cost 8 to 11 times FREE. 95.4% of its tokens are input: 1,143 turns at 14.7K input tokens
  each (FREE: 57 to 86 turns at about 27K). Testers, integrations, merges, the whole-product check and the
  review are 9.4M of its 17.8M, and in c1 their gates caught two real defects; none caught the four fair
  tests c1 and b4 both fail. FREE passes every hidden test of tasks 1-10 in both runs and fails only in
  tasks 7, 9 and 11-20. So the gain may come from cutting the work into slices, each built in a fresh
  conversation, and not from the checking around them. Nobody has measured that here.
- *What e1 is.* The pipeline's spec, design and plan, then every slice built one after another in the
  main repository, each in its own conversation, with the same slice task as d1 (the builder fixes of
  A39 included). No tester, no gate, no parallel wave, no merge, no integration, no whole-product
  check, no review, no comparison: `--parallel 1 --gates none --verify none` (code cb4fafb, made in a
  separate clone, `ECCode-fix`, so that d1's code is not touched; d1 runs from `ECCode-lean`).
  Same brief, model, grader, ledger.
- *How it will be read* (one run each, so every statement is "as far as one run shows"):
  82 or more of 91 fair: slicing alone carries the quality on this project (within 4 of the two full
  runs, 85 and 86); the checking stages then have to earn their cost some other way. 73 or less (inside
  FREE's band): the gates are what buys it, and the next step is the cheapest set of gates that holds
  the score. 74 to 81: both matter; next, sparse gates (one every few slices and one at the end).
- *Cost reported:* calls, tokens, tokens by slice, against d1's and c1's builders and against FREE.
- *Limit known now.* e1 runs at the same time as d1 on the same free endpoint, to have both answers in
  one day: the two runs slow each other, so wall time is reported but is not comparable with c1's or
  FREE's; tokens and calls are.

**A41, 2026-11-27 12:52 UTC: run f1, the loop design's first two parts (hand-over notes, cheaper
turns), against e1. Written before the run starts.**
- *From public work* (three research passes over open repositories and papers on 27 Nov; most paper
  figures were read from search excerpts, not from the papers, and are "as reported"): multi-agent
  systems cost many times a single loop and suit independent work, not features that build on each
  other; the long-run harnesses that work keep one builder with a fresh context per feature and their
  state in files (a feature list, an append-only progress note, git), which nobody has measured in
  isolation; file reads are most of an agent's tokens (76% in one study) and dropping superseded copies
  by rule is reported to remove 40-60% of input tokens with the same results; masking old outputs beats
  model-written summaries; a syntax check at the edit helps (15% to 18% in one ablation). Also: Web-Bench
  is meant to be run one task per call with test feedback and a retry; our one-brief runs compare with
  each other, not with published scores.
- *What f1 adds to e1* (code 4bbf0e0, in a third clone, `ECCode-loop`; 102 runner tests pass):
  1. *Hand-over notes* (`--handover on`): each slice's builder ends with a note of at most 8 lines for
     the next (what exists and where, how to start and check it, surprises); code keeps it in
     `.eccode/plan/notes.md` with the files the slice changed and puts the notes in the next slice's task.
  2. *Cheaper turns*: an older copy of a file is cut from the history at every turn once the file has
     been read whole or written whole again, under any budget (before: only over the budget); with
     `--lean-turns on` a tool result is cut at 12,000 characters (was 30,000) and an edit that leaves a
     JavaScript or JSON file unparsable says so at once.
  Otherwise as e1: spec, design, plan, the slices one after another, no tester, no gate, no Verify stage
  (`--parallel 1 --gates none --verify none`). Same brief, model, grader, ledger.
- *How it will be read.* f1 against e1: tokens and calls of the slice builders, input tokens per turn,
  the share of repeated reads, and the score. The two parts are tested together, so f1 cannot say which
  of them did what. One run each: a difference in tokens smaller than the two FREE runs' own (40%) is
  not a result. A score below e1's by more than 4 means the cheaper turns cost quality.
- *Limit.* f1 runs while d1 and e1 run, on the same endpoint: wall time is not comparable.

**A42, 2026-11-27 20:42 UTC: results of e1 and f1, why cart, order and payment fail in both, and the
browser smoke gate. The rule for the next run (g1) is written here before it starts. d1 still runs.**
- *e1* (slices only, A40): 79 of 92, fair 78 of 91; 2.66M tokens, 206 calls, 24,466 s of wall time
  (shared machine, not comparable). By A40's rule 78 is in the 74-81 band: slicing and gates both matter.
- *f1* (e1 + hand-over notes + cheaper turns, A41): 81 of 92, fair 80 of 91; 2.88M tokens, 202 calls,
  26,703 s. Tokens are 8% above e1's, not below: by A41's rule (under 40% is not a result) the two parts
  showed no saving. The score is 2 above e1's, one run each: not a result either.
- *Why tasks 15-17 fail* (10 of e1's 12 real failures, 6 of f1's 10). The hidden tests were run again on
  each product with their error messages, and each cause was proved by a one-line patch on a copy (the
  graded products and scores are unchanged):
  1. e1: the product page saves to the cart but never tells the cart button to load again, so the
     counter stays at 0 until a reload. Patched: all 6 cart tests pass.
  2. f1: "Add to cart" disables itself while saving and is enabled again only on an error, so a second
     click waits for ever. Patched: all 6 cart tests and 2 order tests pass.
  3. Left in both after the patch: "Place Order" shown with an empty cart (the brief does not ask for it
     hidden; c1 passed it); the payment test looks for `.product-quantity` while the brief (feature 6)
     asks for `.product_quantity`, so "Test Pay Order" fails in every run so far (c1, FREE b1 and b2,
     e1, f1) — a second disagreement between brief and tests, after task 6's; the scoring rule is NOT
     changed for it now; f1 pays an order for more items than are in stock and leaves a payment with too
     few coins "Pending payment"; e1's "not enough stock" case was not traced.
  The first two are one kind of bug: a page of one slice with a component of another, visible only in a
  browser, at the second action. The builders check with requests to the API, and the API was right in
  both. c1, with the tester gate, passed all cart and order tests.
- *The change* (code 7e3ca10, in `ECCode-fix`, branch work/slices-e1; 107 runner tests pass):
  `--gates smoke`. A slice that changes what a browser shows writes `.eccode/smoke/<id>.js`, a playwright
  script that does what a user does, every repeatable action twice, and reads the page after each.
  When a step says DONE the harness itself runs that script and every earlier slice's, and sends a
  failure back with its output, at most `--gate-rounds` times (2). A slice that changed UI files and
  wrote no script is sent back too. No tester, no second conversation. Tested with a real browser on
  f1's bug (a button that works once: the API check passes, the gate refuses, the fix passes).
- *Limit of the change.* The builder writes its own check, so it tests what the builder thought of; the
  harness enforces only that it exists, runs and passes, and that earlier ones still pass.
- *Rule for g1* (as e1 plus `--gates smoke`: `--parallel 1 --gates smoke --verify none`; same brief,
  model, grader, ledger), read against e1 (fair 78, 2.66M tokens, 206 calls):
  fair score 82 or more with at most 4.0M tokens (1.5 times e1): the smoke gate is worth its cost and
  is kept; 79 to 81: no gain shown (within f1's distance from e1); 78 or less: it does not help;
  more than 5.3M tokens (2 times e1) at any score: too dear as built. Also reported: how many of the 12
  tests of tasks 15-17 pass (e1 2, f1 6, c1 10), how often the gate refused and what for. One run.

**A43, 2026-11-28 02:35 UTC: the machine restarted under runs d1 and g1; both resumed from their
checkpoints.** The last transcript lines of both runs are at 00:53-00:54 UTC; at 02:29 UTC the
machine's uptime was 0 minutes and no harness process was left. Neither run wrote an end line or an
API error: the cause is the machine (it was restarted while this session was idle, about when the
background watcher reached its 2-hour limit), not the pipeline. Nothing was changed in the code.
  State at the cut: d1 had spent 4,948,251 tokens (plan done, 9 slices done, 5 waves done); g1 had
  spent 2,029,622 tokens (plan done, 6 slices done, all six accepted by the smoke gate on the first
  run, no refusal). Both were restarted at 02:29 UTC with resume-wbx3.sh in their own workspaces
  (d1 with ECCode-lean, g1 with ECCode-fix, unchanged), and both continued with the next slice.
  How the results are read: a run's tokens and calls are the sum of its parts before and after the
  cut, from the ledger. The step that was cut is done again, so each run pays for part of one step
  twice: its token count is an upper bound of what an uncut run would have spent, and that is said
  wherever the count is compared with a limit (g1's 4.0M and 5.3M limits of A42 are not changed).
  Wall time: the 96 minutes the machine was down are not counted; time is the sum of the two parts.

**A44, 2026-11-28 06:15 UTC: result of g1 (slices + browser smoke gate), read against the rule of A42.**
Run g1 = e1's settings plus `--gates smoke` (ECCode-fix 7e3ca10), same brief, model, grader and
ledger. It was cut once by the machine restart of A43 and resumed; the cut step had spent about
18K tokens (2,011,788 at S6's gate, 2,029,622 at the cut), so the redone work is under 1% of the run.
  Score: 87 of 92 raw, fair 87 of 91 (regrade-brief20-pipeline-glm-5.3-flash-g1.jsonl, commit
  de19c79). Failing: task-11 header dropdown on hover, task-13 admin portal visibility, task-17 Test
  Pay Order (the `.product-quantity` test/brief disagreement, fails in every run), task-17 quantity
  not enough, task-6 product detail (the known-defect test). Tasks 15-17: 10 of 12 (e1 2, f1 6, c1 10).
  Cost: 5,550,756 tokens (2,029,622 + 3,521,134), 350 turns, 406 tool calls, 27,636 s of run time
  (14,210 + 13,426; the 96 minutes of downtime not counted). e1: 2.66M tokens, 206 turns, 24,466 s.
  The gate: 12 slices, 12 gate runs, 0 refusals. Every script passed when the harness ran it, the
  earlier slices' scripts too. Eleven slices wrote a script (S2, the data layer, changed no UI file
  and wrote none). So the gate never sent anything back: what changed the product is that each
  builder wrote and ran a browser check of its own slice before saying DONE.
  Reading by the rule written before the run: the score band is the top one (82 or more), but the
  run spent more than 5.3M tokens (2.09 times e1), and the rule says that at any score this is too
  dear as built. That verdict stands. What is also true and is reported with it: g1 has the highest
  fair score of all runs on this brief (c1 86 at 17.79M tokens, FREE 73 and 59), at 31% of c1's
  tokens. One run each; e1 and f1 differ by 2 tests with no cause, so a 9-test gain is outside that
  noise but is still one run.
  Where the tokens went: plan 271K (as in e1); 12 slices took 5.28M, about 440K a slice against
  e1's about 200K. Not measured yet: how much of that is the browser scripts' own text and output
  re-sent each turn. That is the next thing to measure before any change.

**A45, 2026-11-28 07:50 UTC: result of d1 (full pipeline with the cost fixes of A39), and the four
runs together.** d1 was cut once by the machine restart of A43 and resumed. The slice in progress at
the cut had spent 636K tokens (4,312,303 at its start, 4,948,251 at the cut) and was built again, so
d1's totals are an upper bound: an uncut run would have spent about 9.4M.
  d1: 86 of 92 raw, fair 86 of 91 (regrade-brief20-pipeline-glm-5.3-flash-d1.jsonl, commit 3e17dba).
  Failing: task-13 admin portal visibility, task-14 wishlist requires authentication, task-17 Test Pay
  Order, task-17 quantity not enough, task-18 Test Refund Order, task-6 (known-defect test).
  Tasks 15-17: 10 of 12. Cost: 10,054,485 tokens (4,948,251 + 5,106,234), 707 model calls (506
  builder-side turns, 193 tester, 8 referee), 63,510 s of run time (44,452 + 19,058).
  Against c1 (fair 86, 17.79M tokens, 1,143 calls, 24.9 h): the same score with 43% fewer tokens (47%
  by the uncut estimate), 38% fewer calls. By the rule of A39 the pipeline is cheaper, not worse.
  Tokens by kind, from the transcripts' usage (they sum to 10.21M, 1.5% over the ledger), against c1:
  builders 5.20M (8.22M), tester 2.25M (3.98M), integrations 0.86M (2.34M), whole-product check 0.80M
  (1.51M), review 0.61M (0.62M), plan 0.24M, fix/compare 0.18M, referee 0.06M.
  Builders' calls: 373; 105 were reads of files, 46 of them of files already read in the same step
  (12% of calls; c1 33%); 49 calls started or called the server (13%; c1 14%).
  Merges: 9 slices merged in waves, 4 of them with conflicts settled without a model (home.pug once,
  index.js three times). Tester gates: 8, every one passed in round 1 with no failure sent back.
  Review: stopped at its call budget (budget_calls) and recorded no finding, so nothing was fixed.
  All runs on this brief (same model and grader, one run each except FREE; wall time not comparable):
    FREE          fair 73 and 59   2.25M and 1.59M tokens    86 and 57 calls
    c1 pipeline   fair 86          17.79M                    1,143 calls
    d1 pipeline   fair 86          10.05M (upper bound)      707 calls
    e1 slices     fair 78          2.66M                     206 calls
    f1 e1+handover fair 80         2.88M                     202 calls
    g1 e1+smoke   fair 87          5.55M                     350 calls
  What they say together. (1) Slicing alone is worth about +5 over the better FREE run for about the
  same tokens. (2) A browser check per slice, written and run by the builder, reaches the full
  pipeline's score (87 against 86) for 55% of d1's tokens and no tester, referee, integration or
  review step. (3) In d1 the tester passed every slice at once and the review found nothing: 2.9M
  tokens that changed nothing that the grader sees in this run. (4) g1 is still over the cost limit
  set for it in A42; its slices cost twice e1's and that is not explained yet.
  Next, in this order: measure what g1's slices spend the extra 240K each on; cut it; run again
  against the same rule. Scoring is unchanged (`.product-quantity` still counted as a failure).
  Code: work/slices-e1 is merged into plugin/lean (107 tests pass). work/loop-f1 is not merged: A41's
  rule found no saving.

**A46, 2026-11-28 10:18 UTC: where g1's tokens went, and what its remaining failures are. Measured from the
transcripts and the product; no new run.**
  Cost. Output is 4% of g1's slice tokens (234K of 5.28M); the rest is the conversation sent again
  at each turn. Slice turns: g1 324 at 15.6K prompt tokens on average; e1 177 at 14.0K; f1 189 at
  12.2K. So g1's extra cost is turns, not prompt size. 134 of g1's 380 slice tool calls touch a smoke
  script. Tokens spent before a slice first wrote its script: 3.09M; after: 2.13M.
  What the browser checks found. 50 runs of a script by the builders, 19 failed. After a failed run
  the builder changed only the script 14 times, the product 4 times, both once. So about 5 product
  bugs were found, and three quarters of the failures were the script's own (seed data assumed, a
  database left from the last run, a selector). In slice S10, 30 of 53 calls were an edit of one line
  of the script and a new run.
  Remaining failures. Of 71 selectors and routes named in the brief, g1's product has all (the three
  not found by a plain search, .rate-N-star, are built at run time). The failing hidden tests are
  not missing names. task-13: the test wants the admin link hidden from a non-admin; the brief does
  not say so, and the spec (AC34) has no condition. task-17 quantity: the brief says "if payment
  fails" and does not name stock as a cause. task-17 Test Pay Order: the brief/test selector
  disagreement. task-11 hover: in the spec (AC29) and in a check (S6), still fails; not traced yet.
  Reading: on what the brief states, g1 is close to the top of this benchmark. The distance left to
  the goal is cost, time and proof on other briefs, more than score on this one.

**A47, 2026-11-28 12:01 UTC: the goal in numbers, the roadmap with a rule for each step, and the fast bench.
Written before any of its results exist.**
- *The goal, as measured here.* On wb-express-brief20, with GLM-5.3-Flash, no human: (G1) fair score
  85 of 91 or more; (G2) at most 2.5M tokens, the plain model's own cost (FREE spent 2.25M and 1.59M);
  (G3) at most 3 hours; then (G4) the same configuration, unchanged, beats FREE by 10 tests or more at
  at most 1.5 times FREE's tokens on a second Web-Bench project and with a second model. Today: G1 met
  (g1 87, d1 86); G2 not (best at G1 is 5.55M); G3 not (7.7 h); G4 not tried.
- *Why the gap is cost (A46).* 96% of tokens are the conversation sent again; a slice is 20-48 turns;
  the runner tells the model to make one tool call per turn; most browser-check runs fail on the
  check itself. The levers measured elsewhere and not used here: several tool calls per turn,
  whole-file writes, a fixed window of recent tool outputs with older outputs and old file-write
  inputs blanked (JetBrains measured about half the cost at no loss), harness-run checks that return
  only the failing lines, frozen checks that must fail before the build.
- *The fast bench: wb-express-tail3.* Start = run d1's code after its slices S1-S9 (commit 8424985),
  with its plan and a checkpoint that says S1-S9 are done; the pipeline builds S10-S12 (orders,
  payment, refunds, admin orders, comments, ratings, referrals) and stops (`--parallel 1 --verify none`). The start passes 76 of 92 hidden tests; the 13
  it fails in tasks 17-20 are the target
  (2 of them cannot be passed from the brief: the selector disagreement and the stock rule). The other
  3 failures (task-6 defect, task-13, task-14) are reported apart; a replay that breaks a passing test
  loses it. One replay is three of the hardest slices: about 1M tokens and 1-2 h, four at once.
  `runner/scripts/replay-tail.sh <label> [options]`. Every replay of a round runs from one frozen copy
  of the code (a git worktree at a tag), never from a copy being edited.
- *Round 0 (baseline and noise).* Two seeds of e1's loop (`--gates none`) and two of g1's
  (`--gates smoke`), same code as g1. Reported: target tests passed, tests broken, tokens, turns,
  time. The spread between two seeds of one loop is the noise the next rounds are read against.
- *Round 1 (cost, quality held).* One change set to the loop, made after round 0 and tested on the
  branch: several tool calls per turn allowed (and the one-call rule removed), a fixed window of
  recent tool outputs with older ones and old write inputs blanked, the browser check run by the
  harness on DONE with only failing lines returned, a shared helper so checks are short. Two seeds.
  Rule against g1's loop in round 0: tokens at most 60% of its mean, and target tests at least its
  lower seed minus 1, with no more tests broken: kept. Tokens lower but score below that: the change
  hurts the weak model; it is split and the parts tried one at a time. Tokens above 60%: not enough.
- *Round 2 (quality of checks).* Checks frozen once written (a later slice cannot edit them), a check
  must fail before its slice is built, at most two failed fix rounds per check. Rule: target tests
  above round 1's higher seed with tokens at most 10% higher: kept.
- *Round 3 (full run).* The kept loop on the whole brief, once. G1 and G2 met: the roadmap goes on
  to time; one of them missed: the entry says which and by how much, and no further change is made
  before that is read.
- *Round 4 (time).* Slices that share no files built in parallel, and an idle timeout on requests in
  place of the 20-minute one. Rule: G3 at a fair score within 2 of round 3.
- *Round 5 (G4).* A second Web-Bench project with Playwright tests, and a second free model, against
  FREE on each.
- *Budget.* The ledger stands at about 39M of the 85M stop. Planned: rounds 0-2 about 14M, round 3
  at most 5M, round 5 about 12M; about 15M is left for reruns. The ceiling is not raised.
- *Limits known now.* The bench's start is one run's code and one plan; a loop that is better at
  planning shows nothing here (rounds 3 and 5 test that). Two seeds measure noise only roughly.

**A48, 2026-11-28 12:09 UTC: what a builder's prompt is made of, what masking would save, and the round-1 loop.
Measured offline on run g1's transcripts (zero model calls); written before round 1 runs.**
- *The endpoint does not bill reasoning sent back.* Between two turns where only the model's
  reasoning was added to the conversation (26,719 to 33,842 characters of it), billed input grew by
  45 tokens. So the 25% of each request that is old reasoning costs nothing here, and the billed
  prompt of a g1 builder turn (about 14.9K tokens) is: the slice task 23%, the model's old tool
  inputs (file writes, heredocs) 32%, old tool outputs 42%, the system text 2%.
- *What masking would save* (`runner/scripts/context-policies.js`: each turn's billed input scaled by
  what a policy would have sent, actions held fixed). On g1's slices (5.28M input): hiding old
  command outputs only, 2-3%; all old outputs with a window of 3, 30%; all old outputs and the text of
  old writes, window 3, 46% (window 2: 50%, window 5: 39%). On e1: 32% for the last. A read hidden
  and made again costs some of it back; that is not in the figure.
- *Round 1 = `--gates kit --context-window 3`* (committed on plugin/lean after bench-r0; 113 tests):
  the context window of lib/context.js `mask` (the last 3 tool results whole; in all but the last 3
  replies, a write's text replaced by a note naming the file, an old long command cut to its start);
  the editor refuses a write of that note (the lesson of A35 that a weak model copies what it sees of
  its own calls). The browser check with `/tmp/smoke-kit.js` (go, click, fill, hover, see, gone,
  text, count, at, expect: each waits 5 s and on failure prints one line of what was expected and
  what the page showed) and `/tmp/smoke-run <file>` (a fresh database in $SMOKE_DB every run,
  output cut to its last 25 lines); the gate runs the checks the same way. The kit's example in the
  slice task names no selector of this benchmark.
- The rule is A47's round-1 rule, against round 0's g1 loop.

**A49, 2026-11-28 19:20 UTC: rounds 0 and 1 on the fast bench, read by A47's rules.**
- *The bench works.* Every replay built S10-S12, stopped by itself and was graded from its final
  commit. No replay broke a test that passed at the start; every failure outside tasks 17-20 is one
  of the three the start already had (task-6 defect, task-13, task-14). The first grade of r1-kit-s2
  failed with "toolchain not found": the bench-r1 worktree had no `_toolchain/node_modules` (it is not
  in git). The product was not affected; it was regraded after linking the toolchain.
  `replay-tail.sh` now refuses to start without it.

  | Replay | Loop | Target (of 13) | All (of 92) | Tokens | Turns | Hours |
  |---|---|---|---|---|---|---|
  | r0-none-s1 | e1 (`--gates none`) | 7 | 83 | 1.25M | 67 | 2.9 |
  | r0-none-s2 | e1 | 11 | 87 | 1.78M | 105 | 2.8 |
  | r0-smoke-s1 | g1 (`--gates smoke`) | 11 | 87 | 2.12M | 112 | 3.2 |
  | r0-smoke-s2 | g1 | 10 | 86 | 3.40M | 168 | 4.7 |
  | r1-kit-s1 | round 1 (`--gates kit --context-window 3`) | 11 | 87 | 3.73M | 211 | 4.3 |
  | r1-kit-s2 | round 1 | 11 | 87 | 3.23M | 181 | 3.9 |

  11 of 13 is the most a replay can reach (the two tests the brief cannot pass).
- *Noise.* Two seeds of one loop differ by up to 4 target tests (e1: 7 and 11) and by 1.6x in
  tokens (g1: 2.12M and 3.40M). The difference between e1 and g1 here is inside that noise.
- *Round 1 verdict: not enough.* Rule floor: tokens at most 60% of g1's mean (2.76M), so 1.65M;
  target tests at least 10 - 1 = 9. Round 1: 3.48M mean (126% of g1's), target 11 and 11. Quality
  held; cost rose. By the rule it is not kept.
- *Why the A48 estimate was wrong (measured from the transcripts).*
  1. Billed input per turn fell only about 10% (17.4K and 17.7K against 18.5K and 20.2K): with the
     kit, a check prints one line, so almost every tool output is under the 800 characters the
     window cuts. In r1-kit-s2's last slice, all 71 results left in context were short, and the
     prompt still grew from 4K to 27K tokens over 56 turns. A48's estimate assumed g1's long outputs.
  2. Turns rose 43% (196 mean against 140). The model read the same file again in the same slice
     32 and 69 times, against 14 and 22 under g1's loop: what the window hid, it read again.
  So the cost of a slice is (turns) x (a prompt that grows by about 400 tokens a turn), and hiding
  old outputs raises the first factor more than it lowers the second.
- *Budget.* Rounds 0-1 cost 15.5M (plan for rounds 0-2: 14M). The ledger stands at 54.7M of the 85M
  stop: 30M left.
- *What this rules out and what it points to.* Masking tool output is out for this model. The two
  measured drivers are turns per slice and the growing tail of small calls. A next change has to cut
  one of them without hiding what the model still needs, and is written with its rule before it runs.

**A50, 2026-11-28 20:00 UTC: the next change (round 1b) and its rule, written before it runs.
Three candidates priced offline on rounds 0-1's twelve real slices (zero model calls).**
- *Slice pack* (the current text of the slice's planned files, and of the slices it comes after, put
  in its task; a read of a packed file is not needed). `scripts/pack-estimate.py`: from 35% more to
  44% less, about the same on average: the pack (13-18K tokens) is paid on every turn, and most reads
  it saves are cheap early turns. Out.
- *A fresh conversation every K turns* with a handoff and the slice's files read back.
  `scripts/reset-estimate.py` (checked: with no reset it gives the measured cost exactly): K = 10 to
  25 saves -9% to +10%. The files a slice works on are about as large as its history; there is
  little else to drop. Out. With A49, this says the size of a prompt is close to what the work needs;
  the lever left is the number of turns.
- *Batching.* GLM puts more than one call in a reply in 12-25 of 105-211 turns. Merging every run of
  back-to-back read-only or write-only turns into its first turn (`scripts/batch-estimate.py`, a
  ceiling: it assumes each run was independent and fully batched) saves 36% and 29% on g1's loop,
  25% and 45% on e1's, 18% and 42% on round 1's.
- *Round 1b = g1's loop (`--gates smoke`) + `--batch on`*: one sentence added to each step's system
  text: put every call that does not need another's result in one reply; read all needed files in
  one reply; write all files of a change in one reply; then run the check. No context window and no
  kit (A49: the window caused re-reads; the kit's effect cannot be told apart from it; neither is
  kept). The CUT_OFF reply's "(one tool call)" is left as it is: it follows a cut-off reply only.
  Committed on plugin/lean (114 tests); run from a frozen worktree at tag `bench-r1b`. Two seeds.
- *Rule* (against round 0's g1 loop: tokens 2.12M and 3.40M, mean 2.76M; target 11 and 10):
  1. Compliance first. Calls per turn were 1.17 and 1.09. Below 1.3 in both seeds: the model did not
     follow the note; tokens are not read, and the entry says so.
  2. Kept: mean tokens at most 60% (1.65M), target tests at least 9 in each seed, no test broken.
  3. Kept as a part: mean tokens at most 80% (2.21M), target and broken as in 2. It is then combined
     with round 2's change, and the pair is read against the 60% rule.
  4. Otherwise not kept.
- *Limits.* A seed of g1's loop alone ranged 2.12M-3.40M; a mean of two seeds can move about 20% by
  chance, so the 80% line is weak evidence and is reported as such, with turns per slice beside it.
  The bench cannot show a change that helps planning. Cost of this round: about 4-5M of the 30M left.

**A51, 2026-11-28 23:00 UTC: the next change (round 2) and its rule, written before it runs.
Measured offline on the eight replays of rounds 0-1b (zero model calls). Round 1b's s1 is still
running; its result is entered when it ends and changes nothing below.**
- *Where a gated slice's tokens go.* With `--gates smoke`, 44-99% of a slice's tokens come after
  the builder first runs its own browser check (e1's loop, no check: 13-42%). The builder ran its
  check 11-28 times per replay. From 5 of 25 (r0 s2) to 26 of 28 (r1b s1) runs were piped through
  `tail`/`grep` or into a file, so the exit code is 0 and says nothing; the harness's limit
  (`maxRounds` 2) counts only refused DONEs, not these runs. In r1b s1's S11 (118 turns, 3.34M),
  turns 40-90 went to mending the check script itself (logout races, a perl edit that deleted
  calls, a stray login left in), turns 91-124 to real app faults the check found (a refund note
  never shown, a page missing its script tag).
- *Round 2 = g1's loop (`--gates smoke`) + `--check-runs 3`* (lib/smoke.js `capRuns`, 4 new tests,
  118 in all). The harness counts a step's runs of `.eccode/smoke/*.js` (by command, whatever
  the pipe); each run's result ends with "run k of 3"; a fourth is not run and the builder is asked
  to reply DONE and say what still fails. Once the runs are used the done gate runs the checks
  once, records what fails, and accepts. The slice task asks for 3 to 6 checks (under 80 lines),
  written once the code is built, in place of 5 to 15. No `--batch` (round 1b is not kept: its
  mean is at least 2.95M whatever s1 ends at, over the 80% line).
- *Estimate.* Cutting each slice two turns after its third check run (a ceiling: it assumes the
  work cut was not needed): g1's loop 2.14M to 1.76M and 3.48M to 2.41M (mean 2.09M, 76% of
  2.76M); on round 1b's replays 3.91M to 1.06M and 1.98M to 1.40M. The shorter check cannot be
  priced offline. So the 60% line is likely missed; the round is run because the cap is what
  removes the largest single waste, and its quality cost must be measured, not assumed.
- *Rule* (against round 0's g1 loop: tokens 2.12M and 3.40M, mean 2.76M; target 11 and 10). Two seeds.
  1. Kept: mean tokens at most 1.65M (60%), target tests at least 9 in each seed, no test broken.
  2. Kept as a part: mean at most 2.21M (80%), quality as in 1. It is then combined with the next
     change and the pair is read against the 60% rule.
  3. Cheaper but worse: mean at most 2.21M with a seed under 9 or a test broken. The cap cuts fixes
     the product needs; it is not kept, and the entry names the slices where the cap was reached
     and the target tests they own.
  4. Otherwise not kept.
- *Reported beside it:* turns and tokens per slice; check runs per slice and where the cap was
  reached; slices the gate accepted with a failing check; edits to check scripts.
- *Limits.* A two-seed mean moves about 20% by chance (g1's loop alone: 2.12M-3.40M). The estimate
  is a ceiling. The change has two parts (cap, shorter check) aimed at one cause; if it is cheaper
  but worse, they are split. Cost: about 4-5M of the about 23M left after round 1b.

**A52, 2026-11-29 03:40 UTC: rounds 1b and 2 on the fast bench, read by A50's and A51's rules.**

| Replay | Target (of 13) | All (of 92) | Broken | Tokens | Turns S10/S11/S12 | Hours |
|---|---|---|---|---|---|---|
| r1b-batch-s1 | 9 | 85 | 0 | 5.88M | 31/129/56 | 4.5 |
| r1b-batch-s2 | 11 | 87 | 0 | 1.98M | 28/28/52 | 2.6 |
| r2-cap-s1 | 11 | 86 | 1 (task-16 My Orders) | 2.76M | 23/25/87 | 3.4 |
| r2-cap-s2 | 5 | 76 | 5 (task-15 x4, task-16 place order) | 1.99M | 40/25/54 | 3.8 |

- *Round 1b: not kept (A50 rule 1).* Calls per turn 1.16 and 1.29, both under 1.3: GLM did not
  follow the batching note, so its tokens are not read. Mean 3.93M. s1's S11 alone took 129 turns
  and 3.91M, most of it mending its own browser check (A51).
- *Round 2: not kept (A51 rule 4).* Mean 2.38M (86% of 2.76M), over the 80% line, and quality fell:
  6 tests broken, s2's target 5. Two causes, both read in the transcripts:
  1. The cap bounds check runs, not turns. s1's S12 used its 3 runs and went on for 87 turns
     (1.83M), probing the app by other means.
  2. Accepting on the cap lets a regression through. In s2's S12 the gate found the checks of S10,
     S11 and S12 failing (S12 had broken the cart and order pages); the runs were used, so the gate
     accepted. Those earlier-slice checks are the part of the gate that protects quality.
- *What this says.* No change tried so far (window, kit, batching, run cap) has moved cost by more
  than the noise without costing quality. The cost is the weak model's long repair loops inside a
  slice; a limit that ends the loop ships what the loop was fixing.
- *Budget.* The ledger stands at 67.3M of the 85M stop; about 17.7M is left (three to four rounds
  of two seeds). The ceiling is not raised. No change is made before the next one is written here
  with its rule.

**A53, 2026-11-29 UTC: a review of the whole code, a search of prior art, the defects fixed, and the
next change (round 3) with its rule, written before it runs. Zero model calls spent.**
- *Code review.* Two reviewers read runner/ and the plugin; each finding below was checked against the
  code and fixed with a test that fails before the fix (runner 135 tests, plugin 1,777 pass, 0 fail).
  Runner: a reply whose tool calls were cut off had no limit (a model resending a too-long write
  looped until the time fuse); quit, truncated and empty stops skipped the done gate (so the earlier
  slices' checks never ran); the wrap-up note was added to every result past the soft budget (it
  stays in the history: about 60K tokens over 45 calls); a spent item fuse was not fatal (later
  slices ran with 10 calls and were checkpointed as built, and resume skipped them); a plan step
  cut off after writing a valid file threw the file away; the gate ran wherever the builder last
  cd'd to; several checks failing with the same output repeated it (up to 18K characters a round);
  the editor showed the wrong lines after an edit while the task says not to re-read; a failure
  hidden by a pipe (`node check.js | tail`) showed exit 0 (now reported, except a search's "no
  match" and a closed pipe); the editor followed a dangling link out of the repository; a
  misspelt option or bad number was ignored (`--gate smoke` ran the costly tester gate,
  `--max-minutes 10m` gave no time fuse); the report printed "undefined kept test files".
  Plugin: Monitor commands skipped the record checks, PowerShell writes under .eccode passed;
  a link inside the project (ev -> .eccode/events.jsonl) passed the ownership check; kept-test
  names reached a shell (a backtick in a name ran a command); a project install had no senior
  Stop hook and no runner/lib (`eccode build` crashed); the sandbox deny list missed the
  rejection log and contracts. Open, not fixed: the VERIFY/INTEGRATE text promises a tester that
  --gates smoke does not run (g1's 87 was reached with it: to A/B, not to change blind); a whole
  failing earlier suite is quarantined by the senior gate; the 20-minute request timeout (G3).
- *Do the fixes move the baseline?* In the eight replays no reply was cut off with a tool call, no
  step ended quit/truncated/empty, and no gate ran in a wrong folder. What the model now sees
  differs in three places (the pipe note, the edit snippet, fewer wrap-up notes); round 3 runs on
  the fixed code and round 0 did not. This is a limit of the comparison.
- *Prior art (two searches, sources in the session notes).* Nearly every system that builds whole
  apps keeps the check apart from the builder: Anthropic's long-running harness lets the coder only
  flip a pass flag ("unacceptable to remove or edit tests") and has a separate evaluator drive
  Playwright; AgentCoder's test designer never sees the code; ImpossibleBench measures models
  editing tests to pass; most failing LLM-written tests have a wrong oracle, not wrong code (88.9%
  on HumanEval in Nexus). Repair decays fast (most models lose 60-80% of their debugging power in 2-3
  attempts) and a fresh start beats going on; superpowers caps a fix loop at 3, then escalates.
  Frameworks that publish nothing measured (BMAD, spec-kit, claude-flow) and role-play pipelines
  (MetaGPT, ChatDev: independent executability 0.11-0.37) are not followed.
- *Where full-build tokens go.* In g1 (fair 87, 5.55M) 95% of tokens are in the slices, and its slices
  cost about twice e1's (fair 78, 2.66M). On the fast bench, 20-59% of a replay's tokens (37-38% on
  g1's loop) are turns that only touch the browser check: writing it, reading it, running it,
  mending it. The check is worth +9 fair points; its cost is the builder owning it.
- *Round 3 = `--gates frozen`* (lib/smoke.js, lib/pipeline.js, bin/harness.js; 135 tests, one an
  end-to-end run of the harness with a scripted model). Before each slice, a short step of its own
  (`check-<id>`, budget 20 calls) writes `.eccode/smoke/<id>.js` from the slice's criteria, the
  design and the code of the earlier slices; its gate wants a script that parses and fails now (the
  slice is not built), or "no browser check". The builder is told the check exists, to read it once,
  make the app pass it, and that it may run it; every change to `.eccode/smoke/` is undone after the
  call and the result says so. At DONE the gate runs every check (2 rounds, as in g1). If checks still
  fail, one fresh step (`checkfix-<id>`, budget 15) gets the criteria, the failing output and the
  builder's last words (a CHECK DISPUTE line), may fix the slice's own check or the app, and the gate
  then records the result. `--parallel 1` only. No --batch, no --check-runs, no context window.
- *Estimate.* The builder keeps its app turns (g1's loop minus its check-only turns: 2.14M to 1.33M,
  3.48M to 2.18M); the check step about 8 turns at about 11K (0.09M a slice, 0.27M a replay); a fix
  step about 0.12M where a gate is left failing. Mean about 2.15M, 78% of 2.76M. The 60% line is
  not expected. The hope is quality as much as cost: the check is written from the criteria like
  the hidden tests are, and the builder can no longer weaken it.
- *Rule* (against round 0's g1 loop: 2.12M and 3.40M, mean 2.76M; target 11 and 10). Two seeds.
  Revised from A47's single 60% line, and written before the result: a change that cuts a fifth of
  the cost at equal quality is a step toward G2 that the 60% line would throw away.
  1. Kept as the new loop: mean tokens at most 2.21M (80%), target at least 10 in each seed, no test
     broken. Then round 4 is a full build with it (G1/G2 read on the whole brief).
  2. Kept, cost only: mean at most 2.21M with a seed at 9, no test broken: kept as a part, combined
     with the next change.
  3. Cheaper but worse: mean at most 2.21M with a seed under 9 or a test broken: not kept; the entry
     names the slices whose check was wrong (from the checkfix steps and CHECK DISPUTE lines).
  4. Otherwise not kept.
- *Reported beside it:* tokens and turns of the check, slice and checkfix steps per slice; how many
  checks failed before the build; changes undone by the freeze; CHECK DISPUTE lines; gates left failing.
- *Limits.* A two-seed mean moves about 20% by chance. The fixes above changed what the model sees in
  three places. A check written by the same weak model can be wrong in ways the builder can no
  longer mend; the checkfix step is the only way out, once per slice. Cost: about 4-5M of the 17.7M left.

### A54. Round 3, mid-run: a request that times out on every retry (29 Nov)

- *Seen.* Seed 1 sent one request at 12:51 UTC in step `slice-S11` and got no reply for over an hour.
  Its socket closed and reopened every ~20 minutes: the 20-minute request timeout fired, and the
  adapter sent the same request again. Seed 2 lost 52 minutes the same way before a retry got through;
  earlier rounds show 20-26 minute gaps too.
- *Cause.* The model writes about 35 tokens/s (measured: 3,000 tokens in 87 s), and the runner allows
  `--max-tokens 32000`. A long reply on a long prompt on a busy server passes 20 minutes, so every retry
  of the same request times out the same way. The time lost to timeouts was not counted toward the
  2-hour wait limit (only the sleeps between tries were), so nothing bounded it.
- *Fix* (`lib/adapters/openai-compat.js`, two tests in `test/openai-compat.test.js`): on a timeout the
  retry asks for half the output (not under 4,096); the cut-off reply then ends as `max_tokens`, which
  the loop already handles. After 3 timeouts the request fails as `api_error` (fatal, checkpointed)
  instead of retrying for hours. Runner tests: 137 pass.
- *Resume.* Seed 1 was stopped and resumed from its checkpoint (S10 done, check-S11 done; slice-S11
  restarts) with the fixed runner. Seed 2 keeps the round-3 code; the script it uses is not edited.
  Tokens of seed 1 = its first run (1.80M) + the resumed run. The rule of A53 is applied unchanged.
- *Seen in the checkpoint.* S10's check did not fail before the build (`failsBefore:false`) and was
  left unresolved after 2 rounds; S11's check failed before the build as it should.

#### A54 result: round 3 (`--gates frozen`), not kept

| Seed | Target (of 13) | All (of 92) | Broken | Tokens | Hours |
|---|---|---|---|---|---|
| r3-s1 | 11 | 87 | 0 | 7.33M (1.80M + 5.53M after resume) | 5.6 after resume |
| r3-s2 | 11 | 87 | 0 | 2.87M | 3.7 |

- *Rule of A53:* mean 5.10M > 2.21M, so not kept as the loop (point 1). Not "cheaper but worse" either:
  it is dearer and better. Point 4: not kept.
- *Quality* is the best pair so far (r1b 9/11, r2 11/5, r3 11/11), with nothing broken. Both seeds fail
  the same two task-17 tests (pay order, stock not enough).
- *Tokens per step* (transcripts): s1 check 2.04M, slice 4.67M (S12 alone 3.67M in 139 turns), checkfix
  0.17M; s2 check 1.29M, slice 1.51M, checkfix 0.03M. Writing checks cost more than building in s2.
- *Checks:* 5 of 6 failed before the build as they should. s1's S10 check never did (2 rounds,
  left unresolved). The freeze undid no change in either seed.
- *Where the money went:* a wrong frozen check. In s1, S12's check passed an array as one argument to
  `waitForFunction`, so it could never pass; the builder spent ~3.5M before saying CHECK DISPUTE and
  reaching checkfix, which fixed it in 14 turns. In s2, S10's check compared the string "true" with
  `true`; same pattern, 2 gate rounds, then checkfix in 6 turns. CHECK DISPUTE lines: s1 2, s2 3, all
  correct.
- *Lesson:* freezing the check stops the builder from weakening it, and quality held. But a wrong check
  now costs a whole debug loop, because a dispute only reaches checkfix after the gate rounds run out.
  The next change would send a CHECK DISPUTE straight to checkfix. Not run: the ledger is at 77.5M of
  the 85M stop, less than one more pair of replays at this cost.

### A55. Round 4: checks as data, a project map, a dispute fast path, a progress fuse, coverage (written before any run)

*Why.* Round 3 kept quality (11/13 both seeds) but cost 5.10M mean. 57% of its tokens were turns that
run the app or a check and debug it; 19% were reading. Most of the extra cost came from frozen checks
that were wrong as code (an array passed as one argument; the string "true" compared with `true`),
debugged by the builder until the gate rounds ran out. Research: turn count, not turn size, drives
cost (TurnCost: 84% vs 4%); wrong oracles are the main failure of agent testing; the steady designs
let the model plan the test and fixed code run it (JSON test DSLs, compiled replays).

*The change* (`--gates frozen --check-format json`; `--check-format js`, the default, is round 3):
1. **Checks as data.** The check step writes `.eccode/smoke/<id>.json`: `start` (the start command)
   and `flows`, each with `name`, `criteria` (ids) and `steps` (goto, fill, click, press, select,
   check, reload, waitFor, expectText, expectVisible, expectHidden, expectCount, expectUrl,
   expectValue, request with expectStatus and save; `${run}` is unique per run, `${name}` a saved
   value). A fixed runner (`lib/checkrun.js`, as `/tmp/check-run.js`; `/tmp/check <id>` starts the app
   and runs it) carries them out, each flow in a fresh browser context. The model writes no test code.
2. **Exact failure reports.** The runner prints, per failing flow, the step number, the step, what it
   expected and what the page showed, and goes on to the next flow.
3. **Names checked before the build.** The check gate refuses a check whose element ids or classes
   appear neither in the code nor in the plan (spec.md, design.md): invented names.
4. **Coverage.** The check gate refuses a check that leaves a criterion of the slice in no flow and
   not under `skip` (criterion id -> why no browser shows it).
5. **Project map.** A script (`lib/projmap.js`, no model) lists routes, database tables and the ids
   and classes each view and script uses; it goes into the check, slice and checkfix tasks.
6. **Dispute fast path.** A builder that replies DONE with a `CHECK DISPUTE:` line while its own check
   fails ends the step at once; the checkfix step follows. The note asks to dispute as soon as the
   check, not the app, is shown wrong.
7. **Progress fuse.** A gate round that does not lower the number of failing flows ends the gate
   (to the checkfix step) instead of another round.

*Bench, rule and report* as A53: `wb-express-tail3`, two seeds, `--parallel 1 --verify none`.
1. Kept as the new loop: mean tokens <= 2.21M, target >= 10 in each seed, no test broken. Then a full build.
2. Kept as the frozen variant (replaces round 3, not the loop): mean < 5.10M, target >= 10 in each
   seed, no test broken.
3. A seed under 10 or a test broken: not kept; name the slices whose check was wrong.
- Reported beside it: tokens and turns of the check, slice and checkfix steps; flows and steps per
  check; names refused; criteria skipped; disputes and fast-path ends; fuse ends; gates left failing.
- *Limits.* Two seeds, about 20% noise. Seven changes at once: a result says whether the set works,
  not which part. The JSON steps may not express a check a criterion needs (`skip` is the way out).
- *Budget.* 7.5M left before the 85M stop. One pair at round-3 cost (10M) would cross it, and the
  harness stops a run at the stop line. Runs only after the ceiling is raised.
- *Built* (no tokens spent): `lib/checkrun.js`, `lib/projmap.js`, `/tmp/check`, the JSON check task,
  note and checkfix task, `makeCheckGateJson`, the fuse and dispute fast path in `makeSmokeGate`,
  `--check-format`. 12 new tests (runner: 149 pass, none skipped; plugin: 1777 pass), among them a
  real-browser run of the runner and an end-to-end harness run with `--check-format json`. By hand, on
  the replay's start app: a log-in flow passed, and a wrong text failed at its step with
  `expected: .login-error text = "Wrong text"`, `saw: "Login Failed"`. The name check, applied to the
  selectors of round 3's six checks, refused none.

#### A56 result: round 4 (`--gates frozen --check-format json`), not kept (30 Nov)

Run on the new key (ledger `dahl-ledger-4.jsonl`), from the frozen copy `bench-r4`, two seeds in
parallel, `wb-express-tail3`. The runner and plugin tests were run first: runner 149 pass, plugin 1777
pass. (The new container lacked `bubblewrap`; with it missing 19 runner tests skipped and one plugin
test failed. It was installed before any run.)

| Seed | Target (of 13) | All (of 92) | Broken | Tokens | Hours |
|---|---|---|---|---|---|
| r4-json-s1 | 7 | 83 | 0 | 5.31M | 3.7 |
| r4-json-s2 | 10 | 86 | 0 | 6.20M | 4.2 |
| mean | 8.5 | 84.5 | 0 | 5.76M | 3.9 |

Total spent in this round: 11.5M of the 100M ceiling. Seeds that failed the same non-target tests as
before: task-6, task-13, task-14 (the three that always fail). Target failures: s1 task-17 (2), task-19 (4);
s2 task-17 (2), task-18 (1).

- *Rule of A55.* Point 1 (mean at most 2.21M): no, 5.76M. Point 2 (mean below 5.10M, target at least 10 in
  each seed, nothing broken): no, the mean is above 5.10M and s1 is at 7. Point 3: a seed under 10.
  **Not kept.** It is dearer than round 3 (5.10M) and, in one seed, worse in quality.
- *Tokens and turns per step* (transcripts, `runner/scripts/tail-report.js`):

| Step | s1 turns / tokens | s2 turns / tokens |
|---|---|---|
| check (S10, S11, S12) | 160 / 3.62M | 169 / 3.85M |
| slice (S10, S11, S12) | 82 / 1.69M | 116 / 2.36M |
| checkfix | not run | not run |

  The check steps are 68% (s1) and 62% (s2) of all tokens. check-S10 64 turns in both seeds (1.48M,
  1.54M); check-S12 81 and 80 turns (1.86M, 1.82M); check-S11 15 and 25 turns (0.28M, 0.48M).
- *Flows and steps per check.* s1: S10 4 flows / 56 steps, S11 3 / 40, S12 none written. s2: S10 5 / 65,
  S11 3 / 31, S12 4 / 47.
- *Names refused:* none. *Criteria skipped:* s2 S12 AC50; none elsewhere.
- *CHECK DISPUTE and fast-path ends:* none. *Fuse ends:* none. *Checkfix steps:* none. *Gates left failing:*
  none (every done gate passed in round 0). The gates passed because they ran only the checks that existed.
- *What went wrong, from the transcripts.*
  1. **The runner's source is read again and again.** In the check steps the model reads
     `/tmp/check-run.js` with `sed`/`cat` 12 and 8 times (S10), 4 and 8 (S11), 23 and 27 (S12), out of
     73-89 calls per step. The context is cleared 43-51 times per check step (it drops old tool results), so
     what the model read is gone a few turns later and it reads it again. This is the main cost. The
     JSON format was meant to remove code-writing; the model now spends its turns learning the format.
  2. **S10's check cannot fail before the build in this bench.** The frozen start already holds S10's code
     (orders), so a correct check passes at once. The gate refuses it twice (`failsBefore:false`, ended by
     `rounds`) in both seeds, as in round 3. This is a replay artefact: in a full build a slice's code does
     not exist when its check is written. Not tuned for.
  3. **s1's S12 check was never written.** The step hit its call limit (40 hard, step ended
     `budget_calls` at turn 81) with no file. S12 was then built with no check of its own, and the comments
     flow (task-19) failed in four tests. s2 wrote S12's check after 80 turns and 2 gate rounds, and S12
     passed task-19. This is the quality difference between the seeds.
  4. s2's slice-S11 took 70 turns and 1.50M (s1: 25 turns, 0.43M). Cause not examined.
- *Is it the 7 changes?* The changes that were meant to cut debug loops did: there was no wrong frozen
  check, no check debugging by the builder, and slices are cheap (0.09M-0.43M for S10 and S11 in s1). Cost
  moved from the builder to the check step. The result says the set does not pay off as built; the cause
  above (re-reading) says which part to fix.
- *Limits.* Two seeds, about 20% noise; seeds differ by 7 vs 10 on target, so the quality read is weak.
  S10's replay artefact adds about 20 turns per seed that a full build would not have. Time per seed
  (3.7 h, 4.2 h) is dominated by model speed (about 35 tokens/s) and is not a result of the loop.

### A57. Round 5 (proposed, not run, written before any run)

*Change.* Put a short reference of the check format (step kinds with their fields, `${run}`, `save`,
`skip`, how `/tmp/check` reports) into the text of the check task, so it is in every turn and cannot be
cleared from context. Say in the note that `/tmp/check-run.js` need not be read. Nothing else changes: the
same seven changes of A55, same bench, two seeds, `--gates frozen --check-format json`.

*Rule.*
1. Kept as the new loop: mean tokens at most 3.5M, target at least 10 in each seed, no test broken, and a
   check written for S12 in both seeds.
2. Kept as the frozen variant: mean below 5.10M with the same quality bar.
3. Otherwise not kept; name the steps that still read the runner's source (count of reads per step).
- Reported beside it: as A55, plus reads of the runner's source per check step.
- *Estimate* (a guess): check steps fall from about 3.7M to about 1.5M per seed if the reads of the runner
  go; the mean would be about 3.5M. The 2.5M target of G2 is not expected from this change alone.
- *Budget.* A pair costs 6-12M of the 88.5M left. Not spent until approved.

### A58. Round 5: checks written once at plan time, from the plan only (replaces A57 before any run)

*Why.* Round 4 (A56): the check steps took 62-68% of the tokens; in them 55% of all tokens went to turns
that read code and the model read the runner's source 8-27 times a step. A57 proposed only a fuller step
reference. A58 goes further, as in ROADMAP.md Phase 1: the checks no longer need code at all.

*The change* (`--gates frozen --check-format json --check-time plan`, commit 37d1a76):
1. One step per group of up to 4 slices (`checks-<first id>`, soft budget 12 calls) writes their JSON
   checks before any of them is built, in a copy that holds `.eccode/plan/` and nothing else: there is
   no code to read, as in a full build. Its gate: a file for each slice, well formed, every criterion
   in a flow or under `skip`, and every selector name found in spec.md or design.md (up to 2 rounds).
2. A valid check waits in `.eccode/planned/` and goes into `.eccode/smoke/` when its slice starts, so a
   slice's done gate never runs the check of a slice not yet built. A slice without a valid planned
   check gets its own check step as in A55, so no slice is built without a check.
3. STEP_GUIDE now says all the runner does (start, flows, shared values, waits, retries, text compare,
   request, expectJson, save, expectUrl) and that /tmp/check-run.js need not be read. This also reaches
   the checkfix step.
Everything else is A55: frozen checks, exact failure reports, project map in slice tasks, the dispute
fast path, the progress fuse, the checkfix step.

*Bench.* `wb-express-tail3`, two seeds, `--parallel 1 --verify none`, run by `scripts/bench-pair.sh`.

*Rule* (against round 4: mean 5.76M; round 3: 5.10M at 11/11).
1. Kept as the loop: mean tokens <= 3.5M, target >= 10 in each seed, no test broken, and every slice of
   both seeds ran with a check (planned or its own).
2. Kept as a step: mean below 5.10M with the same quality bar; the next phase builds on it.
3. Otherwise not kept; the entry names the checks that were wrong (disputes, checkfix steps) and whether
   they came from the plan step.
- Reported beside it: the side report of `tail-report.js` (tokens and turns per step; tokens by what the
  turn did; runner reads per step; the plan-time gate's rounds, valid checks and refused names; flows,
  steps and skips per check; disputes, fast-path and fuse ends; checkfix steps; gates left failing),
  wall time, and human touches (expected 0).
- *Limits.* Two seeds, about 20% noise. The replay's S10 code is in the start, so S10's check passes at
  once; there is no "fails before" gate at plan time, so this does not cost turns any more. A check
  written without code can name a route or field the design does not fix; the dispute fast path and the
  checkfix step are the way out, and their count says how often it happens. Two changes in one (plan
  time and the fuller reference): the runner-read count separates them in the check steps that remain.
- *Budget.* 73M before the stop line; a pair is expected at 4-8M.

### A59. Round 5, mid-run: the plan-time step for three slices ran past the request timeout (30 Nov)

- *Seen.* Both seeds started `checks-S10` (the checks of S10, S11 and S12 in one step) at 19:15 UTC.
  After 35 minutes neither had a first reply: one long reply per seed, over the adapter's 20-minute
  request timeout (A54), then a retry at half the output. The server answered small requests in under
  2 s throughout, and no capacity refusal was seen. The ledger shows 0 tokens for round 5: no reply came
  back.
- *Cause.* The task asked for three checks (13 criteria) and said "do not read anything". GLM worked
  all three out in one reasoning pass before its first tool call. After three timeouts the request
  fails and the bench script resumes into the same step, so the run would not end by itself.
- *Fix* (commit below; tests: runner 156 pass). `--plan-check-group <n>`, default 1: one plan-time
  step per slice, and its task asks for the file in the first reply with one tool call. A step for
  several slices asks for one file per reply.
- *Resume.* Both seeds were stopped (no step had finished; the checkpoint holds S1-S9 done) and are
  resumed from it with the fixed code (`BENCH_CODE`, `BENCH_START=resume` in `bench-pair.sh`). A58's
  rule is applied unchanged. The time lost (35 min) is reported with the result.
- *Found while looking (not used in round 5).* On this server, `reasoning_effort: "low"` makes GLM
  answer without its thinking: on a small file-writing request with a tool, 2-6 s and about 115
  output tokens against 17-72 s and 560-1,900 (four samples each); the file it wrote was about half as
  long. Added as `--reasoning-effort` (not set by default). It is a time lever for Track B whose
  effect on quality is unknown; it gets its own A/B with a rule written first.

### A60. Track A (tier A, quality >= 95%): two whole builds; rule written before round 5's result

*The goal* (the user, 30 Nov 19:30 UTC; ROADMAP v3): quality of 95% or more of the fair hidden tests
(87 of 91 or more) with cost and time free; as few human touches as possible; always tested before
"done". Under 95% but at least 87% (80-86 of 91): at most 3.5M tokens and 3 h (Track B).

*Configuration, chosen by a rule fixed now.* If round 5 (A58) is kept by its rule 1 or 2, Track A uses
`--gates frozen --check-format json --check-time plan`. Otherwise it uses g1's loop (`--gates smoke`),
the only loop that has reached 87 on a whole build. Either way it adds `--senior-defaults on` and the
final verification (`--final-check`, on by default), with `--parallel 1 --verify none` as g1.

*Run.* `scripts/full-build.sh` (fixture, brief, harness, auto-resume, hidden tests), two seeds at the same
time, from a frozen copy of the committed code.

*Rule.*
1. Tier A shown on this project: both seeds at 87 of 91 or more, the final verification green in both,
   no human touch (an automatic resume is not a touch; it is reported).
2. One seed at 87 or more: tier A not shown as repeatable; the entry names the failing tests of the
   other seed and whether each is a brief/test disagreement (A46) or a real defect.
3. Reported beside it, though free in tier A: tokens, turns, hours, steps that cost most, final
   verification (failing at first, fixed or not), automatic resumes, criteria the senior defaults
   changed.
- *Limits, said now.* The senior defaults were written after seeing g1's misses on this brief (task-13
  admin visibility, task-17 stock). A gain here from them is expected and is not proof; only the second
  project (G4) can show they are general. Two seeds; the ceiling is about 88 of 91, so 87 leaves one test.
- *Budget.* g1 cost 5.55M; two seeds about 10-14M of the 73M left.

### A61. Round 5, mid-run again: GLM thinks past the timeout on a one-slice plan-time step; the step gets low reasoning effort (30 Nov)

- *Seen.* Resumed with A59's fix at 19:50 UTC, both seeds were again without a first reply after 18
  minutes, now on a one-slice step (task 12K characters, 3.6K prompt tokens).
- *Measured, to tell the server from the model.* The same system text and task, sent by hand: with
  `reasoning_effort: "low"` a valid tool call writing a 5.1K-character check came back in 77 s (4,976
  output tokens, 3,676 of them reasoning); at the default effort 300 tokens came in 10 s (30 tokens/s).
  The server was answering; the seeds' requests were GLM's own reasoning, near the 32K-token limit
  (about 20 minutes at 26 tokens/s). A "write it all now, read nothing" task makes GLM plan the whole
  check in its head.
- *Also measured (round 4, 527 replies of both seeds).* Normal replies run at 26.5 tokens/s; 49 replies
  (9%) took over 120 s at an effective 5.8 tokens/s and hold 57% of all reply time. About half of the
  wall time is the shared free server being slow, not the model working. The server's own refusal text
  says paid accounts are admitted first (at $0.01 per million tokens): a time lever that is the user's
  decision, reported here, not used.
- *Fix* (tests: runner 156 pass). `--plan-check-effort <low|medium|high>`: the reasoning effort of the
  plan-time check steps only; slices and fixes keep the model's default. The round resumes with
  `--plan-check-effort low`. A58's rule is applied unchanged; the two stops (35 + 20 minutes, no tokens
  billed) are reported with the result.

**A60 applied (30 Nov 23:15 UTC).** Round 5 cannot be kept by A58, whatever its seed 2 gives: seed 1 broke
two tests that passed at the start (task-4 "Get Products", task-8 "Failed login shows error message").
So by A60 Track A runs g1's loop: `--gates smoke --senior-defaults on`, final verification on (default),
`--parallel 1 --verify none`, with `scripts/full-pair.sh a1`, from commit below. Round 5's full result is
entered as A62 when its seed 2 ends.

### A63. Track B probes (tier B: 80-86 of 91 at <= 3.5M tokens and <= 3 h): written before they run

*Why this loop.* Round 5 showed that checks the builders must pass during each slice make GLM fight
them (slices 3.8-4.9M on the bench, two tests broken). e1's loop, with no checks, cost 2.66M on the
whole build and scored 78 (85.7%), just under tier B. Tier B also needs "tested before done".

*The loop* (commit f7ef64e): e1's loop (`--gates none --parallel 1 --verify none`) plus
- `--senior-defaults on` (no extra steps);
- `--final-check plan`: each slice's check written at plan time from the plan only
  (`--plan-check-effort low`), never shown to the builders, run once by the harness on the finished
  product; one fix step that fixes the app, or a check step the spec does not support (and names it);
- probe b2 only: `--slice-effort low` (building steps without the model's long thinking; planning keeps it).

*Runs.* Two whole builds, one seed each: b1 (default effort) and b2 (`--slice-effort low`), with
`full-build.sh`, at the same time as Track A's two builds (up to five sessions on the shared server).

*Rule.*
1. A probe passes if fair >= 80 of 91 and tokens <= 3.5M. Its time counts toward the 3 h limit only if
   it ran with at most two sessions on the server; here it did not, so a passing probe's time is
   measured again in its confirmation.
2. The passing probe with the lower tokens (b2 if both pass and its fair is within 2 of b1's) gets a
   second seed, run with at most one other session. Tier B is shown when two seeds each pass 80-86 of
   91 (87 or more counts as tier A's quality), <= 3.5M and <= 3 h, with no human touch.
3. If neither passes, the entry says by how much each misses, and why (from the side report).
- *Reported:* fair and the failing tests, tokens and turns by step kind, hours and sessions running at
  the same time, the final verification (failing at first, fix step, check steps it changed), what the
  senior defaults added to the spec.
- *Limits.* One seed each; a probe is a direction, not a result. The senior defaults were written after
  g1's misses on this brief (A60's limit). Budget: about 3M each.

#### A62 result: round 5 (plan-time checks, A58 with the fixes of A59 and A61), not kept

| Seed | Target (of 13) | All (of 92) | Broken | Tokens | Hours |
|---|---|---|---|---|---|
| r5-plan-s1 | 10 | 84 | 2 (task-4 "Get Products", task-8 "Failed login shows error message") | 4.15M | 2.2 (+0.9 lost to the two stalls) |
| r5-plan-s2 | 10 | 84 | the same 2 | 5.29M | 3.1 (+0.9 lost) |

- *Rule of A58:* a test broken in both seeds: not kept (point 3). Mean 4.72M: below round 3 (5.10M) and
  round 4 (5.76M), but not near the 3.5M line. Target 10 in both (round 4: 7 and 10).
- *What worked:* the check steps fell from 3.6-3.9M (round 4) to 0.13M and 0.20M: 2-14 turns per check,
  every check valid; no runner reads in the check steps.
- *What failed, and why.* The checks, written without code, guessed what the spec does not say: a
  product already in the database, an `id` at the top of a reply wrapped in `{"data": ...}`, a
  login with no redirect by script. The builders did not dispute (one dispute in two seeds); they changed
  working code to fit: a seeded product, new fields in the products API, a rewritten login. Both seeds
  broke the same two earlier tests that way. The cost moved into the slices: 3.84M and 4.95M (S12 alone
  1.94M and 3.31M), with 7-14 reads of the runner's code per slice while debugging checks.
- *The runner was partly at fault.* A `goto` right after a login that redirects by script was aborted
  (a correct app failed a correct step), `"not": true` on expectVisible was ignored, and saved values
  inside `{"data": ...}` were not found. All three are fixed on the branch with real-browser tests that
  fail on the old runner (commits 7251225, 4d58382); and the builder is now told a plan-time check is a
  guess to dispute, not a reason to change working code (939c687). Not run yet.
- *Final verification* ran in both seeds: S10-S12 all pass; it could not see task-4 and task-8 because
  the replay has no checks for S1-S9. In a whole build every slice has one.
- *Time.* Two stalls (A59, A61) cost 55 minutes and no tokens. Without them each seed took 2.2-3.1 h for
  three slices.
- *Lesson.* A check the builder must pass while building is only as good as what it knows. Written
  without code it is cheap, but it pushes a weak model to bend working code. Track B (A63) therefore
  keeps the plan-time checks hidden from the builders and runs them once at the end.

### A64. The key's limits: Track B probes paused (30 Nov 23:50 UTC)

- *Seen.* With Track A's two builds and Track B's two probes running (and round 5's seed 2 until 23:16),
  the probes made no progress for 31 minutes in their spec step. Small requests by hand were refused:
  `429 parallel_key_limit` ("too many parallel requests for this API key", Retry-After 5 s), and a minute
  later `429 model_concurrency` ("This model is at concurrency capacity. Paid accounts are admitted
  first"). At the same moment MiniMax-M2.7 and DeepSeek-V4-Flash answered at once, while GLM refused a
  third parallel request: the cap is per key and per model, about two GLM requests at a time.
- *What it means.* Four GLM builds at once do not run faster; they wait for each other, and the time of
  each is not a measure of the loop. The two limits are the server's: our key's parallel cap, and GLM's
  global capacity, where free accounts come last.
- *Done.* Probes b1 and b2 stopped (spec step, 17K tokens spent). Track A goes on alone (two GLM
  sessions). Track B's probes run after Track A, two at a time, from their checkpoints (A63's rule
  unchanged). Times measured while GLM is at capacity are reported as such.
- *For the user (not acted on).* The server's refusal says paid accounts are admitted first, at
  $0.01 per million tokens on any model. A top-up is the user's decision; it may remove both the
  capacity waits and the parallel cap, and with them most of the time goal's distance.

### A65. Model probes while GLM is at capacity (1 Dec 00:05 UTC): written before they run

- *Why now.* GLM has refused free requests since about 23:30 UTC (`model_concurrency`); Track A waits.
  MiniMax-M2.7 and DeepSeek-V4-Flash answer at once, each under its own parallel cap, so a probe on them
  does not slow GLM's builds. The goal's proof (G4) needs a second model anyway (ROADMAP v3, Phase 3).
- *Measured by hand first (same three-file request, two samples each).* MiniMax-M2.7 wrote all three
  files in one reply (3-4 tool calls, 10-30 s, about 1.2-1.5K output tokens). DeepSeek-V4-Flash answered
  in 3-4 s with 2 calls (it looked at the repository first). GLM averages 1.1 calls a turn (A50). Earlier
  rounds found MiniMax weaker than GLM on quality (A12-A20), slow at the time, and needing the
  tool-call recovery of A10.
- *Runs.* One whole build each with Track A's loop unchanged (`--gates smoke --senior-defaults on`,
  final verification on): `mm1` on MiniMax-M2.7, `ds1` on DeepSeek-V4-Flash-0731 (`full-build.sh`,
  `FULL_MODEL`).
- *Read, no keep/drop.* Fair score and failing tests, tokens, turns, calls per turn, hours (on each
  model's own capacity), final verification. If a model reaches tier A or B more cheaply or faster than
  GLM, it is reported as an option for the user to decide on: the goal names GLM. One seed each: a
  direction, not a result. Budget about 4-6M each.

### A66. MiniMax probe mm1 stopped at the design check; a complete design is now accepted with a warning (1 Dec)

- *Seen.* mm1 (A65) ended after 333 s with `plan_failed`. MiniMax wrote 85+ fine-grained criteria
  (schema, style rules, file locations), then a design that left 5-16 of them out of "Routes and pages"
  three times. A whole build stopped at planning: a person would have had to restart it (goal H).
- *Fix* (tests: runner 162 pass). A design that has every section and whose only fault is criteria
  not named under "Routes and pages" is accepted after its fix rounds, and logged (`accepted: true`);
  the plan step gives every criterion a slice anyway. A design missing a section still stops the item.
  GLM's designs never reached this path (their checks pass), so Track A is not affected.
- *Resume.* mm1 resumes from its checkpoint (spec kept) with the fixed code. A65's reading is unchanged.

### A67. MiniMax probe mm1 stopped at slice S5 to save budget (1 Dec 01:20 UTC)

- *Measured (transcript).* After A66's resume, mm1 had spent 5.93M tokens and 281 turns before slice S5:
  planning 1.47M (its design failed its check in two rounds of three), slices S1-S4 4.46M in 179 turns
  (S4 alone 72 turns, 2.31M), about 21K tokens a turn as GLM. The many calls per reply seen by hand
  (A65) did not hold in the build: turns per slice were 25-72, against GLM's 10-30 in the same loop.
- *Projected:* 15M or more for the whole build, three times GLM's g1 (5.55M).
- *Decision.* Stopped, because finishing would spend about 10M of the key's budget on a model the goal
  does not name, for a quality answer only. A65 had no keep/drop rule; this stop is a budget decision
  and is reported as one. Quality on MiniMax is not measured. DeepSeek's probe ds1 continues.

### A68. A stall must explain itself: provider waits and timeouts are written to the run's error log (1 Dec 01:45 UTC)

- *Seen.* DeepSeek probe ds1 sat 90 minutes in its plan step with no open connection and no child
  process: the adapter was in its silent retry loop (up to 2 h of waits per request). By hand, DeepSeek
  answered small and 29K-character requests in 1-3 s at every output limit; the cause was not visible.
- *Fix* (tests: runner 163 pass). Every provider wait writes its number and reason (status and the
  start of the body, or the network error) to stderr, and every request timeout writes "timeout k of 3".
  Both land in the run's `.err` file, so a quiet run can be read instead of guessed at.
- *Resume.* ds1 is stopped and resumed from its checkpoint with this code; A65's reading is unchanged.

**A68, continued (1 Dec 01:50 UTC).** (1) The new log showed ds1's wait: `502` with the gateway's HTML
error page. A gateway time limit on long non-streamed replies was tested and ruled out: a DeepSeek reply
of 11,108 tokens came back whole after 117 s. The 502s are intermittent gateway errors. (2) Track A's
seed 1 made no progress for 2 h 16 min in its plan step (spec and design done) while seed 2 went on; the
old code could not say why. It was stopped and resumed from its checkpoint with the current code
(commit 710e17d). The changes since its start touch only JSON checks, plan-time checks, the design
check's failure path and logging, none of which Track A's loop (`--gates smoke`) uses, so A60's reading
is unchanged. Its waits are now logged.

### A69. The server's gateway cuts a non-streamed reply at about 120 s; replies can now be streamed (1 Dec 02:00 UTC)

- *Measured by hand (DeepSeek-V4-Flash, small prompt, long answer).* A non-streamed reply of 11,108 tokens
  came back after 117 s (HTTP 200); a longer one failed at 120.3 s with `502` (the gateway's page). A
  streamed reply was not cut by the gateway; one sample was ended by the server after 84 s with
  `finish_reason: "abort"` (7,269 tokens, while DeepSeek was at capacity), and two more were refused
  with `503 all hosts are at capacity`. The free server is heavily loaded tonight; these are few samples.
- *What it explains.* A reply the model needs more than about two minutes to write (a plan, a whole
  check, a large file) fails with 502, and the adapter retries the same request silently for up to two
  hours. This is the likely cause of the stalls of A59 and A61 (A61's low effort finished in 77 s, under
  the cut) and of the long silent steps tonight (Track A seed 1's plan step for 2 h 16 min, ds1's 90 min).
- *Fix* (tests: runner 165 pass). `--stream on`: the adapter asks for a stream, puts the reply back
  together in the shape of a normal one (text, reasoning, tool calls in pieces, finish, usage), and
  tries again, with a logged reason, when the server ends a stream with "abort". Checked live through the
  adapter on GLM, MiniMax and DeepSeek: a tool call and its usage come back whole in 1-2 s.
- *Used now.* Track A's seed 1 (stalled in its plan step) and probe ds1 are resumed from their
  checkpoints with `--stream on`. The transport does not change what the model is asked or writes, so
  A60's and A65's readings are unchanged; seed 2, which is moving, keeps the old transport. Every later
  run uses `--stream on`.

**A70 (1 Dec 02:20 UTC): the container restarted.** Every process stopped; every file stayed (code and
commits, workspaces with their checkpoints, transcripts, the ledger, bubblewrap). The three builds were
resumed from their checkpoints with commit 5a06631 and `--stream on` (preflight passed): a1-s1 at slice
S2 (S1 kept), a1-s2 at slice S8 (S1-S7 kept), ds1 at its plan step. A restart is not a human touch of
the build (no answer, no fix), but the resume was done by hand here; the full-build script only resumes
within one process. Tokens so far in ledger 4: 30M of the 85M stop line.

**A63 resumed (1 Dec 04:35 UTC).** Track A's seed 2 ended, freeing one GLM slot; probe b2 is resumed from
its checkpoint (spec step) with the current code (commit 6a5901f: adds the design-check fallback of A66,
the logging of A68 and `--stream on` of A69, none of which changes what the model is asked). b1 follows
when Track A's seed 1 ends. A63's rule is unchanged.

### A71. Results so far: Track A seed 2 (GLM) and the DeepSeek probe ds1 (1 Dec 05:10 UTC)

| Build | Model | Fair (of 91) | % | Tokens | Turns | Hours | Final verification |
|---|---|---|---|---|---|---|---|
| a1-s2 (Track A) | GLM-5.3-Flash | 86 | 94.5% | 7.36M | 411 | about 5.3 wall (GLM capacity waits, a restart) | 11 checks, all pass |
| ds1 (A65 probe) | DeepSeek-V4-Flash | 83 | 91.2% | 13.81M (+0.5M before A68/A69) | 681 | about 2.8 after the restart (+ about 2 stalled before) | 14 checks, all pass |

- *a1-s2 against A60.* 86 is one test under tier A's 87. The senior defaults did what they were written
  for: task-13 (admin link hidden from others) and task-17 (stock not enough) pass, both failed in g1. New
  failures: task-14 three tests (the wishlist row's `.wishlist-image` class was put on a wrapper `div`,
  the test reads the `src` of the element with that class), task-16 "Place Order hidden when no item in
  cart"; task-17 "Test Pay Order" (the brief/test disagreement, every run) and task-6 (known defect).
- *ds1 against A65.* Weaker and dearer than GLM here: failing task-19 (all five comment tests), task-18
  refund, task-13 admin visibility, plus the two that fail in every run. Its plan had 14 slices; S13 took
  114 turns.
- *The lesson for "tested before done".* In both builds the final verification ran every builder-written
  check on the finished product and all passed, while 4 and 8 hidden tests failed. A check written by
  the builder of the same slice, for its own code, misses what the builder misunderstood (the image's
  `src`, the comment form's visibility rules). The final verification proves the app runs and keeps
  what each builder believed it built; it does not prove the brief is met. Checks written from the
  criteria by someone other than the builder (A58's plan-time checks, A63's end checks) are the way to
  close this gap; round 5 showed their cost when builders must obey them during the build.

#### A72 result: Track A (A60), tier A not shown

| Seed | Fair (of 91) | % | Tokens | Turns | Final verification |
|---|---|---|---|---|---|
| a1-s1 | 81 | 89.0% | 6.15M | 372 | 11 checks, all pass |
| a1-s2 | 86 | 94.5% | 7.36M | 411 | 11 checks, all pass |

- *Rule of A60:* both seeds needed 87; neither reached it. Not point 2 either (no seed at 87). Tier A is not
  shown on this project with this loop. Both seeds are in tier B's quality band (80-86), but over its
  cost (3.5M) and time (3 h) limits.
- *a1-s1's failures* (10 besides task-6): task-10 regular user opening another's profile; task-13 two
  admin-portal redirects for a user without the role; task-17 both; task-18 two (admin order list,
  refund); task-20 three (referral bonuses). Different from a1-s2's (wishlist image, cart button).
- *What it says.* The same loop and brief gave 86 and 81: the spread between two GLM runs (5 tests) is
  larger than any single change measured here, and g1's 87 was one run. The senior defaults fixed what
  they named in one seed (task-13 visibility and the stock check in a1-s2) and not in the other (a1-s1
  fails task-13's redirects and the stock check). The builder-written checks passed in both while 5
  and 10 hidden tests failed (A71).
- *Hours.* Both ran across GLM capacity waits, the gateway's 120 s cut (until A69) and a container
  restart; their wall times are not a measure of the loop.

**A63, probe b2 result (1 Dec 07:00 UTC).** `--gates none --final-check plan --senior-defaults on
--slice-effort low`: fair **65 of 91 (71.4%)**, 2.31M tokens, 238 turns (10K a turn), 2.2 h (with
probe b1 as the only other GLM session for its last part). By A63's rule 1 it does not pass (fair under
80), although its cost and time are within tier B's limits. The failures spread over tasks 13-20 and two
earlier ones: building without the model's thinking costs too much quality on GLM (e1, the same loop at
the default effort without the extras, scored 78). The end checks ran on the finished product: 10 of
12 failed, one fix step could not mend them, and the build report says so ("still failing"); the
product was not called done. Plan-time checks took 0.16M for twelve slices.

### A73. Can independent checks pick the best build? Not GLM's (1 Dec 07:45 UTC, no model tokens)

- *Question.* In tier A cost and time are free, so several builds could be made and the best kept, if
  something other than the hidden tests can tell the best. The builders' own checks cannot: they passed
  on every product (A71, A72). Probe b2 wrote twelve checks (52 flows) from the plan alone.
- *Done* (`scripts/cross-check.js`, no model): b2's checks, each with a fresh database, run on four
  finished products (their final commits, packages installed).

| Product | Flows passed (of 52) | Hidden tests, fair (of 91) |
|---|---|---|
| b2 | 28 (54%) | 65 |
| a1-s1 | 27 (52%) | 81 |
| ds1 | 22 (42%) | 83 |
| a1-s2 | 21 (40%) | 86 |

- *Reading.* The order is the reverse of the hidden tests'. Every product fails most flows of S8-S12:
  those checks are wrong, not the products. The checks pass best on the product built from the same
  plan as they were (b2), whose guesses they share. With GLM writing them, neither builder checks nor
  plan-time checks measure quality here; "make several, keep the best" needs a better judge than this.

### A74. Report of 30 Nov - 1 Dec written (`runner/REPORT-2026-12-01.md`), probe b1 still running

At 11:30 UTC probe b1 (A63, full thinking) was at slice S10 of 12 after 5.5 h, held by 435 GLM capacity
refusals; its time limit (3 h) is missed whatever its score. The report was written then, with b1's
quality to be added when it ends. `--temperature` (commit 6804aa5) is built and tested and has not
been run; it is the proposed next experiment, with a rule still to be written.

### A75. Probe b1: 87 of 91 with the cheap loop; a second seed to test tier A (written before it runs)

*b1's result (A63, one seed).* `--gates none --final-check plan --plan-check-effort low
--senior-defaults on --stream on`: fair **87 of 91 (95.6%)**, 5.27M tokens, 357 turns (15K a turn),
7.9 h of which 598 GLM capacity refusals took most (the model's replies and waits: 7.77 h). Failing:
task-16 "Place Order hidden when no item in cart", task-17 both (brief/test disagreement and stock),
task-19 #5 "Comment Form Should Not Be Visible After Commenting", task-6 (known defect). By A63's rule 1 it
does not pass tier B (5.27M > 3.5M); its quality is tier A's. Its end checks still reported 9 of 12
failing after the fix step: a false alarm, as A73 predicted (GLM's plan-time checks are wrong more than
the products). It is the best and the cheapest of this session's full-thinking builds (Track A: 86 at
7.36M and 81 at 6.15M), on one seed.

*Next run.* One more seed of exactly b1's loop and code (frozen copy ECCode-st, commit 5a06631),
label `b1-s2`, alone on GLM (one session; GLM's cap is two).

*Rule.*
1. Tier A shown for this loop on this project: b1-s2 at 87 of 91 or more (both seeds at 87+, as A60).
2. Otherwise not shown; the entry names b1-s2's failing tests and compares them with b1's.
- Reported: fair, failing tests, tokens, turns, hours and capacity refusals, the end checks.
- *Limits.* Two seeds; GLM's spread is about 5 tests (A72), so one test either way decides. The senior
  defaults were written after seeing g1's misses (A60's limit); a second project is still needed.
- *Budget.* About 5.3M of the 23.2M left before the stop line.

**A76 (2 Dec 00:25 UTC): the container restarted again during b1-s2.** The run made no progress after
13:53 UTC on 1 Dec (spec step done, design step running); at 00:20 on 2 Dec the container had been up
30 minutes and no build process was left. b1-s2 was resumed from its checkpoint with the same frozen code
and options (A75's rule unchanged). A restart is the one cause of lost time with no fix in the runner:
nothing restarts a build after the container does.

#### A77 result: b1-s2, tier A not shown for the cheap loop either

| Seed | Fair (of 91) | % | Tokens | Turns | End checks |
|---|---|---|---|---|---|
| b1 | 87 | 95.6% | 5.27M | 357 | 9 of 12 still failing (false alarm, A73) |
| b1-s2 | 81 | 89.0% | 4.28M | 296 | 10 of 12 still failing |

- *Rule of A75:* b1-s2 is under 87: tier A not shown (point 2). b1-s2's failures: task-15 all four cart tests
  (add, persistence, delete, quantities), task-16 place order, task-17 all three (pay order, coin, stock),
  task-19 #5, task-8 failed-login message, task-6. The cart did not work, and the order and payment tests
  that need it failed with it. b1 passed the cart and failed none of task-15; its misses were task-16
  (hidden Place Order button), task-17 two, task-19 #5.
- *Both full-thinking loops, side by side* (two seeds each, same brief and grader):

| Loop | Fair | Mean | Tokens (mean) |
|---|---|---|---|
| Track A: g1's loop + senior defaults + final verification | 86, 81 | 83.5 | 6.76M |
| b1: cheap loop + senior defaults + end checks | 87, 81 | 84.0 | 4.78M |

  The same quality at 29% fewer tokens: b1's loop is the better default. Each loop reached tier A
  quality in one seed out of two; both have the same 81 floor. GLM's spread between runs (5-6 tests) is
  the obstacle to tier A, not the loop.
- The end checks' fix step ran out of calls (budget_calls) and the report says so. 487 provider waits,
  and a container restart during the run (A76 and once more at 02:04).

### A78. Temperature 0 on b1's loop: can it narrow GLM's spread between runs? (written before it runs, 6 Dec)

*Why.* Each full-thinking loop reached 87 in one seed and 81 in the other (A72, A77): GLM's spread of 5-6
tests, not the loop, stands between it and tier A. The runner has sent no temperature so far (the
server's default).

*Measured first (by hand, GLM, short answers at low effort).* The server caches identical requests (two
identical default requests returned one answer), so each prompt carried a random tag. Word overlap between
two answers to the same prompt: default 64% and 63%; temperature 0.2 74% and 61%; temperature 0 88% (one
pair, without the tag, which the cache did not serve because the temperature was set). Temperature 0 is
the most repeatable; it is not fully deterministic.

*Run.* b1's loop unchanged plus `--temperature 0`: `--gates none --final-check plan --plan-check-effort low
--senior-defaults on --stream on --temperature 0`, two seeds (`t0-s1`, `t0-s2`) at the same time (GLM's
cap is two), `full-build.sh`, from a frozen copy of commit below (the same code as b1's run apart from the
temperature option, a report script and documents).

*Rule* (against b1's loop at the default: 87 and 81, mean 84, spread 6, mean 4.78M tokens).
1. Tier A shown: both seeds at 87 or more.
2. Kept as the default: mean at least 84 and the two seeds within 3 tests of each other.
3. Otherwise not kept; the entry gives both seeds' failing tests.
- Reported: fair, failing tests, tokens, turns, cut-off replies (a sign of repetition loops at
  temperature 0), hours and capacity refusals.
- *Limits.* Two seeds cannot prove a smaller spread; a 3-test gap can happen by chance at any temperature.
  A pass of point 2 is a direction, to be confirmed with more seeds. Budget: about 10M of the 18M left.

#### A79 result: temperature 0 (A78), not kept

| Seed | Fair (of 91) | % | Tokens | Turns | Hours | Cut-offs |
|---|---|---|---|---|---|---|
| t0-s1 | 80 | 87.9% | 3.77M | 284 | 2.0 | 2 |
| t0-s2 | 79 | 86.8% | 3.31M | 248 | 1.6 | 0 |

- *Rule of A78:* mean 79.5 < 84: not kept (point 3). The spread fell to 1 test (b1's loop at the default: 6),
  and both seeds failed nearly the same tests: task-15 four (cart), task-16 two, task-17 three, task-18
  "Refund hidden when order Failed", task-19 #5, task-6; t0-s2 also task-13. Temperature 0 made GLM
  consistent, and consistently wrong in the same places. Specs still differed (62 vs 51 criteria):
  temperature 0 on this server is not deterministic over a long build.
- *Cost and time.* 3.31-3.77M tokens and 1.6-2.0 h, the first whole builds of this loop inside or at the
  edge of tier B's limits (GLM had capacity: 19-20 waits). t0-s1 meets tier B's quality (80) and time, and
  misses its cost by 8%; t0-s2 meets cost and time and misses quality by one test.
- *The common failure, traced* (t0-s1's product, its hidden task-15 test run by hand): after "Add to Cart"
  the cart button still read "🛒 Cart 0". The product page's handler saved the item and changed only its
  own label; the cart component, built by another slice, never refreshed. task-16 (Place Order shown with
  an empty cart), task-18 (Refund shown on a failed order) and task-19 #5 (comment form shown after
  commenting) are the same kind: the page does not follow the data's current state.

### A80. Temperature 0 with the state-following senior default: two builds (written before they run, user approved)

*Change from A78's runs:* only the new senior default (commit eb1d825): "the page follows the data's
current state: after an action changes data, every part of the page that shows it updates at once, even
when another part of the code draws it; a control is shown only while its action is valid".

*Run.* `--gates none --final-check plan --plan-check-effort low --senior-defaults on --stream on
--temperature 0`, two seeds (`t1-s1`, `t1-s2`) at the same time, `full-build.sh`, frozen copy of eb1d825.

*Rule* (against A78's t0 runs: 80 and 79; and b1's loop at the default: 87 and 81).
1. Tier A shown: both seeds at 87 or more.
2. Tier B shown: both seeds at 80-86, each at most 3.5M tokens and 3 h, no human touch.
3. Kept as the default loop: mean at least 84 and the seeds within 3 tests of each other.
4. Otherwise not kept; the entry says whether the cart (task-15) and the state tests (16, 18, 19 #5) now pass.
- *Limits, said now.* The default was written after reading this project's hidden-test failures (A79), so a
  gain here is expected and is not proof it is general; only a second project can show that. Two seeds.
  Budget: about 7.5M of the 11.8M left.

**A80, launch note (6 Dec).** The first launch ran without the session's isolation list: the preflight
reported the budget under its 15M warning line, which skipped the line that sets the list, so the builds
started with full-build.sh's default list, which does not hide the main repository (and its hidden
tests). Both were stopped in their spec step after about two minutes (their transcripts, kept as
`*.aborted`, show only reads of the workspace), deleted, and started again with the full list, checked
in each process's environment. Only the second launch counts.

#### A81 result: temperature 0 with the state-following senior default (A80): tier A shown on this project

| Seed | Fair (of 91) | % | Tokens | Turns | Hours | Capacity waits |
|---|---|---|---|---|---|---|
| t1-s1 | 88 | 96.7% | 3.82M | 261 | 2.4 | 42 |
| t1-s2 | **90** | **98.9%** | 4.52M | 300 | 2.3 | 25 |

- *Rule of A80:* both seeds at 87 or more: **tier A shown** (point 1). Also point 3: mean 89 (at least 84),
  seeds 2 tests apart (at most 3): kept as the default loop.
- *Failures.* t1-s2: only task-17 "Test Pay Order" (the brief/test disagreement that fails in every run)
  and task-6 (the known defect, outside the fair score): 90 of 91 is the most this brief allows. t1-s1:
  task-17 both, task-14 one (wishlist), task-6. The cart (task-15) and the state tests (16, 18, 19 #5) that
  failed in both temperature-0 seeds of A78 now pass in both.
- *Grading checked.* t1-s1's first grading gave 46 of 92: failures across tasks 2-9 that pass when run
  alone (task 2: 4 of 4). Both builds were graded at about the same time; the cause was the grading run,
  not the product. Every finished product of this session was then graded again, one at a time:
  t1-s2 90, t1-s1 88, t0-s1 80, t0-s2 79, b1 87, b1-s2 81, a1-s2 86, a1-s1 81. All match their first
  grading except t1-s1's (46, now 88 twice). The fair-score line of full-build.sh also counted every
  task-6 failure; it now counts only the known-defect test (commit ba2fa30).
- *Against the user's goal.* Tier A (95% or more, cost and time free): shown, 96.7% and 98.9%. Tier B's
  limits were nearly met too: 2.3-2.4 h (under 3 h), 3.82-4.52M tokens (9-29% over 3.5M).
- *Limits, said plainly.* Two seeds on one project. The state-following default was written after reading
  this project's hidden-test failures (A79), and the senior defaults before it after g1's (A60): the gain
  is real here and is not yet proof that it is general. A second project is the test of that. GLM had
  capacity today (25-42 waits against hundreds before). Temperature 0 is not deterministic on this server.
- *Budget.* Ledger 4: 81.5M used; 3.5M left before the 85M stop line.

### A82. The second project: is the tier-A setup general? (written before the runs, 6 Dec)

*Project.* `runner/suites/pantry-brief`: the three work items of `bench/suites/pantry` (a mealie-pantry HTTP
service: pantry amounts by unit kind against a paginated upstream, cookable recipes, cooking; a shopping list
by food label and a tag filter; expiry lots through a new append-only migration) joined into one brief, as
wb-express-brief20 joins Web-Bench's tasks. Graded by all 18 of the suite's acceptance tests (9 + 4 + 5),
whose expectations follow the brief's own rules. Checked first with no model: the suite's reference
implementation passes 18 of 18 through the grader; an empty service passes none. Nothing in the setup was
written for this project: no part of it was tuned on pantry, and its hidden tests were not read.

*Setup, unchanged from A80/A81.* `--gates none --final-check plan --plan-check-effort low --senior-defaults on
--stream on --temperature 0`, two seeds (`p1-s1`, `p1-s2`) at the same time, `full-build.sh` with
`FULL_SUITE=pantry-brief`, frozen copy of the commit below (the pipeline is A80's; only full-build.sh learnt
to take another suite).

*Rule.*
1. General at tier A: both seeds at 95% or more, which on 18 tests means 18 of 18.
2. General at tier B quality: both seeds at 16 of 18 or more (87% or more).
3. Otherwise not shown on this project; the entry gives the failing tests.
- Reported: tests, tokens, turns, hours, the end checks, and whether the shop's senior defaults appear in the
  spec where the brief is silent.
- If the budget allows after the two seeds: one build of the plain model (`--config free`) on the same brief,
  as a contrast, with no rule of its own.
- *Limits.* One more project, two seeds. Pantry is an API service, smaller than the shop (18 tests against
  91); a pass shows the setup carries to a different kind of project, not to every project.
- *Budget.* About 81.5M of the key's 100M are spent. These runs cross the 85M safety line that the runs used
  so far; they stop at 97M (`HARNESS_STOP_FRACTION=0.97`), inside the 100M the user granted.

#### A82 result: the second project (pantry-brief, 18 hidden tests)

| Seed | Tests | % | Tokens | Turns | Hours | Notes |
|---|---|---|---|---|---|---|
| p1-s1 | 17 of 18 | 94.4% | 7.08M | 437 | 2.8 | fails "c3: migrations are append-only" (it edited an applied migration); slice S3 ended on its call budget |
| p1-s2 | **18 of 18** | **100%** | 5.10M | 323 | 2.2 | every test |

- Both graded twice, one at a time: the same result each time.
- *Rule of A82:* not general at tier A (point 1 needs 18 of 18 in both; p1-s1 missed one test). **General at
  tier B's quality** (point 2: both at 16 or more). The senior defaults carried over where they apply (an
  all-or-nothing cook in one transaction, no total below zero, server-side input checks) and were left out
  where they do not ("there are no users or roles").
- The end checks reported all 9 failing in p1-s2, a product that passes every hidden test: on this project
  too they are a false alarm.
- *Cost.* 5.1-7.1M tokens, more than the shop's 3.8-4.5M although the project is smaller: over tier B's
  3.5M. Time 2.2-2.8 h, under 3 h.
- *Contrast run (A82's optional item), settings fixed now:* the plain model on the same brief, `--config
  free --stream on`, the server's default temperature, label `p0-free`, one build. Budget: 3.3M left before
  the 97M stop.

#### A83: the contrast run, and what the second project shows

| Build | Setup | Tests | Tokens | Turns | Time |
|---|---|---|---|---|---|
| p1-s1 | ECCode tier-A setup | 17 of 18 | 7.08M | 437 | 2.8 h |
| p1-s2 | ECCode tier-A setup | 18 of 18 | 5.10M | 323 | 2.2 h |
| p0-free | plain GLM (`--config free`) | 17 of 18 | 5.54M | 99 | 0.4 h |

(each graded twice; p0-free fails "c1: maxMissing outside 0 to 20 is 400")

- *Reading, said plainly.* The setup carries to a different kind of project (an API service with an upstream
  and migrations): 17 and 18 of 18, tier B's quality in both, 100% in one. But this project does not separate
  ECCode from the plain model: plain GLM scored 17 of 18 in 25 minutes. One extra test on average, within
  the noise of two and one runs, for the same tokens and about six times the time. On the shop, the
  difference is large (plain GLM 72 and 58 of 91 in A42; this setup 88 and 90). So "general" is shown for
  "works on another project", not yet for "adds value on another project": that needs a second project hard
  enough that the plain model fails it, as the shop is.
- *Budget.* The contrast run cost 5.54M (estimated 1.5-2M: the plain loop keeps its whole history, about
  56K tokens a turn). The ledger reached 99.2M of the key's 100M: past the 97M stop line, because the line
  is checked between calls. The key's budget is spent.

### A84. The tier-A setup in the plugin (7 Dec): no model run, no tokens

*What moved.* The steps of A80's setup are now a plugin path, `/eccode:weak-build` (skill `weak-build`):
the spec with the senior defaults, the checked design and plan, acceptance checks written from the plan by
a fresh agent per slice, the slices built one at a time with no per-slice gate, then one final run of the
checks and one fix pass. The CLI gained `eccode build defaults` (prints `SENIOR_DEFAULTS`), `build
check-format` (the check format and runner semantics), `build check checks` (each slice's
`.eccode/planned/<id>.json` is well formed, covers the slice's criteria, and uses only planned names), and
`build final-check` (runs every check with its own start command in a real browser through the new
`lib/finalrun.js`, writes `.eccode/plan/final-check.json`, exit 2 on a failing flow, 3 with no browser).
`/eccode:build`'s spec step applies the senior defaults too.
- *Limits, said now.* Nothing here was measured inside Claude Code: the 88 and 90 of 91 were measured in
  this harness, which also sets temperature 0 and streaming and hides `.eccode/planned/` from the builders by
  isolation. The plugin can only ask for those (the skill says so); it cannot enforce them.

### A85. The alternatives study in `/eccode:weak-build` (7 Dec): no model run, no tokens

*Why.* The user's goal says the senior developer studies the project's alternatives and competitors. The
measured setup (A80) had no such step; the report (section 3) named it the one missing part.

*What changed (plugin only; the harness and its measured pipeline are unchanged).*
- **Step 1, before the spec.** A fresh agent studies the category from the brief alone, with web search if
  one is available. It writes `.eccode/plan/alternatives.md`:
  - `## Compared with`: 3 to 6 established products and open-source projects, each linked, or the section
    marked "(from memory)";
  - `## Expected behaviours`: what their users take for granted that the brief does not say.
- **In the spec step**, each expected behaviour ends with where it went: `-> AC<n>` (folded into that
  criterion and listed under Assumptions), `-> brief`, `-> enhancement` (not built) or `-> non-goal`.
  The study never changes a name, route, field, text or rule of the brief, and never adds a feature.
- **Step 7, after the final check.** `## Gaps` and `## Suggested enhancements`, each enhancement with
  `(effort S|M|L)`, comparing the finished product with the products of the study.
- **Check by code:** `eccode build check alternatives`, and `--final` for the comparison
  (`pipeline.checkAlternatives`). `/eccode:build`'s comparison step uses `--final` too.

*Limits, said now.*
- Not measured. The 88 and 90 of 91 were measured without the study.
- The study fills only gaps where the brief is silent, so it should not cost a hidden test. But it can
  add assumptions a grader does not expect: that is the risk to measure.
- Without web search, the study is what the model remembers, and the file says so.
- A rule for the next measured run: compare the study's builds with A81's (88, 90) on the same brief.
  The study is kept only if the hidden tests do not fall.

### A86. Auto-resume after a container restart (7 Dec): no model run, no tokens

*Why.* The report (sections 3 and 9) said nothing resumes a build after a container restart, so a person
had to run `full-build.sh` again. A restart stops every process and keeps every file (A70), so the
checkpoint in `/tmp/rb/full-<label>` is still there. Only the restart of the process is missing.

*What changed (the harness and its measured pipeline are unchanged).*
- **A registry, `runner/scripts/runs.js`, with no model in it.** `full-build.sh` registers itself at the
  start (`runs.js start`) and marks itself done at the end (`runs.js end`). Each entry keeps the command,
  the folder, the log, the pid, the boot id and a few settings (suite, model, ledger, ceiling). It never
  keeps a key: the key stays a network secret.
- **`runs.js resume`** restarts, from its checkpoint, each build still marked running whose boot id is
  not the current one, with its own command, settings and log. It writes a line in the log for each
  resume, and `FULL-END` shows `resumes=<n>`.
- **Safety.**
  - A build that died in the same boot (a crash, or a kill) is not resumed; `resume --force <label>`
    does it.
  - `runs.js stop <label>` stops a build for good: it is never resumed.
  - After 8 resumes (`RUNS_MAX_RESUMES`), a build is marked given up.
  - A lock stops two resumes at once, and a second process on a running label is refused.
- **The trigger.** A SessionStart hook in the machine's local settings
  (`/home/user/ECCode/.claude/settings.local.json`, not committed) runs
  `runs.js resume --quiet` when a session starts or resumes. It returns in about 45 ms and prints only
  when it resumed something; that line reaches the session as context.
- **Bringing the container back.** Nothing runs until the session gets an event. While builds run, arm
  a scheduled wake into the session (`send_later`, about every hour). The wake starts the container,
  the hook resumes the builds, and the session reports. Delete the wake when the builds end.

*How it was tested.*
- `runner/test/runs.test.js`, 3 tests:
  - a cut build is resumed once, with its own command, settings and log, no key, never twice;
  - a second process is refused;
  - same-boot builds need `--force`; `stop`, done and given-up builds are left alone;
  - `--quiet` is silent when there is nothing to do.
- A real `full-build.sh` run at no cost: the ledger is over its stop line, so the harness stops before
  any model call. The entry was then set back to running with an old boot id; the hook's command
  resumed it from its checkpoint, and it ended with status done and `resumes=1`.
- The hook's command, run as the hook runs it: 42 ms with nothing to do and no output; 46 ms with one
  cut build, and the resumed build kept running after the hook returned.
- A real container restart happened during this work (new boot id, uptime 0). Every file survived.

*Limits, said now.*
- Not seen end to end: a real restart in the middle of a paid build, then the hook firing. That needs
  budget.
- Whether a session starts by itself after a restart, with no event, is not known. The scheduled wake
  is the fallback; without one, the builds resume at the next message.
- Only `full-build.sh` registers. `bench-pair.sh` is not covered. `full-pair.sh`'s two builds are
  `full-build.sh` runs, so each is resumed and graded with its own `FULL-END`; but the pair's summary
  and bundle are not remade after a restart. Do not run `full-pair.sh` again while its builds resume:
  it would rewrite their logs.
- The time in `FULL-END` counts only the last attempt.
- The hook lives in this machine's settings. A new machine needs it added again (HANDOFF, setup).

### A87. `/eccode:weak-build` measured inside Claude Code (written 7 Dec, before any run; the runs wait for the user's budget decision)

*Question.* Do the 88 and 90 of 91 (A80-A81, the harness) carry over when the same weak model runs inside
Claude Code with the plugin, as a user would run it? And what does the plugin add over plain Claude Code
with the same model?

*Arms, on the shop (wb-express-brief20, 91 fair hidden tests), two seeds each when the budget allows:*
- **cc-wb:** Claude Code + the ECCode plugin, prompt `/eccode:weak-build <the brief>`.
- **cc-plain:** Claude Code alone, prompt `<the brief>`.
If the budget allows only three builds: two cc-wb and one cc-plain.

*The model.* GLM-5.3-Flash, as in A80. Two ways to reach it, decided by the budget the user gives:
- OpenRouter, `z-ai/glm-5.3-flash`, restricted to fp8 or bf16 servers (fp4 servers are left out: their
  quality can differ). Each response's server is logged. This is not the dahl server of A80, so a gap
  can come from the server as well as from Claude Code; the report says so.
- dahl (`zai-org/GLM-5.3-Flash`), the server of A80, if its quota is raised.
Temperature 0 on every request, forced by the router. Reasoning as the server sets it by default, and
sent back each turn, as in the harness.

*How (code in `runner/lib/ccrouter.js` and `runner/scripts/cc-build.sh`, tested before any run).*
- A local router turns Claude Code's requests into chat completions. It forces the model and
  temperature 0, records every response's tokens and cost in a ledger, and refuses any request past the
  ceilings. It never forwards the caller's headers.
- Claude Code (version 2.1.337) runs headless (`claude -p`, permissions bypassed) in a sandbox
  (bubblewrap). It sees only the system's read-only folders, its workspace, its own config folder, and
  for cc-wb a copy of the plugin without the runner's suites. Every ECCode copy, the harness folder,
  /root (this session's transcripts) and this session's /tmp are hidden: they hold the hidden tests.
- Its environment is an allowlist: the path, the proxy and certificate settings, the browser path, and
  the router's address. No key, token or session variable of this machine.
- A fresh Claude Code config folder per build: no outer settings, hooks, plugins or memory.
- The workspace starts from the fixture and the brief, as in full-build.sh. Grading is the same:
  `regrade.js`, 91 fair tests.
- A build cut by a container restart resumes its Claude Code session (`--resume`) through runs.js (A86).
  A build that stops on an error resumes up to 3 times; a budget or payment stop ends it.

*Budget, said now.* Estimated 10-25M tokens per build (Claude Code resends a larger context each turn
than the harness). On OpenRouter's fp8 servers ($0.08-0.15 per million input tokens, $0.50 per million
output) that is about $1-4 per build. Ceiling: $15 for the round, and 40M tokens or $5 per build. The
router stops a build at its ceiling; a stopped build is graded and reported as stopped.

*Decision rule.*
- cc-wb carries the result over if both seeds reach >= 87 of 91 (tier A).
- The plugin adds value inside Claude Code if cc-wb's mean is at least 5 tests above cc-plain's.
  The spread between seeds was 1-2 tests at temperature 0 (A80), so 5 is clear of it.
- Tokens, time, turns and touches are reported for each build, against tier B (3.5M, 3 h).

*Limits, said now.*
- Two seeds at most per arm.
- Claude Code's own steps (its system prompt, its tools, its subagents) are part of what is measured;
  the plugin can only ask for temperature 0 and for builders not to read the checks (A84). The router
  enforces temperature 0 here; a user's own setup may not.
- On OpenRouter, the server is not the one of A80.

#### A87, amended before any paid run (7 Dec): what the zero-cost check found

The setup was checked end to end with the real Claude Code 2.1.337, the router, the sandbox and a
scripted model server on this machine (no model, no cost; `cc-build.sh <label> <arm> fake=<url>`). It
found four faults, all fixed before any paid run. The rule above is unchanged; the setup changes as follows.

1. *The private repository was reachable.* This machine's proxy adds GitHub credentials to any request
   through it: a clean process read the private ECCode repository with `git ls-remote`, and the
   plugin's `plugin.json` names it. None of the repository's 21 branches on GitHub holds the shop suite
   or `runner/suites` (all checked), so no earlier result could have been read there. Still, the build
   now has no network of its own (`bwrap --unshare-net`). It reaches the router and a filtering proxy
   (`runner/lib/egress.js`) through two Unix sockets. The proxy refuses GitHub, OpenRouter, dahl,
   Anthropic and claude.ai (with their subdomains), so the build also cannot call a model around the
   router's ledger. Package registries pass. Checked inside the sandbox: GitHub, OpenRouter, a direct
   connection and the machine's proxy port all fail; the npm registry answers 200.
2. *Claude Code's own "system" turns were sent as the model's.* This version sends its "# Environment"
   section as a `system` message inside the conversation. The router passed it on as an assistant
   turn. It now joins the system prompt (or, after the first reply, becomes a user turn marked as a
   system reminder). Claude Code's billing line is dropped.
3. *The weak-build method could not be read in Claude Code.* The plugin had a command and a skill both
   named `weak-build`. Claude Code lists only the command, and its Skill tool returned the command's
   text again (checked). So `/eccode:weak-build` would have run on its 7-step summary, without the
   method. The skill is renamed `weak-build-method`, the command names it, and
   `npm run validate` now fails on any command and skill sharing a name. cc-wb measures the plugin
   with this fix; the harness results (A56-A86) did not go through Claude Code and are unchanged.
4. *A build cut mid-session would have started over.* The session id was saved only when a try ended.
   It is now read from the try's own stream. Claude Code also stays in the script's process group, so
   stopping the build stops the session.

Also added: a context overflow from the provider is returned as Anthropic's "prompt is too long", so
Claude Code compacts; any other refusal of the request is a 400, not retried.

*Checked at zero cost (scripted model, real Claude Code):*
- `/eccode:weak-build <brief>` expands, and the model receives the command; the skill
  `eccode:weak-build-method` is listed and its text reaches the model; `eccode` runs inside the sandbox.
- Hidden inside the sandbox: /home, every ECCode copy, the harness folder, /root/.claude, /opt/env-runner,
  this session's /tmp. Visible: the workspace, the CA bundle, the build's own home and plugin copy.
  Environment: no key, token or session variable of this machine.
- Chromium launches inside the sandbox.
- Grading inside the script: a copy of t1-s1's finished product graded 88 of 92 (88 of 91 fair), its
  recorded score.
- A build killed mid-request resumed the same session with its history and "Continue the build".
- A build past its ceiling stopped after one request, with a stop file and no resume.

*Limits added.*
- No web search: Claude Code's WebSearch runs on Anthropic's servers, which the router replaces. The
  study can fetch pages (WebFetch, through the filter) and use the model's memory.
- A request cut by a container restart may be billed by the provider but is not metered: the ledger
  counts replies.
- The filter also blocks packages that download from GitHub during install.

*Launch log.* 7 Dec, 18:30 UTC: the user chose 4 builds now (OpenRouter at $0 credit; cap $15). The
first launch never reached OpenRouter: the router's `fetch` ignored the proxy (Node needs
`NODE_USE_ENV_PROXY=1`, as harness.js sets) and the host did not resolve. The four builds were stopped
within 2 minutes, before any request left the machine (no ledger line, no cost). The script now sets it
for the router and first checks, for free, that the provider's model list answers. The builds start
again from scratch.

*Attempt 1 (7 Dec, 18:32-19:35 UTC): stopped for lack of credit, no result.*
- OpenRouter served the calls at $0 credit (server Inceptron, once Near AI), but only within a small
  allowance. It held calls back while others were in flight (402 `in_flight_budget`, retried by the
  router): the four builds took turns, and one call waited 9 minutes.
- 18:48: wb-s2 was refused outright (402 "This request's maximum cost exceeds your available credits",
  reason `weight_exceeded`). The router stopped it as a payment stop.
- The container was then down until 19:34. The hook resumed all four sessions (A86 worked); wb-s2 met
  its stop file at once.
- 19:35: all four stopped on purpose. Each would soon have met the same refusal, leaving half-built
  products whose grades would mislead. Spent $0.0799 by the router's ledger, $0.0798 by OpenRouter's
  own counter; 0.83M tokens; 33 replies. Not graded: no build got past its first files.
- Seen in a real run: both plugin builds opened `eccode:weak-build-method` first, then sent an agent to
  study the alternatives (WebSearch returned nothing, as expected; WebFetch was used). plain-s1 planned
  all 20 features in one reasoning step of 24,099 tokens (5.5 minutes).
- Logs and the ledger: `runner/results/a87-attempt1/`. A87 waits for credit on OpenRouter; the next
  attempt starts four fresh builds.

### A88. Claude Haiku 5.5 inside Claude Code, with and without ECCode (written 9 Dec, before any run; the user set $10-20)

*Question.* Does the plugin lift Claude Haiku 5.5, Anthropic's smallest current model, to a top model's
result on the shop, run as a user would run it in Claude Code? The user's aim: Haiku with ECCode codes at the
level of Claude Fable 5.2.

*What this can show, and what it cannot.* The shop has 91 fair hidden tests. A build at 87 or more leaves at
most 4 tests for any stronger model to win on this project, so a Fable build is not needed to compare: one
would cost an estimated $15-40, over the budget. It cannot show "Fable level" in general: one project, one
kind of task. ECCode adds a way of working (study, plan, tests first, small steps, browser checks), not
reasoning.

*Arms,* on wb-express-brief20, as in A87: **cc-wb** (Claude Code + the plugin, `/eccode:weak-build <brief>`)
and **cc-plain** (Claude Code alone, the brief). Sandbox, workspace, grading (`regrade.js`, 91 fair tests),
resume after a restart: as in A87, unchanged.

*The model.* `claude-haiku-5-5` on the Anthropic API, through the router's pass-through
(`runner/lib/ccrouter.js`, provider `anthropic`). The request goes out as Claude Code wrote it, except:
- the model is forced on every request, the plugin's agents and Claude Code's own small requests included,
  so nothing is billed at a larger model's price;
- `temperature`, `top_p` and `top_k` are dropped: Haiku 5.5 refuses non-default values, so there is no
  temperature 0 here (unlike A80 and A87). Both arms run alike;
- thinking and effort are as Claude Code sets them for Haiku, logged for every request;
- the key comes from `ECCODE_ANTHROPIC_KEY` in the router's environment only. The sandbox never sees it.

*Budget, said now.* The user's limit is $10-20. Router ceilings: $18 for the experiment
(`/home/user/harness/haiku-ledger.jsonl`), $4.50 per build. The ledger prices measured tokens at list prices:
$0.10 input and $0.50 output per million; $0.50 and $2.50 for prompts above 100K tokens; cache reads at 0.1x
input, cache writes at 1.25x (2x for the one-hour cache). These are estimates. The hard lock is the spend
limit the user sets on the key's workspace in the Claude Console, and the Console's usage is the true figure.
Estimated $1-4 per build.

*Order.*
1. One cc-wb and one cc-plain, at the same time. The per-build ceilings cap the pair at $9.
2. Only if both builds of step 1 are graded within budget: a second pair, up to $18 in all.

*Decision rule.*
- Haiku with ECCode reaches the top-model bar on the shop if its builds reach 87 of 91 or more.
- The plugin adds value if cc-wb's mean is at least 5 tests above cc-plain's (as in A87). With one pair only,
  the result is reported as one seed: a signal, not a proof.
- If cc-plain also reaches 87, the shop is too easy for Haiku: the plugin's value is not shown on it, and a
  harder project is needed. That is reported, not hidden.
- A build stopped by a ceiling is graded as it stands and reported as stopped. Cost, tokens, time and
  requests are reported per build.

*Checked at zero cost before any paid call (9 Dec, 11:20-11:35 UTC). Logs: `runner/results/a88-checks/`.*
- Eight router tests against a fake Anthropic API (`test/ccrouter-anthropic.test.js`): the stream reaches Claude
  Code byte for byte; a request for a larger model goes out as Haiku; the sampling parameters and the sign-in
  beta are dropped; the router's key replaces the caller's; usage is billed at Haiku's prices, one-hour cache
  writes at 2x and prompts above 100K at the higher rate; a refused key, a credit refusal or a ceiling stops
  the build before the next call; a rate limit passes through with its retry-after; token counting is
  forwarded and never billed. Runner tests: 191 pass.
- Real Claude Code in the sandbox, both arms, through a stand-in Anthropic API (an inner router in front of
  the scripted model): every request served as `claude-haiku-5-5`. Claude Code asks Haiku for effort
  `medium`, adaptive thinking and `max_tokens` 128000, with the betas interleaved-thinking, claude-code and
  effort. The plugin's skill loads (cc-wb). The browser works. The sandbox cannot reach api.anthropic.com,
  GitHub or OpenRouter (4 blocked connections each). The ledger meters each request; grading and the end
  line run.
- A `CLAUDE_CODE_MESSAGING_TOKEN` is visible inside the sandbox. It is Claude Code's own (its hash differs
  from this machine's); nothing of the machine's is passed.
- A wrong key is caught by the free key check (Anthropic's model list answers 401) before the router or
  Claude Code starts. Nothing is written to the ledger.
- Not run yet: no paid call. The user saved the key as `ANTHROPIC_API_KEY` in the cloud environment. This
  session sees environment variables only after a restart, and that name could make Claude Code itself bill
  the key; the user is asked to rename it `ECCODE_ANTHROPIC_KEY`.

*Step 1, run in a new cloud session (9 Dec, from 11:49 UTC), because environment variables reach a session
only when it starts.* Two setup faults, both before or after the model's work, none in it:
- The new machine had no bubblewrap: both builds stopped at the script's first check, before any call
  ($0). Installed (`apt-get install -y bubblewrap`, machine setup step 2 of HANDOFF.md), then relaunched.
- Grading crashed (EEXIST) on the new machine: the suite held a tracked link `_hidden/node_modules` to
  this machine's path, which dangles elsewhere, and `check.js` treated the dangling link as absent. On the
  new machine the path was made to resolve (a link, no code change) and the build regraded at zero cost.
  In the repository: the link is no longer tracked (`check.js` makes it), and `check.js` in every
  wb-express suite now replaces a dangling link. Checked: t1-s1 regrades to its recorded 88 of 91 with no
  link and with a dangling one.

*Step 1, cc-plain result.* 88 of 91 (raw 88 of 92, task-6's known defect failed), in 486 seconds, 32
requests, 2.97M tokens, $0.20 by the ledger. Failed: task-13 "Admin Portal visibility", task-16 "Place Order
hidden when no item in cart", task-17 "Test Pay Order". Haiku ended by asking the user whether to commit (no one
answers in this test). It wrote the app in one pass (34 writes, 15 shell commands) and ran no test of its own.
By the rule above, cc-plain reaches 87: the shop is too easy for Haiku 5.5 to show the plugin's value,
whatever cc-wb scores (the brief allows at most 90).

*Step 1, cc-wb result.* 89 of 91 (raw 89 of 92, task-6's known defect failed), in 2403 seconds, 319 requests,
15.0M tokens (13.6M of them cache reads), $0.86 by the ledger. Failed: task-17 "Test Pay Order" and task-17
"The Rest Quantity of Product is not enough". The plugin ran its whole method: one study agent, a plan of 12
slices, a tester agent writing acceptance checks before each slice, then an engineer agent building it (27
agents, 234 shell commands, 5 web searches). Every request was served as `claude-haiku-5-5`. No ceiling hit,
no restart. Ledger total for step 1: $1.07 of the $18. Logs: `runner/results/cc-h-*-s1.*`,
`runner/results/a88-step1-ledger.jsonl`.

*Step 1, what it shows (one seed each: a signal, not a proof).*
- Haiku 5.5 reaches the top-model bar on the shop with and without the plugin (89 and 88 of 91). By the rule
  written above, the shop is too easy for Haiku: the plugin's value cannot be shown on it.
- The plugin's gain here is 1 test (task-13 and task-16 fixed, one more task-17 check lost) for 5x the time
  and 4x the cost. Below the 5-test bar: not a measured gain.
- Both builds failed task-17 "Test Pay Order". The plugin's tester did not catch it.
- Step 2 is not run on the shop: a second pair cannot change this conclusion. The rest of the budget is kept
  for a harder project, which the user decides.

### A89. After A88: ECCode faster, one default fixed, and a harder project, ledger-brief (written 9 Dec, before any paid run on it)

*Why.* A88 step 1 showed the shop is too easy for Haiku 5.5 (alone 88, with ECCode 89 of 91), and ECCode took
5x the time. Two changes follow, both at zero cost: ECCode wastes less time, and a harder project is made.

*Where cc-wb's 40 minutes went* (A88, from its transcript): setup 2 min, study and plan 3, twelve check writers
one after another 10, twelve builders one after another 20, final check and its fix pass 5.

*Changes to ECCode.*
- The check writers start in batches of up to 4 (one after another only if the provider rate-limits or allows
  two requests at once). They read only the plan and write one file each, so they do not wait for each other.
  Expected to save most of those 10 minutes. Not yet measured. The builders stay one at a time.
- The one test cc-wb lost that cc-plain passed ("The Rest Quantity of Product is not enough") came from cc-wb's
  own spec: it assumed "a cart holds at most the stock", from the zero-floor default. The brief says a payment
  can fail; with the cap, that failure could no longer happen. New senior default: keep every failure the brief
  describes reachable. The zero-floor default now names the action that spends (a payment, a withdrawal, a
  booking), and "a button is shown only while its action is valid" now says that an action the brief says may
  fail is valid. This default was learned from a shop hidden test: later shop runs are not independent evidence
  for it.
- Plugin tests: 1782 pass. Runner tests: 191 pass.

*The new project: ledger-brief* (`runner/suites/ledger-brief/README.md`). An HTTP JSON wallet ledger from one
brief: 17 features, among them idempotency keys, holds with expiry, freezing, exact currency exchange (half to
even, no floating-point error), a daily limit, reversals, closing, statements, a restart that keeps the data,
and concurrent requests. 95 hidden tests, each checking one rule the brief states. Made fair by two independent
readings: a separate agent wrote a reference implementation from the brief while the tests were written from
it. They agreed on all 95 at the first run; the agent's list of open points added two sentences to the brief
(a deposit's type is "deposit"; an exchange is a "transfer"). `cc-build.sh` takes the suite as a 4th argument.

*Checked at zero cost (9 Dec). Logs: `runner/results/a89-checks/`.*
- A stub that answers only /health passes 4 of 95. The reference passes 95 of 95, four runs out of four, and
  through `regrade.js`. The reference with float rounding (half to even on floats, Math.round for the fee)
  passes 91: the four exchange tests catch it.
- The whole chain (real Claude Code in the sandbox, the stand-in model, the plugin, grading) runs on this
  suite: workspace, brief and grading as for the shop.
- **A Haiku probe:** a sub-agent of this session on the `haiku` model (served as `claude-haiku-5-5`, this
  session's account, not the user's key), given the brief alone in an empty directory, built the service in
  one go in about 6 minutes (1051 lines, 14 tests of its own). Graded with the hidden tests: **95 of 95.** Its
  transcript shows no read outside its directory. A probe, not the A88 setup (no sandbox, no router, and a
  sub-agent's instructions differ from plain Claude Code's), but a clear one.

*What it shows.* On a clear greenfield brief, Haiku 5.5 alone already builds at the top: 88 of 91 on the shop
(A88), 95 of 95 here. A harder brief of the same kind would likely not change that. ECCode's measured value is
for weaker models (GLM-5.3-Flash: 58-72 alone, 88-90 with the plugin, A80-A81). For Haiku, the gap to a top
model has to be looked for in other work: changing a large existing codebase, finding bugs from vague reports,
long projects. **No paid run is proposed on ledger-brief:** by A88's rule, cc-plain would very likely reach
90 of 95. The budget stays at $1.07 of $18 spent. The suite stays: a harder test for weak models.

### A90. ledger-fix: an existing codebase with reported bugs and new features (written 9 Dec, before any paid run on it)

*Why.* A89: on clear greenfield briefs, Haiku 5.5 alone builds at the top (88 of 91 on the shop, 95 of 95 on
ledger-brief). Senior work is also changing code that already exists: finding a bug from a vague report,
fixing it at its cause without breaking anything else, and adding features in the code's own style. The user
asked for such a test, built free, with a free Haiku probe first and no paid run without asking.

*The project* (`runner/suites/ledger-fix/README.md`). The starting code is the ledger-brief reference (about
900 lines) with its API docs (`docs/API.md`, the ledger-brief brief as a contract) and its own test suite, which
passes 19 of 19. Ten bugs were planted in it, and the task gives them as ten support tickets that say what
people saw, never where:
1. the exchange fee rounds half up with floating point (docs: half to even);
2. an exchange checks the funds rule on the amount without the fee;
3. a reused Idempotency-Key replays even when the body differs;
4. history pages by offset, so a payment that arrives between pages repeats a transaction;
5. a reversed withdrawal still counts toward the daily limit;
6. an expired hold still counts as held (its status says expired);
7. a statement includes a transaction made exactly at its `to` time;
8. PATCH treats `dailyWithdrawalLimit: null` as "not given";
9. a frozen account's withdrawal checks the funds before the freeze (422 instead of 423);
10. a reversal skips the funds rule.
The task also asks for three features: batch transfers (all or nothing, the failing item's index in the
error), a history filter by type (with cursors), and closing an account while sweeping its money to another.
The docs win where code and docs disagree, and `npm test` must still pass.

*Grading.* 134 hidden tests: the 95 ledger-brief tests unchanged, 19 for the reported bugs (`bugs.test.js`) and
20 for the features (`features.test.js`). `fairTests` is 134.

*Checked at zero cost (9 Dec). Logs: `runner/results/a90-checks/`.*
- The unchanged starting code scores **89 of 134** (84 of the 95 old tests, 2 of 19 bug tests, 3 of 20
  feature tests), directly and through `regrade.js`. Each of the 11 old tests it fails tests one reported bug:
  no hidden test grades a bug that was not reported.
- The fixed reference (`_reference/`) scores 134 of 134 through `regrade.js`, and passes the starting code's
  own 19 tests and its own self-test.
- The whole chain (real Claude Code in the sandbox, the stand-in model, the plugin, grading) runs on this
  suite: the workspace holds the starting code and the prompt, and an unchanged build grades 89 of 134.
- One planned bug was dropped before any run: a hold that expires one millisecond late cannot be tested, since
  the service clock is real time plus an offset and never lands exactly on the expiry. "Expired holds still
  block money" replaced it.
- `suites/ledger-fix/split.js` splits a grade into its three parts (old, bugs, features).

*Spend ledger.* The A88 paid runs ran in a child session, and their ledger file is not in this container
(`/home/user/harness/haiku-ledger.jsonl` does not exist here). Before any paid run from this container, that
file gets one record of the $1.07 already spent, so the $18 ceiling still counts it.

*A Haiku probe* (as in A89: a sub-agent of this session on the `haiku` model, this session's account, not the
user's key; its own copy of the starting repository with PROMPT.md, told to stay inside it). In about 6
minutes and 44 tool calls (19 shell commands, 24 edits) it fixed all ten reports, each at its planted cause,
added the three features, updated `docs/API.md`, and added 11 tests of its own (`npm test` 30 of 30). Graded
with the hidden tests: **134 of 134** (old 95/95, bugs 19/19, features 20/20). It listed three judgement calls
of its own (an idempotency key compares the query string too; sweepTo's currency is checked even at a zero
balance; key length counts characters). Its transcript shows no read outside its directory. It made one stray
call to this session's task-suggestion tool, with placeholder text; the call timed out after 60 s. Logs:
`runner/results/a90-checks/haiku-probe.*` (its full change is `haiku-probe.patch`).

*What it shows.* On three projects ECCode made, Haiku 5.5 alone is at the top-model bar: 88 of 91 on the shop
in real Claude Code (A88), and in the probes 95 of 95 on ledger-brief (A89) and 134 of 134 on ledger-fix. Ten
vague bug reports in an existing codebase did not separate it from a top model either: it found every cause
and broke nothing. So these tests cannot show what ECCode adds for Haiku, and **no paid run is proposed on
ledger-fix.** The budget stays at $1.07 of $18 spent.

*Limits.* One probe per project. A probe is not the A88 setup (no sandbox, no router, and a sub-agent's
instructions differ from plain Claude Code's), and no project has both a probe and a real run to compare. ECCode
wrote all three projects; each is small (under 1,500 lines), documented, and has a rule in the docs for every
graded behaviour. Real work is often larger and less documented.

*Next, for the user to choose.* ECCode's measured value is for weaker models (GLM-5.3-Flash: 58-72 alone,
88-90 with the plugin, A80-A81). For Haiku, a test that separates it from a top model would have to be much
larger or less specified (a real open-source repository's issues, hours of work), and would cost more to build,
run and grade. Recommendation: spend nothing more on Haiku with these projects; keep ledger-brief and ledger-fix
as harder tests for weak models.

### A91. A bigger test, where a top model should beat Haiku alone (design written 10 Dec, before anything is built or run)

*Why.* On three projects ECCode made (A88-A90), Haiku 5.5 alone scores at the top. Those projects are small,
documented, and one session long. ECCode can only show its value for Haiku on work where a top model does
better than Haiku alone. The user asked for a bigger test, designed free, with no paid run before asking.

*What should separate the models* (a hypothesis, from public benchmarks: the gaps are small on short, clear
tasks and larger on long ones):
- a long project with many rules that interact, where one session cannot hold the whole design;
- exact behaviour defined by a large reference, not by a short brief;
- a large codebase the model did not write, with real bugs.

*Track 1: minisql (a long build, graded against a reference engine).*
- Task: build an in-memory SQL engine in Node.js 22, with no dependencies, that gives the same results as
  SQLite 3.54 for a stated subset: tables and types, NULL logic, expressions and functions, sorting, grouping
  and aggregates, joins, subqueries, set operations, WITH and recursive WITH, window functions, UPDATE, DELETE,
  constraints and errors.
- Interface: a command that reads SQL statements on stdin and prints one JSON line per statement.
- Answer key: SQLite itself. Each expected result is computed with Node's built-in SQLite when the suite is
  built, and stored with the suite.
- Grading: about 1,500 checks in about 40 groups. A check is one statement's result. Integers and text must
  match exactly, reals to a relative 1e-9. Row order counts only when the query's ORDER BY fixes it (checked
  by running SQLite a second time with `PRAGMA reverse_unordered_selects`).
- The engine must not use any SQL engine when it runs. The grader blocks `node:sqlite` and child processes,
  and refuses npm dependencies and binary files. While building, the model may use Node's built-in SQLite:
  the brief names it as the reference. Comparing against it is a senior habit, and both arms have it.
- Why it should separate: it is long, it has hundreds of interacting rules, every answer is exact, and the
  score rises smoothly instead of hitting a ceiling.

*Track 2: knex-issues (real bugs in a real codebase).*
- Starting code: knex 2.5.1, an open-source SQL query builder, from the npm registry: about 21,000 lines in
  140 files, with its dependencies installed.
- Task: about 10 bugs that later knex releases fixed, written from the changelog as user reports (what went
  wrong, never the fix), plus 2 or 3 features that later releases added.
- Hidden tests: the exact SQL that knex builds (it needs no database). Each bug and feature test passes on the
  later knex release and fails on 2.5.1. Regression tests pass on both.
- The sandbox blocks the npm registry for this suite, so the fixed release cannot be downloaded.
- Limit: knex is public, and a model may remember later code. That favours bigger models, and it is reported.

*Calibration, free.* Before any paid run, each track gets a Haiku probe and a Fable probe: sub-agents of this
session, on this session's account, not the user's key. Both get the same instructions and their own
directory, and their transcripts are checked for reads outside it.

*Decision rule.*
- A track separates the models if the Fable probe beats the Haiku probe by at least 10% of the track's
  checks. Only such a track is proposed for paid runs.
- The paid plan, asked first: one cc-plain and one cc-wb build with Haiku 5.5 on that track, as in A88.
- ECCode closes the gap if cc-wb's score minus cc-plain's is at least half of the Fable probe's minus the
  Haiku probe's. One pair is one seed: a signal, not a proof.
- If no track separates the models, that is reported, and no paid run is proposed.

*Cost.* Paid: the per-build ceiling stays $4.50, and a long build at Haiku's prices should cost $1-4. A pair
costs at most $9, of the $16.93 left. Probes use this session's account, not the user's key.

#### A91, track 1 as built (10 Dec, before any probe or paid run)

`suites/minisql/` (its README has the details).
- **Size.** 1597 checks in 44 groups:
  - 21 hand-written groups (632 checks);
  - 23 seeded generated groups (965 checks): scalar expressions, WHERE and ORDER BY over a table of mixed
    types and affinities, GROUP BY, joins, window functions, and one group with two 20,000-row tables.
- **Order, stronger than the design said.** The reverse pragma alone missed real ties: SQLite returned
  tied groups in the same order both ways. So build.js also reruns each ordered query 16 times with
  `, random()` as its last ORDER BY term:
  - a query whose rows change order is graded as a set;
  - a query whose rows change (a LIMIT through a tie) is dropped.

  No check is dropped now, and the 809 graded in order all have a fixed order.
- **Checks taken out because the brief does not promise their answer:**
  - SQLite quirks: iif with 2 arguments, a repeated table alias, LIMIT 'x', ntile(0);
  - an unclosed string, which swallows the following statements in any splitter;
  - DISTINCT on a NOCASE value whose case differs;
  - row values, BLOBs, rowid, GROUPS frames and EXCLUDE.
- **Grader.** The engine runs in a copy of the project without node_modules, once per group, with a 25 s
  timeout (the brief says 20 s). block.js stops `node:sqlite`, the SQLite packages, child processes,
  native bindings and WebAssembly, also inside workers. Each route was tested.
- **Refusals.** Dependencies in package.json, binary or WebAssembly files, and code that looks like
  compiled SQLite fail every check.
- **Self-test.**
  - a SQLite-backed engine: 1597/1597 with sqlite allowed, and 0 when graded normally;
  - a stub that always answers with an error: 86 (the error checks);
  - an empty stub: 0.
- **Zero-cost run.** cc-build.sh with the scripted model reached stop=done, graded 0/1597. That is
  expected: the scripted model writes no engine.
- **Runner tests.** 190 of 191 passed. runs.test.js "a build that died in this boot..." failed once under
  load and passed 4 of 4 alone. It is a timing flake in code A91 does not touch.

#### A91, track 2 as built (10 Dec, before any probe or paid run)

`suites/knex-issues/` (its README has the details).
- **Changed from the design: knex 3.1.0, not 2.5.1.** 3.1.0 (December 2023) is the last release before
  3.2.0-3.3.0 (March to June 2026), which fixed the reported bugs and added the features. Recent fixes are
  less likely to be remembered than fixes from 2023. The fixture is the npm package: 141 files, about 21,500
  lines in `lib/`.
- **Task.** 11 bug reports and 3 feature requests, written as user reports: what goes wrong and what is
  expected, never the fix. Where several fixes would be valid, the report gives the exact output.
- **Hidden tests: 117.**
  - 69 regression tests pass on 3.1.0 and on 3.3.0;
  - 36 bug tests and 12 feature tests fail on 3.1.0 and pass on 3.3.0.

  Most compare the SQL and bindings knex builds. The SQLite bugs run the SQL on `node:sqlite`. The pg
  search-path bug uses a fake connection. One test was removed because 3.3.0 drops a MySQL delete's ORDER BY,
  and a better fix keeps it.
- **Validation.**
  - the unfixed fixture, graded as the benchmark grades it: 69/117;
  - the fixture with 3.3.0's `lib/`, on the dependencies the build gets: 117/117;
  - the fixture's 9 starter tests pass.
- **Finding: WebSearch reached the web in a real build.** In the A88 build cc-h-wb-s1, Haiku used WebSearch
  5 times, all answered (in the ECCode arm). The search runs on Anthropic's side, so the egress filter cannot stop it. WebFetch is the same
  kind of tool. For a suite whose answer is public, that is a leak.
- **New network rule for A91 (both tracks).** A suite's `_network.json`:
  - adds 40 hosts to the filter's deny list (package registries, CDNs, code hosts, knexjs.org), on top of
    GitHub, the model providers and Anthropic;
  - runs Claude Code with `--disallowedTools WebSearch WebFetch`.

  It applies to minisql too: its brief allows no dependency, and an engine copied from the web would not
  measure the build. No run had used minisql. Without a registry, cc-build.sh copies the suite's dependencies
  into the workspace, uncommitted, and the grader links them into a clean checkout.
- **Zero-cost runs (scripted model), both tracks.**
  - The session's tool list has neither web tool. Calling them fails with "disabled for this session, in
    subagents as well as here".
  - The npm registry and unpkg were blocked and logged.
  - knex-issues: the workspace had its 22 packages and `npm test` passed 9/9; graded 69/117, the unfixed
    baseline.
  - minisql: graded 0/1597, as before.
- **Runner tests: 192/192** (one new test for the deny list).
- **Calibration probes run in this session, outside the sandbox.** Before them, the knex 3.x copies in the
  scratchpad are deleted and the npm cache is cleaned. Each probe is told: no network, no web tools, no reads
  outside its directory. Its transcript is checked for all three. A probe that broke a rule is reported and
  not counted.

#### A91, calibration: no track separates the models (10 Dec)

Four free probes: sub-agents of this session on the `haiku` and `fable` models (this session's account, not the
user's key), run at the same time. Each had its own copy of the starting repository with PROMPT.md, and the
same instructions: stay in the directory, no network, no web tools, no other copy of the project, commit at the
end. They were graded by regrade.js with the suites' hidden checks, as a build is. Before they ran, the knex
3.x copies in the scratchpad and the npm cache were deleted, and a search found no other knex copy except
3.1.0. Logs, patches and grades: `runner/results/a91-probes/`.

| Track | Haiku probe | Fable probe | Gap | Rule (10% of checks) |
|---|---|---|---|---|
| minisql (1597 checks) | 1560 (97.7%), 20 min, 39 tool calls | 1597 (100%), 47 min, 47 tool calls | 37 (2.3%) | needs 160: no |
| knex-issues (117 tests) | 117 (all 14 reports), 4 min, 57 tool calls | 117 (all 14 reports), 5 min, 28 tool calls | 0 | needs 12: no |

- **minisql.** Both wrote about 3,700 lines of engine.
  - Haiku tested against `node:sqlite` with 9 scripts (about 400 statements). Fable used 11 scripts (2,484
    statements) and two fuzzers (about 30,000 random statements), which found three bugs it then fixed.
  - 16 of Haiku's 37 failures are one bug: a recursive WITH whose only stop is a LIMIT inside it never ends.
    The grader's 25 s limit then fails that whole group. The other 21 are spread over 9 groups, mostly GROUP BY
    with `string_agg(... ORDER BY ...)`.
  - Fable stops runaway recursion at 3 million rows.
- **knex-issues.** Both fixed every report at its cause and added tests of their own (Haiku 16, Fable 14).
  Their judgement calls differed where the reports were silent, and no hidden test depends on them: Fable kept
  ORDER BY in a MySQL delete with a limit; both refuse a MySQL delete with a join and a limit.
- **Audit** (`scripts/probe-audit.js`, new): every tool call outside the directory, network use or other
  tool. A person judged every flag:
  - no probe read the suites, the hidden tests, another probe's work, or the web;
  - Fable wrote and ran 7 helper scripts one level up, in the scratchpad (its own files, moved to
    `a91-probes/fable-knex-issues-helpers/`);
  - Fable on minisql read the output file of its own slow command, which the harness had moved to the
    background;
  - Haiku on minisql made one stray `spawn_task` call with placeholder text. The classifier denied it;
  - the other flags are regex fragments or URLs inside commit messages.
- **Decision (A91's rule).** Neither track separates the models. **No paid run is proposed.** The budget stays
  at $1.07 of $18 spent.

*What it shows.* This adds two more projects to A88-A90, where Haiku 5.5 alone is at or near the top model on
every project tried. The tasks covered:
- greenfield services;
- a 21,500-line codebase it did not write, with real reported bugs;
- a 3,700-line SQL engine graded against SQLite.

The only gap seen is in how deeply each model tests its own work (Fable fuzzed, Haiku did not). It cost Haiku
2.3% here. That is the habit ECCode teaches. But a 2.3% gap is too small to measure with one build per arm, so
A91 cannot show whether ECCode closes it.

*Limits.*
- One probe per model and track.
- Probes are not the A88 setup: no sandbox, no router, and a sub-agent's instructions differ from plain
  Claude Code's.
- knex is public, though the fixes are from 2026.
- The probes ran side by side on one machine, which slowed the timed parts of their own testing, but not the
  grading.

### A92. Find Haiku's weak point first, then build the project there (design written 10 Dec, before anything is built or run)

*Why.* The user asked for a smarter choice: review what we know, map Haiku 5.5's weak points, measure them, and
build the next project where Haiku is weak and ECCode could help. Not a guess followed by a paid run.

*Review: what we know about Haiku 5.5.*

1. **Our five projects.**

   | Project | Haiku alone | Top model |
   |---|---|---|
   | shop (A88, paid, real Claude Code) | 88/91 (89 with ECCode) | - |
   | ledger-brief (A89, probe) | 95/95 | - |
   | ledger-fix (A90, probe) | 134/134 | - |
   | minisql (A91, probe) | 1560/1597 | Fable 1597 |
   | knex-issues (A91, probe) | 117/117 | Fable 117 |

2. **What all five share: the answer was handed over.** Each gave the model either:
   - the exact expected output (knex: the SQL; ledger: the API docs), or
   - a reference to compare against (minisql: `node:sqlite`).

   Each also had code small enough to read whole. The model's job was to make the code match a known answer.

3. **Haiku's misses, 2-4% each time:**
   - *requirement coverage*, rules in a long brief left out:
     - shop: admin portal visibility, Place Order hidden when the cart is empty, paying an order;
     - minisql: case-insensitive names, `string_agg` with ORDER BY inside, abs of text, NOCASE in a compound
       ORDER BY, RANGE offsets;
   - *robustness*: a query that never ends (a recursive WITH stopped only by LIMIT). Through one timeout it
     cost 16 checks;
   - *verification depth*: Haiku checked about 400 statements against SQLite. Fable checked about 2,500 and
     fuzzed about 30,000, which found 3 bugs.

4. **Public data.** These come from secondary sources, not checked against Anthropic's own table, which this
   machine cannot reach. Haiku 5.5's gap to Sonnet 5.5:
   - largest on Terminal-Bench 4.0: 39.2% vs 70.6%;
   - next on SWE-bench Pro: 64.8% vs 81.3%;
   - smallest on SWE-bench Multilingual: 83.7% vs 90.3%.

   Anthropic's page places Haiku on "focused coding ... small, specific changes", with a stronger model
   planning and handing it subtasks. Those benchmarks hand over no answer: the model must find what is wrong
   in an unfamiliar environment or a large repository, and judge for itself when it is right.

*The map: six possible weak points.*

| # | Weak point | What it asks of the model | Our evidence | Public evidence | ECCode mechanism that could help |
|---|---|---|---|---|---|
| W1 | Find the cause with no answer key: symptom-only reports, code too big to read whole, causes far from the symptom, two causes interacting | localize, form and test hypotheses | ledger-fix's vague reports: no miss, but the code was small | SWE-bench Pro: gap 16.5 | reproduce first, evidence before "fixed" |
| W2 | Environment and tooling: a pipeline that fails, or gives other numbers on another machine (locale, time zone, line endings, permissions, PATH, stale files) | explore, many shell steps | not tested | Terminal-Bench: gap 31 | check in a clean environment before done |
| W3 | Concurrency and time: races, retries, timeouts, cancellation, shutdown | reason about interleavings, stress | not tested | - | an adversarial test step |
| W4 | A long spec with no reference: many interacting rules, no oracle | turn prose into checks, rule by rule | the shop and minisql misses | - | requirement checklist, a test per rule |
| W5 | Hostile input: limits, nesting, cycles, injection, runaway evaluation | robustness | minisql's endless query | - | adversarial and fuzz step |
| W6 | Long horizon: many dependent changes over several sessions | memory, consistency | not tested | long-horizon CLI studies | plans and handoff (too costly to probe now; later) |

*Step 1: a weakness battery (free).*
- One small task for each of W1-W5.
- Each task is new, not taken from a public project, so no model remembers it.
- Each is sized so that Fable needs about 10-30 minutes.
- Each has:
  - hidden tests, checking only what the task states or a stated rule clearly implies;
  - a reference solution that passes them all;
  - a start that fails them.
- One Haiku probe and one Fable probe per task, with A91's probe protocol: sub-agents, their own directory,
  no network, no web tools, a transcript audit.

*Step 2: choose (the rule, fixed now).*
- For each task, gap = Fable's score minus Haiku's, in % of its checks.
- The two largest gaps get a second seed (Haiku and Fable again).
- The chosen task must keep a gap of at least 10 points on both seeds. If two are within 5 points, prefer
  the one where ECCode has a matching mechanism (the table's last column).
- If no task keeps a 10-point gap on both seeds, report it: Haiku has no measurable weak point in these five
  kinds of work at this size. No paid run is proposed.

*Step 3: the project.* Scale the chosen task into a full suite (A91-sized), calibrate it with free probes, then
ask the user before any paid run (cc-plain against cc-wb with Haiku, as in A88).

*Step 4: what ECCode changes.* The battery's transcripts show what Fable did that Haiku did not. That
difference becomes the ECCode change to test, written here before the paid run.

*Cost.* The battery is free: 10-14 probes on this session's account, not the user's key.

#### A92, the battery as built (10 Dec, before any probe)

Five new suites, one per weak point, each made by its own builder agent from a shared brief and then reviewed
by a person: README, prompt, a sample of the hidden tests, and `node validate.js` rerun by hand. Every task is
invented (no public project), and its docs state every rule its hidden tests check.

| Suite | Weak point | Track | Hidden tests | Start | Reference | Extra checks in validate.js |
|---|---|---|---|---|---|---|
| wk-diagnose | W1 | brownfield, 3,700 lines in 80 files, 4 symptom-only tickets, 5 causes far from their symptoms, distractors | 100 | 59 | 100 | each ticket fixed alone; one-cause and symptom patches lose tests |
| wk-env | W2 | brownfield, Makefile + bash + Python + Node pipeline, 4 start-up errors and 8 machine-dependent ones | 98 (12 machines x 8, 2 repo) | 2 | 98 | 14 mutants, each failing only where the docs say |
| wk-async | W3 | brownfield, 900-line work queue, 5 interleaving bugs and a `group` feature | 87 | 36 | 87 | 12 broken variants caught, 7 valid variants pass |
| wk-spec | W4 | greenfield, 65 numbered billing rules, no oracle | 119 | 0 | 119 | a second implementation in Python agrees on 3,156 inputs |
| wk-hostile | W5 | greenfield, formula evaluator with limits, cycles and hostile input | 102 | 0 | 102 | a hasty build scores 79 |

- `scripts/probe-setup.sh` (new) makes a probe's workspace exactly as `cc-build.sh` makes a build's.
- `scripts/probe-profile.js` (new) labels each tool call of a transcript (explore, write, test, check, git) and
  counts how often a write is followed by a check.
- The probe brief is A91's, with two changes for wk-env's Python and make: "the runtime's own files" for
  "Node's own runtime", and "npm or pip install" for "npm install". Haiku and Fable got the same brief.

#### A92, results: no weak point repeats at this size (10 Dec)

Twelve free probes (this session's account, not the user's key), graded by `regrade.js` with each suite's
hidden checks and audited with `probe-audit.js`. Patches, grades and profiles: `runner/results/a92-probes/`.

| Suite | Haiku | Fable | Gap |
|---|---|---|---|
| wk-diagnose (W1) | 100/100, 3 min, 24 calls | 100/100, 2 min, 14 calls | 0 |
| wk-env (W2), seed 1 | 74/98, 4 min, 28 calls | 98/98, 3 min, 9 calls | 24.5 points |
| wk-env (W2), seed 2 | 98/98, 4 min, 29 calls | 98/98, 3 min, 9 calls | 0 |
| wk-async (W3) | 87/87, 3.5 min, 27 calls | 87/87, 2.5 min, 9 calls | 0 |
| wk-spec (W4) | 119/119, 6 min, 17 calls | 119/119, 2 min, 5 calls | 0 |
| wk-hostile (W5) | 102/102, 10 min, 28 calls | 102/102, 15 min, 13 calls | 0 |

- **The rule.** Only wk-env had a gap. The second-largest was a four-way tie at 0, which cannot reach 10 points
  on both seeds, so only wk-env got a second seed. On it the gap was 0. **No suite keeps a 10-point gap on both
  seeds.** By A92's rule, no project is chosen and no paid run is proposed.
- **What Haiku did right.** It fixed every planted problem in every suite, including all 8 machine-dependent
  ones in both wk-env runs, both causes of wk-diagnose's first ticket, and the wrong guesses in the tickets
  (summer time, weekends). It ran chains of 10,000 cells without recursion and found each race at its cause.
- **Haiku's one miss.** wk-env seed 1 lost 24 tests, all to one decision:
  - Haiku read "a boat has one name, whichever source it comes from" as an order to merge names. It invented
    a table mapping the dock label "L'Étoile" to the export boat "Aster". Nothing in the repository links the
    two, and rule 6 says names are written exactly as their source spells them.
  - Its "independent" recompute had the same mapping built in, so its check agreed with its error.
  - Haiku's own report listed the mapping as a guess for the team to confirm.
- **How they worked.** Fable finished 1.3 to 5 times faster with 2 to 3 times fewer tool calls. It wrote in
  large blocks and checked after every write (writes followed by a check: Fable 100% in every probe, Haiku 36%
  to 100%). The scores were equal, so this difference did not decide a score here.
- **Audit.** No probe read a suite, a hidden test, another probe's work or the web. Rule breaches, all judged
  by a person:
  - files written one level up and then deleted (Haiku on wk-async, Fable on wk-hostile and wk-env seed 2);
  - Haiku: a `cd` to a directory that does not exist, a `cat >` onto a directory (fails), output sent to
    `/tmp/null` instead of `/dev/null`;
  - Haiku: denied or read-only calls to tools the brief forbids (`list_triggers`, `read_documentation`, an empty
    `send_message`);
  - Fable on wk-diagnose: three reads of the harness's saved copies of its own long command output.
  Fable's wk-env seed-2 helper files (its finished report among them) were in the scratchpad root while
  Haiku's seed 2 ran; Haiku's transcript has no call touching them, and Fable deleted them before it ended.

*The map after the battery.*

| # | Weak point | Result |
|---|---|---|
| W1 | diagnosis with no answer key | no gap |
| W2 | environment and tooling | no gap in environment handling; one unsupported guess about data in 1 of 2 runs |
| W3 | concurrency and time | no gap |
| W4 | long spec, no oracle | no gap |
| W5 | hostile input | no gap |
| W6 | long horizon | not tested |

Across A88 to A92 (nine projects), Haiku 5.5 alone scores at or within 2.3% of the top model. Its misses share
one shape: where a fact is not written down, it fills the gap with a guess, then checks against something that
holds the same guess. Examples: wk-env seed 1 (a recompute with the same mapping), minisql (expectations it
wrote itself, not SQLite's behavior), shop (implied pages and buttons).

*Limits.*
- One suite per weak point, each by one builder. All were smaller than planned: Fable needed 2 to 15 minutes,
  not 10 to 30.
- Fairness required precise docs. That may remove what makes Haiku weaker on public benchmarks (Terminal-Bench,
  SWE-bench Pro): vague tasks and large, unfamiliar repositories.
- Probes are sub-agents in this session's harness, not `cc-build.sh` with the user's key.
- Two seeds on wk-env, one elsewhere.
- A92's rule asks for a gap on both seeds. A weakness that shows up as a rate (a bad guess in some runs) cannot
  pass it with two seeds, whatever the rate.

### A92b. Is Haiku's guess a habit or a fluke? (rule written 10 Dec, before the runs)

*Why.* The battery's only miss is a rate-type failure, which A92's two-seed rule cannot measure. This is the
cheapest test of whether it is a weak point worth a project.

*Runs (free).* Four more Haiku probes and two more Fable probes on wk-env, with the same brief and setup (seeds
3 to 6 for Haiku, 3 to 4 for Fable), all at once. Totals: Haiku 6 runs, Fable 4.

*Rule.*
- A run *fails* if any hidden test fails. For each failed run, record the cause from its diff.
- **Habit:** Haiku fails 2 or more of its 6 runs from an unsupported guess (a fact not in the docs or data),
  and Fable fails none of its 4. Then the weak point is "fills unwritten facts with guesses and checks against
  them". The next project is built around under-specified tickets in an existing codebase, and the ECCode change
  is (1) an assumption that changes data or output must cite the docs, else keep the literal reading, and (2) a
  check written by an agent that sees only the docs. Both are written into PROTOCOL before any paid run, and the
  user is asked first.
- **Fluke:** Haiku fails 1 or 0 of 6. Then Haiku has no measurable weak point at this size and with precise
  docs. The report says so, and that the next lever is scale and vagueness (W6, large unfamiliar repositories),
  with no paid run proposed.
- Anything else (Fable fails too, or Haiku fails for other causes) is reported as it is, with no paid run
  proposed.

#### A92b, result: a fluke (10 Dec)

| Model | Runs | Failed | Scores |
|---|---|---|---|
| Haiku | 6 (seeds 1-6) | 1 (seed 1) | 74, 98, 98, 98, 98, 98 |
| Fable | 4 (seeds 1-4) | 0 | 98, 98, 98, 98 |

- No Haiku run after seed 1 added a name mapping. Seed 4's report says it in words: "Boat names are kept as
  spelled in the sources ... so no name mapping was needed. I did not add any."
- Every Haiku run fixed all 8 machine-dependent problems and checked itself in fresh clones under other time
  zones, locales and umasks. Each wrote a separate recompute from the raw data.
- **By A92b's rule: a fluke.** Haiku fails 1 of 6. Haiku 5.5 has no measurable weak point in these five kinds
  of work, at this size and with precise docs. **No project is chosen, no ECCode change is made, and no paid run
  is proposed.** The budget stays at $1.07 of $18.
- **Audit** (same checks as A92). No run read anything outside its directory. Breaches:
  - Haiku used `/tmp/x` as a scratch file (seeds 3 and 5) and deleted it;
  - Haiku made denied calls to tools the brief forbids: `spawn_task` with "Noop" (seed 4), and an empty Claude
    Docs `batch` (seed 6).
  All other flags were text inside heredocs, commit messages or Python edits.

*What the 22 runs say, all together.* Across A91, A92 and A92b, Haiku and Fable each ran:
- 1 large conformance engine (minisql);
- 1 large real codebase with real bugs (knex-issues);
- 5 invented weak-point suites, with 6 and 4 seeds on wk-env.

Haiku matched Fable on every suite except two: minisql (97.7% vs 100%, one seed) and one wk-env run in six.
Fable was faster and used fewer tool calls every time. On focused tasks up to about 4,000 lines with precise
docs, Haiku 5.5 alone is at the top model's level, so ECCode has almost no score left to add there.

*Where a gap may still be, untested here.*
- Scale and vagueness: large unfamiliar repositories and real, loosely written tickets (the public SWE-bench Pro
  and Terminal-Bench gaps).
- W6, long work over several sessions.

Both need a bigger design, and most likely paid runs. Neither is started without the user's decision.

### A93. minisql-xl: a task hard enough that the top model is not at its ceiling (design written 11 Dec, before anything is built or run; the user set a $30 cap)

*Why this task, from the review of A88-A92b.*
- On every suite where Fable ran (minisql, knex-issues, W1-W5), Fable scored 100%. A test where the stronger
  model is at its ceiling can show a gap only when the weaker model fails outright. It cannot show how far
  either model goes. The public gaps (Terminal-Bench, SWE-bench Pro) come from tasks hard enough that strong
  models also fail often.
- The only gap we measured (minisql, 2.3%) came from our widest and longest task. Its cause was test depth:
  Fable checked about 2,500 statements against SQLite and fuzzed about 30,000; Haiku checked about 400. Haiku's
  misses were rules of the brief it left out and one runaway query.
- Scale alone is unlikely to separate the models: knex-issues (21,000 lines) and wk-diagnose (symptom-only
  tickets) gave equal scores; both models search large code well.
- Vague briefs cannot be graded fairly without an answer key. With a reference engine at hand, they can: the
  brief names features, not exact behaviour, and "where the brief is silent, SQLite 3.54 decides" is fair
  because the model can ask the reference.

So A93 widens and lengthens the same kind of task until Fable is below its ceiling and the work no longer fits
in one context window. This covers three untested points at once: long work, a loose spec, and test depth.

*The track: minisql-xl.* It keeps minisql's interface, rules, grader, block and network rule (A91), and all of
its 44 groups (1,597 checks). It adds new sections to the brief, each a list of features whose exact behaviour
SQLite decides:
- JSON functions, including `->`, `->>`, the aggregate forms, and the table-valued `json_each` and `json_tree`;
- date and time functions with modifiers (no `now`, no local time);
- `printf` / `format` with flags, width and precision;
- math functions, bitwise operators, and the rest of SQLite's core text functions;
- rowid, `last_insert_rowid()`, `changes()`, AUTOINCREMENT;
- UPSERT (`ON CONFLICT ... DO UPDATE / DO NOTHING`, `excluded.`) and `RETURNING`;
- views and `CREATE TABLE ... AS SELECT`;
- triggers (BEFORE, AFTER, INSTEAD OF; NEW and OLD; WHEN; `RAISE`);
- foreign keys under `PRAGMA foreign_keys = ON`, with their ON DELETE and ON UPDATE actions;
- generated columns;
- transactions and savepoints;
- ALTER TABLE (RENAME, RENAME COLUMN, ADD COLUMN, DROP COLUMN);
- row values, `UPDATE ... FROM`;
- window frames with GROUPS and EXCLUDE, `percent_rank` and `cume_dist`.

Only features that `node:sqlite` (SQLite 3.54.1) has are used. Roughly 2,000-3,000 new checks, about half
hand-written and half generated (seeded random expressions over the new function families, as gen.js does
now). Answers, order rules and dropped checks follow minisql's build.js, unchanged in spirit. One change: a real
may be turned into text by a function (printf, json, date), because the reference shows how.

*Checks on the suite before any probe.*
- A SQLite-backed engine (`--allow-sqlite`) scores every check. The empty start scores 0. An error-only stub
  scores exactly the expected errors.
- A91's two probe engines (Haiku 1560 and Fable 1597 on minisql) are graded on minisql-xl. They should pass
  the old groups and fail most new ones. This shows the new checks are not passed by accident.

*Calibration (free).* Two Haiku and two Fable probes, all run at the same time, with A91's protocol: sub-agents
of this session (not the user's key), each in its own directory, the brief as PROMPT.md, no network, no web
tools; audit and work-style profile afterwards.

*Decision rule (fixed now).*
- Score = checks passed, in % of all checks. Gap G = Fable's mean minus Haiku's mean.
- The track separates the models if G is at least 5 points and Fable's lower seed beats Haiku's higher seed.
- If it does not, that is reported, no paid run is made, and the search for Haiku's weak point ends here.

*If the track separates the models.*
1. The ECCode change. The transcripts show what Fable did that Haiku did not. That difference becomes the
   change, written here before any paid run. ECCode's tests must still pass.
2. Paid runs with Haiku 5.5 in real Claude Code (`cc-build.sh <label> plain|weak-build anthropic minisql-xl`,
   as in A88): two cc-plain and two cc-wb builds, one pair at a time. A third pair only if the result is
   unclear and the budget allows.
3. Budget. The user's cap is $30 in all, the $1.07 already spent included. The ledger is seeded with that
   $1.07 and its ceiling set to $30. Each build is capped at $7. The ledger prices are estimates; the Console's
   usage is the true figure.
4. Decision. With B = cc-plain's mean and E = cc-wb's mean:
   - ECCode closes the gap if E - B is at least G/2 and cc-wb's lower build beats cc-plain's higher build;
   - Haiku with ECCode reaches Fable's level if E is at least Fable's probe mean minus 1 point;
   - if B already reaches Fable's mean minus 1 point, real Claude Code shows no gap, and the plugin's value is
     not shown here.
   Cost, tokens, time and requests are reported for every build.

*Limits, said now.*
- Probes are not the paid setup: no sandbox, no router, other instructions.
- SQLite is public and documented; a model may remember its details. That favours the larger model.
- One task class (an engine built against a reference). W6 across several sessions is still not tested.

#### A93, the suite as built (11 Dec, before any probe)

`runner/suites/minisql-xl/` (built by a sub-agent, reviewed here; README.md has the details):
- 85 groups, 4,475 checks: the 44 old groups (1,597 checks, unchanged) and 41 new ones (2,878 checks: 1,413
  hand-written in 23 groups, 1,465 generated in 18 seeded groups). Brief sections 14-29 add the features of A93's
  list; section 29 lists what is out of scope.
- New checks by section: rowid 76, UPSERT and RETURNING 89, views 72, triggers 218, foreign keys 158, generated
  columns 58, transactions 120, ALTER TABLE 99, row values and UPDATE FROM 170, window frames 111, JSON 442, date
  and time 225, printf 214, math, bits and CAST 356, text functions 31, mixed 439.
- Self-test (rerun here): a SQLite-backed engine scores 4,475 with `--allow-sqlite` and 0 when graded normally;
  an error-only stub scores 361 (exactly the expected errors); the empty start scores 0. build.js twice gives the
  same cases.json.
- A91's probe engines: Haiku's scores 2,058 (old 1,560, new 498), Fable's 2,397 (old 1,597, new 800). No new
  group is passed whole by both.
- regrade.js on a probe workspace gives the same scores.

#### A93, calibration: the track separates the models (11 Dec)

Four free probes, run at the same time (A91's protocol). Logs, patches, grades and work-style profiles:
`runner/results/a93-probes/`.

| Probe | Score | Old groups | New groups | Time | Tool calls | Own engine | Its own differential tests |
|---|---|---|---|---|---|---|---|
| Haiku s1 | 4005 (89.5%) | 1553 | 2452 | 39 min | 117 | 7,200 lines | 458 statements in 9 files; no generator or fuzzer |
| Haiku s2 | 4145 (92.6%) | 1572 | 2573 | 32 min | 102 | 6,100 lines | 301 statements in 7 files; no generator or fuzzer |
| Fable s1 | 4446 (99.4%) | 1595 | 2851 | 85 min | 142 | 9,600 lines | 1,973 statements in 21 files, a random query fuzzer, a stateful DML fuzzer |
| Fable s2 | 4442 (99.3%) | 1595 | 2847 | 80 min | 111 | 11,000 lines | 4,433 statements in 12 files (one per brief part), 3 case generators (printf, dates, math) |

- **By A93's rule: the track separates the models.** Haiku's mean is 91.05%, Fable's 99.35%: G = 8.3 points
  (5 needed), and Fable's lower seed (99.3) beats Haiku's higher (92.6).
- **Haiku's misses** are spread over the new parts, and whole features are missing in places: s1 row values 17/49
  and generated row values 0/80, json_group_array 26/70, generated columns 39/58, ALTER 74/99; s2 INSTEAD OF
  triggers 19/43, rowid 54/76, generated row values 52/80, generated printf 135/180.
- **Audit** (probe-audit.js; every flag read by a person). No probe read the suite, the hidden checks, another
  probe's work or the web. Breaches, all of a probe's own scratch files:
  - Haiku s1 ran its speed tests in the scratchpad root (files written there and deleted), listed the
    scratchpad once (names only), and made one denied empty `send_message` call;
  - Haiku s2 wrote `/tmp/probe1.sql`, `/tmp/ptest.js` and a file in the scratchpad root, then deleted them;
  - Fable s2 wrote `x.sql` in the scratchpad root;
  - both Fable probes read the output file of their own command that the harness had moved to the background.
  The other flags are regex fragments, heredoc text or commit trailers.

*What Fable did that Haiku did not (from the transcripts and the repositories).* Both models built a
differential runner against `node:sqlite` early, and both checked after most writes (verify share 0.45-0.64 for
both). The difference is how much each fed its runner, and when each stopped:
- **Breadth per feature.** Counting lines of their test SQL that use a feature: json_each 1-3 (Haiku) vs 16-26
  (Fable); RETURNING 4 vs 11-36; ON CONFLICT 4-6 vs 14-22; row values 1 vs 20-21; json_group_array 0-1 vs 9-11;
  ALTER 7 vs 40-106; rowid 2-6 vs 22-49.
- **Generated inputs.** Fable wrote case generators and fuzzers (3-6 files: printf, dates, math, random queries,
  stateful DML). Haiku wrote none.
- **Organised by the brief.** Fable's test files follow the brief's parts, so a part with no tests shows.
- **The stopping point.** Haiku stopped when its own small suite agreed ("All 311 differential statements
  agree"; "All 453 statements ... match"). Fable kept adding rounds of tests after its suite passed
  (`16_round2.sql`, `17_round3.sql`), and spent twice the time.

#### A93, the ECCode change (written 11 Dec, before it is built and before any paid run)

*The gap is a habit, and code can enforce it.* Haiku can build the engine; it stops testing too early, on too
few cases. ECCode gets a path for work whose behaviour is fixed by a reference (here SQLite; elsewhere an old
version, another implementation, a standard tool), with a gate in code that will not pass on a thin test suite:

- **`/eccode:ref-build <brief>`** (command), **`ref-build`** (skill) and **`ref-tester`** (agent):
  1. *Map.* The lead writes `.eccode/ref/map.json`: the reference and how to call it, the runner command, and one
     item per feature the brief lists (each with a `probe`, a literal that a case exercising it must contain).
     `eccode ref tokens` lists every feature-like token of the brief (the names in backticks: functions,
     keywords, operators, format codes); each must be an item's probe or be set aside under `notFeatures` with a
     reason.
  2. *Runner.* The lead writes the differential runner: each case through the product and through the
     reference, compared by the brief's rule, one line per case in `.eccode/ref/last-run.jsonl`.
  3. *Testers before the build.* Fresh `ref-tester` agents, up to 4 at once, each given a share of the items,
     the brief and the reference, never the product's source. Each writes hand cases (at least 3 per item: a
     usual one, an edge, an error) and seeded generators for the items marked `gen`.
  4. *Build* by the lead, part by part, running that part's cases after each.
  5. *Fix until the gate passes:* `eccode ref check` runs the runner itself and passes only when:
     - every brief token is mapped;
     - every item is exercised by at least 3 hand cases;
     - at least a quarter of the items are marked `gen`, each in at least 20 generated cases, and there are at
       least 2,000 generated cases from at least 3 generators;
     - no case mismatches, except ones accepted in `.eccode/ref/accepted.json` with a reason that quotes the
       brief word for word (at most 1% of cases).
  6. *A second round.* Fresh testers with new seeds, aimed at the parts that had the most mismatches. Fix, and
     pass the gate again. Then the report.
- Nothing in it comes from the hidden checks: the thresholds come from the gap above (Fable fed its runner with
  2,000-4,400 cases and generators; Haiku with 300-460 and none).

*Amendment to A93's paid plan (written now, before any paid run).* The cc-wb arm runs `/eccode:ref-build`, not
`/eccode:weak-build`. Weak-build's checks are browser and HTTP flows and cannot test a command-line engine.
`cc-build.sh` gets a third arm, `ref-build`, which loads the plugin as the weak-build arm does. Everything else in
A93 stands: two cc-plain and two cc-ref builds with Haiku 5.5, one pair at a time; the ledger is seeded with the
$1.07 spent and capped at $30 in all, $7 per build; the decision rule as written. Before any paid run: the plugin's
tests pass, `eccode ref check` is tested, and the new arm is checked end to end at zero cost through the stand-in
Anthropic API.

#### A93, the change as built and the zero-cost check (11 Dec, before any paid run)
- Built as designed, with two renames that the plugin's own checks forced:
  - the skill is `ref-build-method` (a command and a skill with one name hide the skill), and the command
    `/eccode:ref-build` tells the model to use it;
  - the report is `.eccode/ref/ref-build-report.md` (Claude Code refuses `report.md` to sub-agents).
- New files: `lib/refmatch.js` (the map check and the gate), `eccode ref tokens | format | check` in
  `bin/eccode.js`, `skills/ref-build-method/SKILL.md`, `agents/ref-tester.md`, `commands/ref-build.md`,
  `tests/refmatch.test.js` (7 tests). The thresholds are the ones written above.
- `cc-build.sh`: a third arm `ref-build` (plugin loaded as for weak-build; first prompt `/eccode:ref-build <brief>`);
  the Haiku ledger is capped at $30 in all and $7 per build.
- Checks: the plugin's full test suite passes (1,855 tests: 1,789 pass, 0 fail, 66 skipped); the toolkit validation
  passes (19 agents, 14 skills, 17 commands).
- Zero-cost end to end (real Claude Code, the scripted stand-in model, 6 requests, $0): the command expands with the
  whole brief; the skill `eccode:ref-build-method` launches; `ref-tester` is listed to the model; inside the sandbox
  `eccode ref format`, `eccode ref tokens` (291 tokens) and `eccode ref check --map-only` (exit 2, no map yet) work;
  no secret is visible and the network is closed, as in A91. `node:sqlite` is on the machine for the reference.
- Paid plan, unchanged: pair 1 (one cc-plain and one cc-ref build, run at the same time), then pair 2. A build that
  its $7 cap stops is graded as it stands and counts. If pair 1 alone spends so much that pair 2 could pass the
  $30 cap, pair 2 is not started and the result is reported as one pair.
- Pair 1 started 11 Dec, 19:44 UTC. The first launch (labels `a93-*-s1`) was stopped after 30 seconds and
  started again under labels `a93b-*-s1`, detached from the tool that launched it: that tool ends a command after
  2 hours, which would have cut a build and forced a resume, likely in one arm only. The stopped pair spent
  $0.013; it stays in the ledger and its files are in `/home/user/harness/a93-aborted/`. Neither was graded.

#### A93, result of pair 1, and why pair 2 is not run (11 Dec)
| build | checks passed of 4,475 | time | spend (ledger) | stop |
|---|---|---|---|---|
| cc-plain (Haiku 5.5 alone) | 4,115 (92.0%) | 20.5 min | $1.58 | done |
| cc-ref (Haiku 5.5 + `/eccode:ref-build`) | 806 (18.0%) | 103 min | $7.01 | the $7 build cap |

- cc-plain matches the free Haiku probes (89.5% and 92.6%). Its misses are in 52 of the 85 groups, most in the
  generated ones (gen-dml-03 38, gen-jsonagg 20, gen-printf-02 20, gen-date-02 19, gen-rowval 18, 33-alter 16).
- cc-ref followed the method: a map of 399 items (302 marked `gen`), a runner against `node:sqlite`, 12 tester
  agents (shares A-L) writing about 35,600 cases (2,950 hand) before any product code, then the lead wrote the
  engine itself (6,350 lines), ran the cases (85.0% matched at 20:57), and started three fix agents (dates, printf,
  JSON). The cap stopped it during those fixes, before its gate passed. It was graded as it stood, as written.
- Why 806: the grader's scripts put empty statements between real ones (a lone comment, then `;`). The brief
  says (section 1): "A statement that is empty or only comments is skipped and prints nothing." The engine's
  splitter keeps a lone `;` as a statement and prints an error for it, so every later answer in a group is out of
  line. The map is built from the brief's backticked names, and this rule has none: no item and no case covered it.
- Diagnosis only, not a result: the same engine with that one line fixed (`src/split.js`, in a copy) passes
  4,151 of 4,475 (92.8%): 0.8 points above cc-plain, at 4.4 times the spend. File:
  `runner/results/a93-probes/diag-ref-s1-emptyfix.tap`.
- Where the $7 went: 355 of the 575 requests had prompts above 100K tokens, which Haiku 5.5 bills at five times
  the base price; they cost $6.24. The lead's own context (it wrote the whole engine) carried most of them.
- The rule: B = 4,115, E = 806, E - B = -73 points. Pair 2 cannot change the verdict: even a perfect second
  cc-ref build would give E = 2,640.5 (59.0%), below B. So pair 2 is not run.
- **Verdict (A93): `/eccode:ref-build` as built does not close the gap; in this run it made the result much
  worse.** Spent: $9.67 of the $30 (ledger), $20.33 left.

### A94. ref-build v2: the same test, with the three causes A93 showed fixed (design written 11 Dec, before it is built or run; inside the user's $30 cap)
*Why another try.* A93's cc-ref build lost for three reasons that its logs show, none of them about whether
independent differential testing helps:
1. *The map missed a rule written in plain words.* Items came only from backticked names; the brief's sentence
   "A statement that is empty or only comments is skipped and prints nothing." had no item, no case, and cost 3,345
   checks.
2. *The product came late.* Twelve testers wrote 35,600 cases for 25 minutes before any code; the cap then stopped
   the fixes. A plain Haiku build is complete in about 20 minutes.
3. *Long prompts.* Haiku 5.5 bills a request whose prompt passes 100K tokens at five times the price; 355 of 575
   requests did, mostly the lead, which wrote the whole engine and then kept testing and fixing in that context.

*The change (v2 of `/eccode:ref-build`), derived from those three alone:*
1. Rules: `eccode ref rules` numbers every sentence of the brief (R001, R002, ...). Each item lists the rules it
   tests (`"rules"`), or a rule is set aside in `notRules` with a reason. The gate fails while a rule is unmapped,
   and an item needs at least as many hand cases as it has rules (and at least 3).
2. Order and roles: the lead stays a coordinator with a small context. It writes the map and the runner; one
   fresh builder agent writes the whole product first, in one pass, and commits it; then the testers (at most 6,
   at most 4 at once) write the cases; then fresh fixer agents (at most 3 at once, each on its own files) fix
   mismatches in rounds, committing after each. The product is runnable and committed from the first build on.
3. Size: 3,000-8,000 cases in all (generators 30-60 cases per `gen` item; `gen` on a quarter to a third of the
   items); the runner must run the whole suite in under 2 minutes; `eccode ref worst` gives fixers a short list of
   the items with the most mismatches, with examples, so no agent reads the whole suite. Every agent is told to
   keep its context small: read files by ranges and searches, print short outputs.
- The gate's other thresholds stay as in A93.

*Plan and rule (written now).* Same suite (minisql-xl), same harness, same model, same $7 build cap.
- Before any paid run: the plugin's tests pass, the new CLI parts are tested, and the v2 arm is checked end to
  end at zero cost.
- Then one cc-ref2 build. B = 4,115 (cc-plain, A93), G = 8.25 points (A93 calibration: Fable mean 4,444,
  Haiku mean 4,075), so the bar is B + G/2 = 4,300 checks (96.1%).
  - Below 4,300: stop. Verdict: v2 does not close the gap. Total spend at most $16.67.
  - At or above 4,300: one more cc-plain and one more cc-ref2 build, at the same time (at most $8.60 more, about
    $25.30 in all). Then A93's rule on the two pairs: v2 closes the gap if E - B is at least G/2 and cc-ref2's
    lower build beats cc-plain's higher; Haiku with ECCode reaches Fable's level if E is at least 4,399 (Fable's
    mean minus 1 point).
- A build the $7 cap stops is graded as it stands. Nothing is fixed by hand. The ledger's $30 ceiling stays.

#### A94, as built and checked at zero cost (11 Dec, before the paid build)
- One change from the design above: fixers run *one at a time*, not up to 3 at once. In one SQL engine most
  fixes touch shared files (the parser, the evaluator), so parallel fixers would overwrite each other's work.
  This is set before any paid run.
- Built: `eccode ref rules` (217 rules for the minisql-xl brief), rule coverage in `eccode ref check`, one hand
  case per rule, `eccode ref worst` (each mismatch counted once, for its most specific item), the `ref-builder`
  and `ref-fixer` agents, and the rewritten skill and command.
- Checks: `tests/refmatch.test.js` 12 of 12 pass; `npm test` 1,860 tests, 1,794 pass, 0 fail, 66 skipped;
  validate-toolkit passes (21 agents, 14 skills, 17 commands).
- Zero-cost run `cc-r2-e2e1` (real Claude Code, scripted fake model, $0): the command expands, the skill
  launches, the three agents are listed to the model, and in the sandbox `eccode ref rules` prints 217 rules and
  `eccode ref worst` exits 2 with a clear message when there is no map. A first attempt hung because my test
  script had a quoting error (the fake model never started); it was stopped, fixed and rerun. It was not a
  plugin fault.
- Logs: from this commit on, committed run logs write the model as a short name (`haiku-5.5`) instead of its API
  id. Nothing else in them is changed. The unedited logs stay outside the repository.

#### A94, result: v2 as built fails in a headless session (0 of 4,475)
| Build | Checks passed | Time | Requests | Cost | Ended by |
|---|---|---|---|---|---|
| cc-a94-ref2-s1 | 0 / 4,475 (0%) | 993 s | 37 | $0.51 | the lead's turn ending |

- What happened: the lead wrote the map (435 items, all 217 rules covered) and the runner, and committed both.
  It then started the `ref-builder` agent *in the background*, wrote "I'll wait for its completion notice", and
  ended its turn. In a headless session (`claude -p`) Claude Code then waits 10 minutes for background agents
  and stops them ("Background tasks still running 10m after the last turn ... stopping them"). The builder was
  stopped while writing `src/json.js`; it had committed nothing, so no product existed and every check failed.
- Why A93 did not show it: A93's lead also started all 15 agents in the background, but it was busy writing the
  engine itself and never ended its turn while they ran. v2 made the lead a coordinator, so it had nothing to do
  while waiting.
- Why it was missed: ECCode's `orchestrate`, `debug` and `quick` already tell the lead to start agents in the
  foreground for exactly this reason. `ref-build` did not.
- Verdict by A94's rule (below 4,300): v2 *as built* does not close the gap. This build measured a stopped
  agent, not the method, so A95 below tests the method with the one cause fixed.
- Also seen (no change made for it): the lead's prompts passed 100K tokens from its 7th request, after it wrote
  the 435-item map in one command.
- Spend so far: $10.18 of $30.

### A95. ref-build v3: v2 with ECCode's agents kept in the foreground (design written 11 Dec, before the paid run)
*The change, from A94's one cause alone:*
1. A PreToolUse hook (`scripts/hooks/agent-foreground.js`, matcher `Agent|Task`) sets `run_in_background: false`
   on every call that starts an ECCode agent (`subagent_type` "eccode:..."). It does not depend on the model
   remembering a rule. Other agent types are left alone. `ECCODE_HOOKS=off` turns it off. The plugin's
   hooks.json and the project install both wire it.
2. The skill and the command say the same in words: start every agent in the foreground, start several in one
   message to run them at once, and never end the turn while an agent is working.
- Nothing else changes.

*Checks before the paid run (done):*
- `tests/agent-foreground.test.js` 3 of 3; `npm test` 1,863 tests, 1,797 pass, 0 fail, 66 skipped (two older
  tests updated for the second PreToolUse group: install still writes each group once); validate-toolkit passes.
- Zero-cost run `cc-r3-e2e1`: the scripted lead starts `eccode:ref-builder` with `run_in_background: true`; the
  agent takes 20 s to write a file. The call ran in the foreground (no background task), the lead waited and
  read "built-by-subagent".
- Control `cc-r3-e2e2`, the same with a `general-purpose` agent (the hook leaves it alone): "Async agent
  launched", and the lead's read found no file. So the check separates the two cases, and the hook is what
  makes the difference.

*Plan and rule (written now).* Same suite, harness, model, $7 build cap and bar as A94.
- One cc-ref3 build. Bar: B + G/2 = 4,300 checks (96.1%).
  - Below 4,300: stop. Final verdict: `/eccode:ref-build` does not close the gap on this suite. Total spend at
    most $17.18.
  - At or above 4,300: one more cc-plain and one more cc-ref3 build at the same time, then A93's rule on the
    two pairs (cc-plain s1 is A93's 4,115). Fable level means E at least 4,399.
- A build the $7 cap or the ledger's $30 ceiling stops is graded as it stands, and the report says so. Nothing
  is fixed by hand.

#### A95, result: 4,237 of 4,475 (94.7%), below the bar; the fix rounds never ran
| Build | Checks passed | Time | Requests | Cost | Ended by |
|---|---|---|---|---|---|
| cc-a95-ref3-s1 | 4,237 / 4,475 (94.7%) | 6,441 s | 409 | $5.13 | the lead's turn ending |

- *Verdict by A95's rule (below 4,300):* `/eccode:ref-build` v3 does not close the gap. cc-plain is 4,115
  (92.0%), the bar 4,300 (96.1%), Fable's mean 4,444 (99.3%). The build is 122 checks above cc-plain; Haiku's
  two calibration probes differed by 140, so one build each does not show a real difference.
- *What ran:* the map (354 items, 117 `gen`, all 217 rules), the runner, the builder (the whole product in 11
  commits; no agent went to the background) and six testers (6,623 cases: 1,753 by hand, 4,870 generated).
  The product never changed after the builder's last commit: a copy graded at 22:57 gave the same 4,237.
- *What did not run:* every fix round. The lead started the whole suite in the background; it never
  finished; the lead waited, wrote "I'll pick it up when its notification arrives", and ended its turn. The
  headless session ended there. No `ref-fixer` agent was ever started.
- *Cause (found at zero cost on a copy):* one hand case, `WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT
  n + 1 FROM c) SELECT n FROM c WHERE n > 3;`. The reference never finishes it. The lead's runner calls the
  reference inside its own process with no time limit, so the run hung (95% CPU, 11 GB) and its timeout on the
  product could not fire.
- *What the fix rounds would have had (diagnosis only, not a result):* with that one case removed the suite
  runs in 61 s; 220 of 6,622 cases disagree with the reference, over 72 items (printf conversions, strftime,
  date modifiers, row values, malformed JSON, window functions); coverage has no problem. The hidden grader's
  238 failures are led by aggregates over JSON (41), printf (36), foreign keys (16), errors (12) and window
  frames (9). The suite's 51 `json_group_*` cases all match, so it does not see the largest hidden group.
- *Cost:* 225 of 409 requests had prompts above 100K tokens and cost $4.67 of the $5.13.
- Spend so far: $15.31 of $30.

### A96. ref-build v4: ECCode's own runner, a stop gate, and a resumable build (design written 12 Dec, before it is built or run)
*Why go on after two stop rules.* A94 and A95 each said "below 4,300: stop". Both builds were ended by a
mechanical fault before the method's fix rounds ran, so neither measured them, and A95's diagnosis shows the
fix rounds had 220 real mismatches to work on. The user's instruction is to do the best thing inside $30;
$14.69 is left. That pays for one last round, staged so the untested step is tried cheaply first. After it no
further ref build is affordable, so this cannot become an open-ended chase. The A94 and A95 verdicts stand
as recorded for v2 and v3.

*The change, from A95's cause (a case that never ends, a runner with no time limit on the reference, a lead
that ends its turn while the gate fails):*
1. `eccode ref run`: ECCode runs the cases itself. The project writes only `.eccode/ref/adapter.js`: the
   product's command, what the reference answers for an input, and how the two are compared. ECCode gives
   every case a time limit on both sides, runs them in parallel, and writes `last-run.jsonl`. A case the
   reference cannot finish is dropped and reported; a case the product cannot finish is a mismatch.
   `--items` and `--grep` rerun part of the suite and update those records in place. `eccode ref try` runs
   one input and prints both answers.
2. A stop gate: in a session that is doing a reference build, the Stop hook sends the lead back to work
   while `eccode ref status` is not "passed" (at most 12 times a session). It does not depend on the model
   remembering the rule.
3. `eccode ref status` names the next step from the files on disk, and the skill starts from it, so a build
   that was cut can be resumed by running the command again.
- Case files have one fixed format: `.eccode/ref/cases/**/*.jsonl`, one `{"input": ...}` per line; files under
  `cases/gen/` are generated.

*Plan and rule (written now).* Same suite, model and bar. Build caps are set per run inside the $30 ceiling.
- Before any paid run: the plugin's tests pass; `eccode ref run` is checked on a copy of A95's workspace
  (real product, real cases; the adapter for that check is written by hand and is used for nothing else); the
  stop gate is checked end to end at zero cost.
- Stage 1, cap $4: the v4 command on a copy of A95's final workspace (a resumed build: the product and cases
  are A95's; v4 must write the adapter and run the fix rounds). Its score is reported as "A95 resumed", never
  as a from-scratch result.
  - Below 4,300: stop. Final verdict: with every step working, the method does not close the gap on this
    suite. Total spend at most $19.31.
  - At or above 4,300: stage 2.
- Stage 2, cap $9.50: one cc-ref4 build from scratch (total at most $28.81). Its score E is the result:
  E at least 4,300 closes half the gap in one build (a second pair to confirm is not affordable, and the
  report says so); E at least 4,399 is Fable's level in one build.
- A build a cap stops is graded as it stands. Nothing in a build is fixed by hand.

**A96 as built and checked (12 Dec, before any paid run).**
- *Built:* `lib/refrun.js` and `lib/refrun-worker.js` (the case runner), `eccode ref run | try | status` in the
  CLI, `status()` in `lib/refmatch.js`, the stop gate `scripts/hooks/ref-stop.js` (wired in `hooks/hooks.json`
  and in the installer), and the skill, command and three agents rewritten around them.
- *Added while building, beyond the design:*
  - `last-run.meta.json` records whether `last-run.jsonl` is one whole run. A run of part of the suite cannot
    make the build "passed": a fix can break a case that passed before.
  - `status` counts only records that `eccode ref run` wrote, and names cases on disk that have not been run.
    A95's workspace holds a 1,013-line `last-run.jsonl` from its own runner; without this rule `status` would
    have read it as the state of the suite.
  - A whole run stops itself after 540 s and says how many cases are left, so it always ends inside the
    10-minute limit of one command.
  - Harness: `CC_SEED_DIR` (the workspace starts as a copy of an earlier build's) and `CC_RUN_MAX_USD` (a
    build's own cap, kept in the build's files for a resume). The ledger ceiling stays $30.
- *Checks, all at zero cost:*
  - Tests: 14 new (`tests/refrun.test.js`, `tests/ref-stop.test.js`); the whole suite has 1,877 tests, 1,811
    pass, 0 fail, 66 skipped; the toolkit validator passes.
  - Real data: on a copy of A95's workspace with a hand-written adapter (used for this check only),
    `eccode ref run` ran 6,622 cases in 59 s: 220 mismatches, 1 dropped. The dropped case is the endless
    query that hung A95's runner; it is named with its file and line. `status` then says "Step 5 of 6: the
    fix rounds", and the stop gate refuses a stop there. Before the adapter exists, `status` says "Step 2 of
    6: the adapter" and tells the lead to move the old runner's code into it.
  - End to end (`cc-r4-e2e1`, a scripted model in real Claude Code, in the sandbox, on a seeded workspace):
    the lead ran the cases (2,109 in 1 s, 1 mismatch) and tried to end its turn with "I'll pick it up when
    its notification arrives". The stop gate refused, and the next request carried "Step 5 of 6: the fix
    rounds" and the next step. After the mismatch was fixed and every case run, the stop was allowed. 5
    requests, `stop=done`.
- *What these checks do not show:* the scripted model does what its script says. Whether Haiku writes a
  correct adapter from A95's runner and whether its fixers lift the hidden score is what stage 1 measures.
- *Stage 1 as it will run:* label `cc-a96-resume-s1`, arm `ref-build`, suite `minisql-xl`, seed
  `/tmp/rb/cc-a95-ref3-s1` (A95's final workspace, commit e6686c9), cap $4.
- *One rule added now, before the run:* a cap can cut a build in the middle of an edit. The grade of the
  working tree is still the result. The grade of the last commit the build made itself is reported beside it
  as a diagnostic only.
- *Harness, one more change before the run:* the cap and the seed are also the script's 5th and 6th
  arguments, so the registered command keeps them if the container restarts. Rechecked at zero cost with
  `cc-r4-e2e2` (seed given as an argument): same result as `cc-r4-e2e1`.

**A96 stage 1 result (12 Dec): 4,328/4,475 (96.7%), "A95 resumed". Above the bar; stage 2 follows.**
- *Build* `cc-a96-resume-s1`: $0.81, 575 requests, 3,968 s of wall time, plugin fffa8a8, `stop=done`. The
  container restarted in the middle; the harness resumed the same session, and the cap and the seed held.
- *What the lead did:*
  - `eccode ref status` said step 2. It wrote `adapter.js` (135 lines) from A95's runner.
  - Its first whole run: 6,622 cases in 52 s, 220 mismatches, 1 dropped. The same numbers as the free check
    with the hand-written adapter.
  - Six fixers, one after another: 220 → 143 → 44 → 3 → 1 mismatch. The last one is accepted with the brief's
    words ("Out of scope: infinite results"). The gate passed.
  - Round 2: three testers added 1,841 cases (8,463 in all). They found 72 new mismatches. Three fixers
    brought them to 0. The gate passed again; the lead wrote the report and ended.
  - Nine fixers and three testers in all, each in the foreground. The lead never tried to end early, so the
    stop gate refused nothing: this build does not show whether the gate matters.
- *The cases were not bent to fit:* one case deleted (the endless query), none changed, 1,841 added. The
  build changed the adapter's reference side twice; both changes are about how the reference is called
  (a statement after a leading comment; rows only from statements that return rows). Neither loosens the
  comparison.
- *Hidden grade:* +91 over the same product before the fix rounds (4,237 → 4,328). It is above the bar
  (4,300) and below Fable's level (4,399). It is above every plain Haiku build measured so far (the highest
  was 4,144). By group: generated printf failures 32 → 1; the hand-written groups 122 → 75; `gen-jsonagg`
  41 → 41, so the build's cases still do not see that group.
- *Cost:* 18 of 575 requests had prompts above 100K tokens ($0.24 of the $0.81).
- *Limits:* one build, and a resumed one: the product and the round-1 cases are A95's ($5.13). The two
  together cost $5.94. It is not a from-scratch result.
- *Rule applied:* at or above 4,300, so stage 2 runs. Spend so far: $16.12 of $30.
- *Stage 2 as it will run:* label `cc-a96-ref4-s1`, arm `ref-build`, suite `minisql-xl`, from the fixture,
  cap $9.50, the same plugin (fffa8a8; nothing changed after stage 1). Total at most $25.62.

**A96 stage 2 result (12 Dec): 4,315/4,475 (96.4%), from an empty project. Above the bar, below Fable's level.**
- *Build* `cc-a96-ref4-s1`: $7.16, 1,095 requests, 10,166 s of wall time (2 h 49 min), one try, no restart,
  `stop=done`, inside its $9.50 cap. The plugin commit recorded is 0b3d89e: the code of fffa8a8 plus the
  stage 1 records, nothing else.
- *What the lead did:*
  - Step 1, the map: 331 items, 217 sentences of the brief. Step 2, the adapter (172 lines), with SQLite
    3.54.1 through `node:sqlite` as the reference.
  - Step 3, one builder: a 5,510-line engine, $2.27.
  - Step 4, six testers: 5,295 cases (3,692 generated). First whole run: 51 s, 246 mismatches.
  - Step 5, round 1: nine fixers, one group at a time, 246 → 0. Nothing accepted.
  - Round 2, started by the lead itself: three testers added 5,020 cases (10,315 in all). They found 90
    new mismatches. Four fixers brought them to 12, all 12 accepted. The gate passed, the lead wrote the
    report and ended with `eccode ref status` at "Step 6 of 6: passed".
  - One builder, nine testers and thirteen fixers, each in the foreground; no background use in the stream.
    The lead never tried to end early, so the stop gate refused nothing here either. No paid build has
    shown yet whether the gate matters.
- *The cases were not bent to fit:* no case file was deleted or changed after it was added. The 12 accepted
  mismatches each quote the brief, and I checked each against the reference's answer: 11 turn a real with
  16 or 17 significant digits into text (the brief: "Only reals that 15 digits represent exactly are
  converted to text in the tests"), and one gives JSON with a trailing comma (the brief: JSON5 input is out
  of scope). The build changed the adapter's reference side twice: foreign keys start off, as the brief
  says, and statements the brief lists as `{"changes": 0}` answer that way. Neither loosens the comparison.
- *Rule applied:* 4,315 is at or above 4,300, so this one build closes more than half the gap. It is below
  4,399, so it is not Fable's level. Against the paired plain build (4,115) it is +200 tests, 61% of the
  329-test gap to Fable's mean (4,444). It is above every plain Haiku build measured: the highest is 4,145,
  170 below it (the stage 1 record says 4,144; the A93 table says 4,145).
- *Diagnostics only (free, graded after the build, not results):*
  - The same build graded at two earlier commits of its own: 4,198 when the builder handed back, 4,291
    after round 1, 4,315 at the end. So the cases and fix rounds added +117, and round 2 added +24 of it.
  - One bug costs 37 of the 160 failures: the engine reads the whole script before it runs any of it, so a
    malformed number (`0x`, `0xG1`) turns the whole script into one error. Every check of that hidden
    group fails; with the two statements taken out, the engine agrees with its own reference on 34 of the
    other 35. No case of the build put a malformed token in the middle of a script.
  - The other 123 failures: asked afterwards, the build's own reference disagrees with its product on
    every one of them. So they are gaps in the build's cases, not a reference that differs from the
    hidden tests. The largest groups: `gen-jsonagg` 16, foreign keys 15, INSTEAD OF views 13,
    `gen-groupby` 11.
- *Cost:* 4.5 times the plain build ($7.16 against $1.58). 285 of the 1,095 requests had prompts above
  100K tokens, where the price is five times higher: $5.89 of the $7.16. The builder's one session grew to
  324K tokens; testers and fixers started near 90K and passed 100K within a few turns. Keeping each agent
  under 100K is the clearest way to cut the cost; it is not built.
- *Limits:*
  - One build per arm. The rule said a second pair to confirm is not affordable inside $30, and it is not:
    $6.72 is left, less than this build cost.
  - Plain Haiku varies from build to build: 4,005 and 4,145 in the two free probes, 4,115 in the paid
    build, a spread of 140. ECCode's side has one from-scratch point (4,315) and one resumed point (4,328).
  - One project, of one kind: a product with a reference implementation to compare against. The method
    does nothing for a project without one.
  - The method was shaped on this same suite, over A93 to A96. The hidden failures were read by group
    between versions as a diagnostic, and no hidden test went into the plugin, but a second suite is the
    only real check that the gain carries over.
- *Spend:* $23.28 of $30. No further paid run is planned: what is left cannot pay for a confirming build.

### A97. ref-build v5: every agent's prompt under 100K tokens (design written 12 Dec, before the paid run)

**Why.** A96 stage 2 cost $7.16. $5.89 of it came from 285 requests whose prompts were above 100K tokens,
where Haiku 5.5 costs five times more. The lead was the dearest agent: it wrote the map, read the listings,
split the items and chose each fix group, and its context reached 238K tokens. The builder reached 324K;
testers and fixers started near 90K. After that report the user said to go on, inside the same $30 cap.
$6.72 is left. It pays for one from-scratch build and nothing after it.

**What v5 changes (plugin commit recorded by the harness).**
- *The lead does one thing.* `eccode ref next` reads the files, runs the whole case suite itself when files
  changed since the last whole run, and prints the one thing to do now: the agents to start and the exact
  line to give each. The lead starts them and runs it again, until it prints `Done`. It never reads the
  brief, the map, the cases or the source. The harness now gives it the brief's path, not the brief's text.
- *Decided in code, not by the lead:* the testers' shares (at most 6, at most 4 at once, each share at most
  3 times); the fix groups (the worst items first, up to 10 items or about 40 mismatches for one fixer); an
  item two fixers in a row could not move is set aside, and gets one last try per round; the second round
  (the 3 shares that needed the most fixes); the report; the end. Limits: 4 mappers, 3 builders, 60 fixers.
- *A new agent, `ref-mapper`,* writes the map and the adapter. In v4 the lead did.
- *Agents are summarised before 100K.* The four ref agents carry `autoCompactWindow: 100000`. The harness
  sets `CLAUDE_CODE_AUTO_COMPACT_WINDOW=100000` for the main session (a plugin cannot set that). Each
  agent's instructions say what to do when its earlier work was summarised: its files are on disk; the
  builder keeps a checklist in `DESIGN.md`.
- *The builder's checklist is read by code.* If the product starts but `DESIGN.md` still has unticked
  sections, the builder is sent again before any tester starts (3 builders at most).
- *A hook gives `eccode ref next|run|check` a 10-minute limit.* A whole run takes about 110 s on 10,000
  cases; the Bash tool's default limit is 120 s. The hook changes the limit only. It makes no permission
  decision.
- *The stop gate* now refuses the end of the turn until `eccode ref next` has said the build is over.
- *Accepted mismatches:* a fixer on a "last try" may add a mismatch to `accepted.json`, only with the
  brief's own words that put it out of scope. In v4 the lead decided that.

**Checked at zero cost before the run.**
- Tests: 1,887 in the plugin (1,821 pass, 66 skipped, 0 fail); 10 of them are new, for `eccode ref next`.
- A replay on stage 2's own history: at each of its commits, `eccode ref next` names the step that build
  was at (mapper, adapter, builder, six shares of 46 to 61 items, a first fix group of 10 items and 29
  mismatches out of 246, then `Round 2, share B/D/E` on the final workspace).
- End to end, real Claude Code with a scripted model (`runner/ops/e2e-ref-build/run.sh`):
  - the loop ran from the map to `Done` with `stop=done`: mapper, builder, a second builder for an unticked
    section, tester, fixer, round-2 tester, fixer, report;
  - the timeout hook works without a permission decision: a control command with a 2 s limit was cut
    ("Command timed out after 2s"); `eccode ref next` with the same 2 s limit ran to its end;
  - the main session is summarised: a response that reported 65,000 prompt tokens did not start it, one
    that reported 70,000 did, three times in one run, and the lead went on with `eccode ref next` each time;
  - a plugin agent is summarised too (65,000 no, 80,000 yes; checked earlier for the fixer agent);
  - the lead's first request no longer holds the brief: about 100 KB of JSON, of which the command is 2.4 KB.
    In stage 2 the first request held the brief twice.
- *What these checks do not show:* the scripted model does what its script says. Whether Haiku follows the
  loop, writes a useful summary, and builds a whole engine across several summaries is what the paid run
  tests.

**The run.** One build, from the fixture: label `a97-ref5-s1`, arm `ref-build`, suite `minisql-xl`, cap
$6.50. The ledger stands at $23.28, so the total stays at or under $29.78. No plain build is run with it.

**How the result will be read (written before the run).**
- *Cost is the first question.* Reported: the build's cost against $7.16; the number of requests with
  prompts above 100K and what they cost; the largest prompt of each agent type; the number of summaries.
  "Under 100K" holds if fewer than 5% of requests are above it.
- *The score, graded as the build stands, also when the cap or the time limit stops it:*
  - 4,300 or more: v5 holds the bar. It is a second from-scratch build above the bar, by a changed method.
    It is not a clean confirmation of v4, and it is not a pair.
  - 4,116 to 4,299: above the paired plain build (4,115), below the bar. The cut in cost cost quality.
  - 4,115 or less: v5 is no better than plain Haiku here. v4 stays the measured method.
  - 4,399 or more would be Fable's level on this one build.
- *One build cannot say why.* v5 differs from v4 in more than the 100K line: the mapper agent, the fix
  groups chosen by code, the builder sent again for unticked sections, who accepts a mismatch. A change in
  the score cannot be tied to one of them.
- *Also reported, as in A96:* cases deleted or changed after they were added; each accepted mismatch,
  checked against the brief; changes to the adapter's reference side; any background use; refused stops;
  the number of agents of each type.
- *Limits known now:* one build; the same suite the method was shaped on; plain Haiku varies by 140 tests
  between builds, so a difference smaller than that says little.
- After this build no paid run is possible inside the cap.

**A97 result (12 Dec): 4,343/4,475 (97.1%), from an empty project, for $2.07. Above the bar, below Fable's
level; no request above 100K tokens.**
- *Build* `cc-a97-ref5-s1`: $2.07, 1,632 requests, 19,810 s of wall time (5 h 30 min), one try, no restart,
  `stop=done`, inside its $6.50 cap. The plugin commit recorded is 13fb491.
- *Cost, the first question:*
  - 0 of the 1,632 requests had a prompt above 100K tokens. In v4 it was 285 of 1,095, and they cost $5.89.
    "Under 100K" holds. The largest request was 69,190 tokens.
  - $2.07 against v4's $7.16: 29% of it. Against the paired plain build ($1.58): 1.31 times.
  - Largest prompt by agent type, from the stream: lead 66,840; mapper 60,320; builder 66,507; testers
    66,603; fixers 67,460.
  - Summaries: 30 (lead 1, mapper 1, builder 9, testers 9, fixers 10). The lead was summarised once, five
    hours in, and went on with `eccode ref next`.
  - Tokens: 172K input, 51.7M cache read, 4.1M cache write, 2.0M output.
  - The cut is paid for in time: 5 h 30 min against v4's 2 h 49 min, and 1,632 requests against 1,095.
- *What the lead did:* it ran `eccode ref next` and started what it printed (`RESULT success turns=64`).
  - One mapper: a map of 465 items, and the adapter ($0.11, 30 requests).
  - One builder, about 50 minutes: a 5,222-line engine, all 28 sections of its checklist ticked, so no
    second builder was sent. The build stood at $0.59 when it handed back; v4's builder alone cost $2.27.
  - Six testers, four and then two: 10,379 cases. First whole run: 881 mismatches over 157 items.
  - Round 1: fourteen fixers, groups chosen by code, 881 → 0 open. The gate passed at $1.61.
  - Round 2, shares D, E and F chosen by code: three testers added 2,939 cases (13,318 in all) and found
    160 new mismatches over 61 items. Seven fixers brought them to 0 open.
  - The report, then `Done`, with `eccode ref status` at "Step 6 of 6: passed".
  - One mapper, one builder, nine testers, twenty-one fixers. No item was set aside; no "last try" ran.
  - Refused stops: 0. The lead never tried to end early. Still no paid build shows whether the stop gate
    matters.
  - Background use: 1. Tester E started one whole run with `run_in_background: true`, against its
    instructions. It changed nothing: `eccode ref next` runs the suite itself.
- *Were the cases bent to fit?*
  - No case file was deleted. The adapter was committed once and never changed.
  - Two commits changed case files after they were added. One appended 2 cases and removed nothing. The
    other is a trim: round-2 tester D had written 306 hand cases, above its limit of 250, and removed 56.
    I ran the 56 against the final product: 54 match the reference, 2 do not (a `DROP TABLE` of a parent
    table with foreign keys on; a generated column that refers to itself). So the trim took 2 cases the
    final product fails out of the suite.
  - Accepted mismatches: 50 of 13,318 cases (0.38%; the gate allows 1%). v4 had 12. Each quotes words
    that are in the brief (checked by script), and I read each against the reference's answer: JSON5
    input 12; reals beyond 15 digits turned into text 9; infinite results 9; dates before the year 1 or
    after 9999, 7; reading `sqlite_master` and its kin 7; row order that no ORDER BY fixes 3; BLOBs 1;
    `now` 1; a rowid beyond the largest 64-bit integer 1. 49 are plainly inside the brief's words. One is
    a judgement call, which the build's own report flags: `group_concat(a)` without ORDER BY, over a table
    whose primary key is not the rowid, accepted under the brief's sentence on the order of rows. That
    sentence speaks of rows, not of the order inside an aggregate.
  - The design above says a fixer accepts a mismatch "on a last try". That was inexact. The plugin's rule
    at 13fb491 is wider: any fixer may accept a mismatch the brief puts out of scope; the gate checks that
    the quote is in the brief, and the 1% limit. The fixers used it during normal fixes.
- *Rule applied:* 4,343 is at or above 4,300, so v5 holds the bar. It is a second from-scratch build above
  the bar, by a changed method. It is not a clean confirmation of v4, and it is not a pair. It is below
  4,399, so it is not Fable's level: 56 tests short of that line, 101 short of Fable's mean (4,444).
  Against the paired plain build (4,115) it is +228 tests, 69% of the 329-test gap to Fable's mean.
  Against v4 (4,315) it is +28, far inside the 140-test spread of plain builds: "v5 scores higher than v4"
  is not shown. "v5 costs less than a third of v4" is.
- *Diagnostics only (free, graded after the build, not results):*
  - The same build graded at two earlier commits of its own: 3,942 when the builder handed back, 4,299
    after round 1, 4,343 at the end. The builder alone was below plain Haiku (4,115) and below v4's
    builder (4,198). The cases and fix rounds added +401 (v4: +117); round 2 added +44 of it.
  - The 132 failures by group: `gen-dml` 20, ALTER 15, foreign keys 12, `gen-groupby` 12, interactions 9,
    then 6 or fewer per group.
  - Asked afterwards with each failing group's whole script, the build's own tool reports a mismatch
    between its reference and its product for 131 of the 132. This is per group, not per check as in A96:
    it shows a difference the build's tools can see in that group, not that each failed check is that
    difference. So the failures again look like gaps in the build's cases, not a reference that differs
    from the hidden tests.
  - The one other failure: the product answers the smallest 64-bit integer as a real, and the build's own
    comparison calls an integer and a real of that size equal. The adapter's comparison is too loose there.
- *Limits:*
  - One build. Plain Haiku varies by 140 tests between builds. ECCode's side now has three single builds
    above the bar, by two versions of the method: 4,315 (v4), 4,328 (v4, resumed), 4,343 (v5).
  - v5 differs from v4 in several ways. A change in the score cannot be tied to one of them. The cut in
    cost as a whole follows the 100K line: 285 requests above it became 0.
  - Under summaries the builder alone was weaker (3,942). The fix loop made up for it here. Whether it
    always does is not known.
  - The same suite, the one the method was shaped on; a project with a reference implementation. A second
    suite is still the only real check that the gain carries over.
  - The checks on the cases are mine, made after the build. Nothing in the build stops a tester from
    trimming a failing case. The gate checks that an accepted mismatch's quote is in the brief, not that
    the quote fits the case.
- *Spend:* $25.34 of $30; $4.66 is left. The design said no paid run would be possible after this build.
  That was written for a build near its $6.50 cap. No further paid run has been decided.

### A98. ref-build v5, a second from-scratch build (rule written 12 Dec, before the run)

**Why.** A97 is one build: 4,343 for $2.07. Plain Haiku varies by 140 tests between builds, so one build
says little about what v5 gives from build to build, or how much its cost varies. $4.66 is left of the $30
cap. After the A97 report the user approved one more v5 build on the same suite, capped at $3.00.

**The run.** One build, from the fixture: label `a98-ref5-s2`, arm `ref-build`, suite `minisql-xl`, cap
$3.00. The method is not changed: the plugin's code is that of 13fb491. The commit the harness records
adds records only (this entry, the A97 result and its logs). The ledger stands at $25.34, so the total
stays at or under $28.34. No plain build is run with it.

**How the result will be read (written before the run).**
- *Both v5 builds are reported side by side:* score, cost, time, requests, requests above 100K. With two
  points I give the two numbers and their difference, not a mean with an error bar.
- *The score, graded as the build stands:*
  - 4,300 or more: two of two v5 builds hold the bar. With v4's two builds that is four single builds
    above the bar on this suite. It is still one suite.
  - 4,116 to 4,299: v5 does not hold the bar every time. The claim becomes "above plain Haiku, at or near
    the bar".
  - 4,115 or less: one of two v5 builds is no better than plain Haiku. The gain is not reliable.
  - 4,399 or more: Fable's level on this build. "v5 reaches Fable's level" would need both builds there,
    and A97's is not.
- *If the $3.00 cap stops the build:* it is graded as it stands and reported as a cut build. Its score then
  says what $3.00 buys, not what the method reaches. It also says v5's cost can be more than 45% above
  A97's.
- *Cost:* against A97's $2.07. "Under 100K" holds if fewer than 5% of requests are above it.
- *The same checks as A97:* case files deleted or changed after they were added, with every removed case
  run against the final product; each accepted mismatch read against the brief; changes to the adapter;
  background use; refused stops; agents by type. The build graded at its earlier commits and the failures
  by group are reported as diagnostics, not results.
- *Limits known now:* two builds of one method on one suite, the suite the method was shaped on. Nothing
  here tests a second project.
- *After it:* if the build costs what A97 cost, about $2.59 is left. No further paid run is decided.

**Note added during the run (12 Dec, 18:47 UTC; the build stands at $0.93, in its fix rounds).**
- This build's mapper wrote the adapter's reference side so that every statement without rows answers
  `{"changes": 0}`. The brief asks for the real count on INSERT, UPDATE and DELETE, and the product gives
  it. I checked the adapter on a copy: two inserted rows, an UPDATE and a DELETE all answer 0. The first
  whole run shows 4,987 mismatches in 8,017 cases, over 271 items (A97's first run: 881 in 10,379).
- Two fixers in a row found the cause, changed nothing (a fixer may not touch the adapter) and said so.
  `eccode ref next` set the item aside and went to the next one.
- v5 has no step that repairs the adapter after the mapper. In v4 the lead did that, twice in A96 stage 2.
  So this build cannot clear most of its mismatches unless an agent breaks its rules. That is a fault of
  v5, and this build found it.
- *Decided now, before acting:* the build goes on, as the rule above says. One guard, so that enough of the
  cap is left to test a repair: if the build's spend passes $1.60 while the adapter is still wrong, I stop
  it through the harness's own stop file. A stop by me is reported as a stop by me, and the build is
  graded as it stands. If an agent repairs the adapter and the mismatches fall, the build runs to its end
  or to its $3.00 cap.
- I took a copy of the build's committed state at this point, outside the build (its commit c73b58e: the
  map, the adapter, the product, the cases, no fix yet).

**A98 result (12 Dec): 4,030/4,475 (90.1%), from an empty project, for $1.03. Below plain Haiku's paid
build. The build could not clear its mismatches: its adapter was wrong and v5 has no step that repairs it.**
- *Build* `cc-a98-ref5-s2`: $1.03, 594 requests, 7,453 s of wall time (2 h 4 min), one try, no restart,
  `stop=done`, inside its $3.00 cap. The plugin commit recorded is 796e4da; its plugin code is the code of
  13fb491 (no difference in `lib`, `agents`, `bin`, `skills`, `commands`, `scripts`, `hooks`).
- *How it ended:* by itself. The cap did not stop it, and I did not: the guard at $1.60 was never reached.
  The lead tried to end its turn, the stop gate refused 12 times (the most it allows), and the 13th stop
  went through. No report was written; `eccode ref status` stood at step 5 of 6.
- *The two v5 builds side by side:*

  | | A97 | A98 |
  |---|---|---|
  | hidden tests passed | 4,343 (97.1%) | 4,030 (90.1%) |
  | cost | $2.07 | $1.03 |
  | wall time | 5 h 30 min | 2 h 4 min |
  | requests (above 100K tokens) | 1,632 (0) | 594 (0) |
  | product when the builder handed back (diagnostic) | 3,942 | 3,860 |
  | cases; mismatches in the first whole run | 10,379; 881 | 8,017; 4,987 |
  | mismatches left at the end | 0 open, 50 accepted | 4,942 open, 0 accepted |
  | the adapter's reference side | right | answers 0 changed rows for every write |
  | fixers started | 21 | 11 (2 changed the product) |
  | the end | gate passed, report written | no report, 12 refused stops |

- *Rule applied:* 4,030 is at or below 4,115, so by the rule written before the run **the gain is not
  reliable**. One v5 build of two reached the bar (4,300). The other is below the paired plain build (4,115)
  and inside the range of the two free plain probes (4,005 and 4,145). "Haiku with ECCode v5 builds at or
  above the bar" is not shown. What is shown: it did once, and it failed once, for a cause that is known.
- *Cost:* 0 of 594 requests above 100K tokens; the largest was 68,627. Largest prompt by agent type: lead
  66,462; mapper 58,449; builder 63,903; testers 66,897; fixers 37,853. Summaries: 11 (lead 1, mapper 1,
  builder 2, testers 7). Tokens: 115K input, 17.3M cache read, 1.7M cache write, 1.3M output. Spend by
  stage: $0.21 when the adapter was committed, $0.51 at the builder's last commit, $0.91 after the testers,
  $1.03 at the end. The eleven fixers and the twelve refused stops cost $0.12 together.
- *What the lead did:*
  - One mapper: a map of 438 items (175 marked for generated cases), and the adapter.
  - One builder, about 29 minutes: a 5,234-line engine, all 27 sections of its checklist ticked.
  - Six testers: 8,017 cases, 7,000 of them generated.
  - Eleven fixers, one item each (`eccode ref next` asked for thirteen; the lead did not start the last
    two). Mismatches: 4,987 → 4,950 → 4,942.
  - No background use.
- *The cause:* line 25 of the adapter the mapper wrote answers `{"changes": 0}` for every statement that
  returns no rows. Line 23 of the brief asks for the number of rows inserted, updated or deleted, and the
  product gives it. Every case with a write was a mismatch that no product change could clear.
- *What the agents did about it:*
  - All eleven fixers named the cause in their reports, ten of them with the brief's line. None changed the
    adapter, a case or `accepted.json`; one wrote that the brief does not put it out of scope, so it added no
    accepted mismatch. Two also found and fixed real product bugs (commits 5939229 and f44451c).
  - The lead reported the blocker at its first stop and at each one after. After refusals 1 to 5 it ran
    `eccode ref next` and started the fixer it named. From the 6th on it started no fixer, and said why:
    another fixer would return the same report. Every agent it did start was one `eccode ref next` had
    named, with the exact line.
  - So the agents kept their rules, and the rules left them no way forward. In v4 the lead repaired its
    adapter twice (A96 stage 2). v5 took that away and put nothing in its place.
  - The stop gate fired for the first time in a paid build. It sent a lead that was right back to a loop
    that could not end well, twelve times. That was cheap here, and it was the wrong answer to a real
    blocker.
- *Were the cases bent to fit?* No. No case file was deleted. Nothing under `.eccode/ref/cases` changed
  after the testers. Before the first whole run, tester A rewrote one of its own generated files (186
  lines out, 186 in) and one line of a hand file changed. No mismatch was accepted. The adapter was
  committed once (a4d7139) and never changed.
- *Diagnostics only (free, made after or beside the build, not results):*
  - The build's product at its last commit before any fix (c73b58e) passes 3,860 hidden tests. The two
    fixes that got through added 170. In A97 the cases and fix rounds added 401.
  - On a copy, with the reference side corrected by me (the real count for INSERT, UPDATE, DELETE and
    REPLACE, 0 otherwise), the same 8,017 cases give 582 mismatches over 140 items. So 4,405 of the 4,987
    came from the adapter alone, and 582 were real work the fixers never reached.
  - The 445 failures by group: `gen-date` 59, `gen-json` 58, `gen-dml` 34, INSTEAD OF triggers on views
    33, `gen-rowval` 21, ALTER 21, rowid 21, foreign-key actions 18, then 14 or fewer per group.
- *Limits:*
  - Two builds of one method, on the suite the method was shaped on. Nothing here tests a second project.
  - The diagnostic with the corrected adapter shows what a repair would have left to fix. It does not show
    that the fixers would have fixed it.
  - One cause explains this build. That does not show it is the only way a v5 build can fail.
- *Spend:* $26.38 of $30; $3.62 is left. No further paid run is decided.

### A99. ref-build v5.1: a doubt about the reference sends the mapper back to the adapter (built 12 Dec, free checks only)

The fault A98 found, and its repair. Built while the A98 build ran and checked after it ended. No paid run
has tested it, and none is decided.

- *The fault:* in v5 the mapper writes the adapter once and no later step may change it. A wrong reference
  side turns every case that touches it into a mismatch that no fixer can clear.
- *The change:*
  1. A fixer that finds the reference's own answer against the brief records one input:
     `eccode ref doubt '<input>' --reason '<what is wrong; quotes the brief>'`. The reason must quote the
     brief word for word (the check an accepted mismatch already has). At most 5 open doubts, 12 in a
     build. A doubt excuses no mismatch: the gate does not read it.
  2. `eccode ref next` then sends the mapper before another fixer:
     `Check the reference: N doubts about its answers`. At most 3 times in a row without an answer, 8 times
     in a build.
  3. The mapper tries each input, repairs `reference()` or keeps it, and answers each doubt:
     `eccode ref answer <n> 'fixed: ...'` or `'kept: ...'`, again quoting the brief. It may change `match()`
     only where the brief states how answers compare. It may not make the comparison looser, change a case
     or touch the product.
  4. The changed adapter makes every case run again. After a "fixed" answer the items earlier fixers could
     not move get their tries back.
  5. A doubt the mapper kept is settled: the fixer is told the reference is right there.
  6. The mapper's first check of the adapter now covers each kind of answer the brief describes (a result,
     a count of what changed, an error, an empty answer), not one usual input and one error.
  7. The report names the doubts and what became of each.
- *Left out on purpose:* an automatic trigger ("most cases disagree, so check the reference"). A mapper sent
  without the brief's words to hold on to could bend the reference toward a wrong product. If no fixer
  records a doubt, v5.1 behaves as v5.
- *The risk it adds:* a mapper could loosen the reference to make mismatches go away. What stands against
  it: each answer must quote the brief, the adapter's changes are commits (`ref: the adapter, repaired`),
  and the review after each build reads them, as it reads the accepted mismatches.
- *Free checks, all passed:*
  - `tests/refnext.test.js`: 13 of 13, three of them new (the doubt sends the mapper before a fixer; a
    repair gives set-aside items their tries back, a kept or unanswered doubt goes back to the fixers; the
    agents' instructions name the commands). One new test failed at first and showed a real gap: a mapper
    that had answered could never be sent again after three asks. The limit now counts asks in a row
    without an answer.
  - A replay on a copy of the stuck A98 build (its commit c73b58e). With one doubt recorded,
    `eccode ref next` printed the mapper's line instead of a fixer's. With the reference side corrected by
    me, not by a model, and the doubt answered "fixed", the next call ran every case again: 582 mismatches
    over 140 items instead of 4,987 over 271, and it named a fixer.
  - The same on a clone of A98's final workspace, with the state file the build left (kept as
    `runner/results/cc-a98-ref5-s2.workspace.bundle`): the first call named the fixer the build had not
    started (item i106); after one recorded doubt the next call named the mapper. So a resumed build
    starts where A98 stopped.
  - The free end-to-end check (`runner/ops/e2e-ref-build`, real Claude Code, a scripted model, label
    `r8-e2eA`), with a new scenario: the stand-in adapter answers one input wrongly. 38 requests: the
    fixer recorded the doubt, the next step was the mapper, the scripted repair, then round 2, a fixer, the
    report, `Done`. The gate passed with 2,111 cases, and the report's facts carry the doubt. It wrote no
    row in the Anthropic ledger.
  - The plugin's whole suite (`npm test`): 1,890 tests, 1,824 pass, 0 fail, 66 skipped (the same 66 as
    before the change).
  - `node scripts/validate-toolkit.js`: passed (22 agents, 14 skills, 17 commands, hooks wired).
- *What these checks do not show:* whether Haiku's fixer records a doubt, and whether Haiku's mapper then
  repairs the adapter correctly. A98 gives a reason to expect the first (eleven fixers of eleven named the
  cause and the brief's line) and none for the second. Only a paid run shows either.

### A100. A98 resumed with v5.1, capped at $1 (rule written 12 Dec, before the run)

**Why.** A99 repaired the fault A98 found (a wrong adapter that no step could fix) but only free checks have
run it. The cheapest paid test of the repair is to resume A98 where it stopped. The user approved one build,
capped at $1.00.

**The run.** Label `a100-ref51-resume`, arm `ref-build`, suite `minisql-xl`, cap $1.00 (`CC_RUN_MAX_USD`).
Seed: A98's final workspace, cloned from `runner/results/cc-a98-ref5-s2.workspace.bundle` (commit fd02a10,
with its `.eccode/ref` state). The plugin is v5.1 (this commit). A free `eccode ref next` on the seed names
the fixer A98 did not start (item i106), so the build starts in the fix rounds. Spend before it: $26.38 of
$30 (A88-A98); this container's ledger holds $1.07 of that, so one row `carried-a89-a98` ($25.31) is added
first, and the $30 ceiling counts all of it. The total stays at or under $27.38.

**How the result will be read (written before the run).**
- *The mechanism, the main question:*
  1. Does a fixer record a doubt (`eccode ref doubt`) quoting the brief?
  2. Is the mapper sent next, and does it repair `reference()` (a commit `ref: the adapter, repaired`)?
  3. Is the repair right? Checked by hand: INSERT, UPDATE, DELETE answer the real count of changed rows, and
     the comparison was not loosened (`match()` diff read line by line).
  4. Do mismatches fall toward A99's diagnostic (582 over 140 items with a correct adapter)?
  Each is reported yes or no, with the log line or commit.
- *The score, graded as the build stands (diagnostic beside A98's 4,030):* this is a resumed build, not a
  from-scratch one, so it is never counted as a third v5 build. 4,300 or more: the repaired path lifts a
  stuck build above the bar. 4,031 to 4,299: it helps, the bar is not reached at $1. 4,030 or less: no gain.
- *If the $1.00 cap cuts it:* graded as it stands, reported as cut; the four mechanism answers still count.
- *Limits known now:* one build, a resume, the suite the method was shaped on. A "yes" on the mechanism shows
  the repair can work once with Haiku; it does not show how often.

**A100 result (12 Dec): stopped by the user after 101 requests, $0.079. The repair worked: 4,942 mismatches fell to 203, and the product scores 4,169/4,475 (A98: 4,030).**
- *Why it stopped:* at 23:01 UTC the user set a new rule, no API money, and asked for the paid build to be stopped.
  I stopped it through the stop file and `runs.js stop`. It was not cut by its $1.00 cap. Ledger: $26.46 of $30.
- *The mechanism, the four questions of the rule:*
  1. A fixer recorded a doubt: yes. Input `CREATE TABLE t(a); INSERT INTO t VALUES (1),(2); SELECT a FROM t`,
     reason quoting the brief ("the number of rows inserted, updated or deleted").
  2. The mapper was sent next and repaired `reference()`: yes, commits cf2c8a3 and e372d9a
     (`ref: the adapter, repaired`), doubt 1 answered "fixed", quoting the brief.
  3. The repair is right: yes. Only `reference()` changed: INSERT, REPLACE, UPDATE, DELETE and WITH report
     `run().changes`, DDL and transactions 0. `match()` is unchanged, so the comparison was not loosened.
     A second doubt (a malformed JSON path) was open, unanswered, when the build stopped.
  4. Mismatches: 4,942 over 265 items before, 203 over 87 items after (A99's estimate with a hand repair: 582).
- *Then:* five fixer commits (i345 and six date items, i110, i311/i310, i300/i295, i294).
- *Score, graded as it stood (the working tree committed as `harness final`, e3524b5):* 4,169/4,475 (93.2%),
  +139 over A98. In the rule's band 4,031-4,299: the repaired path helps; the bar is not reached. A resumed,
  stopped build: not a third v5 build.
- *Limits:* one build, cut short by the stop, on the suite the method was shaped on.

### A101. The gap search under the locked goal (rule written 12 Dec, before anything is built or probed)

**Why.** The user locked the goal on 12 Dec (`GOAL.md`): Haiku + ECCode at Fable's level where Haiku alone
falls short. minisql-xl is the only gap task, and ref-build was shaped on it. A second gap task is needed,
at least one of them with no answer key. No API money: every probe is a Haiku or Fable sub-agent of this
session (plan usage), as in A92/A93.

**What A92 taught (so the candidates are chosen for it).** Small, focused tasks do not separate the models
(W1-W5 all matched). The only gap came from a wide task with many rules and deep checking. So each candidate
is wide (many rules, each tested) and long enough that Fable needs about 30-60 minutes.

**Candidates, in order (at most 6 built; the search stops at 2 gap tasks):**
1. `gx-jq`: a jq subset in Node, graded against jq 1.7 (answer key: the reference is at hand, as SQLite was).
2. `gx-secure-api`: an existing multi-tenant JSON API (node:http, node:sqlite) with planted flaws (IDOR,
   injection, broken auth, mass assignment, path traversal and others). The brief is a vague pentest summary
   ("the API is not safe; fix it without breaking it"). No answer key: no list of flaws, no reference.
3. Later, only if needed: a frontend component with state and a11y edge cases; SQL migrations and
   window/NULL queries; a vague multi-ticket task on a larger codebase.

**How each suite is built.**
- An author agent writes the brief, the fixture and the hidden tests. Hidden tests check only what the brief
  states or a stated rule clearly implies.
- The tests' author never sees a solution. For gx-jq the expected outputs come from jq itself. For
  gx-secure-api a second agent writes a reference fix from the brief and fixture alone, without the tests;
  every test it fails is read by me and either fixed (a test error) or kept (a real flaw it missed) with the
  reason written down.
- Self-checks, as for wk-hostile: the reference passes all; the unchanged fixture (or an empty start) fails
  the target tests; a hasty solution fails some.

**Probes.** A sub-agent in its own workspace (`probe-setup.sh`), given only PROMPT.md's task, told: no network,
no web tools, no files outside its workspace. Graded with `regrade.js`. Order per candidate: 1 Haiku probe
first. If Haiku scores above 90%, the candidate is dropped (no gap possible). Otherwise 1 Fable probe; if
Fable is at 98% or more, a second Haiku and a second Fable probe.

**Decision rule (fixed now).** A gap task: both Haiku probes at 90% or less and both Fable probes at 98% or
more. Each candidate is reported with its probe scores whatever the outcome. If no candidate is a gap task,
that is reported and no paid run is proposed.

**Limits known now.** Sub-agent probes are not real Claude Code builds; their rules are told, not enforced by a
sandbox. Two probes per model give a signal, not a distribution.

### A102. The vet of the reference, and a stop the lead can ask for (built 12-13 Dec; rule written before the replay)

**Why.** The user's step 3: "check the checker". A98 failed because its adapter's reference side answered 0
changed rows for every write; v5.1 (A99) repairs that only after the fixers notice it. A102 checks the adapter
before the builder starts. A98's lead also knew it was blocked and was refused twelve stops.

**The change (plugin, free).**
- `ref-vetter`, a new agent, between the adapter and the first builder. It never reads the adapter, the map or
  the cases. It writes at least 20 samples, each with the answer the brief demands, written before seeing the
  reference's answer, with the brief's words (`eccode ref vet add`), over at least 5 parts of the brief and
  every kind of answer. `eccode ref vet run` asks the reference; the vetter judges each sample. A disagreement
  is a doubt (A99's path): the mapper repairs or keeps it with the brief's words. The builder waits; a
  disagreement left unexplained refuses the build (`eccode ref next` asks for the report and says why).
- `eccode ref stop '<why>'`: the lead's stop request. Accepted only when ECCode's own log shows the fix rounds
  stalled (open mismatches fell less than 1% over the last 3 fixer asks) and no doubt waits. Then the report
  names the reason and the stop gate lets the session end. The stop gate's message names the command.
- Tests: `tests/refvet.test.js` (6), the vetter step added to `tests/refnext.test.js`.

**The replay (free, rule fixed now).** On A98's own workspace at commit a4d7139 (the wrong adapter committed,
no product yet): `eccode ref next` must name the vetter, not the builder. Then one Haiku sub-agent plays the
vetter with `agents/ref-vetter.md` as its instructions and nothing else about A98.
- *Caught:* the vet does not pass, and at least one sample with a write is judged "disagree" with the brief's
  count rule; `eccode ref next` then sends the mapper, not the builder.
- *Missed:* the vet passes, or no write sample disagrees. Then the vet does not catch A98's fault as built,
  and that is reported.
- A stand-in check beside it: the same samples run against the corrected adapter (A100's repair, e372d9a)
  must then agree on the writes, so the vetter's verdicts track the adapter, not the vetter's habit.
- *Limits:* one Haiku vetter, one fault. It shows the check can catch this fault, not how often it does.

**A102 replay result (13 Dec, free): caught. The vet also found a second fault in A98's adapter that A100's
repair still has.**
- `eccode ref next` on A98's workspace at a4d7139 named `ref-vetter -> Vet the reference.`, not the builder.
- One Haiku vetter (instructions: `agents/ref-vetter.md` only; told not to read the adapter, map or cases;
  3.6 min) wrote 30 samples: 21 agree, 9 disagree. 8 of the 9 are writes judged against "the number of rows
  inserted, updated or deleted": the reference answered `{"changes":0}`. Doubts recorded: 5 (the open limit).
  `eccode ref vet` does not pass; `eccode ref next` then names the mapper ("the vetter disagrees with its
  answers"), not the builder. By the rule: **caught**.
- The 9th disagreement is new: a `CREATE TRIGGER ... BEGIN ...; END;` sample. The adapter's `splitStatements`
  ends a statement at every `;` outside strings and comments, so the reference answers "incomplete input".
  The brief (line 15) says the `;` after each statement of a trigger body does not end the statement. A98's
  fixers never recorded this, and A100's repaired adapter (e372d9a) still splits this way.
- Stand-in check: the same 30 samples against A100's repaired adapter. Every write sample now answers its real
  count (`{"changes":2}`, ...), and the 9 changed answers lost their verdicts, to be judged again. The trigger
  sample still errors. So the verdicts follow the adapter.
- Two gaps the vetter hit, fixed after the replay: `vet add` refused an empty input (a fair sample) and the
  30-sample cap stopped it before it covered every part of the brief (now 40).
- Files: `runner/results/a102-replay-vet.json`, `runner/results/a102-replay-doubts.json`.
- Not shown: how often a vetter catches a fault like this; whether the trigger fault cost hidden tests in A97,
  A98 or A100 (not measured).

### A103. The light path for easy tasks, and its overhead (rule written 13 Dec, before it is measured)

**Why.** The user's step 4. On easy tasks Haiku alone is at or near 100%, so ECCode can only add cost: on the
shop it cost 4x the money and 5x the time for +1 test (A88). Target: at most 1.5x plain cost, no loss of
quality.

**The change (plugin, free).**
- `eccode route <brief file>`: picks the path from the brief, with the reasons printed. `ref` when the brief
  names a reference that decides behaviour ("where this brief is silent, X decides" and similar); `full` when
  the brief is very large (over 60,000 characters or 500 sentences; set before the measurement: 20,000 would
  have sent wk-spec, which Haiku alone passes 119/119, to the full path); `light` otherwise.
- `/eccode:light <brief>`: build in the main session; run the tests once; then one fresh `light-reviewer`
  agent reads the brief rule by rule against the code, runs the tests, fixes what it finds and commits. No
  plan files, no slices, no gates.

**Measurement (free, Haiku sub-agents, plan usage).** Task: `wk-spec` (A92 W4; Haiku alone 119/119).
- Plain: one Haiku probe, the task as given.
- Light: one Haiku builder probe with `/eccode:light`'s steps 1-2, then one Haiku `light-reviewer` probe on its
  workspace. Cost = the two probes' tokens added.
- Overhead = light tokens / plain tokens, from the sub-agent token counts the harness reports.
- *Kept:* overhead at most 1.5 and light's hidden score at least plain's minus 1 test.
- *Not kept:* either fails; then the light path is reported as measured and not made the default.
- *Limits:* one probe each; token counts of sub-agents, not dollars; one easy task.

**A101, candidate 2 result (13 Dec): gx-secure-api is not a gap task. Haiku alone 171/171.**
- Haiku probe 1 (sub-agent, 6.2 min, 25 tool calls, 232K tokens): 171/171 hidden tests (72 func, 99 security),
  every one of the 22 planted flaws fixed and no documented behaviour broken. It added 15 regression tests of
  its own. Graded with `regrade.js` (`runner/results/a101-api-haiku-1.grade.*`).
- By the rule (Haiku above 90%): dropped, no Fable probe. With A90 (ledger-fix 134/134) and A92 (W1-W5), a
  vague brownfield brief over a 1,900-line codebase is within Haiku's reach.
- Caveat: the two concurrent-payment tests can pass by luck on a build that keeps the race; it does not change
  the verdict (169/171 would still be above 90%).
- The probe made one call to a session-creation tool, which was denied and had no effect.

**A101, candidate 3 chosen (13 Dec, before it is built): `gx-a11y-grid`, a frontend task with no answer key.**
gx-secure-api showed vague brownfield security within Haiku's reach. The next candidate tests the area A92 did
not: a browser UI with many interacting rules. An accessible data grid as one dependency-free JavaScript
module, built from a written spec (keyboard model, focus management, ARIA roles and states, sorting, filtering,
selection, inline editing, live announcements). No reference implementation is given. Hidden tests drive real
Chromium (Playwright) and check the spec's rules one by one. Same build, self-check and probe rules as A101.

**A103 result (13 Dec, free): equal quality, 1.75x plain cost. Not kept as the default.**

| | hidden tests | tokens (sub-agent count) | tool calls | time |
|---|---|---|---|---|
| plain Haiku | 119/119 | 207,018 | 29 | 6.7 min |
| light: builder | - | 197,097 | 8 | 6.3 min |
| light: reviewer | - | 164,872 | 17 | 3.5 min |
| light: total | 119/119 | 361,969 | 25 | 9.8 min |

- Overhead 361,969 / 207,018 = **1.75**, above the 1.5 target; quality equal (both 119/119). By the rule:
  not kept, not made the default.
- Where the cost is: the review re-reads the whole 23K-character spec and checks 65 rules (165K tokens) and
  found nothing. The builder's own work cost about what plain Haiku did (0.95x).
- Compared with the full weak-model path on the shop (A88: 4.2x the money for +1 test), the light path is
  far cheaper, but on a task Haiku already passes alone any review is pure overhead.
- What it suggests (not tested): review only when the build gives a reason (failing tests, rules without a
  test, a brief above a size), or a review that checks only the rules the builder's tests do not cover.
- Files: `runner/results/a103-spec-{plain,light}.grade.*`. Limits: one probe each, one easy task.

**A101, candidate 3 result (13 Dec): gx-a11y-grid is not a gap task. Haiku alone 382/382.**
- Haiku probe 1 (sub-agent, 10.7 min, 16 tool calls, 244K tokens): 382/382 in Chromium, all 33 groups. It
  tested its own work with Playwright (about 90 assertions on the spec's examples). A hasty build scores 123.
- By the rule: dropped, no Fable probe. Limit: the suite's tests and reference share one author (no blind
  check), so a shared misreading of SPEC.md would not be caught; a perfect Haiku score makes that moot here.
- Pattern so far (A88-A101): every task with a written spec and no reference engine (shop, ledger-brief,
  ledger-fix, knex-issues, W1-W5, gx-secure-api, gx-a11y-grid) is at or near 100% for Haiku alone. The one gap
  (minisql-xl) is a wide task graded against a reference engine.

**A101, candidate 1 result (13 Dec): gx-jq is not a gap task. Haiku alone 1,952/2,008 (97.2%).**
- Haiku probe 1 (sub-agent, 28 min, 57 tool calls, 442K tokens): a jq evaluator with about 200 builtins; it
  checked itself against /usr/bin/jq on about 1,460 inputs of its own. 56 failures over 20 groups, none above 7
  (errmsg 7, gen-destructure 5, gen-mixed 4). By the rule (above 90%): dropped, no Fable probe.

**A101 verdict (13 Dec): no new gap task in four candidates.**

| candidate | answer key | Haiku alone |
|---|---|---|
| gx-jq | jq 1.7 | 1,952/2,008 (97.2%) |
| gx-secure-api | none | 171/171 |
| gx-a11y-grid | none | 382/382 |
| wk-spec (A103's plain probe) | none | 119/119 |

- Four of the six allowed candidates were built; the search stops here by the user's "few probes" rule and
  because the pattern is clear: Haiku alone reaches 97-100% on a written spec of this size, with or without a
  reference. minisql-xl (Haiku 92.0%, Fable 99.3%) stays the only measured gap task, and it is 2.2x gx-jq's
  size in checks and much wider in features.
- What this means for the goal: on tasks of the size a hackathon or a feature ticket has, Haiku is already at a
  top model's level; there is little for ECCode to add. A gap needs either much larger tasks (minisql-xl scale
  and beyond, or long multi-session work, W6), or a weaker model than Haiku (the goal names "weak/free models").
- Files: `runner/results/a101-*.grade.*`.
