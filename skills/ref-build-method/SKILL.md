---
name: ref-build-method
description: ECCode's path for building or changing software whose behaviour a reference decides - another implementation, an older version, a standard tool, a format the brief says to match ("where this brief is silent, X decides"). A map of every feature and every sentence of the brief, a differential runner against the reference, a builder agent that writes the whole product first, independent testers who write hand and generated cases from the brief alone, fixer agents in rounds, and a gate in code (`eccode ref check`) that passes only on a broad case suite that agrees with the reference. Used by /eccode:ref-build.
---

# Reference-match build

When a reference decides the answers, the work is easy to check and easy to under-check. Measured on a 4,475-check SQL engine graded against SQLite (PROTOCOL A93): Claude Haiku 5.5 alone fed its runner a few hundred hand cases and scored 89.5-92.6%; Claude Fable 5.2 fed it thousands of cases, with generators, and scored 99.3%. This path makes the broad suite the rule, with a gate in code. Its first version lost to Haiku alone for three reasons, and the steps below are built around them (A94): a sentence of the brief with no backticked name was never tested; the product came last, so nothing usable existed when time ran out; and one long context did everything, at five times the price once a prompt passes 100K tokens.

**CLI.** Use `eccode` if it is on PATH, else `node .claude/eccode/bin/eccode.js` (project install) or `node ${CLAUDE_PLUGIN_ROOT}/bin/eccode.js` (plugin). `eccode ref format` prints every file format below.

## Keep every context small
You are the coordinator: you write the map and the runner, start agents, and run short commands. You do not write the product or read its source. Each agent starts fresh. Everyone (you and the agents):
- reads files by searches and ranges (`grep -n`, `sed -n '120,180p'`), never a whole large file, and never re-reads a file just written;
- keeps command output short (`| tail -30`); never prints a case suite, a long log or `last-run.jsonl`;
- uses `eccode ref worst` to see what fails, not the raw results.

**Start every agent in the foreground** (the Agent tool with `run_in_background: false`) and wait for its report before the next step. To run several at once, put their Agent calls in one message. Never end your turn while an agent is working: a headless session (`claude -p`) ends with your turn and stops the agent mid-step (A94 lost a whole product this way). ECCode's hook sets this for its own agents; set it yourself for any other agent.

## 1. The map (`.eccode/ref/map.json`)
Read the whole brief once. Run `eccode ref tokens` (every name the brief puts in backticks) and `eccode ref rules` (every sentence of the brief, numbered R001, R002, ...). Write map.json:
- `reference`: what decides the behaviour and how to call it. Obey the brief's rules about it: if the product may not use the reference when it runs, only the runner and the testers use it.
- `runner`: the command that runs every case (step 2).
- `items`: one per feature, in the brief's order, each `{"id", "section", "feature", "probe", "gen", "rules"}`. `probe` is a literal that every case using the feature contains (`json_each`, `ON CONFLICT`, `%d`, `->>`). One item per function, statement form, clause, operator, flag and modifier. **The interface is features too**: how input is split, comments, empty input, the output format, how errors show; give each its items and probes.
- `rules`: the ids of the sentences the item tests. Every rule goes in some item's `rules` or in `notRules` with the reason no case can test it (it is about the build, or out of scope as the brief says). An item needs one hand case per rule it lists, so give a rule to the item that tests it most directly.
- `gen: true` on the items whose input space is too wide for hand cases (formats, dates, numbers, nested data, combinations of clauses): a quarter to a third of the items, not more.
- `notFeatures`: each token that is not a feature to test, with the reason.

Check: `eccode ref check --map-only`, and fix what it reports. Commit.

## 2. The differential runner
Write `.eccode/ref/run.js` (or the project's language) before the product. It runs every case file under `.eccode/ref/cases/` through the product and through the reference, the same way the brief says the product is used (a whole script, a whole file), compares each case by the brief's rule (tolerance for numbers, what order counts, how errors compare), and writes `.eccode/ref/last-run.jsonl`, one line per case: `{"file", "input", "match", "generated", "want", "got"}` (`want` and `got` short: the first 200 characters of each answer). Files under `.eccode/ref/cases/gen/` are generated. A product that is missing, crashes or hangs is a mismatch for that case, never a runner crash; give each case a timeout. It runs the whole suite in under 2 minutes (run cases in parallel if needed) and prints at most 10 lines: cases, mismatches, mismatches per file. Options: `--grep <text>` runs only the cases containing the text, `--out <file>` writes the records there instead.

## 3. The builder: the whole product, first
Start one fresh `ref-builder` agent with: the brief's path, map.json's path, the runner command, and the reference. It writes the whole product in one pass, every section of the brief, simplest complete version first; checks a few cases of each section against the reference as it goes; and commits as soon as the product runs. Wait for it. Then run the runner once and `eccode ref worst --limit 5` to see where it stands. From now on the product is committed and runs at every step.

## 4. Testers
Split the items into at most 6 shares of about equal size, keeping each section together. Start one fresh `ref-tester` agent per share, **at most 4 in one message**, then the rest. Give each: the brief's path, map.json's path, its item ids, the runner command and the case-file format. **Never give it the product's source, and say that it may not read it.** Each writes:
- hand cases in `.eccode/ref/cases/<share>-*.<ext>`: at least 3 per item and at least one per rule the item lists (a usual case; edges: empty, NULL, zero, negative, the largest value, wrong type; each error the brief names);
- for its `gen` items, a seeded generator `.eccode/ref/gen/<share>-*.js` writing `.eccode/ref/cases/gen/<share>-*.<ext>`: 30-60 cases per item, across the item's whole input space and in combinations;
- then `eccode ref check --items <its ids>` until its share has no coverage problem.

The whole suite: 3,000 to 8,000 cases. Run the generators once yourself and commit the cases. The cases are the target; they never change to fit the product.

## 5. Fix rounds
Run `eccode ref check`, then `eccode ref worst --limit 12`. Group the worst items by the part of the product they touch. Start one fresh `ref-fixer` agent for the first group, with its item ids and the `worst` lines for them; when it is done, the next group, one fixer at a time. Each fixer fixes the product (never the cases), reruns the runner, keeps earlier cases passing, and commits. After each round, run `eccode ref check` and `eccode ref worst` again. Start fresh fixers each round: a new context costs less than a long one.

## 6. The gate
`eccode ref check` runs the runner and passes only when every token and every rule is mapped, every item has its hand cases (3, and one per rule), every `gen` item at least 20 generated ones (2,000 or more generated in all, from 3 or more files), and no case disagrees with the reference. A mismatch you cannot fix may go to `.eccode/ref/accepted.json` only when the brief itself puts it out of scope: the reason quotes the brief word for word in double quotes; at most 1% of cases. **Do not call the work done while the gate fails.**

## 7. A second round
When the gate passes, start 2-3 fresh `ref-tester` agents on the sections that needed the most fixes, with new seeds, combinations across sections, and edges round 1 did not try. Then fixers, and pass `eccode ref check` again.

## 8. Report
In `.eccode/ref/ref-build-report.md` and the README: how to run the product and the runner; the gate's last summary line, copied from the command's output; each accepted mismatch with the brief's words for it; what the cases do not cover.

Show the user one line per finished step (`map ✓ 240 items, 210 rules`, `runner ✓`, `build ✓ 81% of 40 smoke cases`, `testers ✓ 1,900 hand + 4,100 generated`, `round 2 ✓ 312 mismatches left`, `gate ✓`), nothing more, until the report.
