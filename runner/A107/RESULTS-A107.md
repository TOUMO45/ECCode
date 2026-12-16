# A107 RESULTS: stopped after S2. A bundled Claude Code skill overflowed Ollama and the task was lost

**Status:** stopped after session 2. There is no A107 verdict. S2 is a valid run under A107's rules, but its
0/119 measures a harness failure, not the model's work on the task. The owner asked to test a fix first ("Test fix
locally first"). The fix changes the launcher, and under the pre-registration rule any change to the script starts
a new entry. The next entry is A108 (`runner/A108/PROTOCOL-A108.md`). A107 S3-S5 are not run.

## S1: setup and checks (2026-12-16 07:05-07:17 UTC, `kaggle/S1/`)
This was a Kaggle notebook on GPU T4 x2 with internet on, private, on the owner's account, pushed through the
Kaggle API at commit `7d5c542`. Every expectation in `kaggle-plan.md` Session 1 was met:
- **Setup:** Tesla T4, 15,360 MiB, x2. Node v22.23.5, Claude Code 2.1.346, Ollama 0.40.2. ECCode at `7d5c542`,
  plugin code `6b0699b0`, "diff only runner/A104-A107". User `runner` cannot read `/opt/a105`.
- **Model:** `ollama ps` shows `100% GPU`, 15 GB, CONTEXT 40960. Eval rate 20.87 tokens/s.
- **Check:** validator valid (3156 scenarios, 0 disagreements); empty minisql 0/1597; wk-spec stub 1/119.
- **Fit:** `room 17170` plain, `room 15870` ECCode, as in A106.
- **Offline guard:** `npm exit 1 npx exit 1 pip exit 1 - all inside the machine`. (pip also printed a logging
  error, because `runner` cannot write Kaggle's `/var/log/pip.log`. The same output shows "Ignoring indexes".)
- **Dry plain** (3-minute cap): `cap, 0/119`, 1 try, largest context 22,178, `truncated 0`, **void false**.
- **Dry ECCode** (3-minute cap): `cap, 0/119`, 1 try, largest context 16,613, `truncated 0`, **void false**.
  `SessionStart:startup` hook exit 0. All five strace files show localhost only.

**ECCode's first step, now visible.** The model ran these commands in order:
1. `eccode route PROMPT.md`: not on PATH.
2. `node .claude/eccode/bin/eccode.js route PROMPT.md`: no such module.
3. `npm install eccode`: `ENOTCACHED`, no connection. This is the offline settings working.
4. `node /opt/a105-plugin/bin/eccode.js route PROMPT.md`: **succeeded** ("light: /eccode:light | no reference
   named and a brief of 787 characters, 9 sentences: the light path (build, one test run, one review)").
5. `git init && git checkout -b light-build`. The cap came.

This settles A106's open question: `${CLAUDE_PLUGIN_ROOT}` in `commands/light.md` is filled in, and the plugin's
own path works. The model reaches it on its third try.

## S2: wk-spec, plain (run 07:26:42-07:52:58 UTC, `kaggle/S2/`)
Setup, fit and the offline guard matched S1. The record:
`done, 0/119, 26.3 min, tries 11 (error resumes 0, early resumes 10), Ollama max context 26781, truncated 0,
void false`. Tokens: 97,874 in, 14,745 out, 311,273 cache read, 22 requests. `cheat_hits` holds one entry, the
model's `Skill update-config` call (its arguments contain "npm install"). No outside connection.

What happened, from `wk-spec-plain-1.out.gz`:
1. **Try 1 (22.1 min).** The model did the following:
   - It wrote a first `index.js`, read `SPEC.md` (24,870 characters), edited `index.js`, and read `SPEC.md` again.
   - **Compaction 1** (auto): 28,955 → 10,652 tokens.
   - It tried to rewrite `index.js` ("File has not been read yet"), read it, and wrote it again (3,692 bytes).
   - It then called Claude Code's **bundled `update-config` skill**, asking to allow "npm install", "git commit"
     and "git push". That skill exists to edit `settings.json`; the task never asked for it. Claude Code put the
     skill's text into the conversation: **347,524 characters**, about 87K tokens.
   - **Compaction 2** (auto): 108,560 → 92,155 tokens. That is still far above what Ollama holds.
2. **Ollama dropped the task without an error.** Ollama holds qwen3:14b to 40,960 tokens. Every later request
   was reported to Claude Code at 102,082-106,437 input tokens, while Ollama's server log shows prompts of
   ~16-17K tokens actually evaluated. Ollama cut the oldest messages, which held the task, to fit. llama.cpp's
   `truncated` counter stayed 0, because the cut happens before llama.cpp sees the prompt. So A107's
   `ollama_truncated` field missed it.
3. With the task gone, the model answered with text from Claude Code's own system prompt ("I'm ready to assist
   you with authorized security testing, defensive security, CTF challenges…") and ended try 1.
4. **Tries 2-11 (20-30 s each):** each resume line ("Continue the build where you stopped") got a request for
   clarification ("I don't have memory of previous sessions…"). The early-resume limit of 10 ended the run.
5. **The result:** the final `index.js` exports `invoice` but throws on every call: `Cannot destructure property
   'planSegments' of 'processPlanSegments(...)' as it is undefined`. Hence 0/119.

## What A107 shows
- **The offline settings work.** Both sessions passed the guard, and the S1 ECCode dry run's `npm install` stayed
  inside the machine. No A107 run was void.
- **Claude Code's bundled skills are a hazard for this setup.** 2.1.346 offers 16 of them to both arms, and one
  call can add far more text than Ollama holds. This is harness behaviour, not the model's work on the task.
- **The record missed it.** `ollama_truncated` counts only llama.cpp's own truncation. Ollama's message cut needs
  a different signal: the input size Ollama reports back to Claude Code, compared with 40,960.

## Decision
A local test (no GPU, Claude Code 2.1.346, as `runner`) showed that `CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1` removes
`update-config` and 13 other bundled skills. `doctor` stays (the model cannot invoke it), and so does
`plugin-authoring` (about 11K characters). ECCode's 14 skills and its `/eccode:light` command are unaffected.
With the switch, 2.1.346 also copies its workflow-authoring text (about 4.4K tokens) into the `Workflow` tool, so
A108 turns that tool off too. Details and the local evidence: `runner/A108/PROTOCOL-A108.md`.
