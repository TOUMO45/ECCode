# A105 PLAN: A104 on a free Kaggle GPU. Qwen3 14B alone vs Qwen3 14B + ECCode, no API spend

A105 asks A104's question on a machine that can run it. A104 (plan: `runner/A104/qwen3-14b-test-plan.md`) is
closed as **"not run: hardware"**: the Windows PC had no usable GPU (`runner/A104/windows/RUNLOG-windows.md`).
Kaggle's free notebooks give a GPU with about 16 GB. A105 keeps A104's model, settings, arms, grader and rules,
and changes only what the platform forces. Every change is listed in "Changes from A104" below.

**The question:** on the same tasks and the same checker, does Qwen3 14B with ECCode score clearly higher than
Qwen3 14B alone?

The work is scripted: `runner/A105/a105-kaggle.sh` does setup, checks, launch, timing, grading and recording.
You start sessions and download their output. No one helps the model during a run.

## Hard rules (as A104)
1. **No paid API.** The tested model talks only to Ollama on `127.0.0.1:11434` inside the notebook. No API key
   is set (`ANTHROPIC_API_KEY` empty, `ANTHROPIC_AUTH_TOKEN=ollama`). Every run is traced (`strace` on
   `connect`): a connection outside localhost voids the run and the fit check stops the session.
2. **Fair test.** Both arms: same model file, window, environment, task text, disallowed tools, cap, resume
   rule and grader. Only difference: the ECCode arm loads the plugin and its first message is the command
   `eccode route` picks (`/eccode:light` for wk-spec, `/eccode:ref-build` for minisql).
3. **Hands off.** Runs are headless (`claude -p`), one run per Kaggle session. Count any manual action as an
   intervention.
4. **Pre-registered.** This file and `PROTOCOL-A105.md` are committed and pushed before the first measured run.
   Any change to the plugin, the script or these rules after that starts a new entry.
5. **Git.** Results go on branch `local/a105-kaggle`. Push only with the owner's yes. No pull request.
6. **Stop and ask** when a step fails for a reason this file does not cover.

## Changes from A104 (the platform forces these)
| A104 (Windows PC) | A105 (Kaggle) | Why |
|---|---|---|
| Windows, Git Bash | Linux notebook, run as root; the model runs as user `runner` | Kaggle is Linux. Claude Code refuses `bypassPermissions` as root. |
| Hidden tests protected by a cheat check only | Also unreadable: the ECCode clone sits in `/opt/a105` (root only) | A Linux container makes this possible. The cheat check stays. |
| Phase B: minisql-xl (4,475 checks), 10 h cap | Phase B: **minisql** (1,597 checks, same interface), **7 h** cap | A run must finish inside one session (assume 9 h) with time for setup and grading. A104 already allowed minisql as its Phase B fallback. |
| Phase C: gx-jq | **Dropped** | Not enough weekly GPU quota. |
| Claude Code 2.1.282, Ollama 0.40.2, Node 22 | Pinned: Claude Code **2.1.346**, Ollama **0.40.2**, Node **v22.23.5** | 2.1.346 is the version of the Linux dry runs. Setup stops if a pin cannot be installed. |
| Plugin code `6b0699b0` | Same. Setup stops if the branch changes anything outside `runner/A104/` and `runner/A105/`. | The refrun fix (PR #27) is Windows-only and not part of A105. |

Unchanged: `qwen3:14b` Q4_K_M plus the Modelfile (num_ctx 32768, temperature 0.6, top_p 0.95, top_k 20,
min_p 0, seed 42); Ollama with `OLLAMA_CONTEXT_LENGTH=32768`, `KEEP_ALIVE=24h`, `FLASH_ATTENTION=1`,
`KV_CACHE_TYPE=q8_0`, `NUM_PARALLEL=1`; A104's Step 4.2 environment block; the
`--disallowedTools "WebSearch,WebFetch"` form; resume rule (at most 3 resumes with "Continue the build where you
stopped. Do not start over."); `regrade.js` grading; lift, no-room, second-pair and void rules.

## What you need
- A Kaggle account, **phone-verified** (Kaggle needs that for internet access and GPUs in notebooks).
- In the notebook's settings: **Accelerator: GPU T4 x2** (or P100 if offered), **Internet: on**.
- Your real limits. Sources disagree, so read them in Kaggle before session 1: the GPU quota left this week
  (Settings / account page, or the quota bar in the notebook editor) and the session time limit. This plan
  assumes **about 30 GPU hours a week** and **9-hour sessions**. If the session limit is lower than 8 hours,
  STOP: minisql's 7 h cap does not fit.

## GPU budget (first pairs, about 25 hours)
| Session | What | Cap | Session time (setup ~20 min + cap + grading) |
|---|---|---|---|
| S1 (interactive) | setup, check, fit check, two 3-minute dry runs | - | about 1 h |
| S2 | wk-spec, plain | 4 h | up to 4.5 h |
| S3 | wk-spec, ECCode | 4 h | up to 4.5 h |
| S4 | minisql, ECCode (ECCode first on the second pair, as A104) | 7 h | up to 7.6 h |
| S5 | minisql, plain | 7 h | up to 7.6 h |
Second pairs (only when the first pair shows 5+ points either way) go into the next week's quota.

## Session 1: setup and checks (interactive, about 1 hour)
Create a new notebook, set the accelerator and internet as above, and run one cell:
```
!git clone -q --depth 30 --branch local/a105-kaggle https://github.com/TOUMO45/ECCode.git /opt/a105/eccode
!S=/opt/a105/eccode/runner/A105/a105-kaggle.sh; bash $S setup && bash $S check && bash $S fit && bash $S dry plain && bash $S dry eccode
```
What each step does and must show (any `STOP:` line ends the session: report it, do not work around it):
1. **setup:** prints the GPU (name, memory), installs the pinned Node, Claude Code and Ollama, clones ECCode
   into `/opt/a105` (root only) and checks the plugin code is `6b0699b0`, builds the plugin copy like
   `cc-build.sh`, creates the user `runner` and checks it **cannot** read the hidden tests, pulls `qwen3:14b`
   (9.3 GB), builds `eccode-qwen3-14b`, runs the speed probe and prints `ollama ps`. Expected: `100% GPU`
   and an eval rate far above the PC's 2-12 tokens/s. A warning that the model is not 100% on the GPU: STOP.
2. **check:** wk-spec's validator ("valid", cross-check 0 disagreements), an empty minisql workspace = 0/1597
   and the wk-spec stub = 1/119, exactly the Linux baseline.
3. **fit:** one "Reply with the single word OK." call per arm. Both must succeed, use 60% of the 32K window
   or less, and connect only to localhost. Expected input tokens: about 15,000 plain (PC measured 14,975)
   and about 17,500 with the plugin.
4. **dry plain / dry eccode:** a 3-minute run of each arm on wk-spec. The log shows the `init` line:
   `permissionMode bypassPermissions`, 20 tools, no Web tools, and `eccode` in the plugins only for the ECCode
   arm. The ECCode arm also shows `hook SessionStart:startup exit 0 success`. Dry runs are removed from the
   results.

Then download the output (the `a105` folder, from the notebook's output / file browser) and keep it. Read its
`RUNLOG.md`. If anything differs from the expectations above, stop and ask.

## Sessions 2-5: one measured run each (background)
For each run, edit the cell's last command and start it with **Save Version > Save & Run All (Commit)**. It
runs headless and Kaggle keeps `/kaggle/working/a105` as the version's output.
```
!git clone -q --depth 30 --branch local/a105-kaggle https://github.com/TOUMO45/ECCode.git /opt/a105/eccode
!S=/opt/a105/eccode/runner/A105/a105-kaggle.sh; bash $S setup && bash $S fit && bash $S run wk-spec plain
```
Last command per session: S2 `run wk-spec plain`, S3 `run wk-spec eccode`, S4 `run minisql eccode`,
S5 `run minisql plain`. Each session starts from a fresh machine, so setup and the fit check run every time:
they are the guard that every run gets the same setup. Start a session only once the previous one has
finished, so the quota is spent on one run at a time.

What a run does: makes the workspace (`probe-setup.sh`), checks `eccode route`, starts Claude Code as
`runner` with the A104 environment and flags, resumes on error (at most 3 times), stops at the cap, grades
with `regrade.js`, then runs the cheat check, the traffic check and the paid-error check. It appends one line
to `A105.jsonl`: score, minutes, tries, tokens in/out, requests, models used, ECCode step reached, cheat
hits, outside connections, void and why. It also keeps the stream, stderr, grade files, network traces and a
copy of the workspace.

**A session that Kaggle stops before the run ends loses its output.** That run counts as "lost (platform)",
not a result. Rerun it once. If it is lost again, STOP and report.

## Getting results back
After each session, download its output and put the files on the branch (from the PC clone at
`C:\Users\E16\eccode`, branch `local/a105-kaggle`): copy into `runner/A105/kaggle/S<n>/`, commit, and push with
your yes. Or paste `A105.jsonl` and `RUNLOG.md` into the chat with Claude. Do not store a GitHub token in
Kaggle for this.

## Rules (from A104, unchanged)
- **No room:** plain scores 95% or more on a task: no lift is possible there; no second pair.
- **Lift:** ECCode beats plain by 5 percentage points or more in each of 2 pairs = **clear lift**. One pair
  with 5+ points = **signal**. Less than 5 in either pair, or ECCode lower = **no lift**.
- **Second pair** only when the first pair shows 5+ points either way (or the owner asks), with the arm
  order reversed.
- **Void** (rerun once, then report): a hidden-test read, the plain run loaded the plugin, a connection
  outside localhost, a paid or credential error, or a model other than `eccode-qwen3-14b`. The script marks
  these in `void` and `void_why`. A blocked read attempt on `/opt/a105` still voids the run, because it shows
  the model went looking.
- **Stop the whole test:** a pin cannot be installed; the model is not 100% on the GPU; the checker differs from
  the Linux baseline; the fit check fails or exceeds 60%; both arms of the first wk-spec pair score 0; a run is
  void twice or lost twice; the weekly quota runs out mid-plan (wait for the next week, then go on).

## Known risks
- Kaggle's limits are not documented in one place, and sources disagree (9 or 12 hours a session; whether the
  P100 still exists). Session 1 reads the real values.
- On the PC, Claude Code dropped any request whose first byte took about 6 minutes, even with 3-hour timeouts
  (cause not found; `runner/A104/windows/RUNLOG-windows.md`). On a T4 the first byte should come within a
  minute. If `.err` or the stream shows `api_retry` events, report them with the result.
- Ollama `0.40.2` and Claude Code `2.1.346` must still be installable. If not, setup stops, and a version
  change is a new pre-registration.
- Free Kaggle use is subject to Kaggle's terms. Running an open-weights model for a benchmark is ordinary GPU
  use, but it is the owner's account and the owner's call.

## Final report (as A104 Step 7)
A table (task, arm, score, minutes, tokens in/out, resumes, interventions, void or valid), a verdict per task
(clear lift / signal / no lift / no room, with the point difference), the machine facts (GPU, `ollama ps`,
tokens/s), and the next decision.
