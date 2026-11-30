# ECCode lean: roadmap to the four goals (v2, 30 Nov 2026, after a second review)

Every step of the work is judged on these four goals. A change that helps one and hurts another is
not kept unless the rule written before its run says so.

| | Goal | Target (full build of the brief, GLM-5.3-Flash) | Best so far |
|---|---|---|---|
| **Q** | Quality | fair score >= 85/91; on the bench, target >= 10/13 in each seed, nothing broken | 87 (g1), 86 (d1) |
| **C** | Cost | <= 2.5M tokens | 5.55M (g1, at Q); 2.66M (e1, no checks, fair 78) |
| **T** | Time | <= 3 h | 7.7 h |
| **H** | Human interaction | 0 touches: one command in, product and report out | runs needed a person (key, missing tool, restarts) |

G4 of the handoff (a second project and a second model) is the proof that Q, C, T and H hold.

## 1. The honest distance (what v1 got wrong)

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

## 2. Odds, said plainly (before round 5's result)

| Goal | Chance with this roadmap on GLM | Why |
|---|---|---|
| H | about 85% | engineering only; preflight and auto-resume already work in a dry run |
| Q | about 65% | reached before (87); the new check path is untested on a whole build; 3-point margin |
| T | about 35% | follows C; needs about 165 turns at 60 s |
| C | about 25% | needs 12-13 turns a slice with checks; today 27-39 on the bench |
| all four at once | about 15-20% | |

**It is not 95%.** No configuration has yet shown C within 2x of its target at Q. The odds move with
each measured round; the plan below is ordered so that the biggest unknowns are measured first and
cheaply.

## 3. Phases (each rule written in PROTOCOL before its run)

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
