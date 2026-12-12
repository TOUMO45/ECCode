---
description: Build or change something small or ordinary with the least overhead - ECCode's light path (PROTOCOL A103): build, one test run, one independent review that fixes what it finds. Use `eccode route <brief file>` to see whether a task needs a heavier path.
argument-hint: <task or brief file>
---

Do this task with ECCode's light path, from start to finish, without asking the user anything:

$ARGUMENTS

**CLI.** Use `eccode` if it is on PATH, else `node .claude/eccode/bin/eccode.js` (project install) or `node ${CLAUDE_PLUGIN_ROOT}/bin/eccode.js` (plugin).

0. If the task is in a file, run `eccode route <that file>`. If it prints `ref` or `full`, stop and tell the user the command it names, with its reason, in one line.
1. **Build.** Read the whole brief once. Write the code yourself, in this session, the simplest complete version of every rule. While you write, add tests for the brief's rules: one per rule, with the brief's own examples.
2. **One test run.** Run the tests once and fix what fails. Commit (`git add -A && git commit -m "light: build"`).
3. **One review.** Start one `light-reviewer` agent (`eccode:light-reviewer` in the plugin), in the foreground, with this prompt and nothing else: `Review the work against the brief: <the brief's file, or the task text>.` It checks the brief rule by rule against the code, fixes what it finds and commits.
4. Reply in at most 5 lines: what was built, the test result, and what the review fixed.

No plan files, no slices, no gates, no second review. If the review finds the work far from the brief (it says so), tell the user that `eccode route` suggests a heavier path.
