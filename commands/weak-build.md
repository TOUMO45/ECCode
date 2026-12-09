---
description: Build a product from a brief when the model is weak or free (GLM, MiniMax, a small open model) - ECCode's measured weak-model path, 88 and 90 of 91 hidden tests on a web shop brief with GLM-5.3-Flash. A study of the alternatives in the product's category, a spec with a senior engineer's defaults, a checked design and plan, acceptance checks written from the plan by an independent agent before any code, the slices built one at a time, then one final run of the checks in a real browser, one fix pass, and a comparison with the alternatives. No questions to the human.
argument-hint: <product idea or brief>
---

Build this product with the `weak-build-method` skill, from start to finish, without asking the user anything:

$ARGUMENTS

**CLI.** Use `eccode` if it is on PATH, else `node .claude/eccode/bin/eccode.js` (project install) or `node ${CLAUDE_PLUGIN_ROOT}/bin/eccode.js` (plugin).

1. A fresh agent, with web search if available, studies the category from the brief alone and writes `.eccode/plan/alternatives.md`. It covers 3 to 6 established products and open-source projects, each linked (or the section marked "from memory"), and what their users take for granted that the brief does not say.
2. Write `.eccode/plan/spec.md` with the senior defaults (`eccode build defaults`) and the study. End each expected behaviour with where it went (`-> AC<n>`, `-> brief`, `-> enhancement`, `-> non-goal`). The study never changes what the brief says and never adds a feature. Then write `design.md` and `plan.json`, one at a time. After each file, run `eccode build check spec|alternatives|design|plan` and fix what it reports.
3. One fresh agent per slice writes `.eccode/planned/<slice id>.json` from the plan alone (`eccode build check-format`). Start them in batches of up to 4 at once; one after another only if the provider rate-limits (429) or allows two requests at once. Then run `eccode build check checks`, and send each problem back to the agent that wrote that check.
4. Build the slices in plan order, one `slice-engineer` agent at a time. No builder reads `.eccode/planned/`.
5. Run `eccode build final-check`. Do one fix pass, decided by the spec: fix the app, or correct a check step the spec does not support and name it. Then run `eccode build final-check` again.
6. Compare the finished product with the products of the study: add `## Gaps` and `## Suggested enhancements` (each `(effort S|M|L)`) to alternatives.md, then run `eccode build check alternatives --final`.
7. Finish with the run instructions in the README and `.eccode/plan/build-report.md`. Label the final check's results advisory, and include the comparison.

Show the user one line per finished step (`study ✓ 5 products`, `spec ✓ 24 criteria`, `S3 ✓ built`, `final-check 31/34`, `compared ✓ 6 enhancements`), nothing more, until the report.
