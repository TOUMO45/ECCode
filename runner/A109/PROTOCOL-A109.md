# PROTOCOL A109 (pre-registered; copy into runner/PROTOCOL.md when this branch is merged)

**Question:** on the same tasks and checker, does Qwen3 14B with ECCode score clearly higher than Qwen3 14B alone?
A109 is A108 (`runner/A108/PROTOCOL-A108.md`; stopped after S1, see `runner/A108/RESULTS-A108.md`) with one
change: the model cannot call any of Claude Code's built-in skills.

- **The change: `plugin-authoring` is blocked** (both arms). `--disallowedTools` becomes
  `WebSearch,WebFetch,Workflow,Skill(plugin-authoring)` in the runs and the fit call.
  - `Skill(plugin-authoring)` is a permission rule. The skill stays in the list the model sees, so prompts are the
    same size as in A108, but a call returns "Skill execution blocked by permission rules" and loads nothing.
  - With A108's switch (`CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1`) and `doctor`'s own setting (the model cannot invoke
    it), no built-in skill can load.
  - ECCode's skills are not touched.
- **Skill-call guard (part of the fit check, new):** on each machine, in the model's environment and with the run's
  flags, a fake model (`runner/A109/skill-probe.js`, on a localhost port) makes Claude Code call one skill per
  check:

  | Arm | Skill | Must answer |
  |---|---|---|
  | plain | `plugin-authoring` | "blocked by permission rules" |
  | plain | `update-config` | "Unknown skill" |
  | plain | `doctor` | "disable-model-invocation" |
  | ECCode | `eccode:light` | "Launching skill: eccode:light" |

  The checks run under `strace`; a connection outside localhost stops the session. So does any other answer.
- **Unchanged from A108:**
  - Model, Modelfile and Ollama settings.
  - Claude Code 2.1.346, plugin `6b0699b0`, arms.
  - Package managers offline, with the offline guard.
  - Bundled skills off, with the skills guard. The Workflow tool off.
  - Tasks, caps and order.
  - Resumes: 3 after an error end, 10 after an early stop.
  - Fit room of at least 8,000 tokens and the 60% limit.
  - Record fields, including `reported_max_input` and `server_overflow_requests`, the overflow rule, and grading.
  - All rules: lift, no room, second pair, lost (platform), and void. A connection outside localhost still voids
    a run.
- **Not changed, on purpose:** the plugin.
- **Launcher:** `runner/A109/a109-kaggle.sh` at the commit that adds this file. Plan: `runner/A109/kaggle-plan.md`.

## Local evidence (no GPU; Claude Code 2.1.346 as user `runner`; fake Ollama from `runner/A104/dry/`)
| Test | Result |
|---|---|
| A model call to `Skill plugin-authoring`, switch on, no rule | launched; the messages of the next request grew from 4,008 to 14,897 characters |
| Same, with `Skill(plugin-authoring)` disallowed | "Skill execution blocked by permission rules"; 4,008 → 4,262 characters |
| ECCode arm, same rule, `Skill eccode:light` | launches; 13,979 → 15,564 characters (+1,585, as in A108) |
| Full dry sequence from a private clone (`setup`, `check`, `fit`, `dry plain`, `dry eccode`) | passed. Fit 9,324 / 11,817 by the fake server's count, the same as A108's local fit. `skill-call guard: plain plugin-authoring: Skill execution blocked by permission rules; plain update-config: Unknown skill: update-config; plain doctor: Skill doctor cannot be used with Skill tool due to disable-model-invocation…; eccode eccode:light: Launching skill: eccode:light`. 11 `SessionStart` hooks, all exit 0. Both dry runs `void false` |
| Negative test: the rule removed | `STOP: skill-call guard: plain plugin-authoring gave "Launching skill: plugin-authoring"…` |
| Negative test: the guard's ECCode call without the plugin | `STOP: skill-call guard: eccode eccode:light gave "Unknown skill: eccode:light"…` |
