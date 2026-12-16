# PROTOCOL A110 (pre-registered; copy into runner/PROTOCOL.md when this branch is merged)

**Question:** on the same tasks and checker, does Qwen3 14B with ECCode score clearly higher than Qwen3 14B alone?
A110 is A109 (`runner/A109/PROTOCOL-A109.md`; closed after its wk-spec pair, see `runner/A109/RESULTS-A109.md`) with
one change: on the light path, the ECCode arm's first message carries the brief.

- **The change: the brief inline on the light path** (ECCode arm, wk-spec). The first message becomes
  `/eccode:light <the text of PROMPT.md>` instead of `/eccode:light PROMPT.md`.
  - **Why.** A109 S3's main agent never read SPEC.md. In every saved stream (14, from A105 to A109), Qwen3 14B made at
    most one read before its first write. With only the file name, that read went to PROMPT.md, and the model wrote
    `index.js` next, guessing at the rules (`runner/A109/INVESTIGATION-A109-spec-skip.md`).
  - **Both arms now start with the same brief.** The plain arm already gets this text, on stdin.
  - **The brief appears twice.** Claude Code shows a command's arguments twice, once in `<command-args>` and once in
    the expanded command. So the ECCode first message holds the brief twice, about 200 tokens more than in A109.
  - **ref-build (minisql) keeps `/eccode:ref-build PROMPT.md`.** Its coordinator must not read the brief
    (`commands/ref-build.md`): the agents read the file, and `eccode ref next --brief` takes it. Giving it the text
    would put the 11,774-character brief in the coordinator's context and add a step (save it, unchanged, as
    `BRIEF.md`).
  - **The plugin is not changed.** `/eccode:light` already takes "`<task or brief file>`".
- **First-message guard (part of the fit check, new).** On each machine, in the run's workspaces, in the model's
  environment and with the run's flags, a fake model (`runner/A110/msg-probe.js`, on a localhost port) records the
  first user message as Claude Code sends it:

  | Case | The first user message must hold | and must not hold |
  |---|---|---|
  | wk-spec, ECCode | the light path ("light path, from start to finish") and the whole brief | - |
  | minisql, ECCode | ref-build ("Build what this brief asks") and `<command-args>PROMPT.md</command-args>` | the brief's first 200 characters |
  | wk-spec, plain | the whole brief | the light path |

  The run and the guard build the ECCode message with the same function (`first_message`). The checks run under
  `strace`: a connection outside localhost stops the session, and so does any other content.
- **New record field:** `first_message`. It reads "/eccode:light + the brief's text (787 bytes)", "/eccode:ref-build
  PROMPT.md" or "PROMPT.md on stdin".
- **Reported, not a rule.** For each run, the main agent's reads before its first write
  (`runner/A109/reads-before-write.js`), and whether it read SPEC.md at all. This tests the explanation. It changes
  no verdict.
- **A109's minisql pair moves here.** A109 closed after its wk-spec pair ("no lift"). Its minisql pair (S4, S5) never
  ran. A110 runs it with the launch A109 would have used.
- **Unchanged from A109:**
  - Model, Modelfile and Ollama settings.
  - Claude Code 2.1.346, plugin `6b0699b0`, arms.
  - Package managers offline, with the offline guard.
  - Bundled skills off, with the skills guard. The Workflow tool off. `plugin-authoring` blocked, with the
    skill-call guard (`runner/A109/skill-probe.js`).
  - Tasks, caps and order.
  - Resumes: 3 after an error end, 10 after an early stop.
  - Fit room of at least 8,000 tokens and the 60% limit.
  - All other record fields, the overflow rule, and grading.
  - All rules: lift, no room, second pair, lost (platform), and void.
- **Launcher:** `runner/A110/a110-kaggle.sh`, at the commit that adds this file. Plan: `runner/A110/kaggle-plan.md`.

## Local evidence (no GPU; Claude Code 2.1.346 as user `runner`; fake Ollama from `runner/A104/dry/`)
| Test | Result |
|---|---|
| Full dry sequence from a private clone (`setup`, `check`, `fit`, `dry plain`, `dry eccode`) | Passed. Fit 9,324 / 11,817 by the fake server's count, the same as A109. Offline, skills and skill-call guards as in A109. `first-message guard: wk-spec eccode: the light path + the whole brief (4185 characters); minisql eccode: ref-build + PROMPT.md, not the brief (3755 characters); wk-spec plain: the brief (1962 characters)`. The dry ECCode run logs `first message: /eccode:light + the brief's text (787 bytes)`. Both dry runs `void false` |
| A dry `run wk-spec eccode` | The record holds `first_message: "/eccode:light + the brief's text (787 bytes)"` |
| Negative test: the light path gets the file name again (A109's launch) | `STOP: first-message guard: wk-spec eccode: BAD missing "This repository holds …SPEC.md…: the billing rules"` |
| Negative test: every route gets the brief | `STOP: first-message guard: minisql eccode: BAD missing "<command-args>PROMPT.md</command-args>", present "This repository is empty. Build …minisql…: an in-m"` |
| Side check from the A109 investigation (OpenRouter, one sample, not evidence) | With the brief inline, the model read SPEC.md before writing |
