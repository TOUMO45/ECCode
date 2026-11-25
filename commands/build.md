---
description: Build a product from an idea or brief with ECCode's lean path - checked spec, design and plan in .eccode/plan/, one vertical slice at a time behind an independent acceptance gate, then a whole-product test, an independent code and security review with fixes, a comparison with alternatives, and a final report. No questions to the human; assumptions are written down. The fast track beside /eccode:start.
argument-hint: <product idea or brief>
---

Build this product with the `lean-build` skill, from start to finish, without asking the user anything:

$ARGUMENTS

**CLI.** Use `eccode` if it is on PATH, else `node .claude/eccode/bin/eccode.js` (project install) or `node ${CLAUDE_PLUGIN_ROOT}/bin/eccode.js` (plugin).

1. Write `.eccode/plan/spec.md`, `design.md` and `plan.json` from the skill's templates, one at a time; after each, run `eccode build check spec|design|plan` and fix what it reports.
2. Build in waves (the skill's step 4): the walking skeleton first, by you; then up to 3 slices at once, one `slice-engineer` agent each, started in the same message, each in its own worktree. Merge their branches, resolve conflicts keeping both sides, make the wave one body, then gate it: the `senior-tester` agent writes acceptance tests from the wave's criteria (give it the criteria and `.eccode/plan/spec.md`, not the code), `eccode build gate --slice <wave id>`, failures to the `senior-referee` agent first, then fix the DEFECTs. At most two fix rounds per wave.
3. Verify the whole product before calling it done (the skill's step 5): test every feature end to end and across features, have it reviewed by reviewers who did not write it (bugs, security, spec), fix the high and medium findings under the gate, and compare it with the alternatives in its category.
4. Finish with the run instructions in the README and `.eccode/plan/build-report.md`: each criterion with its gate result, the review findings fixed or open, the assumptions, and the suggested enhancements.

Show the user one line per finished step (`spec ✓ 12 criteria`, `S3 ✓ 4/4 tests`), nothing more, until the report.
