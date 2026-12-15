# A106 PLAN: A105 with a 48K window and resumes on early stops. Qwen3 14B alone vs Qwen3 14B + ECCode on Kaggle

A105 (`runner/A105/kaggle-plan.md`) ran S1 and S2 and was closed with no verdict (`runner/A105/RESULTS-A105.md`).
At a 32K window, Claude Code 2.1.346 auto-compacts at about 11,576 tokens, and its fixed overhead is 10,790.
Every turn of the S2 run was a compaction followed by a refill, and all 4 tries ended in Claude Code's
`rapid_refill_breaker`. A 48K test removed the compactions, but the model then stopped on its own after 1-2
minutes, and A105 resumes only after errors. A106 changes those two things and nothing else.

**The question (as A104/A105):** on the same tasks and the same checker, does Qwen3 14B with ECCode score clearly
higher than Qwen3 14B alone?

The work is scripted: `runner/A106/a106-kaggle.sh` does setup, checks, launch, timing, grading and recording.
No one helps the model during a run.

## Hard rules (as A105)
1. **No paid API.** The tested model talks only to Ollama on `127.0.0.1:11434` inside the notebook. No API key
   is set. Every run is traced (`strace` on `connect`). A connection outside localhost voids the run, and the
   fit check stops the session.
2. **Fair test.** Both arms get the same model file, window, environment, task text, disallowed tools, cap,
   resume rules and grader. Only difference: the ECCode arm loads the plugin, and its first message is the
   command `eccode route` picks (`/eccode:light` for wk-spec, `/eccode:ref-build` for minisql).
3. **Hands off.** Runs are headless (`claude -p`), one run per Kaggle session. Count any manual action as an
   intervention. Automatic resumes are not interventions.
4. **Pre-registered.** This file, `PROTOCOL-A106.md` and `a106-kaggle.sh` are committed and pushed before the
   first measured run. Any change to the plugin, the script or these rules after that starts a new entry.
5. **Git.** Results go on branch `local/a105-kaggle`. Push only with the owner's yes. No pull request.
6. **Stop and ask** when a step fails for a reason this file does not cover.

## Changes from A105
| A105 | A106 | Why |
|---|---|---|
| Window 32,768 (Modelfile `num_ctx`, `OLLAMA_CONTEXT_LENGTH`, `CLAUDE_CODE_MAX_CONTEXT_TOKENS`) | **49,152** for all three | Auto-compact moves from ~11,576 to ~27,960, which leaves about 17,000 tokens of working room. Ollama still holds qwen3:14b to 40,960, its trained length. |
| Resume only after an error (at most 3) | Also after a **success end before the cap**, at most **10**, same line | At 48K both dry runs stopped on their own after 1-2 minutes with 0/119. |
| Fit: success, localhost only, 60% of the window or less | Also **8,000+ tokens** between the overhead and the auto-compact point | This is the check that would have caught A105's fault. |
| Tokens summed over result lines | Tokens from the **last** result line | Each resumed try reports the running total, so summing over-counts (S2 showed 404,274 for a true 120,046). |
| - | Records `error_resumes`, `early_resumes`, `tokens_cache_read`, `ollama_max_ctx`, `ollama_truncated` | To show what each run went through. |
| Output `/kaggle/working/a105`, results `A105.jsonl` | `/kaggle/working/a106`, `A106.jsonl` | New entry. |

Unchanged: model and sampling settings, Ollama settings other than the context length, pins (Node v22.23.5,
Claude Code 2.1.346, Ollama 0.40.2), plugin `6b0699b0`, arms, flags, tasks, caps, order, grader, and the lift,
no-room, second-pair and void rules. The private folders stay `/opt/a105` (hidden tests) and `/opt/a105-plugin`.

## GPU budget
Kaggle gives about 30 GPU hours a week. When this plan was written, about 8.6 hours were left in the week that
resets on 2026-12-19 00:00 UTC. Start a session only if the quota left covers its cap plus 40 minutes.
Otherwise wait for the reset.
| Session | What | Cap | Session time (setup ~7 min + cap + grading) |
|---|---|---|---|
| S1 | setup, check, fit check, two 3-minute dry runs | - | about 20 min |
| S2 | wk-spec, plain | 4 h | up to 4.3 h |
| S3 | wk-spec, ECCode | 4 h | up to 4.3 h |
| S4 | minisql, ECCode (ECCode first on the second pair, as A104) | 7 h | up to 7.3 h |
| S5 | minisql, plain | 7 h | up to 7.3 h |
A run can end before its cap (`stop: done` after 10 early resumes), which saves quota.

## Session 1: setup and checks
Run as a Kaggle notebook (GPU T4 x2, internet on), one cell:
```
!git clone -q --depth 30 --branch local/a105-kaggle https://github.com/TOUMO45/ECCode.git /opt/a105/eccode
!S=/opt/a105/eccode/runner/A106/a106-kaggle.sh; bash $S setup && bash $S check && bash $S fit && bash $S dry plain && bash $S dry eccode
```
What each step must show (any `STOP:` line ends the session: report it, do not work around it):
1. **setup:** GPU Tesla T4 (15,360 MiB); the three pins; ECCode at the pushed commit with plugin code
   `6b0699b0` ("diff only runner/A104-A106"); user `runner` cannot read `/opt/a105`; `ollama ps` shows
   `100% GPU` and **CONTEXT 40960**; eval rate about 20 tokens/s.
2. **check:** validator valid (3156 scenarios, 0 disagreements); empty minisql 0/1597; wk-spec stub 1/119.
3. **fit:** both arms succeed with localhost traffic only. Expected (the 48K test):
   `fit-plain: success, input_tokens 10790 = 21% of 49152; auto-compact at ~27960, room 17170` and
   `fit-eccode: success, input_tokens 12090 = 24% of 49152; auto-compact at ~27960, room 15870`.
4. **dry plain / dry eccode:** a 3-minute run of each arm on wk-spec. The `init` line shows
   `permissionMode bypassPermissions`, 20 tools, no Web tools, and `eccode` among the plugins only in the ECCode
   arm (the four `cc-plugin-*` plugins ship with Claude Code and load in both). The ECCode arm also shows
   `hook SessionStart:startup exit 0 success`. If the model stops early, the log shows
   `ended before the cap (model stopped); resume k of 10`. The result line shows `Ollama max context` and
   `truncated`. Dry runs are removed from the results.

Then download the `a106` output folder and read its `RUNLOG.md`. If anything differs from the expectations
above, stop and ask.

## Sessions 2-5: one measured run each (background)
Same cell, with the last command per session: S2 `run wk-spec plain`, S3 `run wk-spec eccode`, S4
`run minisql eccode`, S5 `run minisql plain`:
```
!git clone -q --depth 30 --branch local/a105-kaggle https://github.com/TOUMO45/ECCode.git /opt/a105/eccode
!S=/opt/a105/eccode/runner/A106/a106-kaggle.sh; bash $S setup && bash $S fit && bash $S run wk-spec plain
```
Start it as a committed version ("Save & Run All", or a kernel push through the Kaggle API) so it runs headless,
and Kaggle keeps `/kaggle/working/a106` as the version's output. Each session starts from a fresh machine, so
setup and the fit check run every time. Start a session only once the previous one has finished.

What a run does: the A105 run, plus resumes after early stops (at most 10), plus the new record fields. A
session that Kaggle stops before the run ends counts as "lost (platform)". Rerun it once. If it is lost again,
STOP and report.

## Getting results back
Download each session's output and put it on the branch under `runner/A106/kaggle/S<n>/`, as was done for A105
(`runner/A105/kaggle/`), then commit and push with the owner's yes. Do not store a GitHub token in Kaggle.

## Rules (as A105)
- **No room:** plain scores 95% or more on a task. No lift is possible there, and there is no second pair.
- **Lift:** ECCode beats plain by 5 percentage points or more in each of 2 pairs = **clear lift**. One pair
  with 5+ points = **signal**. Less than 5 in either pair, or ECCode lower = **no lift**.
- **Second pair** only when the first pair shows 5+ points either way (or the owner asks), with the arm order
  reversed.
- **Void** (rerun once, then report): a hidden-test read, the plain run loaded the plugin, a connection outside
  localhost, a paid or credential error, or a model other than `eccode-qwen3-14b`.
- **Stop the whole test:** a pin cannot be installed; the model is not 100% on the GPU; the checker differs
  from the Linux baseline; the fit check fails; both arms of the first wk-spec pair score 0; a run is void twice
  or lost twice; the weekly quota runs out mid-plan (wait for the reset, then go on).

## Known risks
- **Early stops may persist.** Ten resumes with a fixed line may not keep a 14B model working. That is a
  finding about the model, not a fault: the run ends `done` and its score stands.
- **Server limit.** Ollama's real limit is 40,960. A request goes past it only if one turn adds more than about
  13,000 tokens beyond the auto-compact point. `ollama_truncated` counts the prompts the server cut, so this
  shows in the record if it happens.
- **Breaker.** If compactions come back, `rapid_refill_breaker` can still end tries. Each such end uses an error
  resume.
- Free Kaggle use is subject to Kaggle's terms. It is the owner's account and the owner's call.

## Final report
A table (task, arm, score, minutes, tokens in/out, error and early resumes, interventions, void or valid), a
verdict per task (clear lift / signal / no lift / no room, with the point difference), the machine facts (GPU,
`ollama ps`, tokens/s, largest context, truncations), and the next decision.
