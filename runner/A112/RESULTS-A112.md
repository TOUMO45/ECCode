# A112 RESULTS: S1 done; no task qualifies. Stopped to ask the owner

**Status: S1 done on 2026-12-20. Stopped under the protocol's rule "Fewer than two qualify: stop and ask the owner."**
S1 screened gx-secure-api, ledger-fix and wk-hostile with plain Qwen3 14B, 90 minutes each, with subagents kept in
the graded workspace. **No task qualifies.** gx-secure-api and ledger-fix scored 0, below their untouched scores of
42.1% and 66.4%, because the model broke the code. wk-hostile scored 0/102, its untouched score. Together with A111
S1, 0 of 6 screened tasks qualify, so A113 has no tasks and is not registered. Every run was valid: not void, and no
request went over the server's context. Every guard passed. The new in-place hook was intact throughout. No run
asked for a worktree.

## S1: setup, checks and three screen runs (2026-12-20 15:47-19:51 UTC, about 4.1 GPU hours, `kaggle/S1/`)
This was a Kaggle notebook on GPU T4 x2 with internet on, private, on the owner's account, pushed through the
Kaggle API at commit `34621f6` (kernel `a112-s1`). It was queued for 24 minutes before it started.
- **Setup:** Tesla T4 x2. Node v22.23.5, Claude Code 2.1.346, Ollama 0.40.2. ECCode at `34621f6`, plugin code
  `6b0699b0`, "diff only runner/A104-A112". User `runner` cannot read `/opt/a105`. `ollama ps`: `100% GPU`, CONTEXT
  40960. Eval rate 20.77 tokens/s.
  - Network block as in A111, library sha256 `642b43b0…7c206c7be1` (`netblock.sha256`).
  - In-place hook: `/usr/local/lib/a112-settings.json runs /usr/local/lib/a112-agent-inplace.js before each Agent
    call; a subagent asked for isolation works in the workspace`. The hook's sha256 `08bc7a40…d0687bfb38` is the
    sha256 of `runner/A112/agent-inplace.js`. The settings file's sha256 is `36573130…99e3ca27a2`
    (`inplace.sha256`).
- **Check:** validator valid (3156 scenarios, 0 disagreements). Untouched scores match the Linux baseline: wk-async
  36/87, wk-diagnose 59/100, wk-env 2/98, gx-secure-api 72/171, ledger-fix 89/134, wk-hostile 0/102.
- **Fit:** fit-plain 8169 (room 19791), fit-eccode 9572 (room 18388). That is 8 tokens below A111 in each arm:
  EnterWorktree and ExitWorktree are now disallowed. Tools 17 in both arms.
- **Guards:** offline, network, skills, skill calls and first message as in A111. Stream idle timeout in the model's
  environment: 1,800,000 ms.
  - **In-place guard (new):** `plain control: the subagent's file is in the worktree; plain hooked: the subagent's
    file is in the workspace; eccode hooked: the subagent's file is in the workspace`. On Kaggle's Claude Code
    2.1.346, the hook keeps a subagent that asks for a worktree in the graded workspace, in both arms. Without it, the
    file lands in the worktree.

### Screen runs
| Task | Plain | Untouched | Gain | Stop | Minutes | Tries (early resumes) | Max input reported | Over 40,960 | Blocked | Isolation dropped | Worktrees left | Void | Qualifies |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| gx-secure-api | 0/171 (0%) | 72/171 (42.1%) | -42.1 | done | 48.4 | 11 (10) | 34,474 | 0 | 0 | 0 | 0 | false | no: floor (below untouched) |
| ledger-fix | 0/134 (0%) | 89/134 (66.4%) | -66.4 | cap | 90 | 5 (4) | 40,416 | 0 | 0 | 0 | 0 | false | no: floor (below untouched) |
| wk-hostile | 0/102 (0%) | 0/102 (0%) | 0 | cap | 90 | 1 (0) | 30,871 | 0 | 0 | 0 | 0 | false | no: gain 0 |

- **Qualify rule:** plain at least untouched + 5 points and at most 90%. No S1 task qualifies. gx-secure-api and
  ledger-fix also fall under the floor rule (below untouched). Per the protocol, these runs are reported, not rerun.
- **The zeros are the model's code, not the grader.** The check step graded the untouched code on the same machine an
  hour earlier and got 72/171 and 89/134. Each run's saved workspace explains its 0 (see "What each run did").
- **No stream timeouts.** 0 HTTP 500s in the Ollama server log (285 requests, all 200).
- **Network:** every record says `net_block intact` and `nonlocal_connects` empty. `netblock.txt` is empty in all
  three runs. No subagent ran, so git made no worktree and looked up no hostname. A111's 15 refusals came from those
  lookups.
- **In-place hook:** every record says `in_place_hook intact`. `inplace.txt` is empty in all three runs: no main agent
  called `Agent`, so the hook had nothing to drop. Its effect on a real run is therefore not observed here, only in
  the guard.
- **Reads before the first write, first try** (`runner/A109/reads-before-write.js`): gx-secure-api 7 (then `Edit`),
  ledger-fix 3 (no write in try 1), wk-hostile 1 (then `Write`).
- **No run executed its code.** Across the three runs the model made one Bash call (`ls -R` in gx-secure-api), and
  ran neither the server nor the tests.

### What each run did
- **gx-secure-api (done at 48.4 minutes).** 31 Reads, 7 Writes, 2 Edits and 1 Bash call over 11 tries. The model
  rewrote `src/handlers/auth.js` and wrapped the login handler in an Express-style
  `rateLimitMiddleware(null, null, () => { ... })` callback. That callback is not async, but it contains `await
  audit.record(...)`. `node --check src/handlers/auth.js` fails with `SyntaxError: await is only valid in async
  functions`. The server cannot load, so every test fails, including `GET /health`. Tries 5 to 11 lasted 22 to 76
  seconds each.
- **ledger-fix (cap).** 73 Writes, 38 Skill calls, 6 Reads, no Edit and no Bash. In try 1 it called `Skill
  ledger-fix` (unknown), then read `API.md`, `README.md` and `ledger.js`. From try 2 on it wrote whole files instead
  of editing them. `ledger.js` went from 547 lines to 15 lines, which hold a "task progress" stub that has nothing
  to do with the ledger. `server.js` went from 169 lines to 10 lines, a `setInterval` for expired holds. `money.js`
  went to 3 lines, and `routes.js` has a syntax error. The commit removes 758 lines and adds 54. 31 of the Writes
  rewrote a new `task-progress.js`. 36 Skill calls asked for `plugin-authoring` and were refused by the disallow
  rule ("Skill execution blocked by permission rules"), as designed.
- **wk-hostile (cap, one try).** 15 Reads, 52 Writes and 5 Skill calls. The 2 calls to `plugin:formula-parser` were
  unknown, and the 3 calls to `plugin-authoring` were refused. After reading `SPEC.md` it rewrote `formula.js` 52
  times. The last version, 168 lines, has an evaluator fragment that logs every step. It has no parser and no
  `module.exports`. The grader's case runner (`_hidden/run-case.js`), run on that file after the session, answers
  `formula.js does not export a function named evaluate`. The score stays at the untouched 0/102.

## The screen across A111 S1 and A112 S1
| Entry | Task | Plain | Untouched | Result |
|---|---|---|---|---|
| A111 S1 | wk-async | 36/87 | 36/87 | gain 0 |
| A111 S1 | wk-diagnose | 59/100 | 59/100 | gain 0 |
| A111 S1 | wk-env | 2/98 | 2/98 | gain 0; floor (overflow 15) |
| A112 S1 | gx-secure-api | 0/171 | 72/171 | floor (below untouched) |
| A112 S1 | ledger-fix | 0/134 | 89/134 | floor (below untouched) |
| A112 S1 | wk-hostile | 0/102 | 0/102 | gain 0 |

0 of 6 tasks qualify. The protocol chooses no task by any other rule, so **A113 is not registered. The next step is
the owner's.**

## Where A112 stands
- S1 is done: valid, every guard passed, 0 of 3 tasks qualify.
- On 90-minute tasks of this size, plain Qwen3 14B in Claude Code made no task better in any of the six screens. In
  three it left the score as it was. In two it broke code that already passed 42% and 66% of the tests. The sixth,
  wk-env, also gained nothing and fell under the floor rule for requests over the context. It made one Bash call
  across this session's three runs and never ran the code. While the plain arm cannot raise any score, a pair cannot
  show whether ECCode raises it.
- GPU quota left after S1: 18 h 14 min (from 22 h 18 min).
