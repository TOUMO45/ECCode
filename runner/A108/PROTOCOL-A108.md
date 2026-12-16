# PROTOCOL A108 (pre-registered; copy into runner/PROTOCOL.md when this branch is merged)

**Question:** on the same tasks and checker, does Qwen3 14B with ECCode score clearly higher than Qwen3 14B alone?
A108 is A107 (`runner/A107/PROTOCOL-A107.md`; stopped after S2, see `runner/A107/RESULTS-A107.md`) with one
change: Claude Code's own extras that can flood the context are turned off for both arms.

- **The change: bundled skills and the Workflow tool are off** (both arms).
  - **Environment:** the A104 Step 4.2 environment block gains `CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1`. In Claude
    Code 2.1.346 this removes 14 of the 16 bundled skills from what the model is offered, `update-config`
    included. `doctor` stays, but the model cannot invoke it. `plugin-authoring` stays, at about 11K characters
    if called. Plugin skills are not touched: the ECCode arm keeps its 14 `eccode:*` skills.
  - **Flags:** `--disallowedTools` becomes `WebSearch,WebFetch,Workflow`, in the runs and now also in the fit call,
    so the fit measures the prompt the runs send. With bundled skills off, 2.1.346 copies its workflow-authoring
    reference into the Workflow tool's description, which grows from about 5,600 to about 23,500 characters on
    every request. Workflow runs multi-agent scripts that its own description reserves for a user's explicit
    opt-in, which a headless run never gives. ECCode does not use it.
- **Skills guard (part of the fit check):** the init line of both fit calls must offer no built-in skill other than
  `doctor` and `plugin-authoring`, and none of the disallowed tools. Otherwise the session stops.
- **New record fields** (no change to any rule):
  - `reported_max_input`: the largest input size Ollama reported back to Claude Code. Each assistant message is
    counted once, as input + cache read + cache creation.
  - `server_overflow_requests`: how many requests reported more than 40,960 tokens. Ollama holds qwen3:14b to 40,960
    and silently drops the oldest messages of a larger request, and llama.cpp's `truncated` counter does not see
    that (A107 S2).
  - The run's log line shows both.
- **Overflow rule (new):** a run with `server_overflow_requests` above 0 keeps its score and is not void. The
  session report names it, and the next session waits for the owner's decision.
- **Unchanged from A107:**
  - Model, Modelfile and Ollama settings: window 49152, Ollama holds 40,960.
  - Claude Code 2.1.346, plugin `6b0699b0`, arms.
  - Package managers offline, with the offline guard.
  - Tasks, caps and order.
  - Resumes: 3 after an error end, 10 after an early stop, same line.
  - Fit room of at least 8,000 tokens and the 60% limit.
  - Grading.
  - All rules: lift, no room, second pair, lost (platform), and void. A connection outside localhost still voids
    a run.
- **Not changed, on purpose:** the plugin. A107 S1 showed the model reaches `node ${CLAUDE_PLUGIN_ROOT}/bin/eccode.js`
  on its third try. A108 measures the plugin as it is.
- **Launcher:** `runner/A108/a108-kaggle.sh` at the commit that adds this file. Plan: `runner/A108/kaggle-plan.md`.

## Local evidence (no GPU; Claude Code 2.1.346 as user `runner`; fake Ollama from `runner/A104/dry/`)
| Test | Result |
|---|---|
| A model call to `Skill update-config`, switch off | skill launched; the next request grew from 9,912 to 363,114 characters |
| Same, switch on | `Unknown skill: update-config`; requests 4,012 → 4,281 characters |
| ECCode arm, switch on, `Skill eccode:light` | launches; adds 1,585 characters, the same as without the switch |
| The plain fit request, with the A107 setup / the switch only / the switch + no Workflow | 49,534 / 61,593 / 37,910 characters; the fake server's count 12,216 / 15,194 / 9,324 tokens (ECCode: 14,586 / 17,687 / 11,817) |
| Full dry sequence (`setup`, `check`, `fit`, `dry plain`, `dry eccode`) | passed. Skills guard: `fit-plain: tools 19, skills 2 (0 plugin, built-in: doctor,plugin-authoring); fit-eccode: tools 19, skills 16 (14 plugin, built-in: doctor,plugin-authoring)`. 11 `SessionStart` hooks, all exit 0. Both dry runs `void false` |
| Negative test: switch removed | `STOP: skills guard: … BAD deep-research,dataviz,update-config,…` |
| Negative test: the fit call lets Workflow through | `STOP: skills guard: … BAD tool Workflow` |
| New fields on A107 S2's real stream | `reported_max_input 106437`, `server_overflow_requests 11` (Ollama's log shows those 11 prompts cut to 16,308-17,400 tokens). A107 S1 dry runs and fits: 0 over |
