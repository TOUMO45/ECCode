# A110 RESULTS (in progress)

**Status:** S1 passed every check in `kaggle-plan.md`. Next: S2 (wk-spec, plain).

## S1: setup and checks (2026-12-16 15:01-15:16 UTC, about 15 GPU minutes, `kaggle/S1/`)
This was a Kaggle notebook on GPU T4 x2 with internet on, private, on the owner's account, pushed through the
Kaggle API at commit `84612bf`.
- **Setup:** Tesla T4 x2. Node v22.23.5, Claude Code 2.1.346, Ollama 0.40.2. ECCode at `84612bf`, plugin code
  `6b0699b0`, "diff only runner/A104-A110". User `runner` cannot read `/opt/a105`. `ollama ps`: `100% GPU`, CONTEXT
  40960. Eval rate 20.63 tokens/s.
- **Check:** validator valid (3156 scenarios, 0 disagreements); empty minisql 0/1597; wk-spec stub 1/119.
- **Fit:** exactly A109's numbers, as expected (the fit call does not use the first message).
  - `fit-plain: success, input_tokens 8177 = 16% of 49152; auto-compact at ~27960, room 19783`
  - `fit-eccode: success, input_tokens 9580 = 19% of 49152; auto-compact at ~27960, room 18380`
- **Guards:**
  - Offline: `npm exit 1 npx exit 1 pip exit 1 - all inside the machine`.
  - Skills: `fit-plain: tools 19, skills 2 (0 plugin, built-in: doctor,plugin-authoring); fit-eccode: tools 19,
    skills 16 (14 plugin, built-in: doctor,plugin-authoring)`.
  - Skill calls: as A109 (`plugin-authoring` blocked, `update-config` unknown, `doctor` not model-invocable,
    `eccode:light` launches).
  - First message (new): `wk-spec eccode: the light path + the whole brief (4185 characters); minisql eccode:
    ref-build + PROMPT.md, not the brief (3755 characters); wk-spec plain: the brief (1962 characters)`. These are
    the same counts as in the local test.
- **Dry plain** (3-minute cap): `cap, 0/119`, 1 try, largest server context 19,700, reported max input 9,439,
  0 over 40,960, **void false**. Main agent: `Read(SPEC.md)`, then the cap came. This time it did not call
  `plugin-authoring`.
- **Dry ECCode** (3-minute cap): `cap, 0/119`, 1 try, largest server context 22,149, reported max input 13,495,
  0 over, **void false**. The first message was `/eccode:light + the brief's text (787 bytes)`. The main agent:
  1. Called `Skill eccode:light` again, with the brief as its arguments. Claude Code answered "already loaded
     above; instructions unchanged" and loaded nothing more.
  2. Called `Read SPEC.md` and got all 24,870 characters. The cap came before it wrote anything.

  `SessionStart:startup` hook exit 0. This is the first ECCode main agent to read SPEC.md: it did not happen in any
  of the 6 ECCode streams from A105 to A109 (`runner/A109/INVESTIGATION-A109-spec-skip.md`). One dry run is not a
  result.
- All 12 strace files (the two fit calls, the offline guard, the four skill calls, the three first-message calls and
  the two dry runs) show localhost only.

The change holds on the real model. The ECCode arm's first message carries the brief, the guard proves it on the
machine, and minisql's launch is unchanged.
