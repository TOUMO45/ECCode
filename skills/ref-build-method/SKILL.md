---
name: ref-build-method
description: ECCode's path for building or changing software whose behaviour a reference decides - another implementation, an older version, a standard tool, a format the brief says to match ("where this brief is silent, X decides"). A mapper agent maps every feature and every sentence of the brief and writes a small adapter to the reference; a builder agent writes the whole product first; independent testers write hand and generated cases from the brief alone; fixer agents work in rounds; ECCode runs the cases itself against the reference (`eccode ref run`); a gate in code (`eccode ref check`) passes only on a broad case suite that agrees with the reference. `eccode ref next` tells the coordinator each next step, so its context stays small and a build that was cut can go on. Used by /eccode:ref-build.
---

# Reference-match build

When a reference decides the answers, the work is easy to check and easy to under-check. Measured on a 4,475-check SQL engine graded against SQLite (PROTOCOL A93): Claude Haiku 5.5 alone fed its runner a few hundred hand cases and scored 89.5-92.6%; Claude Fable 5.2 fed it thousands of cases, with generators, and scored 99.3%. This path makes the broad suite the rule, with a gate in code. Each part below answers a build that failed or cost too much (A93-A96): a sentence of the brief with no backticked name was never tested; the product came last, so nothing usable existed when time ran out; an agent started in the background was stopped when the lead's turn ended; one case the reference never finished hung a hand-written runner; and contexts above 100K tokens, the coordinator's above all, took four fifths of the cost of the first build that passed.

**CLI.** Use `eccode` if it is on PATH, else `node .claude/eccode/bin/eccode.js` (project install) or `node ${CLAUDE_PLUGIN_ROOT}/bin/eccode.js` (plugin). `eccode ref format` prints every file format below.

## The coordinator: `eccode ref next`, and nothing else
The coordinator's whole context is paid again after every agent it starts, so it holds nothing but a few lines per step. It never reads the brief, the map, the cases or the product. It runs one command in a loop:

`eccode ref next` (the first time with `--brief <the brief's file>`; always with the Bash tool's `timeout: 600000`) reads the files on disk, runs the cases when files changed since the last whole run, and prints the one thing to do now: the agents to start and the exact line to give each. The coordinator starts them in the foreground, with that line as the whole prompt, and runs `eccode ref next` again when they have replied, until it prints `Done`.

What `eccode ref next` decides, in code (lib/refnext.js), so no model has to:
- the step the build is at: 1 the map, 2 the adapter, 3 the builder, 4 the testers, 5 the fix rounds, 6 passed (`eccode ref status` prints it too);
- the testers' **shares**: the map's items in order, in at most 6 shares of about equal size (A, B, ...), sections kept together (`eccode ref share` lists them, `eccode ref share B` prints one);
- which shares still need a tester (thin items), at most 4 testers at once, a share at most 3 times;
- the next **fix group**: the worst items, section by section, up to 10 items or about 40 mismatches; an item two fixers in a row could not move is set aside;
- a **doubt about the reference**: when a fixer finds the reference's own answer against the brief's words it records one input (`eccode ref doubt`), and the mapper is sent to check the adapter before another fixer starts (at most 3 times in a row without an answer, 8 times in a build); after a repair every case runs again and the items set aside get their tries back;
- the **second round**, once the gate passes: fresh testers on the three shares that needed the most fixes;
- the end: the report, when the gate passes after the second round, or when no agent is left to try (the report then says what is left).

Everything the build knows is on disk (`.eccode/ref/`, the product, git), so a session that was cut, or whose context was summarised, goes on with `eccode ref next`.

## Three rules that hold the build together
1. **Nothing in the background, and never wait.** Every command and every agent runs in the foreground; several agents at once go in one message. A headless session (`claude -p`) ends with the coordinator's turn and stops whatever still runs.
2. **The coordinator's turn does not end before the build is over.** ECCode's stop gate refuses it and sends the coordinator back to `eccode ref next`.
3. **Every context stays small.** Agents read files by searches and ranges (`grep -n`, `sed -n '120,180p'`), never a whole large file; keep command output short (`| tail -30`); never print a case file or `last-run.jsonl`. Each agent's context is summarised by Claude Code before it reaches 100K tokens (`autoCompactWindow` in the agent files), because a prompt above 100K tokens costs five times as much on the cheapest models. So each agent keeps its memory on disk (the builder's `DESIGN.md`, commits, the files themselves) and reads it back after a summary. The coordinator's own window is a setting of the session, not of the plugin: for a cheap model, set `"autoCompactWindow": 100000` in settings.json (or `CLAUDE_CODE_AUTO_COMPACT_WINDOW=100000`).

## The agents
- **`ref-mapper`** writes `.eccode/ref/map.json` and `.eccode/ref/adapter.js`. The map: one item per feature, in the brief's order, each with a `probe` (a literal every case using it contains), the ids of the brief's sentences it tests (`eccode ref rules` numbers them R001, R002, ...), and `"gen": true` on about a third (the items whose input space is too wide for hand cases); every other backticked name under `notFeatures` and every other sentence under `notRules`, with a reason. The interface is features too. Check: `eccode ref check --map-only`. The adapter, 30-60 lines: `product` (the command that runs the product), `reference(input)`, `match(want, got, input)`. Nobody writes a runner: `eccode ref run` runs every case itself, each with a time limit on both sides, in parallel; a case the reference cannot answer is dropped and named; a case the product cannot finish is a mismatch.
- **`ref-builder`** writes the whole product in one pass, from a short `DESIGN.md` it writes first: every section of the brief, simplest complete version first, a few inputs per section checked with `eccode ref try`, committed as soon as it runs. From then on a working product exists at every step. `DESIGN.md` holds a checklist of the brief's sections; while it has unticked ones, `eccode ref next` sends a builder again (three at most) before any tester starts.
- **`ref-tester`** (one per share, never shown the product's source) writes hand cases (`.eccode/ref/cases/<share>-*.jsonl`, one `{"input": "..."}` per line: 3 or more per item and one per rule the item lists) and seeded generators for the `gen` items (30-60 cases per item). 3,000 to 8,000 cases in all. The cases are the target; they never change to fit the product.
- **`ref-fixer`** (one at a time, fresh each time: a new context costs less than a long one) fixes the product for a group of items, never the cases and never the adapter; reruns the cases; keeps earlier cases passing; commits. A reference answer that breaks the brief is recorded as a doubt (`eccode ref doubt '<input>' --reason '<...quotes the brief>'`), not worked around: only the mapper repairs the adapter, and says what it did with the brief's words (`eccode ref answer`).

## The gate
`eccode ref check` runs every case and passes only when every token and every rule is mapped, every item has its hand cases (3, and one per rule), every `gen` item at least 20 generated ones (2,000 or more generated in all, from 3 or more files), at most 1% of the cases are dropped, and no case disagrees with the reference. A mismatch may go to `.eccode/ref/accepted.json` only when the brief itself puts it out of scope: the reason quotes the brief word for word in double quotes; at most 1% of cases.

## The report
`.eccode/ref/ref-build-report.md`, written by the coordinator from the facts `eccode ref next` prints: how to run the product and the cases, the gate's summary line, the accepted mismatches, what is left.
