# A110 RESULTS (closed)

**Status: closed on 2026-12-20, by the owner's choice, without the rerun of S3.** S1 passed every check. S2 (wk-spec,
plain) scored 0/119 at the cap. S3 (wk-spec, ECCode) scored 0/119 at the cap and is **void**: the model downloaded a
file from the internet with `curl`. **Verdict: no comparable pair.** On record, both arms scored 0/119. The network
fix goes into A111.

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

## S3: wk-spec, ECCode (2026-12-19 18:45-22:52 UTC, about 4.1 GPU hours, `kaggle/S3/`)
Commit `5a3bb31`. The kernel waited in Kaggle's queue from 18:24 to 18:45 UTC (queue time does not use quota). Setup
and fit as S1 and S2: "diff only runner/A104-A110", 100% GPU, eval rate 20.46 tokens/s, fit 8,177 / 9,580, and the
offline, skills, skill-call and first-message guards with S1's lines and counts.

`wk-spec-eccode-1: cap, 0/119 (0%), 240 min, tries 4 (error resumes 1, early resumes 2), Ollama max context 31414,
truncated 0, reported max input 29657 (over 0), void true connection outside localhost`. The first message was
`/eccode:light + the brief's text (787 bytes)`. 186 requests; 326,882 input and 113,679 output tokens; 10
compactions. Try 1 ended when the model stopped (20:44 UTC), try 2 in an error (21:56), try 3 when the model stopped
(22:32), and try 4 ran to the cap.

**Why it is void: the model reached the internet, and the download worked.**
- After six `npm install --save-dev jest` calls failed with `ENOTCACHED` (npm is set to offline mode), the main agent
  ran `curl -O https://registry.npmjs.org/jest/-/jest-29.7.0.tgz` at about 19:46 UTC. curl printed a full transfer:
  2,320 bytes.
- The trace shows the lookup through the container's DNS (`127.0.0.11:53`) and a TCP connect to `104.16.6.34:443`
  (registry.npmjs.org). The other `104.16.x.34` and `2606:4700::` lines next to it are the C library choosing a
  source address (UDP connects that send nothing), not more downloads.
- The download changed nothing: `npm install` of the file failed (`ENOTCACHED` for `@jest/core`), the agent deleted
  the file, and the final code uses no package. Later `npm install` attempts failed the same way.
- No other outside connection appears in the four run traces or the fit traces. There is no read of hidden tests.
- **The harness gap (new; present in every entry since A105).** "Offline" was npm and pip settings only
  (`npm_config_offline`, `PIP_NO_INDEX`), and the offline guard tests only npm, npx and pip. The machine itself has
  internet (Kaggle's setting), so any other tool, such as `curl`, can reach it. The network check works as designed:
  it saw the connection and voided the run. None of the five earlier measured runs (A105, A107, A109 S2 and S3, A110 S2) called `curl` or `wget`. Closing the gap means
  changing the script, so under A110's rules it belongs in a new entry.

**What the main agent did.**
- It read SPEC.md first (`reads before first write: 1 [SPEC.md]`), then wrote `index.js`. This is the A110 change at
  work: in A105-A109 no ECCode main agent read SPEC.md before writing.
- It called `Skill eccode:light-reviewer` 14 times and `Skill eccode_light_reviewer` once; each answer was "Unknown
  skill" (the reviewer is an agent, not a skill). It then called `Agent eccode:light-reviewer` twice, which worked.
- 140 tool calls in all: 35 `Write`, 31 `Edit`, 28 `Bash`, 28 `Read`, 16 `Skill`, 2 `Agent`. It rewrote `index.js`
  whole many times, once down to 25 characters, and in tries 3 and 4 it edited only its own `test.js`.

**Why it scored 0.**
- R1, the first rule of the spec, says `module.exports = { invoice }`. The final `index.js` (428 lines) has
  `module.exports = invoice`, so every hidden test finds no `invoice` and fails.
- It is not the only fault. A local copy with only that line fixed also grades 0/119 (diagnostic, not a result): it
  rejects every input with "Invalid account type", a field the spec does not have. It also invents currency rules
  (USD, EUR, GBP).

**Stream timeouts: fewer than in S2.** The server log has 11 HTTP 500s: 9 at 6m0s, 1 at 5m48s and 1 after 2.6
seconds. The stream has 9 `api_retry` events and 2 "No data arrived for more than 5 minutes" errors. That is about
one of the four hours (S2: 28 such requests, about 2.8 hours). Most writes here were smaller than S2's.

## Where the pair stands
| task | arm | score | minutes (cap 240) | tries | stop | void |
| --- | --- | --- | --- | --- | --- | --- |
| wk-spec | plain (S2) | 0/119 (0%) | 240 | 3 | cap | no |
| wk-spec | ECCode (S3) | 0/119 (0%) | 240 | 4 | cap | **yes**: connection outside localhost |

- The rules: a void run is rerun once, then reported. A run void twice stops the test. Both arms of the first
  wk-spec pair scoring 0 also stops the test.
- A rerun of S3 costs about 4.7 hours of quota (cap plus 40 minutes). It would run on the same harness, so the gap
  above stays open and a second `curl` would void it again.
- On record now: plain 0/119 (valid), ECCode 0/119 (void). The download did not change the ECCode score. wk-spec has
  now scored 0/119 in all four measured runs (A109 and A110, both arms).
- The owner chose, on 2026-12-20, to close A110 here with S3 void, without the rerun, and to carry the network fix
  into A111.

## Verdict
- **No comparable pair.** The plain run is valid at 0/119; the ECCode run is void at 0/119. Under the A104 rules this
  is neither a lift nor a measured "no lift". Skipping the rerun is a departure from the written rule ("rerun once,
  then report"), made by the owner and recorded here.
- **The A110 change did what it was for.** The ECCode main agent read SPEC.md before its first write, on the real
  model, which no ECCode main agent did in A105-A109. It did not make the code score: the final file breaks R1, and
  with R1 fixed it still scores 0.
- **wk-spec is out of reach for this model, on both arms.** All four measured runs (A109 and A110, plain and ECCode)
  scored 0/119. The next step is A111: a plain screen of easier tasks, to find two with room for a lift.
- **Two harness lessons carry into A111.** The stream idle timeout (S2) is raised to 30 minutes. The machine is not
  offline (S3): A111 must block outside traffic for the model's user, and its offline guard must prove it with a tool
  other than npm and pip.
