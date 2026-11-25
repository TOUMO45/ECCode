# The senior done check

`/eccode:senior` turns on a done check for a project: no task finishes on the model's word.

At every stop (Claude Code's Stop hook, `scripts/hooks/senior-gate.js`):

1. **Independent tester.** If the task has no acceptance tests yet, the hook asks for the
   `senior-tester` agent. It reads only the task text (`.eccode/senior/spec.md`, one section per
   request), never the implementation, and writes black-box tests (HTTP for APIs, a real browser
   for pages) through one shared app launcher. Tests written from the task catch what tests
   written from the code repeat.
2. **Kept and re-run.** The hook moves the tests to `.eccode/senior/qa/<task>/` and runs them,
   with the project's own `npm test` and every earlier task's tests (the regression suite).
3. **Triage.** Failing tests go to the `senior-referee` agent first: a failure blocks only when it
   shows the product not doing what the task states (DEFECT); a broken or over-strict test (TEST)
   is skipped from then on. A test file that crashes, or an earlier task's file where nothing
   passes, is set aside and reported.
4. **Bounded.** At most four refusals per task, then the stop is allowed and the summary says what
   is unresolved.

The method the builder follows is the `senior-method` skill.

## Where it comes from

The same mechanism, enforced by ECCode's model-agnostic runner (`runner/lib/senior.js`, config
`senior`), was tested on Web-Bench's expressjs project (ByteDance, Apache-2.0) against the plain
model: see `runner/results/wb-pilot.study.md` and `runner/PROTOCOL.md` (A13-A19). In the runner the
tester's independence is enforced (a separate conversation); in Claude Code it rests on the
subagents' own context and prompts.
