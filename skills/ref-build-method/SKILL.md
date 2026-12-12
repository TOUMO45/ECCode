---
name: ref-build-method
description: ECCode's path for building or changing software whose behaviour a reference decides - another implementation, an older version, a standard tool, a format the brief says to match ("where this brief is silent, X decides"). A map of every feature and every sentence of the brief, a small adapter to the reference, a builder agent that writes the whole product first, independent testers who write hand and generated cases from the brief alone, fixer agents in rounds, cases that ECCode runs itself against the reference (`eccode ref run`), and a gate in code (`eccode ref check`) that passes only on a broad case suite that agrees with the reference. `eccode ref status` names the step the build is at, so a build that was cut can go on. Used by /eccode:ref-build.
---

# Reference-match build

When a reference decides the answers, the work is easy to check and easy to under-check. Measured on a 4,475-check SQL engine graded against SQLite (PROTOCOL A93): Claude Haiku 5.5 alone fed its runner a few hundred hand cases and scored 89.5-92.6%; Claude Fable 5.2 fed it thousands of cases, with generators, and scored 99.3%. This path makes the broad suite the rule, with a gate in code. Each step below answers a build that failed (A93-A95): a sentence of the brief with no backticked name was never tested; the product came last, so nothing usable existed when time ran out; one long context did everything, at five times the price once a prompt passes 100K tokens; an agent started in the background was stopped when the lead's turn ended; and one case the reference never finished hung a hand-written runner, so no fix was ever made.

**CLI.** Use `eccode` if it is on PATH, else `node .claude/eccode/bin/eccode.js` (project install) or `node ${CLAUDE_PLUGIN_ROOT}/bin/eccode.js` (plugin). `eccode ref format` prints every file format below.

## Start here, every time: `eccode ref status`
It reads the files on disk and prints the step the build is at and the next thing to do. Run it first, and again after each step. If files of an earlier build are there, **go on from the step it names; never start over.** Everything the build knows is on disk (`.eccode/ref/`, the product, git), so a fresh session can always go on.

## Three rules that hold the build together
1. **Nothing in the background, and never wait.** Run every command in the foreground (give a long one the Bash tool's `timeout: 600000`). Start every agent in the foreground (the Agent tool with `run_in_background: false`) and read its report before the next step; to run several at once, put their Agent calls in one message. A headless session (`claude -p`) ends with your turn and stops whatever still runs. Never write "I will wait for it": there is nothing to wait for.
2. **Your turn does not end while the gate fails.** ECCode's stop gate refuses it and gives you the next step. Do the step.
3. **Keep every context small.** You are the coordinator: you write the map and the adapter, start agents, and run short commands. You do not write the product or read its source. Everyone (you and the agents) reads files by searches and ranges (`grep -n`, `sed -n '120,180p'`), never a whole large file; keeps command output short (`| tail -30`); never prints a case file or `last-run.jsonl`; and uses `eccode ref worst` to see what fails.

## 1. The map (`.eccode/ref/map.json`)
Read the whole brief once. Run `eccode ref tokens` (every name the brief puts in backticks) and `eccode ref rules` (every sentence of the brief, numbered R001, R002, ...). Write map.json:
- `reference`: what decides the behaviour and how the adapter calls it. Obey the brief's rules about it: if the product may not use the reference when it runs, only the adapter and the testers use it.
- `items`: one per feature, in the brief's order, each `{"id", "section", "feature", "probe", "gen", "rules"}`. `probe` is a literal that every case using the feature contains (`json_each`, `ON CONFLICT`, `%d`, `->>`). One item per function, statement form, clause, operator, flag and modifier. **The interface is features too**: how input is split, comments, empty input, the output format, how errors show; give each its items and probes.
- `rules`: the ids of the sentences the item tests. Every rule goes in some item's `rules` or in `notRules` with the reason no case can test it (it is about the build, or out of scope as the brief says). An item needs one hand case per rule it lists, so give a rule to the item that tests it most directly.
- `gen: true` on the items whose input space is too wide for hand cases (formats, dates, numbers, nested data, combinations of clauses): a quarter to a third of the items, not more.
- `notFeatures`: each token that is not a feature to test, with the reason.

Check: `eccode ref check --map-only`, and fix what it reports. Commit.

## 2. The adapter (`.eccode/ref/adapter.js`)
The only code you write to run cases, about 30-60 lines (`eccode ref format` shows it):
- `product`: the command that runs the product the way the brief says it is used; a case's input goes to its standard input;
- `reference(input)`: what the reference answers for the same input. Catch the reference's own errors and return them as part of the answer;
- `match(want, got, input)`: true when the product's output (`got.stdout`, `got.stderr`, `got.code`) agrees with the reference by the brief's rule (tolerance for numbers, what order counts, how errors compare).

**Never write a runner.** `eccode ref run` runs every case under `.eccode/ref/cases/` itself: each case with a time limit on the reference and on the product, in parallel, and it writes `last-run.jsonl`. A case the reference cannot answer (it never finishes, or it throws) is dropped and named; a case the product cannot finish is a mismatch. Check the adapter with `eccode ref try '<a small input>'` (it prints both answers and `match`), on one input that should match once the product exists and one error input. Commit.

## 3. The builder: the whole product, first
Start one fresh `ref-builder` agent with: the brief's path, map.json's path, and the reference. It writes the whole product in one pass, every section of the brief, simplest complete version first; checks a few inputs of each section with `eccode ref try`; and commits as soon as the product runs. Read its report. From now on the product is committed and runs at every step.

## 4. Testers
Split the items into at most 6 shares of about equal size, keeping each section together. Start one fresh `ref-tester` agent per share, **at most 4 in one message**, then the rest. Give each: the brief's path, map.json's path and its item ids. **Never give it the product's source, and say that it may not read it.** Each writes:
- hand cases in `.eccode/ref/cases/<share>-*.jsonl`, one `{"input": "..."}` per line: at least 3 per item and at least one per rule the item lists (a usual case; edges: empty, NULL, zero, negative, the largest value, wrong type; each error the brief names);
- for its `gen` items, a seeded generator `.eccode/ref/gen/<share>-*.js` writing `.eccode/ref/cases/gen/<share>-*.jsonl`: 30-60 cases per item, across the item's whole input space and in combinations;
- then `eccode ref check --items <its ids>` until its share has no coverage problem.

The whole suite: 3,000 to 8,000 cases. When the testers are done, run `eccode ref run | tail -12` yourself, fix or delete each dropped case it names, and commit the cases. The cases are the target; they never change to fit the product.

## 5. Fix rounds
Run `eccode ref check | tail -25`, then `eccode ref worst --limit 12`. Group the worst items by the part of the product they touch. Start one fresh `ref-fixer` agent for the first group, with its item ids and the `worst` lines for them; when it reports, the next group, one fixer at a time. Each fixer fixes the product (never the cases), reruns the cases, keeps earlier cases passing, and commits. After each fixer, run `eccode ref run | tail -12` and `eccode ref worst --limit 12` again and start the next. Start fresh fixers each round: a new context costs less than a long one. Go on until `eccode ref check` passes; a round that fixes little is still a round, and the next group may be easier.

## 6. The gate
`eccode ref check` runs every case and passes only when every token and every rule is mapped, every item has its hand cases (3, and one per rule), every `gen` item at least 20 generated ones (2,000 or more generated in all, from 3 or more files), at most 1% of the cases are dropped, and no case disagrees with the reference. A mismatch you cannot fix may go to `.eccode/ref/accepted.json` only when the brief itself puts it out of scope: the reason quotes the brief word for word in double quotes; at most 1% of cases. **Do not call the work done while the gate fails.**

## 7. A second round
When the gate passes, start 2-3 fresh `ref-tester` agents on the sections that needed the most fixes, with new seeds, combinations across sections, and edges round 1 did not try. Then fixers, and pass `eccode ref check` again.

## 8. Report
In `.eccode/ref/ref-build-report.md` and the README: how to run the product and the cases; the gate's last summary line, copied from the command's output; each accepted mismatch with the brief's words for it; what the cases do not cover.

Show the user one line per finished step (`map ✓ 240 items, 210 rules`, `adapter ✓`, `build ✓ 31 of 40 tried inputs match`, `testers ✓ 1,900 hand + 4,100 generated`, `round 2 ✓ 312 mismatches left`, `gate ✓`), nothing more, until the report.
