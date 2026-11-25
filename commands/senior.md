---
description: Turn on ECCode's senior done check for this project - every task ends with acceptance tests from an independent tester (written from the task text alone), kept and re-run at every later task, with failures triaged and sent back before the task may finish.
argument-hint: [off]
---

Turn ECCode's senior done check **$ARGUMENTS** for this project.

- To turn it on (no argument): create the empty file `.eccode/senior/enabled` with the Write tool, and add `.eccode-qa/` to `.gitignore` if it is not there. Then tell the user, in two sentences, that every task will now end with the senior check: the Stop hook asks for the `senior-tester` agent's acceptance tests, runs them with the project's tests, and sends failures back (triaged by the `senior-referee` agent) until they pass, at most four rounds per task.
- To turn it off (`off`): delete `.eccode/senior/enabled`. The kept tests in `.eccode/senior/qa/` stay, so turning it on again keeps the regression suite.

From now on, work by the `senior-method` skill.
