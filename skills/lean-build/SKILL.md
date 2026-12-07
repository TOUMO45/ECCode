---
name: lean-build
description: ECCode's lean path from a product idea or brief to a finished, tested app with no questions to a human - three short checked planning files (spec.md, design.md, plan.json in .eccode/plan/), then waves of vertical slices built in parallel by slice-engineer agents and integrated by the lead behind an independent acceptance gate, then a whole-product test, review and report. Used by /eccode:build. The fast track beside the full greenfield pipeline (orchestrate-greenfield) when time, tokens and human attention matter more than signed-off architecture.
---

# Lean build

Short planning, checked by code; small slices, checked by an independent tester. Every step below is a rule, not a suggestion: the checks enforce it.

## 1. Spec (`.eccode/plan/spec.md`)
Template, exactly:
```
# Spec
## Goal
<one or two sentences>
## Acceptance criteria
- AC1: <one observable behaviour>
## Non-goals
- ...
## Assumptions
- ...
```
- Every requirement in the brief becomes at least one criterion; one observable behaviour per criterion (what a user or API client sees).
- Copy every name, route, field, selector, text and status code exactly as the brief writes it.
- Nothing goes to the user as a question: what the brief leaves open becomes an assumption, chosen as a reasonable senior would.
- Apply the senior defaults (`eccode build defaults`) where the brief is silent: role-only pages, no count below zero, all-or-nothing changes of state, a page that follows the data's current state. Fold each into the criterion it concerns and list it under Assumptions.
- Check: `eccode build check spec`.

## 2. Design (`.eccode/plan/design.md`)
Sections `## Stack` (keep what the repository and the brief use), `## How it runs` (exact commands and environment variables), `## Data model`, `## Routes and pages` (one line each, naming the criteria it serves: `- POST /api/auth: login (AC7, AC8)`), `## Files`. Short. Check: `eccode build check design` (every criterion is served).

## 3. Plan (`.eccode/plan/plan.json`)
`{"slices": [{"id": "S1", "title": "...", "criteria": ["AC1"], "files": ["..."], "after": []}]}`: a walking skeleton first (the app starts and answers), then small vertical slices in build order, each working end to end; every criterion exactly once; at most 6 criteria per slice, at most 12 slices. `"after"` lists the earlier slices a slice builds on (whose data, routes, pages, login or code it uses: a detail page is after the list it opens from, anything for logged-in users after the login); slices that share neither `after` nor files are built at the same time, so be complete. Check: `eccode build check plan`.

A failing check says what to fix; fix only that and run it again.

## Stopped and started again
If `.eccode/plan/` already holds files from a stopped run, continue instead of starting over: keep each planning file whose check passes, skip each slice whose gate passes (`eccode build gate --slice <id>`), and go on from the first one that does not.

## 4. Build in waves: engineers in parallel, the lead integrates
In `plan.json` each slice names the slices it needs in `"after"`.
- **Wave 1** is the walking skeleton alone (built by you, the lead, then gated as below).
- **Next waves:** up to 3 slices at once, each in the earliest wave after the slices it names, and never in a wave with a slice that touches one of its files. Start one `slice-engineer` agent per slice **in the same message** (several Task calls at once, each with `isolation: "worktree"`), each with its slice's criteria in the spec's words, the paths of `spec.md` and `design.md`, and a port of its own to try the app on (4100, 4110, 4120: engineers on one machine must not test each other's servers). They build, check, improve and commit on their own branches, at the same time.
- **The lead merges** the wave's branches one by one (`git merge --no-ff`). On a conflict, keep the behaviour of both sides, remove every marker, commit. A slice whose merge you cannot resolve is rebuilt by you after the wave, on the merged code.
- **The lead makes the wave one body:** start the app, check every criterion of the wave and that earlier features still work, fix integration problems, unify what the engineers duplicated (shared helpers, one naming, one way of handling errors, one style).
- **The gate, once per wave:** the `senior-tester` agent writes acceptance tests for the wave's criteria (not your code), then `eccode build gate --slice <wave id>` runs them with every earlier test. Failures go to the `senior-referee` agent first; fix every DEFECT; at most two fix rounds.

## 5. Verify the whole product (before anything is called done)
1. **Whole-product test.** Start the app exactly as design.md says. Try every criterion as a user or API client would, end to end, and the journeys that cross features (sign up, log in, then what needs a login). Fix what you find. Then the `senior-tester` agent writes journey tests over the whole spec, and `eccode build gate --slice V-whole` runs them with every slice's tests.
2. **Code review.** A reviewer who did not write the code (the `technical-reviewer` and `security-reviewer` agents, with the `senior-review` skill) reviews the whole repository against the spec: bugs, security (injection, XSS, broken access control, authentication and session flaws, CSRF, missing validation, secrets in code), and missing or wrong requirements. Each finding needs a concrete failing case and the smallest fix; at most 10. They write `.eccode/plan/review.json`:
   `{"findings": [{"id": "R1", "severity": "high|medium|low", "category": "bug|security|spec|quality", "file": "...", "line": 1, "failing_case": "<input -> wrong result>", "fix": "..."}]}`. Check: `eccode build check review`.
3. **Fix.** Fix every high and medium finding with the smallest change; the `senior-tester` turns each finding's failing case into a test, and `eccode build gate --slice V-review-fixes` runs it with everything else.
4. **Compare with alternatives.** Write `.eccode/plan/alternatives.md`: `## Compared with` (the established products and open-source alternatives in the category), `## Gaps` (what their users get that this product does not, and how far it is from them), `## Suggested enhancements` (most valuable first, each as `- <enhancement>: <value> (effort S|M|L)`). Mark `## Compared with` "(from memory)" when you could not search. Check: `eccode build check alternatives --final`.

## 6. Finish
Write `.eccode/plan/build-report.md` and show it to the user:
- every acceptance criterion with its result from the gates (not from memory);
- the whole-product verification result;
- each review finding, fixed (with its test) or open;
- the assumptions made;
- the comparison with alternatives and the suggested enhancements.
