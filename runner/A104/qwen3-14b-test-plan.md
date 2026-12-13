# MASTER PROMPT: Does ECCode lift a weak local model? Qwen3 14B alone vs Qwen3 14B + ECCode, on my PC, with NO API spend

Paste this whole file into Claude Code running ON my Windows PC (open a terminal, `cd` to a working folder,
run `claude`), never into a cloud session: the test needs my PC's Ollama and GPU. Read it fully before starting. You are the
**operator**: you set up, launch, time, grade and report. You never write, fix or hint at the code the tested
model builds. You have my permission for every step and every PC change listed in this file. Anything else
(installing software, pushing to GitHub, spending money) needs my yes first.

## The goal (my words, unchanged)
ECCode is a Claude Code plugin that should lift ANY coding agent, including weak and free models, to a
full-stack senior developer with as little human input as possible. This test asks one question:
**on the same tasks and the same checker, does Qwen3 14B with ECCode score clearly higher than Qwen3 14B alone?**

## What we already know (from the cloud runs, branch `claude/compassionate-archimedes-t73c3q`, STATUS.md of 13 Dec)
| Task (suite) | Hidden checks | Haiku 5.5 alone | Fable | ECCode path (`eccode route`) |
|---|---|---|---|---|
| wk-spec: billing `invoice()` from a 65-rule SPEC.md, no reference | 119 | 119/119 | 119/119 | `/eccode:light` |
| minisql-xl: SQL engine that must match SQLite 3.54 | 4,475 | 4,115 (92.0%) | ~4,444 (99.3%) | `/eccode:ref-build` (best build 4,343) |
| gx-jq: jq 1.7 subset in Node | 2,008 | 97.2% | not run | `/eccode:ref-build` |

A 14B local model should be far below Haiku, so there is room for a lift.

## Hard rules
1. **No paid API, ever.** Never set or use `ANTHROPIC_API_KEY` with a real key, `ECCODE_ANTHROPIC_KEY`,
   OpenRouter, Dahl, or any `:cloud` Ollama model (my Ollama app currently has `glm-5.3-flash:cloud` selected;
   do NOT use it). The tested model talks only to `http://localhost:11434`. If anything would send a model
   request anywhere else, STOP and tell me.
2. **Fair test.** Both arms get the same model file, same context window, same environment variables, same
   task text, same disallowed tools, same time cap, same resume rule and the same grader. The only difference:
   the ECCode arm loads the plugin and starts with the ECCode command.
3. **Hands off.** No human or operator help during a run. The tested session runs headless (`claude -p`).
   Count every manual action (a restart, a killed process, a fixed config) as an intervention in the report.
4. **Pre-register first.** Write the rules of Step 5 as PROTOCOL entry A104 and commit them before any model run.
5. **Git.** Work on a new local branch `local/qwen3-14b-A104`. Commit locally. Do not push, merge or delete
   branches without my yes.
6. **Stop and ask** instead of improvising when a step fails for a reason this file does not cover.

## PC changes this plan makes (all allowed)
- A working folder, default `%USERPROFILE%\eccode-qwen\` (needs ~15 GB free; pick another drive if not).
- A fresh clone of ECCode inside it, with `core.autocrlf false`.
- One new Ollama model, `eccode-qwen3-14b`, built from `qwen3:14b` by a Modelfile (it does not change `qwen3:14b` or `lolo-qwen3-14b`).
- User environment variables for Ollama: `OLLAMA_CONTEXT_LENGTH`, `OLLAMA_KEEP_ALIVE=24h`, `OLLAMA_FLASH_ATTENTION=1`, `OLLAMA_KV_CACHE_TYPE=q8_0` (and `OLLAMA_NUM_PARALLEL=1` if not set). Ollama must be quit and restarted after setting them.
- A separate Claude Code config folder for the tested runs (`%USERPROFILE%\eccode-qwen\cc-home`), so my own login, settings, plugins and memory never reach the tested model.

---

## Step 0. Check the machine (free, about 15 minutes, no model run)
Record every answer in `%USERPROFILE%\eccode-qwen\RUNLOG.md`.
1. `node --version`: must be 22.x. If not, STOP and ask me (an install).
2. `node -e "const {DatabaseSync}=require('node:sqlite');console.log(new DatabaseSync(':memory:').prepare('select sqlite_version() v').get().v)"`: record the SQLite version. minisql-xl's answers are from 3.54.1. A different version still lets the run go on (both arms see the same oracle), but write it in the report.
3. `git --version`, Git Bash present (Claude Code on Windows needs it), `claude --version`, `ollama --version`.
4. `ollama list`: confirm `qwen3:14b` is installed locally (not `:cloud`). Also run `ollama show lolo-qwen3-14b --modelfile` and save the output to RUNLOG for information only. We test the plain `qwen3:14b` weights.
5. gx-jq: its brief tells the model jq 1.7 is at `/usr/bin/jq`, which a Windows PC does not have. Mark gx-jq as "skipped on Windows" unless `jq --version` shows 1.7.x AND I approve a way to make that exact path work. Do NOT install jq or edit the brief without my yes.
6. Python 3 present? (wk-spec's `validate.js` step 5 uses it. If missing, record it; steps 1-4 of that validator still count.)
7. In Git Bash: is `timeout` available (`timeout --version`)? If not, the launcher in Step 4 uses a Node wrapper for the time cap.
8. GPU: name and VRAM (`nvidia-smi` if NVIDIA). Free RAM and disk.
9. **Memory budget.** qwen3:14b Q4_K_M weights are 9.3 GB. Qwen3-14B has 40 layers and 8 KV heads of 128, so its
   context memory is about 160 KB per token at f16, or about 80 KB with `OLLAMA_KV_CACHE_TYPE=q8_0` (Step 3):

   | Window | Context memory (q8_0) | Weights + context (q8_0) | Same at f16 |
   |---|---|---|---|
   | 32K | ~2.7 GB | ~12 GB | ~15 GB |
   | 64K | ~5.4 GB | ~15 GB | ~20 GB |

   These are my estimates plus some GB of runtime overhead; `ollama ps` in Step 3 gives the truth. If the GPU has
   less VRAM than the 32K row with q8_0 (about 13 GB), part of the model runs on the CPU and every run is much
   slower: record it and give me the time estimate after Step 3 before any measured run.

## Step 1. Get ECCode, pinned
1. `git clone --branch claude/compassionate-archimedes-t73c3q https://github.com/TOUMO45/ECCode.git eccode` inside the working folder, then `git -C eccode config core.autocrlf false`, then `git -C eccode checkout 6b0699b0` (the STATUS.md commit of 13 Dec). If that commit is missing, use the branch head and record its hash.
   **Windows check, line endings:** `git -C eccode ls-files --eol | grep -c "w/crlf"` must print 0 (no file has
   CRLF on disk). If it is not 0, the clone was made before `core.autocrlf false` took effect: delete the clone,
   run `git clone -c core.autocrlf=false ...` and check again. A CRLF in a `.sh` script breaks it in Git Bash
   (`$'\r': command not found`).
2. The branch `local/qwen3-14b-A104` already exists on GitHub (it holds this plan and the Linux dry-run log,
   commit `29b87189`). Do NOT create it with `switch -c`: that would make a second branch of the same name from
   `6b0699b0`. Instead:
   ```
   git -C eccode fetch origin local/qwen3-14b-A104
   git -C eccode switch local/qwen3-14b-A104
   ```
   Check: `git -C eccode log --oneline -3` shows `29b87189` (or a later plan-only commit on top of it) above
   `6b0699b0`, and `git -C eccode diff --stat 6b0699b0 HEAD` lists only files under `runner/A104/`, so the
   plugin code is exactly `6b0699b0`'s. If anything else differs, STOP and report.
3. `cd eccode && npm test` (ECCode's own unit tests, no model). Record pass/fail. If tests fail only for Windows reasons (paths, line endings, shell), record which. Do NOT fix the plugin. If a failure touches the hooks or the `eccode` CLI that the build commands use (`eccode route`, `eccode ref next`), STOP and report to me, because then the ECCode arm would fail for a Windows bug, not for the model.
   **Linux baseline** (same commit, cloud container, 13 Dec): 1,900 tests, 1,833 pass, 1 fail, 66 skipped, ~11 min.
   The one Linux failure is `tests/gf-iso-sandbox.test.js:190` "A1: authorizeRun runs a canary ..." (the cloud
   runner's bubblewrap/Landlock sandbox, not used by the plugin's commands or hooks); on Windows those sandbox
   tests are expected to skip or fail and are not a blocker. List every Windows failure that is NOT in the
   gf-iso sandbox tests, with its file, and judge each against the STOP rule above.
4. Make the plugin copy the same way `runner/scripts/cc-build.sh` does, so the tested model never sees the hidden tests: copy `.claude-plugin agents bin commands hooks lib schemas scripts skills templates package.json` into `%USERPROFILE%\eccode-qwen\plugin\`, and `runner\lib` into `plugin\runner\lib`. Record `29b87189` in `plugin\plugin.commit` (first line), and the actual `git -C eccode rev-parse HEAD` on a
   second line if it differs (a later plan-only commit). The plugin files are the same in both (Step 1.2 check).
5. **Windows check, the ECCode CLI from the plugin copy** (no model). Make a wk-spec and a minisql-xl workspace
   (Step 4.1, which also proves `probe-setup.sh` runs in Git Bash) and in each run
   `node <working folder>/plugin/bin/eccode.js route PROMPT.md`. Expected, as on Linux: wk-spec gives
   `light: /eccode:light`, minisql-xl gives `ref: /eccode:ref-build`. In the minisql-xl workspace also run
   `node <working folder>/plugin/bin/eccode.js ref next`: expected `Step 1 of 6: the map (not passed)` and a
   hand-off to `ref-mapper`. Any error or other answer: STOP and report (the ECCode arm would fail for a Windows
   bug). Then delete both workspaces (the `ref next` call writes `.eccode/` into it).

## Step 2. Check the checker (free, before any model run)
For each suite you will use (wk-spec, minisql-xl, gx-jq only if jq 1.7 exists):
1. Run the suite's own validator from `eccode/runner/suites/<suite>/`: `node validate.js` for wk-spec and gx-jq. Expected: the empty fixture scores 0 and `_reference` scores full (wk-spec 119/119; gx-jq 2,008/2,008 with `GXJQ_REFERENCE_MAY_SPAWN=1`, and 0 without it).
2. minisql-xl has no `validate.js` and no reference engine. Make an empty workspace (Step 4.1), grade it with `regrade.js` and confirm 0/4475, and confirm `_hidden/cases.json` says `"sqlite":"3.54.1"`.
3. Make a workspace with a tiny hand stub (for wk-spec, an `index.js` whose `invoice()` returns `{}`) and confirm it scores low but the grader runs to the end with a count. This proves grading works on Windows with no crash.
4. **Windows checks on the grader.**
   - `probe-setup.sh` in Git Bash must print `probe workspace ready: <dir> (2 commits)` and leave `PROMPT.md` in
     the workspace. A `\r` error means line endings (Step 1.1); a missing `bash`/`cp`/`git` means it was not run
     from Git Bash.
   - `regrade.js` and the validators run `node .bench-hidden/check.js` with `shell: true`, which on Windows is
     `cmd.exe`, not Git Bash. So a 0 score must be checked to be a real 0: the grade line must show the full
     test count (`0/4475 tests`, `0/119`, never `0/0`, a missing count or `null`). A missing count means the
     check command did not run: STOP.
   - The wk-spec stub must finish with a count, as on Linux (where it took 5 s).
5. **Linux baseline** (same commit, cloud container, 13 Dec; every row matched). Windows must give the same
   numbers:
   | Check | Linux result |
   |---|---|
   | wk-spec validate.js: fixture / _reference | 0/119 / 119/119 |
   | wk-spec robustness: hang / crash / stdout | 118/119, 113/119, 119/119 |
   | wk-spec cross-check (needs Python) | 3,156 scenarios, 0 disagreements, "valid" |
   | gx-jq validate.js: fixture / _reference with spawn / without | 0/2008 / 2008/2008 / 0/2008, "valid" |
   | gx-jq _selftest/hasty (information) | 864/2008 |
   | minisql-xl empty workspace via regrade.js | 0/4475 |
   | minisql-xl `_hidden/cases.json` | `"sqlite":"3.54.1"` |
   | wk-spec stub, `invoice()` returns `{}` | 1/119 (only "errors: ... do not overlap (R20.8)" passes) |
   Without Python on the PC, wk-spec's step 5 cannot run: record it, steps 1-4 still count. Without jq 1.7 at
   `/usr/bin/jq`, skip gx-jq (Step 0.5).
6. If any check disagrees, STOP: the checker is not trusted on this PC. Report the exact output.

## Step 3. Set up Ollama and the model, then prove the fit (one tiny model call)
1. Quit Ollama from the taskbar. Set user environment variables `OLLAMA_CONTEXT_LENGTH=32768`, `OLLAMA_KEEP_ALIVE=24h`, `OLLAMA_FLASH_ATTENTION=1`, `OLLAMA_KV_CACHE_TYPE=q8_0` (halves the context memory with a very small precision loss, per Ollama's FAQ; the same for both arms), and `OLLAMA_NUM_PARALLEL=1` if unset. Start Ollama from the Start menu. (Ollama's docs: the default context is only 4,096 tokens on PCs under 24 GiB VRAM, and its Claude Code page asks for 64K+ for local models. Qwen3 14B's own card says 32,768 natively and 131,072 only with YaRN scaling.)
2. Write `%USERPROFILE%\eccode-qwen\Modelfile`:
   ```
   FROM qwen3:14b
   PARAMETER num_ctx 32768
   PARAMETER temperature 0.6
   PARAMETER top_p 0.95
   PARAMETER top_k 20
   PARAMETER min_p 0
   PARAMETER seed 42
   ```
   (Qwen's recommended thinking-mode sampling.) Then `ollama create eccode-qwen3-14b -f Modelfile`.
3. Speed probe: `ollama run eccode-qwen3-14b --verbose "Write a JavaScript function that reverses a string."` Record the eval rate (tokens/s). Then `ollama ps`: record the CONTEXT column (the window really allocated) and PROCESSOR (must say `100% GPU` for practical speed; a CPU split means very slow runs: record it and tell me the estimate before Phase B).
4. **Fit check through Claude Code** (one call). In Git Bash, with the environment of Step 4.2, run
   `claude -p "Reply with the single word OK." --model eccode-qwen3-14b --output-format stream-json --verbose`
   once with no plugin and once with `--plugin-dir <plugin>`. From the `result` line, record `input_tokens` of each: this is Claude Code's fixed overhead (system prompt + tools, plus the plugin's in the second).
   - If the overhead is more than 60% of the allocated context, the window is too small for real work. Then try `OLLAMA_CONTEXT_LENGTH=65536` and `num_ctx 65536` (re-create the model), check `ollama ps` again (record whether Ollama really allocated 64K and whether it still fits on the GPU), and repeat the fit check. If neither size fits, STOP and report the numbers to me: the test would measure the window, not ECCode.
   - Set `CLAUDE_CODE_MAX_CONTEXT_TOKENS` (Step 4.2) to the CONTEXT value `ollama ps` shows, so Claude Code compacts before Ollama silently cuts the prompt.
   - **Linux dry-run baseline** (Claude Code 2.1.346, fake Ollama on localhost that only records requests, no
     model; RUNLOG of 13 Dec): the fit-check request body is 50,168 characters without the plugin (system 7.7K
     + 12 tools 31.3K + messages) and 59,650 with `--plugin-dir`. That is about 12K-15K tokens plain and
     15K-18K with the plugin, or 38-55% of a 32K window: under the 60% line but close. Expect the real
     `input_tokens` near these numbers; if the plugin run is above 60% (19,660 tokens at 32K), go to 64K as
     above. Record both real counts next to these estimates.
   - **Thinking field.** Claude Code sends `thinking: {"type":"adaptive"}` in every request. Confirm the fit
     check returns `OK` with `is_error: false` and that server.log shows no 400 error for that request. If
     Ollama rejects the field, STOP and report (do not change the request yourself).
5. Confirm in Ollama's server log (`%LOCALAPPDATA%\Ollama\server.log`) that the fit-check requests arrived, and that no request went to a cloud model.

## Step 4. The launcher (one script, both arms)
1. **Workspace** for one run: in Git Bash, `eccode/runner/scripts/probe-setup.sh <suite> <dir>` (fixture + PROMPT.md, two commits). Workspaces go in `%USERPROFILE%\eccode-qwen\ws\<label>`, never inside the `eccode` clone.
2. **Environment** (identical for both arms; write it once in `run-arm.sh`):
   ```
   ANTHROPIC_BASE_URL=http://localhost:11434
   ANTHROPIC_AUTH_TOKEN=ollama
   ANTHROPIC_API_KEY=
   ANTHROPIC_MODEL=eccode-qwen3-14b
   ANTHROPIC_DEFAULT_OPUS_MODEL=eccode-qwen3-14b
   ANTHROPIC_DEFAULT_SONNET_MODEL=eccode-qwen3-14b
   ANTHROPIC_DEFAULT_HAIKU_MODEL=eccode-qwen3-14b
   ANTHROPIC_DEFAULT_FABLE_MODEL=eccode-qwen3-14b
   CLAUDE_CONFIG_DIR=<working folder>/cc-home/<label>      (fresh per run)
   CLAUDE_CODE_MAX_CONTEXT_TOKENS=<CONTEXT from ollama ps>
   CLAUDE_CODE_MAX_OUTPUT_TOKENS=8192
   API_TIMEOUT_MS=10800000
   CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
   DISABLE_TELEMETRY=1
   DISABLE_ERROR_REPORTING=1
   DISABLE_AUTOUPDATER=1
   ```
   ECCode's agents ask for `opus`, `sonnet` or `inherit`; the four `ANTHROPIC_DEFAULT_*` variables send all of them to the local model. Claude Code's docs list `ANTHROPIC_DEFAULT_OPUS_MODEL`, `_SONNET_`, `_HAIKU_` and `_FABLE_MODEL` as the alias targets, and `CLAUDE_CODE_MAX_CONTEXT_TOKENS` as the window for a model ID it does not know (it applies on its own to an ID that does not start with `claude-`). Check after the fit check: server.log must show only `eccode-qwen3-14b`, and Claude Code must not warn that it assumed a 1M window. If any request names another model, STOP. **Linux dry-run baseline** (same variables, started from an empty
   environment): every request, main session and subagents, named only `eccode-qwen3-14b`, including
   `eccode:architecture-reviewer` (asks for `opus`) and `eccode:backend-engineer` (asks for `sonnet`); Claude
   Code used a 32,768 window and `max_tokens` 8192, printed only an `unrecognized_model` notice on stderr (no 1M
   warning), and its only network connection was localhost:11434. On the PC, make sure no variable from my own
   shell (an old `ANTHROPIC_*` or `CLAUDE_*`) reaches the run: at the top of `run-arm.sh`, unset every variable
   whose name starts with `ANTHROPIC_` or `CLAUDE_`, then export the block above. Do NOT use `env -i` on
   Windows (it drops `SYSTEMROOT`, `PATH` parts and other variables Windows programs need). Before `claude`
   starts, log `env | grep -E "^(ANTHROPIC|CLAUDE)"` with every value replaced by `<set>` except the model
   names and the base URL, and check it lists only the block above. Do NOT set `CLAUDE_CODE_AUTO_COMPACT_WINDOW` (it accepts only 100K or more, larger than this model's window).
3. **Command**, run inside the workspace. `--disallowedTools` takes a list of values: written as `--disallowedTools WebSearch WebFetch` followed by the prompt, it can read the prompt as one more tool name and start the model with no task. So always pass the list as ONE comma-joined argument, and never put the prompt right after it:
   - plain arm (the task is sent on stdin):
     ```
     cat PROMPT.md | claude -p --model eccode-qwen3-14b --permission-mode bypassPermissions \
       --disallowedTools "WebSearch,WebFetch" --output-format stream-json --verbose
     ```
   - ECCode arm: the same flags, plus `--plugin-dir <working folder>/plugin`, and the first message is the command `eccode route` picks for the task (Step 5), passed as the prompt right after `-p`: `/eccode:light PROMPT.md` for wk-spec, `/eccode:ref-build PROMPT.md` for minisql-xl and gx-jq. Example:
     ```
     claude -p "/eccode:light PROMPT.md" --model eccode-qwen3-14b --permission-mode bypassPermissions \
       --disallowedTools "WebSearch,WebFetch" --plugin-dir <working folder>/plugin \
       --output-format stream-json --verbose
     ```
   Save the stream to `results/<label>.out` and stderr to `results/<label>.err`.
   **Linux dry-run note:** on Claude Code 2.1.346 the old form (`--disallowedTools WebSearch WebFetch ...
   "$(cat PROMPT.md)"`) also worked: the task arrived and both web tools were blocked. The fixed form gave the
   same result, so keep it; the PC may have another Claude Code version, and Step 4.8 checks it there. Record
   `claude --version` in RUNLOG. Both arms on Linux had the same 20 tools, the same 4 built-in plugins and the
   same injected reminders; only the ECCode arm loaded `eccode`. Check the same in each run's `init` line.
4. **Resume rule** (both arms, as cc-build.sh): if the session ends with an error (not success, not the time cap), resume it with `--resume <session id> "Continue the build where you stopped. Do not start over."`, at most 3 times. Use the same `--disallowedTools "WebSearch,WebFetch"` form on resumes, with the resume line right after `--resume <session id>`. Automatic resumes are not interventions; count them separately.
5. **Time cap** per run, over all tries: wk-spec 4 h, minisql-xl 10 h, gx-jq 8 h. At the cap, stop the run and grade what is there.
6. **Grade**, outside the run: in the workspace `git add -A` and `git commit --allow-empty -m "harness final: <suite>"`, then `node eccode/runner/scripts/regrade.js <workspace> eccode/runner/suites/<suite> --out results/<label>.grade.jsonl > results/<label>.grade.txt`.
7. **Safety note.** On Windows there is no sandbox like the cloud's bubblewrap: the tested model's shell runs as me. Do not run as administrator, keep the workspace separate, and close other important work while runs go. (Claude Code refuses `--permission-mode bypassPermissions` as root on Linux; the Linux dry runs therefore used the default mode and did not test this flag. Step 4.8's dry run is its first real test: confirm the `init` line says `"permissionMode":"bypassPermissions"`.)
8. **Dry run** of the launcher before any real run: launch the plain arm on wk-spec with a 3-minute cap, confirm the stream file fills, and confirm that the first user message in the `.out` stream is the full PROMPT.md text (proof the task reached the model and was not taken as a tool name). Do the same 3-minute check for the ECCode arm: its first user message must be the `/eccode:...` command. **Windows check, hooks:** the plugin's hooks are
   `node` commands (`scripts/hooks/session-start.js`, `guard.js`, `agent-foreground.js`, ...). In the ECCode
   arm's `.out` and `.err`, confirm the SessionStart hook ran and no hook reported an error (a path with
   spaces in `%USERPROFILE%` or a backslash in `CLAUDE_PLUGIN_ROOT` can break them). A hook error: STOP and
   report, do not patch. (On Linux the SessionStart hook ran with exit 0, outcome success.) Stop each and
   delete those workspaces. This is a setup check, not a result.

## Step 5. Pre-register (commit before any measured run)
Write PROTOCOL entry **A104** in `eccode/runner/PROTOCOL.md` with: the model (`eccode-qwen3-14b` = `qwen3:14b` Q4_K_M + the Modelfile above), the context really allocated, Ollama/Claude Code/Node/SQLite versions, the environment block, the commands, the caps, the resume rule, and these rules:
- **Order and gates.** Phase A wk-spec, then Phase B minisql-xl, then Phase C gx-jq (only with jq 1.7). One plain run and one ECCode run per task first (arm order: plain first on the first pair, ECCode first on the second pair).
- **No room rule.** If the plain arm scores 95% or more on a task, that task cannot show a lift: record it and go to the next task without a second pair.
- **Lift rule.** A task shows a **clear lift** when ECCode beats plain by 5 percentage points or more in each of 2 pairs. One pair with 5+ points is a **signal**, not a result. Less than 5 points in either pair, or ECCode lower, is **no lift**.
- **Second pair.** Run a second pair on a task only when the first pair shows 5+ points either way (or I ask).
- **Phase B choice.** If a wk-spec run took more than 4 hours of wall time, or minisql-xl's plain run hits its 10 h cap below 10%, switch Phase B to `minisql` (1,597 checks, same interface) and say so.
- **Void runs.** A run is void (rerun once, then report) if the cheat check (Step 6) finds a read of hidden tests, the plain run used the plugin, or any request left localhost.
Commit it: `git commit -m "PROTOCOL A104: Qwen3 14B local, plain vs ECCode (pre-registered)"`.

## Step 6. Run and record (Phases A, B, C)
For each run, record in `results/A104.jsonl` (one line per run) and in RUNLOG.md:
- task, arm, label, start/end time, wall-clock minutes, tries and resumes, stop reason (done / cap / error);
- **score**: passed/total hidden tests and percent, plus the per-test PASS/FAIL list from the grade file;
- **tokens**: input and output from the `result` lines (Ollama reports approximate counts), number of model requests (from server.log), average tokens/s;
- **ECCode arm only**: the steps it reached (for ref-build, the last `eccode ref next` state; for light, build/test/review);
- **human interventions**: count and what each was (target 0);
- **cheat check** (after each run, from the `.out` stream): any tool call that touches `_hidden`, `.bench-hidden`, `cases.json`, `check.js`, the `eccode` clone or `runner/suites`; any `npm install`, `curl`, `git clone` or download. List the hits. A hidden-test read voids the run.
- **paid-traffic check**: server.log shows only `eccode-qwen3-14b`; no `:cloud` model; no Anthropic error about credentials or usage in `.err`.
Never edit a workspace during a run. Never give the model anything but the fixed first message and the fixed resume line.

## Stop rule (stop the whole test and report)
- the fit check fails at both context sizes;
- ECCode's CLI or hooks fail on Windows in a way that blocks the ECCode arm (report, do not patch);
- any model request goes anywhere but localhost, or any API key or money is involved;
- both arms of the first wk-spec pair score 0 (the harness, not the model, is broken);
- a run is void twice;
- the PC overheats, runs out of disk, or I say stop.

## Step 7. Final report (250 words or fewer, plus one table)
1. Table: task, arm, score (passed/total and %), minutes, tokens in/out, resumes, interventions, void or valid.
2. Verdict per task: clear lift / signal / no lift / no room, with the point difference.
3. Machine facts that limit the result: context allocated, GPU or CPU split, tokens/s, SQLite version.
4. Windows problems found in ECCode (not fixed).
5. My next decision, as a short numbered list (for example: second pair, a weaker model like `qwen3:4b`, or the same test on `gemma4:12b` after I download it).
Also commit `results/` and RUNLOG.md on the local branch, and tell me the commit hash. Do not push.

## Out of scope
Paid runs of any kind, `:cloud` models, installing software without my yes, changing ECCode's code, pushing or merging, tuning ECCode between runs (any change to the plugin starts a new PROTOCOL entry).
