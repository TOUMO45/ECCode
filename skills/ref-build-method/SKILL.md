---
name: ref-build-method
description: ECCode's path for building or changing software whose behaviour a reference decides - another implementation, an older version, a standard tool, a format the brief says to match ("where this brief is silent, X decides"). A map of every feature the brief names, a differential runner against the reference, independent testers who write hand and generated cases from the brief before the build, the build part by part, and a gate in code (`eccode ref check`) that passes only on a broad case suite that agrees with the reference, then a second round of testers. Used by /eccode:ref-build.
---

# Reference-match build

When a reference decides the answers, the work is easy to check and easy to under-check. Measured on a 4,475-check SQL engine graded against SQLite (PROTOCOL A93): Claude Haiku 5.5 built a differential runner, fed it 300-460 cases it wrote by hand, stopped when they agreed, and scored 89.5% and 92.6%. Claude Fable 5.2 fed the same kind of runner 2,000-4,400 cases, organised by the brief's parts, plus generators and fuzzers, kept adding rounds after its suite passed, and scored 99.4% and 99.3%. This path makes the second way the rule: a gate in code that will not pass on a thin suite.

**CLI.** Use `eccode` if it is on PATH, else `node .claude/eccode/bin/eccode.js` (project install) or `node ${CLAUDE_PLUGIN_ROOT}/bin/eccode.js` (plugin). `eccode ref format` prints every file format below.

## 1. The map (`.eccode/ref/map.json`)
Read the whole brief. Run `eccode ref tokens`: it lists every feature-like name the brief puts in backticks (functions, keywords, operators, format codes). Write map.json:
- `reference`: what decides the behaviour and how to call it (a library, a command, a version). Obey the brief's rules about it: if the product may not use the reference when it runs, only the runner and the testers use it.
- `runner`: the command that runs every case (step 2).
- `items`: one per feature the brief names, in the brief's order, each `{"id", "section", "feature", "probe", "gen"}`. `probe` is a literal that every case using the feature contains (`json_each`, `ON CONFLICT`, `%d`, `->>`). One item per function, statement form, clause, operator, flag and modifier: `printf` is one item and each of its conversions is another.
- `gen: true` on the items whose input space is too wide for hand cases (formats, dates, numbers, nested data, combinations of clauses): at least a quarter of the items.
- `notFeatures`: each token that is not a feature to test (an example value, the product's name, something the brief puts out of scope), with the reason.

Check: `eccode ref check --map-only`, and fix what it reports.

## 2. The differential runner
Write it before the product: `.eccode/ref/run.js` (or the project's language). It runs every case file under `.eccode/ref/cases/` through the product and through the reference, compares each case by the brief's rule (its tolerance for numbers, what order counts, how errors compare), and writes `.eccode/ref/last-run.jsonl`, one line per case: `{"file", "input", "match", "generated"}`. Files under `.eccode/ref/cases/gen/` are generated (`"generated": true`). A product that is missing, crashes or hangs on a case is a mismatch for that case, never a runner crash; give each run a timeout. It must run the whole suite in a few minutes. It also prints a short summary: mismatches per case file, and the first few with both answers.

## 3. Testers, before the build
Split the items into shares of about 30, keeping each section together. For each share start one fresh `ref-tester` agent (or a general agent given `agents/ref-tester.md`'s rules), **up to 4 at once in the same message**, then the next batch. Give each: the brief's path, map.json's path, its item ids, the runner command and the case-file format. **Never give it the product's source, and say that it may not read it.** Each writes:
- hand cases in `.eccode/ref/cases/<share>-*.<ext>`: at least 3 per item (a usual case, an edge: empty, NULL, zero, negative, the largest value, wrong type; an error the brief names), more for items with many rules;
- for its `gen` items, a seeded generator `.eccode/ref/gen/<share>-*.js` that writes `.eccode/ref/cases/gen/<share>-*.<ext>`: random inputs across the item's whole input space, 50-200 cases per item, and combinations of items;
- then it runs `eccode ref check --items <its ids>` until its share has no coverage problem (mismatches are expected before the build).

Run the generators once yourself and commit the cases. The cases are the product's target; they never change to fit the product.

## 4. Build, part by part
Build the product yourself, in the brief's order, a part at a time. After each part, run the runner and fix the mismatches of that part's case files before the next. Keep earlier parts passing. Meet the brief's limits (size, time, memory) with a case at the limit, timed.

## 5. The gate
`eccode ref check` runs the runner and passes only when every token is mapped, every item has at least 3 hand cases, every `gen` item at least 20 generated ones (2,000 or more generated in all, from 3 or more files), and no case disagrees with the reference. A mismatch you cannot fix may go to `.eccode/ref/accepted.json` only when the brief itself puts it out of scope: the reason quotes the brief word for word in double quotes; at most 1% of cases. **Do not call the work done while the gate fails.** For each failure, decide by the brief and the reference, fix the product, and run the gate again.

## 6. A second round
When the gate passes, count the mismatches per section that step 4 and 5 fixed. Start 2-4 fresh `ref-tester` agents on the sections with the most (bugs cluster), with new seeds, combinations across sections, and the edges round 1 did not try. Fix what they find, then pass `eccode ref check` again.

## 7. Report
In `.eccode/ref/ref-build-report.md` and the README: how to run the product and the runner; the gate's last summary line (cases, hand and generated, items, mismatches, accepted) from the command, not from memory; each accepted mismatch and the brief's words for it; what the cases do not cover.

Show the user one line per finished step (`map ✓ 240 items`, `runner ✓`, `testers ✓ 2,400 hand + 6,000 generated`, `part 7/28 ✓`, `gate ✓ 0 mismatches`, `round 2 ✓`), nothing more, until the report.
