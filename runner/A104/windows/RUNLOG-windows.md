# RUNLOG: A104 on the Windows PC

## Layout (owner's choice, 2026-12-14)
- Clone: `C:\Users\E16\eccode` (owner asked for this path; the plan's default was `eccode-qwen\eccode`).
- Working folder (plugin\, cc-home\, this RUNLOG): `C:\Users\E16\eccode-qwen`.

## Step 1. Get ECCode, pinned (2026-12-14)
### 1.1 Clone
- The plain `git clone` from GitHub failed four times: the link ran at ~13-34 KB/s and dropped every pack at
  ~11.7 MiB (`curl 56` / `curl 18`, "early EOF"), and a git pack cannot resume. The local copy at
  `w1-pilot\ECCode` (newest commit 9ae5f19, 19 Nov) shares no commits with the branch, so it saved nothing.
- Fix: cloned `w1-pilot\ECCode` locally with `-c core.autocrlf=false`, set `origin` to
  `https://github.com/TOUMO45/ECCode.git`, listed the branch's 157 commits via the GitHub API, and fetched them
  oldest first in steps of 10-20 commits by SHA (each pack small enough to get through). All 157 fetched.
- `core.autocrlf` = false.
- Line endings: `git ls-files --eol | grep -c "w/crlf"` = **1**, not 0. The one file is
  `runner/suites/wk-env/c01/fixture/scripts/ingest.sh`, flagged `i/crlf`: the CRLF is in the committed blob itself
  (same on Linux), not a checkout conversion, so a re-clone would not change it. wk-env is not a suite in this test.
  All other 3,543 tracked files are LF on disk.

### 1.2 Branch
- `git fetch origin local/qwen3-14b-A104` + `git switch local/qwen3-14b-A104` (no `switch -c`).
- HEAD = `191c42b34f551adb4c0c706a134ffda0bd8dfede`. `git log --oneline 6b0699b0..HEAD`:
  191c42b, 9920874, 68f4ab9, 00c3e5d, 29b8718 (all A104 plan/runlog commits).
- `git diff --stat 6b0699b0 HEAD`: 4 files, all under `runner/A104/` (RUNLOG-linux.md, dry/fake-ollama.js,
  dry/run-arm.sh, qwen3-14b-test-plan.md). Nothing outside it. **PASS**: plugin code is exactly 6b0699b0's.

### 1.3 npm test (Node v22.23.5, Git Bash, 2026-12-14). Log: `eccode-qwen\npm-test.log`
- 1,900 tests: **1,706 pass, 89 fail, 105 skipped**, 2,626 s (~44 min). Linux baseline: 1,833 / 1 / 66, ~11 min.
- The Linux failure (#800, gf-iso-sandbox A1 canary) is `ok # SKIP no kernel isolation on this machine` here.
- Python: `python` is only the Microsoft Store alias (not installed); `py --version` = Python 3.14.4 (launcher).
  Relevant to Step 0.6 (wk-spec validate.js step 5) - not yet checked which name it calls.
- Two failures hit the Step 1.3 STOP rule (hooks / the eccode CLI). Reported to the owner, who decided (2026-12-14):
  fix the first, record the second as a known risk, record the rest as Windows environment failures, go on.

#### Fixed: `refrun.test.js:152` (`eccode ref run`, legacy runner time limit) - commit `60bf51f` (local, not pushed)
- Cause: `lib/refrun.js` runLegacy killed the timed-out runner with `process.kill(-pid)` (a process-group kill).
  Windows has no process groups: the call threw, the catch swallowed it, the runner ran to its end (30.4 s vs 1 s).
- Fix: new `killTree(pid)`: on win32 `taskkill /PID <pid> /T /F`; Linux/macOS keep `process.kill(-pid, 'SIGKILL')`.
- New test `refrun.test.js` "a timed-out runner is stopped with everything it started": runner
  `node -e "setTimeout(() => {}, 30000)"` (grandchild via sh, holds the pipe open) under a 1 s limit: must end
  < 5 s with code 124. Windows: **passes in 1.15 s**; the old :152 test passes in 1.21 s.
- Rerun (refrun + gf-hidden together, log `npm-test-rerun.log`): 18 tests, 13 pass, 3 fail, 2 skip. Fails:
  gf-hidden:80 (known risk below), gf-hidden:95 (symlink EPERM, environment) and refrun:96 (`--items/--grep`
  "1 mismatch": its product has a 700 ms limit; it passed in the full run). refrun.test.js alone, twice: **9/9 pass
  both times** -> refrun:96 is a timing flake under parallel load, not caused by the fix (which only touches the
  legacy-runner path; :96 uses the adapter path).
- **Deviation from plan Step 1.2:** the plugin code is no longer exactly 6b0699b0's: `git diff --stat 6b0699b0 HEAD`
  now also lists `lib/refrun.js` (+8/-1) and `tests/refrun.test.js` (+10). Owner-approved. Both arms are equal
  anyway: the plain arm does not load the plugin.

#### Known risk, not changed: `gf-hidden.test.js:80` (PreToolUse hook, hidden-path guard I6)
- On Windows the hook does not deny `Bash "cat accept*/x.py"` (returns null): a wildcard (glob-prefix) path to the
  hidden acceptance dir bypasses the guard. Absolute, relative, `../` and `cd` forms in the same test are denied.
- Scope: guards the full-build (gf) flow's `acceptance-hidden` dir. This test uses /eccode:light (wk-spec) and
  /eccode:ref-build (minisql-xl), and the plugin copy (Step 1.4) never contains the hidden tests or graders.
  Recorded for the report; owner decided not to change it now.

#### The other 87 failures: Windows environment failures, no code changes (owner's decision)
| Cause | Tests | Where |
|---|---|---|
| Symlink creation refused (`EPERM`, no Developer Mode / admin): test setup cannot make the link | 16 | gf-flow:91, gf-hidden:95, gf-iso-commit:88, gf-iso-guards:66/74, gf-permissions:144/151, gf-review-s2-c2:107/116, gf-review-s2-d2:83, gf-review:259, gf-runner-copy:102/137, gf-stages:58, guard-a53:30, pilot:1108 |
| gf runner wrapper never reports (GF-RUN-2; cmd: "La syntaxe du nom de fichier ... est incorrecte") | 31 | gf-runner-copy x17, gf-review-s2-h2 x6, gf-review-s2-f2 x3, gf-review-s2-i2:77, gf-runner:151/169/177/188 |
| gf-iso git commit/merge guards (POSIX file kinds: hard link, fifo; git output parsing `reading 'trim'`; fsmonitor/include config) | 23 | gf-iso-commit x8, gf-iso-guards x15 |
| `/proc/self/root` paths (Linux only) | 4 | gf-review-s2-d2:45 x4 |
| Transcript dir name with a drive colon (`C:-p-x`) | 4 | gf-usage:36/40/61/79 |
| No `python` (Store alias only) | 2 | hb3-mealie-setup:164, codebase:127 |
| Network: `git clone` of mealie from GitHub (slow link) | 2 | pilot:577/897 |
| Linux path in expected command (`/x/mealie/.venv/bin/python`) | 1 | phase2-hb:21 |
| Single others (sandbox dir not removed; engine suite; `.venv` symlink; symlinked artifact bypass) | 4 | bench-resume:58, bench:277, worktree:15, gf-audit:45 |
| **Total** | **87** | |
Judged (by test file and error, not by tracing every call): none of these is in `eccode route`, `eccode ref next` or the light/ref-build path the arms use (gf = the cloud
runner's group flow; pilot/bench/hb = benchmark harness).

## Step 0 (partial, found during Step 1)
- 0.1 System Node is v24.15.0, not 22.x: STOP rule hit, asked the owner. Owner's choice: portable Node 22 in the
  working folder, used only for A104. Version v22.23.5 (same as the Linux baseline), win-x64 zip from nodejs.org,
  checked against SHASUMS256.txt.
  SHA-256 4a191082e9706866830379d577d2cc8a50c776fcd9436a8d061b063ed0d9a0e3 = SHASUMS256.txt. Unpacked to
  `eccode-qwen\node-v22.23.5-win-x64\`, put first on PATH per command (system PATH unchanged).
  `node --version` v22.23.5, npm 10.9.9.
- 0.2 `node:sqlite` SQLite version = **3.54.1** (matches minisql-xl's oracle).
- git 2.54.0.windows.1. Ollama installed at `%LOCALAPPDATA%\Programs\Ollama\ollama.exe`.

### 1.4 Plugin copy (2026-12-14)
- Made exactly as `runner/scripts/cc-build.sh` lines 66-68: `.claude-plugin agents bin commands hooks lib schemas
  scripts skills templates package.json` -> `eccode-qwen\plugin\`, `runner\lib` -> `plugin\runner\lib`.
- `diff -rq` of lib/ and runner/lib/ against the clone: identical. No hidden tests, `_reference` or `validate.js`
  in the copy (only `lib/greenfield/hidden.js`, the guard code itself).
- `plugin\plugin.commit`: line 1 `60bf51ff12ca7e87fc8158ce0945c02879162c6e` (not dirty); line 2
  "plan's 29b87189 + local fix 60bf51f". Deviates from the plan's line 1 = 29b87189 because the plugin code now
  includes the owner-approved refrun fix.

### 1.5 ECCode CLI from the plugin copy, Windows (no model) - **PASS**
- `probe-setup.sh wk-spec` and `probe-setup.sh minisql-xl` in Git Bash: both "probe workspace ready (2 commits)",
  exit 0 (so probe-setup runs in Git Bash).
- wk-spec `eccode route PROMPT.md` -> `light: /eccode:light` (787-char brief, 9 sentences). As on Linux.
- minisql-xl `eccode route PROMPT.md` -> `ref: /eccode:ref-build`. As on Linux.
- minisql-xl `eccode ref next` -> `Step 1 of 6: the map (not passed)`, hands work to `ref-mapper`. As on Linux.
- Both workspaces deleted after the check.
- **Finding for Step 4:** Git for Windows sets `core.autocrlf=true` system-wide (`C:/Program Files/Git/etc/gitconfig`).
  probe-setup's new workspaces inherit it (warnings "LF will be replaced by CRLF the next time Git touches it").
  Files are LF on disk right after setup (0 `w/crlf` in both), but any later git checkout/stash/reset in a run would
  write CRLF (a `.sh` would then break in Git Bash). Not changed: needs the owner's choice before Step 4
  (e.g. `git -C <ws> config core.autocrlf false` right after probe-setup, same for both arms).

**Step 1 done. Stopped before Step 2 / any model run, as the owner asked.**

## Rule added by the owner (2026-12-14): `core.autocrlf false` per workspace
Right after every `probe-setup.sh`, run `git -C <ws> config core.autocrlf false` (both arms, every run; the Step 4
launcher must do it before `claude` starts). Overrides Git for Windows' system `core.autocrlf=true`.
Applied to the Step 2 workspaces below.

## Step 2. Check the checker (Windows, Node v22.23.5, 2026-12-14) - **checker trusted on this PC**
| Check | Linux | Windows |
|---|---|---|
| wk-spec validate.js: fixture | 0/119 | **0/119** (exit 1, 2.4 s; every group 0/n) |
| wk-spec validate.js: _reference | 119/119 | **119/119** (5.2 s) |
| wk-spec robustness: hang / crash / stdout | 118, 113, 119 /119 | **118, 113, 119 /119** |
| wk-spec cross-check (Python) | 3,156 scenarios, 0 disagreements | **skipped: "no python3"** (only the `py` launcher, Python 3.14.4, exists; validator calls `python3`). Plan: steps 1-4 still count |
| wk-spec validator verdict | valid | **valid** (32 s in all) |
| gx-jq | 0 / 2008 / 0, 864 | **skipped on Windows** (Step 0.5): no `jq`, no `/usr/bin/jq` |
| minisql-xl empty workspace via regrade.js | 0/4475 | **0/4475 tests** (full count, 4,475 FAIL lines; 2 s) |
| minisql-xl `_hidden/cases.json` | "sqlite":"3.54.1" | **"sqlite":"3.54.1"** |
| wk-spec stub (`invoice()` returns `{}`) via regrade.js | 1/119, only R20.8 | **1/119**, the one PASS is "errors: touching bookings, other members' bookings and cancelled bookings do not overlap (R20.8)"; ran to end in 4 s |
- Step 2.4 Windows checks: probe-setup in Git Bash printed `probe workspace ready: <dir> (2 commits)` for both
  suites with PROMPT.md present; no `\r` error. Every 0 score shows its full count (no 0/0, null or missing count):
  the check command ran through cmd.exe.
- Workspaces: `ws\empty-minisql-xl`, `ws\stub-wk-spec` (autocrlf false, "harness final" commit).
  Logs: `val-wk-spec.log`, `results\empty-minisql-xl.grade.*`, `results\stub-wk-spec.grade.*`.
- Suites in this test on Windows: **wk-spec and minisql-xl**; gx-jq skipped.

## Step 0 (rest) and Step 3 (2026-12-14)
- Claude Code **2.1.282** (Linux dry run: 2.1.346). Ollama 0.40.2. Git Bash `timeout` 8.32 present.
- `ollama list`: `qwen3:14b` bdbd181c33f2 9.3 GB local (not :cloud). Model blobs live on **B:\Ollama\blobs**.
  `lolo-qwen3-14b` Modelfile saved to `lolo-qwen3-14b.modelfile` (info only).
- **GPU: AMD Radeon (TM) Graphics, integrated, 1 GB VRAM. No NVIDIA.** Ollama: "dropping integrated GPU" ->
  inference on CPU only (38.8 GiB RAM, 19.4 GiB available at start).
- **Disk: C: 3.7 GB free** (plan wants ~15 GB for the working folder); B: 40.6 GB free.
- 3.1 Quit Ollama (both processes), set user env vars OLLAMA_CONTEXT_LENGTH=32768, OLLAMA_KEEP_ALIVE=24h,
  OLLAMA_FLASH_ATTENTION=1, OLLAMA_KV_CACHE_TYPE=q8_0, OLLAMA_NUM_PARALLEL=1 (none were set before), restarted
  `ollama app.exe`. server.log "server config": KEEP_ALIVE 24h, FLASH_ATTENTION true, KV_CACHE_TYPE q8_0,
  NUM_PARALLEL 1, but **OLLAMA_CONTEXT_LENGTH 262144** (the app's own context setting appears to override the
  variable). The model's `num_ctx 32768` wins: see `ollama ps` below.
- 3.2 `Modelfile` as in the plan; `ollama create eccode-qwen3-14b` -> d55c258c3a9d (same weights as qwen3:14b).
- 3.3 Speed probe (`--verbose`, reverse-a-string): total 10m39s, load 18.7 s, prompt eval 20 tok at
  **16.53 tok/s**, eval 1,355 tok in 10m19s = **2.19 tok/s**.
  `ollama ps`: eccode-qwen3-14b, 12 GB, **100% CPU**, **CONTEXT 32768**, llamacpp, keep 24 h.
- 3.4 Fit check through Claude Code 2.1.282 (`fitcheck.sh`, Step 4.2 environment, CTX 32768, fresh cc-home):
  - **Plain: OK.** `is_error: false`, result `OK`, modelUsage only `eccode-qwen3-14b`. Usage: input 1 +
    cache_read **14,974 = 14,975 tokens = 45.7% of 32,768** (Linux estimate 12.4K-15.2K), output 220. But it took
    **4,220 s (70 min)**: stderr only `[claude-code:unrecognized_model]` (no 1M-window warning).
  - **Plugin: FAILED, "Request timed out"** (`is_error: true`, no usage) after 4,120 s (69 min). Its overhead
    is therefore **not measured**.
  - Cause (server.log): every `POST /v1/messages` ends **500 after ~5m56s-6m0s**, 22 of 23 requests; Claude Code
    retries each. Prompt processing on CPU runs at ~11-12.5 tok/s, so a ~15K-token prompt needs ~20+ min before the
    first output byte; the request is cut at ~6 min, but llama.cpp keeps the processed prefix in its cache
    ("cached n_tokens"), so each retry gets ~1-4K tokens further. Plain: 10 x 500, then the 11th request reached
    the end of the prompt and finished (200 in 7m27s). Plugin (bigger prompt): 12 x 500, then Claude Code gave up.
    The ~6 min cut happens despite `API_TIMEOUT_MS=10800000` (3 h): some other per-request limit (Claude Code
    or Ollama) ends the request; not identified yet.
  - Thinking field: the one completed request returned 200; **no 400 anywhere** in server.log since the restart,
    so Ollama accepts `thinking: {"type":"adaptive"}`.
  - Models / network: all model requests are `/v1/messages` on 127.0.0.1:11434; Claude Code reports only
    `eccode-qwen3-14b`. No `:cloud` model loaded. (`POST /api/me` at 13:25:03 is the Ollama app's own account
    check at its start, not a model request.)
  -> **STOP (plan Hard rule 6: a step failed for a reason this file does not cover).** Reported to the owner.
- **The ~6 min limit, found (2026-12-14):** Ollama logs `srv stop: cancel task` at each 500 = the client closed
  the connection. In `claude.exe` 2.1.282: `bAt(){return Math.max(CLAUDE_STREAM_IDLE_TIMEOUT_MS||0,300000)}`,
  `kh=1e4, OA=1800000`; the first-byte timeout is `CLAUDE_STREAM_FIRST_BYTE_TIMEOUT_MS` or else the byte-stream
  idle timeout (`CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS`, default from `CLAUDE_STREAM_IDLE_TIMEOUT_MS`, 5 min), all
  clamped to [10 s, 30 min]. So Claude Code drops a stream with no first byte after 5 min (+ setup/retry delay ~6
  min). `API_TIMEOUT_MS` does not govern this watchdog. **30 min is the hard ceiling.**
- Fix (owner-approved: "find and raise the 6-minute limit"): `fitcheck.sh` (and the Step 4 launcher, both arms)
  exports `CLAUDE_STREAM_FIRST_BYTE_TIMEOUT_MS`, `CLAUDE_STREAM_IDLE_TIMEOUT_MS`,
  `CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS` = 1800000. Rerun of the plugin fit check from cold (`ollama stop` first so
  no cached prefix helps): label `fit-plugin2`.
- `fit-plugin2` (stream watchdogs at 30 min, from cold): **still cut at ~5m57s-5m59s** (500 / client cancel);
  7 Claude Code `api_retry` events with `error: "unknown"`, `error_status: null`. The three variables were in
  the run's environment (`fit/fit-plugin2.env`). So the stream watchdogs were not the cause. Killed after 48 min
  (only that claude.exe, by its command line).
- Real cause: `mi()` in claude.exe builds the fetch options; it passes Bun `fetch {timeout:false}` only when
  `forAnthropicAPI && !isFalsy(API_FORCE_IDLE_TIMEOUT) && (hasBodyIdleWatchdog || isTruthy(API_FORCE_IDLE_TIMEOUT))`.
  Without that, Bun's own fetch timeout (~5 min) ends a request with no response yet. Fix: add
  `API_FORCE_IDLE_TIMEOUT=1` (fitcheck.sh; Step 4 launcher too, both arms). Rerun from cold: `fit-plugin3`.
- `fit-plugin3` (stream watchdogs 30 min + `API_FORCE_IDLE_TIMEOUT=1`, from cold): **still cut at ~5m56s-5m59s**,
  10 retries, then "Request timed out" after 4,129 s. Second fix also failed.
- Isolating test: a ~9,000-random-word prompt (new prefix, no cache) streamed straight to Ollama
  `/v1/messages` with `curl --max-time 2400` (no Claude Code). If Ollama itself answers 500 at ~6 min, the limit
  is inside Ollama, not Claude Code.
- Direct test (curl -> Ollama `/v1/messages`, 16,386-token prompt, `--max-time 2400`): Ollama kept the request
  open the full **40 min** (500 only when curl gave up; `cancel task`). **Ollama does not cut at 6 min: the cut
  is on the Claude Code (client) side.** Not found yet: the three stream watchdogs and API_FORCE_IDLE_TIMEOUT
  did not change it. (A Bun/undici `requestTimeout = 300000` exists in the binary but is an http server option.)
- Same test: Ollama processed only **10,241 of 16,386 prompt tokens in 40 min = ~4.3 tok/s** (vs 11-12.5 tok/s
  at 13:4x). Prompt reading on this CPU is slower than first measured, or slows over time / with load.
- Workaround seen in the binary: `CLAUDE_CODE_MAX_RETRIES` (default 10, **clamped to 15**). Each cut request keeps
  its processed prefix in llama.cpp's cache, so retries make progress (that is how fit-plain finished on try 11).
  16 tries x ~6 min = ~96 min of prompt reading per request. Not tried yet: needs the owner's yes.
-> **STOPPED, reported to the owner.** Model unloaded? no (keep-alive 24 h).
- Owner chose the retry workaround (2026-12-14). fitcheck.sh adds `CLAUDE_CODE_MAX_RETRIES=15`. Plugin fit check rerun from cold (`ollama stop` first): label `fit-plugin4`.
- `fit-plugin4` (15 retries, from cold, 20:18:54-22:00:23): **FAILED**, "Request timed out" after 6,088 s
  (101 min); 15 `api_retry` events (max_retries 15 accepted). All 16 requests cut at 5m56s-6m0s (500).
  Prompt read per try (llama.cpp `stop processing: n_tokens`): 4,096 -> 6,144 -> 8,192 -> 9,216 -> ... -> 16,384,
  i.e. after the first tries only **+1,024 tokens per 6-min try (~2.8 tok/s)**. After 16 tries it had read
  16,384 tokens and still had not reached the end of the prompt.
  -> Plugin fixed overhead is **> 16,384 tokens (> 50% of 32K)**; exact value not measured (Linux estimate
  ~14.7K-18.1K). Retry workaround does not get the plugin arm through its first request on this PC.
-> **STOPPED, reported to the owner.**

---

# FINAL A104 RESULT ON THIS PC (2026-12-15): **NOT RUN: HARDWARE**
No measured run (Phases A-C) was made; no PROTOCOL A104 entry was committed (Step 5 not reached).

**Why:** the PC cannot run Qwen3 14B fast enough for Claude Code.
- **CPU only:** the only GPU is an integrated AMD Radeon (1 GB VRAM); Ollama drops it and runs 100% on the CPU.
- **Speed: 2-12 tokens/s.** Generation 2.19 tok/s; prompt reading 11-12.5 tok/s at first, then ~4.3 tok/s and
  ~2.8 tok/s in later runs.
- **Disk:** 3.7 GB free on C: (the plan wants ~15 GB for the working folder).

**What passed on Windows (matches Linux):**
- ECCode CLI from the plugin copy: wk-spec `eccode route` -> `light: /eccode:light`; minisql-xl `eccode route` ->
  `ref: /eccode:ref-build`; minisql-xl `eccode ref next` -> `Step 1 of 6: the map`, hands off to `ref-mapper`.
- Checker (Step 2): every row that can run matches Linux (wk-spec 0/119 and 119/119, robustness 118/113/119,
  "valid"; minisql-xl empty 0/4475 with full count, sqlite 3.54.1; wk-spec stub 1/119, only R20.8).
  wk-spec cross-check skipped (no `python3`); gx-jq skipped (no jq 1.7).
- Plain fit check through Claude Code: `OK`, `is_error: false`, only `eccode-qwen3-14b`, fixed overhead
  **14,975 tokens** (45.7% of 32K). It took 70 min (10 cut requests before the 11th finished).

**What failed:** the plugin fit check. Every request is cut client-side by Claude Code at ~6 min (cause not
found; raising the stream watchdogs to 30 min and `API_FORCE_IDLE_TIMEOUT=1` did not change it). With
`CLAUDE_CODE_MAX_RETRIES=15` (the maximum): **16 tries, 101 min, "Request timed out"**; Ollama had read
16,384 tokens and still had not reached the end of the prompt. So the plugin overhead is > 16,384 tokens and
the ECCode arm cannot complete even its first request here.

**Needs a GPU with about 13 GB+ VRAM; rerun A104 unchanged there.**
For that rerun, carry over: Node 22 (v22.23.5); `core.autocrlf false` per workspace; and in the launcher env, if
the GPU machine is also slow to the first byte, the five settings tried here (`CLAUDE_STREAM_FIRST_BYTE_TIMEOUT_MS`,
`CLAUDE_STREAM_IDLE_TIMEOUT_MS`, `CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS`=1800000, `API_FORCE_IDLE_TIMEOUT=1`,
`CLAUDE_CODE_MAX_RETRIES=15`), recorded as not sufficient on their own.

**Outside A104: the `eccode ref run` Windows time-limit fix.** It was made here (refrun.test.js:152; new test
ends in 1.15 s) but is not part of A104. It was moved off `local/qwen3-14b-A104` onto its own branch
**`local/refrun-timeout-fix`** (commit `13423e2`, cherry-picked onto `6b0699b0`; the original local commit
`60bf51f` is no longer on any branch). `local/qwen3-14b-A104` again differs from `6b0699b0` only under
`runner/A104/`, so a rerun there tests the pinned plugin code. (The Windows plugin copy in Step 1.4 was built
with the fix, `plugin.commit` 60bf51f; it was only used for the fit checks.)

Cleanup: `ollama stop eccode-qwen3-14b` run after this entry (frees ~12 GB RAM). Ollama user env vars and the
`eccode-qwen3-14b` model stay installed.
