# A110 RESULTS (in progress)

**Status:** S1 passed every check. S2 (wk-spec, plain) scored 0/119 at the cap. Next: S3 (wk-spec, ECCode), after
the quota reset on 2026-12-19 00:00 UTC.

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

## S2: wk-spec, plain (2026-12-16 17:40-21:48 UTC, about 4.1 GPU hours, `kaggle/S2/`)
Commit `5ae6216`. Setup and fit as S1: "diff only runner/A104-A110", 100% GPU, fit 8,177 / 9,580, and the offline,
skills, skill-call and first-message guards with S1's lines and counts.

`wk-spec-plain-1: cap, 0/119 (0%), 240 min, tries 3 (error resumes 2, early resumes 0), Ollama max context 30944,
truncated 0, reported max input 25238 (over 0), void false`. The first message was the brief, on stdin. 52 requests;
156,132 input and 38,189 output tokens. The three strace files show localhost only.

**What the main agent did.**
- It read SPEC.md first (`reads before first write: 1 [SPEC.md]`), then wrote `index.js`.
- It called `Skill plugin-authoring` ("Create a mod to handle the invoice calculation logic…"). The permission rule
  blocked it, as designed.
- It called `Write` on the whole of `index.js` 14 times (two were refused) and never ran it. Six of the early writes were the same 2,694
  characters. After each of the two compactions (28,077 and 28,310 tokens before), its next write was refused with
  "File has not been read yet", so it read the file and wrote again.
- The writes grew: 2,694, then 5,534, 7,953, 8,986, 11,335 and 15,901 characters.

**Why it scored 0.**
- The final `index.js` (521 lines) starts with `require('mathjs')`. No package is installed (the runs are offline),
  so the file does not load and every test fails.
- It is not the only fault. A local copy without that line also grades 0/119 (diagnostic, not a result). Its
  `invoice` throws on a simple input ("Cannot use 'in' operator to search for 'carryIn' in undefined").

**Three of the four hours were lost to a stream timeout (new; no earlier Kaggle run hit it).**
- Claude Code ends a request when no data arrives for 5 minutes: "Request timed out. No data arrived for more than 5
  minutes… set CLAUDE_STREAM_IDLE_TIMEOUT_MS above the limit in force (300000…)".
- Ollama streams the model's thinking but not a tool call. It sends a tool call only when the call is complete.
- At about 13 tokens/s, a `Write` of more than about 4,000 tokens takes longer than 5 minutes to generate. The
  15,901-character write took 4,831 output tokens and finished in 5 min 55 s, just inside the limit.
- From 18:37 UTC, each next write was larger still, and the requests ended at 6 minutes, unanswered. The server
  log shows each such request generating for the full 6 minutes (`n_gen` up to 4,767 at 13.3 tokens/s) before the
  cancel.
- Claude Code retried each one 9 times. Tries 1 and 2 ended in that error (19:34 and 20:59 UTC); try 3 hit it again
  until the cap.
- In all, 28 requests ended this way (HTTP 500 after 6 min in the server log): about 2.8 of the 4 hours.

**For this pair.**
- The timeout is part of A110's harness. S3 (ECCode) runs with the same harness, so the pair stays like for like.
- The timeout cuts any reply longer than about 4,000 tokens. That caps how large a file the model can write in one
  call, on both arms.
- A110's rules count S2 as a valid run (not void, not lost to the platform). It is reported here as found.
