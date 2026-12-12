---
description: Build software whose behaviour a reference decides (another implementation, an older version, a standard tool, "where the brief is silent, X decides") with ECCode's reference-match path - a mapper agent maps every feature and every sentence of the brief and writes a small adapter to the reference, a builder agent writes the whole product first, independent testers write hand and generated cases, ECCode runs the cases itself against the reference, fixer agents work in rounds, and a gate in code passes only on a broad case suite agreeing with the reference. One command, `eccode ref next`, names each next step, so the coordinator stays small and a build that was cut goes on from where it stopped. No questions to the human.
argument-hint: <the brief's file, or the brief>
---

Build what this brief asks, from start to finish, without asking the user anything:

$ARGUMENTS

**The brief is a file.** If the text above is the path of a file, that file is the brief. If it is the brief itself, save it once, unchanged, as `BRIEF.md`. Do not read the brief and do not study it: the agents do.

**You are the coordinator.** Your context is the most expensive one in the build, because all of it is paid again after every agent. Keep it to a few lines per step. You do one thing, in a loop:

1. Run `eccode ref next` with the Bash tool's `timeout: 600000` (the first time: `eccode ref next --brief <the brief's file>`). It reads the build's files, runs the cases when they need a run, and prints the one thing to do now: the agents to start and the exact line to give each.
2. Do exactly that. Start each agent it names with the Agent tool: `subagent_type` is the printed name (`eccode:ref-mapper`, `eccode:ref-vetter`, `eccode:ref-builder`, `eccode:ref-tester`, `eccode:ref-fixer`; without `eccode:` in a project install), `run_in_background: false`, and the printed line as the whole prompt, with nothing added. Agents printed together go in one message.
3. When every agent has replied, go back to 1.

Go on until `eccode ref next` prints `Done`. When it asks for the report, write the report from the facts it prints, then run it once more.

**CLI.** Use `eccode` if it is on PATH, else `node .claude/eccode/bin/eccode.js` (project install) or `node ${CLAUDE_PLUGIN_ROOT}/bin/eccode.js` (plugin).

**Never:**
- read the brief, the map, a case file, the product's source or `last-run.jsonl`, or run `eccode ref worst`, `tokens` or `rules`: that is the agents' work, and it would fill your context;
- write or fix the product, the cases, the map or the adapter yourself, or add your own ideas to an agent's prompt;
- run anything in the background, or wait: every command and every agent runs in the foreground. A headless session (`claude -p`) ends with your turn and stops whatever still runs. ECCode's stop gate refuses the end of your turn until the build is over and sends you back to `eccode ref next`.

If an agent fails or replies with nothing useful, run `eccode ref next` again: it counts the tries and moves on. If your earlier work was summarised, run `eccode ref next`: everything the build knows is on disk.

Say one short line to the user per step (`map ✓`, `build ✓`, `testers A-D ✓`, `fix 3 ✓ 41 left`), nothing more.
