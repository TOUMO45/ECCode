---
description: Build software whose behaviour a reference decides (another implementation, an older version, a standard tool, "where the brief is silent, X decides") with ECCode's reference-match path - a map of every feature and every sentence of the brief, a small adapter to the reference, a builder agent that writes the whole product first, independent testers writing hand and generated cases, cases that ECCode runs itself against the reference, fixer agents in rounds, and a gate in code that passes only on a broad case suite agreeing with the reference. A build that was cut goes on from where it stopped. No questions to the human.
argument-hint: <brief>
---

Build this with the `ref-build-method` skill, from start to finish, without asking the user anything:

$ARGUMENTS

**CLI.** Use `eccode` if it is on PATH, else `node .claude/eccode/bin/eccode.js` (project install) or `node ${CLAUDE_PLUGIN_ROOT}/bin/eccode.js` (plugin).

**First run `eccode ref status`.** It names the step the build is at and what to do next. If an earlier build's files are there, go on from that step; never start over. Run it again after each step.

You coordinate; agents do the work, each in a fresh context. Keep your own context small: search and read by ranges, keep outputs short, never print a case file or `last-run.jsonl`.

Nothing runs in the background and you never wait: every command in the foreground (a long one with the Bash tool's `timeout: 600000`), every agent in the foreground (`run_in_background: false`; several at once go in one message). A headless session (`claude -p`) ends with your turn and stops whatever still runs. ECCode's stop gate refuses the end of your turn while the gate fails and names the next step: do it.

1. Run `eccode ref tokens` and `eccode ref rules`, and write `.eccode/ref/map.json` (`eccode ref format`): one item per feature (the interface included), a `probe` each, the ids of the brief's sentences it tests in `rules`, `"gen": true` on a quarter to a third; every other token under `notFeatures` and every other rule under `notRules`, with a reason. Check: `eccode ref check --map-only`.
2. Write `.eccode/ref/adapter.js`: the product's command, `reference(input)`, `match(want, got, input)`. Never write a runner: `eccode ref run` runs the cases itself, each with a time limit. Check with `eccode ref try '<input>'`.
3. Start one `ref-builder` agent: it writes the whole product first and commits it as soon as it runs.
4. Start `ref-tester` agents (at most 6, at most 4 in one message), each with a share of the items, never the product's source: 3+ hand cases per item and one per rule (`.eccode/ref/cases/*.jsonl`, one `{"input": "..."}` per line), generators for the `gen` items; 3,000-8,000 cases in all. Then `eccode ref run | tail -12`; fix or delete each dropped case; commit the cases.
5. Fix rounds: `eccode ref check | tail -25`, `eccode ref worst --limit 12`, then fresh `ref-fixer` agents, one at a time, each on a group of the worst items; after each, `eccode ref run | tail -12` and `eccode ref worst` again; repeat until the gate passes. Never call the work done while it fails.
6. A second round: 2-3 fresh testers on the sections that needed the most fixes; fixers; pass `eccode ref check` again.
7. Write `.eccode/ref/ref-build-report.md` and the README's run instructions, with the gate's last summary line as the command printed it.

Show the user one line per finished step, nothing more, until the report.
