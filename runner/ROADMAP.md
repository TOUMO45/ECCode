# ECCode lean: roadmap to the four goals (30 Nov 2026)

Every step of the work is judged on these four goals. A change that helps one and hurts another is
not kept unless the rule written before its run says so.

| | Goal | Target (full build of the brief) | Best so far |
|---|---|---|---|
| **Q** | Quality | fair score >= 85/91; on the bench, target >= 10/13 in each seed, nothing broken | 87 (g1), 86 (d1) |
| **C** | Cost | <= 2.5M tokens | 5.55M |
| **T** | Time | <= 3 h | 7.7 h |
| **H** | Human interaction | 0 touches: one command in, product and report out | several touches per run (restarts, key, missing tools) |

G4 of the handoff (a second project and a second model) is the proof that Q, C, T and H hold, not a
fifth goal. It comes last.

## 1. What the data says (round 4, both seeds, from the transcripts)

- **Cost is turns.** Every turn resends about 22K tokens of context. Output is 4% of the tokens. The
  server's cache saves almost nothing (0.2-0.3M of 5-6M). So tokens = turns x 22K.
- **Time is turns too.** The model's own reply time adds up to the whole run (4.0 h and 4.3 h of the
  3.7 h and 4.2 h runs; the rest overlaps). The mean is about 60 s per turn, with a long tail of replies
  that run for many minutes.
- **So C and T are one lever.** 2.5M at 22K a turn is about 115 turns for a whole build of 12 slices.
  3 h at 60 s a turn is about 180 turns. If C is met, T is met.
- **Where the turns go.** 55% of tokens are turns that only read code, 30% turns that run the app or a
  check, 13% turns that write or edit, 2-3% text. The check steps take 62-68% of the tokens, and in them
  the model read the runner's source 8-27 times a step because the context trimming dropped it.
- **Quality comes from checks.** Round 3 and round 4 s2 (a check for every slice) reached 10-11/13. s1
  of round 4 built S12 with no check and lost four comment tests. A check is worth keeping; writing it
  is what must get cheap.
- **The plan already knows what each slice needs**: `plan.json` lists each slice's files, criteria and
  the slices it depends on (`after`). The pipeline still lets the model find this out by reading.
- **The waves are serial** (12 waves of one slice) although `after` allows some slices to run side by
  side.

The gap: today a replay of the last 3 slices takes about 260 turns. The target for all 12 slices is
about 115. That is about 9 turns a slice, check included, against about 85 now. A 9x cut is not reached
by tuning words in a prompt. It needs the pipeline, not the model, to do the reading, the running and
the bookkeeping.

## 2. The strategy in one line

**The model only decides and writes. Deterministic code reads, runs, checks and remembers.**

Each idea below removes turns, and each is measured alone on the bench before it is combined.

| # | Idea | Turns it removes | Goal |
|---|---|---|---|
| 1 | **Checks written once, at plan time, from the spec and design only** (one step for all slices; no code to read; the format reference in the task). The done gate still runs them. | most of the 62-68% spent in check steps | C, T (Q kept: every slice gets a check) |
| 2 | **Context packing.** The first message of a slice step holds the slice's files from `plan.json`, the routes and tables of the slices in `after`, the project map, and the slice's check. No reading turns needed to start. | most of the 55% spent reading | C, T |
| 3 | **The builder does not run the app.** It writes, replies DONE, and the gate runs the check and returns the exact failing step. Self-run turns are refused by the note, not by force. | much of the 30% spent running | C, T |
| 4 | **Turn budget per slice with a hand-off.** About 15 turns; at the limit the step ends and one fresh fix step gets the failing step and the diff (repair decays after 2-3 tries; a fresh start is cheaper). | the long tails (S12: 50-80 turns) | C, T |
| 5 | **Output cap** of 8K tokens for normal turns (32K only when a step asks to write a large file). | the minutes-long replies | T |
| 6 | **Parallel waves** from `after` (2 slices at a time where the server admits it). | none, but wall time | T |
| 7 | **Zero-touch operation**: a preflight (sandbox, toolchain, key, model reachable), automatic resume after a server error, the report and the bundle made at the end. | human touches | H |

## 3. Phases, each with its rule written before its run

Budget: 73M left before the stop line (the runner stops at 85% of the 100M ceiling; 11.5M spent). A bench pair costs
6-12M today and should fall as the changes land.

**Phase 0: zero touch and measurement (no tokens).**
- Preflight script; auto-resume on a fatal server error (up to 3 times, from the checkpoint); one
  command that runs a bench pair, grades it, writes the side report (with the turn breakdown above) and
  bundles the code.
- Rule: the runner and plugin tests pass; a dry run of the command on a scripted model ends with a
  report and no manual step.

**Phase 1: plan-time checks (idea 1, replaces A57).** Bench `wb-express-tail3`, two seeds.
- Kept if: mean <= 3.5M, target >= 10 in each seed, nothing broken, every slice has a check.
- Expected: check steps from about 3.7M to about 0.5M a seed; mean about 2.5M.

**Phase 2: context packing and no self-run (ideas 2 and 3).** Same bench, two seeds, on top of what
Phase 1 kept.
- Kept if: mean <= 75% of Phase 1's mean, same quality bar.

**Phase 3: turn budget, output cap, parallel waves (ideas 4-6).**
- Kept if: mean tokens not above Phase 2's, wall time <= 75% of Phase 2's, same quality bar.

**Phase 4: the full build** with everything kept, two seeds of `wb-express-brief20`.
- Q: fair >= 85 in both. C: <= 2.5M mean. T: <= 3 h mean. H: 0 touches (counted and reported).
- If C lands between 2.5M and 3.5M with Q met, the next work is the slices that cost most, named from
  the side report; the target is not moved.

**Phase 5: the proof (G4).** The best configuration, unchanged, on a second model (MiniMax-M2.7 or
DeepSeek-V4-Flash, same server) and on a second project. Rule: Q, C, T, H within 20% of Phase 4.

## 4. What I will not do

- Claim a result from one seed, or from a replay as if it were a full build.
- Change a rule after its result exists, or tune the bench's S10 artefact (its code is already in the
  start; a full build does not have this).
- Edit a script a run is using, or push to GitHub without being asked.

## 5. Risks, said plainly

- Plan-time checks see no code. They can only use names the design gives. If the design is thin, the
  name check refuses them, and the builder must follow the design's names. This is also a quality gain.
- Packing files into the first message makes each turn larger. It pays only if it removes more turns
  than it adds tokens. The side report measures both.
- 2.5M for 12 slices may be out of reach for this model. If Phase 4 shows it, the report says how far
  and why, with the numbers.
- The server is free and shared. It has refused requests at capacity; time results can move with its
  load.
