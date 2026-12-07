---
name: weak-build
description: ECCode's path for building a product from a brief with a weak or free model (GLM, MiniMax, a small open model) as the lead - the setup measured at 88 and 90 of 91 hidden tests on a web shop brief. A checked spec written with a senior engineer's defaults, a checked design and plan, acceptance checks written from the plan by an independent agent before any code and kept from the builders, the slices built one at a time in plan order, then one final run of those checks and one fix pass. Used by /eccode:weak-build. For a strong model use lean-build (/eccode:build), which gates every wave.
---

# Weak-model build

A weak model writes good code for one small, clearly bounded step, and loses track of a whole product. This path keeps each step small and checked by code, and supplies what a weak model leaves out: a senior engineer's defaults, and acceptance checks written by someone who has not seen the code. Every step is a rule; the checks enforce it.

**What was measured, and what was not** (PROTOCOL A72-A83 in `runner/`). On a 20-feature web shop brief graded by 91 hidden Web-Bench tests, GLM-5.3-Flash through this setup scored 88 and 90 of 91 (90 is the most the brief allows; one test contradicts it), in 2.3-2.4 hours and 3.8-4.5M tokens per build, with no human touch. The same model with no pipeline scored 72 and 58. On a second project (an HTTP pantry service, 18 hidden tests) it scored 17 and 18 of 18, but the plain model also scored 17, so the setup's added value is shown only on the shop. The senior defaults were written after reading the shop's failures. The measurements ran in ECCode's own harness, not in Claude Code; this skill is the same steps, in the same order.

**CLI.** Use `eccode` if it is on PATH, else `node .claude/eccode/bin/eccode.js` (project install) or `node ${CLAUDE_PLUGIN_ROOT}/bin/eccode.js` (plugin).

## 0. The model's settings
If the model runs through a router or proxy that lets you set them, use **temperature 0** and **streaming on**. Streaming matters on gateways that cut a reply after about two minutes: without it, long steps fail silently and are retried for hours. Temperature 0 was measured only together with the last senior default (both changed between the 79-80 runs and the 88-90 runs).

## 1. Spec (`.eccode/plan/spec.md`), with the senior defaults
Write it with the template and rules of the `lean-build` skill (step 1), and run `eccode build defaults`: apply each default where the brief is silent, fold it into the criterion it concerns (no new criterion for it), and list each one you used under `## Assumptions`. The defaults are what the shop's failed hidden tests had in common: only the right role sees a page, counts never go below zero, an order or payment is all or nothing, **the page follows the data's current state** (every counter, list and total updates at once after an action; a button is shown only while its action is valid). Check: `eccode build check spec`.

## 2. Design and plan
`.eccode/plan/design.md` and `.eccode/plan/plan.json`, with the templates of `lean-build` (steps 2 and 3). Check each: `eccode build check design`, `eccode build check plan`. In design.md, name every page element a check or a user will look for (`#cart-count`, `.order-row`): the checks below may use only names that the spec, the design or the code already contain.

## 3. Acceptance checks, from the plan, before any code
Start **one fresh agent per slice** (`senior-tester`, or a general agent), one after another, each given only `spec.md`, `design.md`, its slice from plan.json and the output of `eccode build check-format`. It writes `.eccode/planned/<slice id>.json`: data, not test code, run by ECCode's fixed runner. One slice per agent: a weak model asked for several at once stalls. Then run `eccode build check checks` and send each problem back to the agent that wrote that check: a missing or broken file, a criterion in no flow and not in `"skip"`, a selector name that nothing planned.

## 4. Build, one slice at a time
Build the slices in plan order, one `slice-engineer` agent per slice, **one at a time** (a weak model's provider often allows only two requests at once, and the measured setup was sequential). Give each its slice's criteria in the spec's words and the paths of `spec.md` and `design.md`. Each starts the app and tries its own criteria before it commits. **No builder reads `.eccode/planned/`**: say so in every brief, and do not give its path. The checks are a test of the product, not a target for it. There is no per-slice gate on this path: on the shop, gates written and run by the weak model itself cost turns and caught little.

## 5. The final check and one fix pass
1. `eccode build final-check` starts the app for each check with the check's own `start` command and runs every flow in a real browser. It writes `.eccode/plan/final-check.json`. Exit 3 means no browser: install Playwright as it says, or skip to the report and say the final check did not run.
2. For each failing flow, decide by the spec, not by the check. If the app breaks a criterion, fix the app. If the check asks for something the spec does not say (a name, a text, an order of steps), correct that step of the check and name it in the report. Never change the spec to fit the code.
3. Run `eccode build final-check` once more. Stop there: one fix pass.

These checks are **advisory**. They were written before any code from the plan alone, and on both measured projects they reported failures on products that passed every hidden test (88-90 of 91, 18 of 18). Treat a failure as a lead to look at, not as proof of a defect, and a pass as proof only of what the flow covers.

## 6. Report
Write the run instructions in the README and `.eccode/plan/build-report.md`:
- each acceptance criterion and the final-check flows that cover it, passed or failed, from `final-check.json` (not from memory);
- each check step you corrected and why the spec does not support it;
- the senior defaults and other assumptions used;
- what was not verified (criteria in `"skip"`, anything the checks do not reach).

Show the user one line per finished step (`spec ✓ 24 criteria`, `checks ✓ 10 slices`, `S3 ✓ built`, `final-check 31/34`), nothing more, until the report.
