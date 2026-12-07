---
description: Build a product from a brief when the model is weak or free (GLM, MiniMax, a small open model) - ECCode's measured weak-model path, 88 and 90 of 91 hidden tests on a web shop brief with GLM-5.3-Flash. A spec with a senior engineer's defaults, a checked design and plan, acceptance checks written from the plan by an independent agent before any code, the slices built one at a time, then one final run of the checks in a real browser and one fix pass. No questions to the human.
argument-hint: <product idea or brief>
---

Build this product with the `weak-build` skill, from start to finish, without asking the user anything:

$ARGUMENTS

**CLI.** Use `eccode` if it is on PATH, else `node .claude/eccode/bin/eccode.js` (project install) or `node ${CLAUDE_PLUGIN_ROOT}/bin/eccode.js` (plugin).

1. Write `.eccode/plan/spec.md` with the senior defaults (`eccode build defaults`), then `design.md` and `plan.json`, one at a time; after each, run `eccode build check spec|design|plan` and fix what it reports.
2. One fresh agent per slice, one after another, writes `.eccode/planned/<slice id>.json` from the plan alone (`eccode build check-format`); then `eccode build check checks`, and send each problem back to the agent that wrote that check.
3. Build the slices in plan order, one `slice-engineer` agent at a time. No builder reads `.eccode/planned/`.
4. `eccode build final-check`, one fix pass decided by the spec (fix the app, or correct a check step the spec does not support and name it), then `eccode build final-check` again.
5. Finish with the run instructions in the README and `.eccode/plan/build-report.md`, with the final check's results labelled advisory.

Show the user one line per finished step (`spec ✓ 24 criteria`, `S3 ✓ built`, `final-check 31/34`), nothing more, until the report.
