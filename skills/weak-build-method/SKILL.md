---
name: weak-build-method
description: ECCode's path for building a product from a brief with a weak or free model (GLM, MiniMax, a small open model) as the lead - the setup measured at 88 and 90 of 91 hidden tests on a web shop brief. A study of the alternatives in the product's category, a checked spec written with a senior engineer's defaults and the study, a checked design and plan, acceptance checks written from the plan by an independent agent before any code and kept from the builders, the slices built one at a time in plan order, then one final run of those checks and one fix pass, and a comparison with the alternatives. Used by /eccode:weak-build. For a strong model use lean-build (/eccode:build), which gates every wave.
---

# Weak-model build

A weak model writes good code for one small, clearly bounded step, and loses track of a whole product. This path keeps each step small and checked by code, and supplies what a weak model leaves out: a senior engineer's defaults, and acceptance checks written by someone who has not seen the code. Every step is a rule; the checks enforce it.

**What was measured, and what was not** (PROTOCOL A72-A83 in `runner/`). On a 20-feature web shop brief graded by 91 hidden Web-Bench tests, GLM-5.3-Flash through this setup scored 88 and 90 of 91 (90 is the most the brief allows; one test contradicts it), in 2.3-2.4 hours and 3.8-4.5M tokens per build, with no human touch. The same model with no pipeline scored 72 and 58. On a second project (an HTTP pantry service, 18 hidden tests) it scored 17 and 18 of 18, but the plain model also scored 17, so the setup's added value is shown only on the shop. The senior defaults were written after reading the shop's failures. The measurements ran in ECCode's own harness, not in Claude Code. In Claude Code with Claude Haiku 5.5 (A88, one build each), this path scored 89 of 91 in 40 minutes and Haiku alone 88 of 91 in 8 minutes: the shop is too easy for that model to show the path's value, and a harder project is needed. This skill has the same steps in the same order, plus two that were not measured: the alternatives study (step 1) and the comparison (step 7). The study can only fill gaps where the brief is silent, so it should not cost a hidden test, but that is not yet shown.

**CLI.** Use `eccode` if it is on PATH, else `node .claude/eccode/bin/eccode.js` (project install) or `node ${CLAUDE_PLUGIN_ROOT}/bin/eccode.js` (plugin).

## 0. The model's settings
If the model runs through a router or proxy that lets you set them, use **temperature 0** and **streaming on**. Streaming matters on gateways that cut a reply after about two minutes: without it, long steps fail silently and are retried for hours. Temperature 0 was measured only together with the last senior default (both changed between the 79-80 runs and the 88-90 runs).

## 1. Study the category: the alternatives (`.eccode/plan/alternatives.md`)
Before the spec, learn what the product's users already know from other products. Start one fresh agent for this, with web search if one is available; otherwise do it yourself from what you know. Give it the brief only. It writes:
```
# Alternatives
## Compared with
- <product>: <what it is and who uses it> <link>
## Expected behaviours
- <what users of these products take for granted that the brief does not say> (<which products>)
```
- **Compared with:** 3 to 6 established products and open-source projects in the same category: what the brief's users would use instead. Put a link after each one you found by search. With no search, write `(from memory)` after the heading; never invent a link.
- **Expected behaviours:** behaviours, not features. These are what most of those products do, and the brief's users will expect without saying so: an empty list says so, a wrong input says why, a total updates when an item changes, a delete asks first. Where it helps, include the behaviours that most often go wrong in such products. Name the products that show each one.

## 2. Spec (`.eccode/plan/spec.md`), with the senior defaults and the study
Write it with the template and rules of the `lean-build` skill (step 1), and run `eccode build defaults`: apply each default where the brief is silent, fold it into the criterion it concerns (no new criterion for it), and list each one you used under `## Assumptions`. The defaults are what the shop's failed hidden tests had in common: only the right role sees a page, counts never go below zero, an order or payment is all or nothing, **the page follows the data's current state** (every counter, list and total updates at once after an action; a button is shown only while its action is valid), and **every failure the brief describes stays reachable** (a default never adds a limit that keeps the brief's own failure path from happening). Check: `eccode build check spec`.

Then use the study, and end each expected behaviour in alternatives.md with where it went:
- `-> AC<n>`: it fills a gap the brief leaves silent. It is folded into criterion n and listed under Assumptions, like a senior default.
- `-> brief`: the brief already asks for it.
- `-> enhancement`: a feature the brief does not ask for. It is **not built**; it goes to the comparison at the end.
- `-> non-goal`: the brief rules it out.

**The brief is the contract.** The study never changes a name, route, field, text, status code or rule the brief gives, and never adds a feature the brief does not ask for. Check: `eccode build check alternatives` (at least 3 products, a link or "from memory", and a valid destination for each behaviour, every `AC<n>` a criterion of the spec).

## 3. Design and plan
`.eccode/plan/design.md` and `.eccode/plan/plan.json`, with the templates of `lean-build` (steps 2 and 3). Check each: `eccode build check design`, `eccode build check plan`. In design.md, name every page element a check or a user will look for (`#cart-count`, `.order-row`): the checks below may use only names that the spec, the design or the code already contain.

## 4. Acceptance checks, from the plan, before any code
Start **one fresh agent per slice** (`senior-tester`, or a general agent), each given only `spec.md`, `design.md`, its slice from plan.json and the output of `eccode build check-format`. It writes `.eccode/planned/<slice id>.json`: data, not test code, run by ECCode's fixed runner. One slice per agent: a weak model asked for several at once stalls. **Start them in batches of up to 4 at once**: they read only the plan and write one file each, so they do not wait for each other. If a batch hits rate limits (429) or the provider allows only two requests at once, start them one after another. Then run `eccode build check checks` and send each problem back to the agent that wrote that check: a missing or broken file, a criterion in no flow and not in `"skip"`, a selector name that nothing planned.

Why batches (PROTOCOL A88-A89): in Claude Code with Haiku 5.5, twelve check writers one after another took 10 of the build's 40 minutes. Batches are not yet measured.

## 5. Build, one slice at a time
Build the slices in plan order, one `slice-engineer` agent per slice, **one at a time** (a weak model's provider often allows only two requests at once, and the measured setup was sequential). Give each its slice's criteria in the spec's words and the paths of `spec.md` and `design.md`. Each starts the app and tries its own criteria before it commits. **No builder reads `.eccode/planned/`**: say so in every brief, and do not give its path. The checks are a test of the product, not a target for it. There is no per-slice gate on this path: on the shop, gates written and run by the weak model itself cost turns and caught little.

## 6. The final check and one fix pass
1. `eccode build final-check` starts the app for each check with the check's own `start` command and runs every flow in a real browser. It writes `.eccode/plan/final-check.json`. Exit 3 means no browser: install Playwright as it says, or skip to the report and say the final check did not run.
2. For each failing flow, decide by the spec, not by the check. If the app breaks a criterion, fix the app. If the check asks for something the spec does not say (a name, a text, an order of steps), correct that step of the check and name it in the report. Never change the spec to fit the code.
3. Run `eccode build final-check` once more. Stop there: one fix pass.

These checks are **advisory**. They were written before any code from the plan alone, and on both measured projects they reported failures on products that passed every hidden test (88-90 of 91, 18 of 18). Treat a failure as a lead to look at, not as proof of a defect, and a pass as proof only of what the flow covers.

## 7. Compare the finished product with the alternatives
Start the app and look at the finished product next to the products of the study. Add two sections to `.eccode/plan/alternatives.md`:
- `## Gaps`: what users of those products get that this product does not (features, quality, security, accessibility, operations), and how far it is from them. Use the final check's results, not the plan.
- `## Suggested enhancements`: most valuable first, each as `- <enhancement>: <its value to users> (effort S|M|L)`. Include every expected behaviour marked `-> enhancement`.

Check: `eccode build check alternatives --final`. Change no code in this step.

## 8. Report
Write the run instructions in the README and `.eccode/plan/build-report.md`:
- each acceptance criterion and the final-check flows that cover it, passed or failed, from `final-check.json` (not from memory);
- each check step you corrected and why the spec does not support it;
- the senior defaults, the study's expected behaviours and other assumptions used;
- the comparison with alternatives: the gaps and the suggested enhancements;
- what was not verified (criteria in `"skip"`, anything the checks do not reach).

Show the user one line per finished step (`study ✓ 5 products, 7 behaviours`, `spec ✓ 24 criteria`, `checks ✓ 10 slices`, `S3 ✓ built`, `final-check 31/34`, `compared ✓ 6 enhancements`), nothing more, until the report.
