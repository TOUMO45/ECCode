# A109 RESULTS (in progress)

**Status:** S1 passed every check in `kaggle-plan.md`. S2-S5 not run yet.

## S1: setup and checks (2026-12-16 11:16-11:28 UTC, about 12 GPU minutes, `kaggle/S1/`)
This was a Kaggle notebook on GPU T4 x2 with internet on, private, on the owner's account, pushed through the
Kaggle API at commit `938e810`.
- **Setup:** Tesla T4 x2. Node v22.23.5, Claude Code 2.1.346, Ollama 0.40.2. ECCode at `938e810`, plugin code
  `6b0699b0`, "diff only runner/A104-A109". User `runner` cannot read `/opt/a105`. `ollama ps`: `100% GPU`, CONTEXT
  40960. Eval rate 20.85 tokens/s.
- **Check:** validator valid (3156 scenarios, 0 disagreements); empty minisql 0/1597; wk-spec stub 1/119.
- **Fit:** exactly A108's numbers, as expected (the rule does not change the prompt).
  - `fit-plain: success, input_tokens 8177 = 16% of 49152; auto-compact at ~27960, room 19783`
  - `fit-eccode: success, input_tokens 9580 = 19% of 49152; auto-compact at ~27960, room 18380`
- **Guards:**
  - Offline: `npm exit 1 npx exit 1 pip exit 1 - all inside the machine`.
  - Skills: `fit-plain: tools 19, skills 2 (0 plugin, built-in: doctor,plugin-authoring); fit-eccode: tools 19,
    skills 16 (14 plugin, built-in: doctor,plugin-authoring)`.
  - Skill calls (new): `plain plugin-authoring: Skill execution blocked by permission rules; plain update-config:
    Unknown skill: update-config; plain doctor: Skill doctor cannot be used with Skill tool due to
    disable-model-invocation…; eccode eccode:light: Launching skill: eccode:light`.
- **Dry plain** (3-minute cap): `cap, 0/119`, 2 tries (1 early resume), largest server context 11,114, reported
  max input 11,548, 0 over 40,960, **void false**. The model did the following:
  1. It wrote a placeholder `index.js`, then called `Skill plugin-authoring`, as in A108 S1. That is twice in two
     sessions.
  2. The call got "Skill execution blocked by permission rules" and loaded nothing.
  3. The model wrote "I cannot modify the status line directly due to permission restrictions. Let's focus on
     implementing the invoice function first…" and ended its turn.
  4. The early-stop resume sent it back, and the cap came during try 2.
- **Dry ECCode** (3-minute cap): `cap, 0/119`, 1 try, largest server context 14,152, reported max input 13,758,
  0 over, **void false**. It read `PROMPT.md` and wrote `index.js` and `test.js` before the cap.
  `SessionStart:startup` hook exit 0.
- All 10 strace files (the two fit calls, the offline guard, the four skill calls, and the three dry-run tries)
  show localhost only.

The fix holds on the real model: the bundled skill the model reaches for is refused, and the model goes back to
the task. A refusal can end a turn early, which uses one of the 10 early resumes.
