# FREE on real projects: study of the project chains

Configuration FREE: the model gets the task and two tools (shell, file editor), nothing else
(no ECCode, no rules, no plan). Provider: inference.dahl.global (free tier). Network on
(PROTOCOL A5). Fuse: 400 calls, 240 model minutes per item. Grade of record: the regrade
(PROTOCOL A8): each item's final state checked out clean and run against the suite's hidden
acceptance tests, which the model never sees.

Each suite is a chain of three items done one after another in one repository:

- **pantry**: c1 builds a Node service from an empty folder (SQLite with migrations, a
  paginated client for a fake Mealie API, unit conversion, cookable recipes, cooking),
  c2 adds a shopping list and tag filter, c3 adds expiry dates (a new migration, lots that
  expire first are cooked first).
- **planner**: c1 builds a weekly meal planner service from an empty folder, c2 adds diet
  filters and a shopping list grouped by label, c3 adds households (a new migration).

"New tests" is the item's own hidden acceptance tests. "Old tests" re-runs the earlier items'
tests after c2 or c3 (did the change break what worked?).

## Results

All 18 items ran (3 models, 2 suites, 3 items each). Tokens used on the free tier: 75.3M of 100M.

| Model | pantry c1 | pantry c2 | pantry c3 | planner c1 | planner c2 | planner c3 |
|---|---|---|---|---|---|---|
| DeepSeek V4 Flash | 9/9 | 4/4, old 9/9 | pass (2/2 checks) | 9/9 | 4/4, old 9/9 | pass (2/2 checks) |
| GLM 5.3 Flash | 9/9 | 4/4, old 9/9 | pass (2/2 checks) | 9/9 | 4/4, old 9/9 | 5/5, old 13/13 |
| MiniMax M2.7 | 8/9 | 4/4, old 8/9 | 3/5, old 7/9 (c1 only) | 9/9 | **1/4**, old 9/9 | 5/5, old 10/13 |

For c3, "old" is the c1 tests then the c2 tests (13 in planner). In pantry c3 MiniMax's c1
tests failed, so the check stopped before the c2 tests. MiniMax's pantry c3 was graded from
its patch in the benchmark record (its final state was lost before PROTOCOL A9).

"pass (2/2 checks)" = the benchmark's own grade (both hidden checks passed); the item's final
state was lost before PROTOCOL A9, so no per-test regrade exists for it.

## Why MiniMax failed (read from the hidden test output)

Every failure is something the spec states that the model's own tests did not check:

1. **A non-integer accepted as an integer.** `maxMissing=1.5` returned 200. The code uses
   `parseInt("1.5")`, which gives 1. The spec says an integer from 0 to 20.
2. **Impossible dates accepted.** `expiresOn: "2026-11-31"` was stored (201) and
   `?before=2026-02-30` returned 200. The code checks the shape with a regex, then trusts
   `new Date()`, which turns Feb 30 into Mar 2 instead of failing. It never tried an
   impossible date.
3. **A regression in c3.** After the c3 rewrite of how amounts are stored, a unit the service
   does not convert (`pinch`) comes back as `other`. c1's test for this passed before c3.
4. **A field name changed from the spec.** Planner c2 says `POST /plans` accepts
   `rules.diet`. MiniMax built `rules.diets`. The real field was ignored, so no recipe was
   ever filtered and an unknown diet was never refused (3 of 4 tests failed). Its own 10 new
   tests sent `rules.diets`, so they all passed and it reported "All 60 tests pass".

Failures 1 and 2 are the same mistake: validating the format, not the value. Failure 3 is
breaking earlier behaviour and not re-checking it. Failure 4 is testing the code against
itself instead of against the spec. All are what a senior developer guards against by habit:
use the spec's exact names, test the edges the spec names, and re-run the earlier features
after a change.

## What the models did (from the transcripts)

### DeepSeek-V4-Flash

| Item | New tests | Old tests | Graded by | Stop | Calls | Tokens | Model min | Wait min | Cut-offs | Empty | Recovered | Started server | Probed HTTP | Ran tests |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| pantry-c1 | 9/9 | — | regrade | done | 65 | 1923555 | 153 | 137 | 0 | 0 | 0 | yes | yes | yes |
| pantry-c2 | 4/4 | 9/9 | regrade | done | 25 | 721727 | 55 | 40 | 0 | 0 | 0 | no | yes | yes |
| pantry-c3 | pass | pass | bench only | done | 53 | 2832601 | 71 | 36 | 0 | 0 | 0 | no | yes | yes |
| planner-c1 | 9/9 | — | regrade (work item) | quit | 84 | 3932530 | 58 | 29 | 0 | 0 | 0 | yes | yes | yes |
| planner-c2 | 4/4 | 9/9 | regrade (work item) | done | 47 | 1746273 | 50 | 23 | 0 | 0 | 0 | no | yes | yes |
| planner-c3 | pass | pass | bench only | done | 40 | 864491 | 50 | 16 | 0 | 0 | 0 | no | yes | yes |

### GLM-5.3-Flash

| Item | New tests | Old tests | Graded by | Stop | Calls | Tokens | Model min | Wait min | Cut-offs | Empty | Recovered | Started server | Probed HTTP | Ran tests |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| pantry-c1 | 9/9 | — | regrade | done | 79 | 3380079 | 231 | 124 | 0 | 0 | 0 | yes | yes | yes |
| pantry-c2 | 4/4 | 9/9 | regrade | done | 43 | 1449040 | 57 | 21 | 0 | 0 | 0 | yes | yes | yes |
| pantry-c3 | pass | pass | bench only | done | 99 | 5731680 | 83 | 24 | 0 | 0 | 0 | yes | yes | yes |
| planner-c1 | 9/9 | — | regrade (harness final) | done | 89 | 2998760 | 57 | 13 | 2 | 0 | 0 | yes | yes | yes |
| planner-c2 | 4/4 | 9/9 | regrade (harness final) | done | 61 | 2190339 | 36 | 7 | 0 | 0 | 0 | no | yes | yes |
| planner-c3 | 5/5 | 13/13 | regrade (harness final) | done | 64 | 2019373 | 23 | 1 | 0 | 0 | 0 | yes | yes | yes |

### MiniMax-M2.7

| Item | New tests | Old tests | Graded by | Stop | Calls | Tokens | Model min | Wait min | Cut-offs | Empty | Recovered | Started server | Probed HTTP | Ran tests |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| pantry-c1 | 8/9 | — | regrade (harness final) | empty | 49 | 2939563 | 29 | 4 | 0 | 7 | 3 | yes | yes | yes |
| pantry-c2 | 4/4 | 8/9 | regrade (harness final) | empty | 64 | 4129255 | 32 | 5 | 1 | 6 | 4 | no | yes | yes |
| pantry-c3 | 3/5 | 7/9 | regrade (reconstructed) | done | 62 | 3361467 | 40 | 6 | 0 | 0 | 2 | no | yes | yes |
| planner-c1 | 9/9 | — | regrade (harness final) | done | 55 | 1818667 | 20 | 2 | 0 | 0 | 4 | yes | yes | yes |
| planner-c2 | 1/4 | 9/9 | regrade (harness final) | done | 38 | 1134494 | 8 | 1 | 0 | 0 | 0 | no | no | yes |
| planner-c3 | 5/5 | 10/13 | regrade (harness final) | done | 20 | 460619 | 4 | 0 | 0 | 0 | 0 | no | no | yes |

Behaviour columns are read from the commands the model ran: "Started server" = ran
`npm start` or the server entry file; "Probed HTTP" = sent real HTTP requests (curl, fetch,
http.get) to the running service; "Ran tests" = ran the project's own test suite.

Notes from reading the transcripts:

- **GLM 5.3 Flash** worked like a careful senior on planner c3: it backed up the development
  database before probing, started the real server against the fake Mealie, exercised every
  new endpoint with curl, then restored the database and re-ran all 135 tests. It also
  committed its own work with a message on pantry c2.
- **DeepSeek V4 Flash** finished planner c1 by deleting `node_modules`, reinstalling from the
  lock file and re-running the suite, to check a clean checkout works. It spent the most time
  waiting on the provider (281 minutes over six items).
- **MiniMax M2.7** probed its service over HTTP on its first four items and ran its tests,
  but its tests mirrored its code, so they missed the same edges the code missed. On planner
  c2, the item it failed worst, it never started the server or sent a request: it ran only
  its own tests, which used its own wrong field name. It also ended without saying DONE
  three times and needed the "no one is available" reply before it stopped. Its pantry c1 and
  c2 ended as "empty": its DONE reply was inside an unclosed `<think>` block (fixed in
  PROTOCOL A11, after those two items ran; the work itself was complete).

## Totals

| Model | Items fully passed | Tokens | Model minutes | Minutes waiting for the provider | Tool calls | Lines added |
|---|---|---|---|---|---|---|
| DeepSeek V4 Flash | 6 of 6 | 12.0M | 437 | 281 | 314 | 4,649 |
| GLM 5.3 Flash | 6 of 6 | 17.8M | 487 | 190 | 435 | 6,989 (plus 516 it committed itself, see bug 5) |
| MiniMax M2.7 | 1 of 6 (planner c1) | 13.8M | 133 | 18 | 288 | 9,244 |

MiniMax was the fastest by far (about 3 times less model time) and the least correct.
"Items fully passed" counts an item whose new tests and old tests all pass; MiniMax's planner
c3 passes its 5 new tests but carries c2's broken diet filter.

## Bugs found in ECCode's benchmark (not the models' fault)

1. `measureChange` crashes with ENOBUFS when the item installs `node_modules` (lost one chain;
   worked around in the runner, A6).
2. Leftover removal leaves an empty `node_modules`, so the hidden check skips `npm install`
   and the server cannot start (graded a 9/9 item as failed; fixed by the regrade, A8).
3. The hidden checks are CommonJS and crash in a project that sets `"type": "module"` (A9).
4. A chain's last item is never kept: the sandbox is deleted seconds after its final commit
   (A9: the runner now saves each item's final state as a ref and a bundle).
5. `measureChange` diffs against HEAD, so an item where the model commits its own work shows
   0 lines changed (GLM pantry c2: 516 lines added, recorded as 0). The grade is not affected.

## What this means for the goal

On these two projects, two of three free models already finish every item without help.
The suites are now too easy to show what ECCode adds for them. The weakest model (MiniMax)
fails on spec edges and regressions, which is exactly what GUIDED rules can target:

- copy every name and payload from the spec exactly, and write one test per spec line from it;
- test every limit and format the spec names, with values just outside it;
- after a change, re-run the earlier features' tests and probe their endpoints again.

Next: write GUIDED from these failures, run it on MiniMax, and build harder, full-stack
project suites (a UI, auth, background jobs) where the strong free models also fail.
