---
description: Build software whose behaviour a reference decides (another implementation, an older version, a standard tool, "where the brief is silent, X decides") with ECCode's reference-match path - a map of every feature the brief names, a differential runner, independent testers writing hand and generated cases before the build, the build part by part, and a gate in code that passes only on a broad case suite agreeing with the reference, then a second round. No questions to the human.
argument-hint: <brief>
---

Build this with the `ref-build-method` skill, from start to finish, without asking the user anything:

$ARGUMENTS

**CLI.** Use `eccode` if it is on PATH, else `node .claude/eccode/bin/eccode.js` (project install) or `node ${CLAUDE_PLUGIN_ROOT}/bin/eccode.js` (plugin).

1. Run `eccode ref tokens` and write `.eccode/ref/map.json` (`eccode ref format`): one item per feature the brief names, a `probe` each, `"gen": true` on at least a quarter, every other token under `notFeatures` with a reason. Check: `eccode ref check --map-only`.
2. Write the differential runner: every case file under `.eccode/ref/cases/` through the product and the reference, one line per case in `.eccode/ref/last-run.jsonl`.
3. Start fresh `ref-tester` agents, up to 4 at once in one message, each with a share of the items, the brief, map.json and the runner, never the product's source. They write hand cases (3 or more per item) and seeded generators for the `gen` items. Run the generators and commit the cases.
4. Build the product part by part in the brief's order; after each part, run the runner and fix that part's mismatches.
5. Run `eccode ref check` and fix until it passes. Never call the work done while it fails. Accept a mismatch only with the brief's own words.
6. A second round: 2-4 fresh `ref-tester` agents on the sections that had the most mismatches, with new seeds and combinations; fix; pass `eccode ref check` again.
7. Write `.eccode/ref/ref-build-report.md` and the README's run instructions, with the gate's last summary line as the command printed it.

Show the user one line per finished step, nothing more, until the report.
