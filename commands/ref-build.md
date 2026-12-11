---
description: Build software whose behaviour a reference decides (another implementation, an older version, a standard tool, "where the brief is silent, X decides") with ECCode's reference-match path - a map of every feature and every sentence of the brief, a differential runner, a builder agent that writes the whole product first, independent testers writing hand and generated cases, fixer agents in rounds, and a gate in code that passes only on a broad case suite agreeing with the reference. No questions to the human.
argument-hint: <brief>
---

Build this with the `ref-build-method` skill, from start to finish, without asking the user anything:

$ARGUMENTS

**CLI.** Use `eccode` if it is on PATH, else `node .claude/eccode/bin/eccode.js` (project install) or `node ${CLAUDE_PLUGIN_ROOT}/bin/eccode.js` (plugin).

You coordinate; agents do the work, each in a fresh context. Keep your own context small: search and read by ranges, keep outputs short, never print a case suite or `last-run.jsonl`.

Start every agent in the foreground (the Agent tool with `run_in_background: false`) and wait for its report; to run several at once, put their Agent calls in one message. Never end your turn while an agent is working: a headless session (`claude -p`) ends with your turn and stops the agent mid-step.

1. Run `eccode ref tokens` and `eccode ref rules`, and write `.eccode/ref/map.json` (`eccode ref format`): one item per feature (the interface included), a `probe` each, the ids of the brief's sentences it tests in `rules`, `"gen": true` on a quarter to a third; every other token under `notFeatures` and every other rule under `notRules`, with a reason. Check: `eccode ref check --map-only`.
2. Write the differential runner (`--grep` and `--out` options, under 2 minutes for the whole suite, at most 10 lines of output).
3. Start one `ref-builder` agent: it writes the whole product first and commits it as soon as it runs.
4. Start `ref-tester` agents (at most 6, at most 4 in one message), each with a share of the items, never the product's source: 3+ hand cases per item and one per rule, generators for the `gen` items; 3,000-8,000 cases in all. Run the generators and commit the cases.
5. Fix rounds: `eccode ref check`, `eccode ref worst --limit 12`, then fresh `ref-fixer` agents, one at a time, each on a group of the worst items; repeat until the gate passes. Never call the work done while it fails.
6. A second round: 2-3 fresh testers on the sections that needed the most fixes; fixers; pass `eccode ref check` again.
7. Write `.eccode/ref/ref-build-report.md` and the README's run instructions, with the gate's last summary line as the command printed it.

Show the user one line per finished step, nothing more, until the report.
