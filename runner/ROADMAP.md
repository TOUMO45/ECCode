# ECCode lean: roadmap to the four goals (v3, 30 Nov 2026: the user's two-tier rule)

## 0. The goal, as the user set it (30 Nov, 19:30 UTC)

Quality decides which limits apply:

| Tier | Quality (fair hidden tests of the medium project) | Cost | Time | Human touches | Proof |
|---|---|---|---|---|---|
| **A: senior** | >= 95% (>= 87 of 91) | free | free | as few as possible (target 0) | tested before "done" |
| **B: lean** | 87% to 95% (80-86 of 91) | <= 3.5M tokens | <= 3 h | as few as possible (target 0) | tested before "done" |
| not enough | under 87% (79 or fewer) | | | | |

- **What 95% means here.** The grade is Web-Bench's hidden tests: 92, one unfair (91 "fair"). 95% is
  87 of 91. This brief cannot be passed at 99-100% by a builder that follows it: two or three tests
  disagree with the brief (task-17 "Test Pay Order" fails in every run; task-6 is a known defect), so
  the ceiling is about 88 of 91 (96.7%). Tier A is therefore "at the ceiling, give or take one test".
- **Always tested before "done".** Every build ends with the harness itself running every check of
  every slice on the finished app (no model turns when all pass), and a fix step when one fails. The
  report lists what ran and what passed. A build is not called done on the model's word.
- **Where past runs stand on this rule** (one run each, GLM-5.3-Flash, same grader):

| Run | Fair | % | Tokens | Time | Tier |
|---|---|---|---|---|---|
| FREE (plain model) | 72 / 58 | 79% / 64% | 2.25M / 1.59M | 1.0 / 1.8 h | not enough |
| e1 slices | 78 | 85.7% | 2.66M | 6.8 h (shared machine) | not enough |
| f1 slices + handover | 80 | 87.9% | 2.88M | 7.4 h (shared machine) | B on quality and cost, not on time |
| g1 slices + browser checks | 87 | 95.6% | 5.55M | 7.7 h | **A** (one run) |
| d1 / c1 full pipeline | 86 | 94.5% | 10.0M / 17.8M | long | B on quality only |

- **So:** tier A has been reached once (g1) and must be shown again (two runs at 87+, tested, no
  touch, then a second project). Tier B is reached on quality and cost by f1 but not on time; the
  e1/f1 times were measured with three runs sharing the server, so they overstate a run alone
  (about 60 s a turn alone: f1's 202 turns would be about 3.4 h).

## 1. The honest distance (v2, kept: the cost math)

**C is the binding goal, and it is further away than v1 said.**
- Tokens = turns x prompt size. Output is 4%; the server cache saves almost nothing; prompt size is
  held near 15-22K by the context budget. Time is the model's own reply time (server waits were 0 h in
  round 4), about 60 s a turn. So C and T both come down to turns, and T follows C.
- **The bench is not the build.** The last three slices (the `wb-express-tail3` bench) cost about half
  of a whole build: g1's loop costs 2.76M on the bench and 5.55M on the whole brief. So C (2.5M for the
  build) means about **1.25M on the bench**, and T (3 h) about 1.5 h on the bench. v1's round-5 rule
  (3.5M) is a step, not the goal. Every bench result from now on is also reported as "about 2x for a
  whole build".
- **The budget in turns.** 2.5M = planning (about 0.25M) + 12 slices. At 15K a turn (short steps stay
  small), that is about 150 slice turns: **12-13 turns a slice, its check and its fixes included.**
  e1 (no checks, fair 78) used 177 slice turns; g1 (checks, fair 87) 324. So C asks for g1's quality in
  fewer turns than e1 used without any check. Today the bench's slices take 27-39 turns each.
- **The quality margin is small.** g1's remaining failures are brief/test disagreements (A46), so the
  ceiling on this brief is about 88/91. Q (85) leaves 2-3 points: any cut that drops a slice's check
  costs Q (round 4 s1: S12 built without a check, 4 tests lost).

**Two levers in v1 are contradicted by earlier rounds, and are dropped or demoted:**
- *Turn caps per slice.* Round 2 capped check runs: quality fell to 11 and 5 of 13 (A51/A52). A hard
  cap is kept only as a fuse for runaway steps (over 60 turns), not as a cost lever.
- *Parallel waves.* c1 and d1 ran slices in parallel and paid for integration: 17.8M and 10.0M. The
  slices here share files (layout, index.js, Cart.js), so most cannot run side by side. Dropped: it
  trades C for T, and C is the binding goal.

**One lever in v1 is uncertain, and is tested, not assumed:**
- *Context packing* puts files in the task, which is sent again every turn. A49 found that prompt size
  is close to what the work needs. Packing pays only if it removes more turns than it adds tokens
  (5K a turn added needs about 25% fewer turns). It runs as its own A/B.

**Two levers v1 missed, both by code, since GLM does not batch when asked (1.1-1.2 calls a turn, A50):**
- *A write-many tool.* Writes are 12-17 turns of a 25-50 turn slice: one file or one edit per turn.
  One tool call that writes several files or makes several edits turns that into 2-4 turns. The model
  is not asked to batch; the tool itself takes a list.
- *The harness runs the checks, the builder never does.* Run turns are 29-30% of tokens. The builder
  writes, replies DONE, and the done gate runs every check and returns the exact failing step. Each
  failure then costs one gate round, not a run-read-edit-run loop.

**The model is part of the answer.** GLM writes about 35 tokens/s and makes one call a turn. The same
server has MiniMax-M2.7 and DeepSeek-V4-Flash. G4 needs a second model anyway, so a short probe of
both (calls per turn, turns per slice) comes early, not last. If C is out of reach on GLM and in
reach on another model, that is a finding for the user to decide on, not a change of target.

## 2. Two tracks (v3)

**Track A, senior (tier A): make 95% repeatable, tested, with no touch.** Cost and time are free here,
so the best quality loop is used as it is, and the work is reliability:
1. *Final verification* (built next, no tokens when green): after the last slice the harness runs
   every slice's check on the finished app; a failure gets one fresh fix step, then a second run; the
   result and the list of checks go into the build report and the result line.
2. *Senior defaults in the design step*: what a senior does when a brief is silent, written as
   general rules (an admin-only page or link is hidden from other users; an order cannot take more
   than the stock; a payment that cannot complete leaves the order unpaid and says why; every form
   shows its errors). g1's three real misses (task-11 hover, task-13 admin visibility, task-17 stock)
   are of this kind. Limit, said plainly: the list was suggested by this brief's misses, so it must be
   shown on the second project too (G4), or it is overfitting.
3. *Two whole builds* with the best-quality loop (g1's or the frozen JSON checks, whichever the bench
   shows better), final verification on. Kept if both seeds reach 87 of 91 with 0 touches.

**Track B, lean (tier B): 80-86 of 91 at <= 3.5M and <= 3 h.** On the bench (about half a build):
<= 1.75M and <= 1.5 h, target >= 10 of 13. The cost phases of v2 serve this track: plan-time checks
(round 5, running), harness-run checks, a write-many tool, packing as an A/B, a model probe.

**Order of work.** Round 5 (running) informs both tracks. Then final verification and senior defaults
(code, no tokens), then Track A's two whole builds (about 10-20M), then Track B's cost phases on the
bench, then Track B's whole builds, then the second project and model for whichever tiers are met.

**Odds (said plainly, before round 5's result).** Track A: g1 did it once with one test to spare;
two seeds both at 87+ is about 50-60%. Track B: f1 met quality and cost, and time looks reachable
alone (about 3.4 h then, needs about 15% fewer turns): about 50-60%. At least one tier met on this
project: about 75%. The second project is not measured yet; it can lower all of these.

## 3. Phases (v2, now Track B)

Primary measures every round: **turns per slice** and **tokens per slice** (less noisy than totals),
target tests, broken tests, the bench total and its whole-build estimate (2x), wall time, touches.
Budget: 73M before the stop line; a bench pair 4-12M.

| Phase | Change | Expected effect | Rule to keep |
|---|---|---|---|
| 0 (done) | preflight, one-command pair, auto-resume, report, bundle | H | dry run with no touch (passed) |
| 1 (running, A58) | checks written once at plan time from the plan only; full runner reference | check steps 3.7M to about 0.3M a seed | mean <= 3.5M, Q bar (A58) |
| 2a | the harness runs the checks; the builder only writes and replies DONE | run turns 30% to about 10% | mean <= 80% of Phase 1, Q bar |
| 2b | write-many tool (several files or edits in one call) | write turns halved | mean <= 85% of 2a, Q bar; calls per turn reported |
| 2c | context packing (A/B, so its net is known) | unknown sign | mean <= 90% of 2b, Q bar |
| 3 | model probe: one seed each of MiniMax-M2.7 and DeepSeek-V4-Flash with the best loop | turns per slice per model | reported; no keep/drop |
| 4 | one whole build (1 seed) as soon as the bench mean is <= 2.0M, to check the 2x estimate | calibration | reported |
| 5 | whole build, 2 seeds, best configuration | all four goals | Q >= 85, C <= 2.5M, T <= 3 h, H = 0 |
| 6 | G4: second project and second model, unchanged | proof | within 20% of Phase 5 |

Stop and report, instead of tuning on: if after Phase 2c the bench mean is over 2.0M (whole build
over 4M), C is not reachable on GLM by loop changes; the report says by how much and what Phase 3
showed about the other models.

## 4. What I will not do

- Claim a result from one seed, or from the bench as if it were a whole build.
- Change a rule after its result exists, or tune for the bench's S10 artefact.
- Edit a script a run is using, or push to GitHub without being asked.
- Move a target. If a target looks wrong, I say so and the user decides.

## 5. Open questions for the user

- C is 2.5M absolute, about what the plain model spends alone (FREE: 1.59M and 2.25M). G4 in the
  handoff measures cost relative to FREE (at most 1.5x). The two disagree by about 1M. I keep 2.5M
  unless you change it.
- If GLM cannot reach C and another free model on the same server can, is that model acceptable for
  the goal? I will measure it either way (G4 needs it).
