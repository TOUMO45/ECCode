# RUNLOG: A104 prep, Steps 1 and 2 on LINUX (cloud container, 2026-12-13)

NOT the PC. This proves ECCode and the checker at commit 6b0699b0 on Linux only. Re-run Steps 0-2 on the
Windows PC before any model run. No model was called; no API used.

## Machine (Linux container)
node v22.23.5 | git 2.43.0 | Python 3.13.18 | node:sqlite 3.54.1 (matches minisql-xl) | jq-1.7 at /usr/bin/jq

## Step 1
- Clone branch claude/compassionate-archimedes-t73c3q, core.autocrlf false, checkout 6b0699b0
  = 6b0699b03026cb0af1d7d8dbf4928b565f597920 ("docs: STATUS.md after the 13 Dec master prompt"). Commit present.
- Local branch local/qwen3-14b-A104 created. Nothing committed, nothing pushed.
- npm test: 1900 tests, 1833 pass, 1 fail, 66 skipped, 651 s. Log: npm-test.log
  - FAIL #800 tests/gf-iso-sandbox.test.js:190 "A1: authorizeRun runs a canary ..." (v.ok false):
    the bubblewrap+Landlock sandbox canary cannot start in this container. It is the cloud runner's
    isolation code, not used by `eccode route` / `eccode ref next` or the plugin's commands/hooks
    (grep: no sandbox reference in plugin/commands or plugin/hooks). Not a blocker for the ECCode arm.
- plugin/ built exactly as cc-build.sh lines 68-69 (.claude-plugin agents bin commands hooks lib schemas
  scripts skills templates package.json + runner/lib). plugin/plugin.commit = 6b0699b0...
- CLI smoke test from plugin copy:
  - wk-spec PROMPT.md -> `eccode route` = light: /eccode:light
  - minisql-xl PROMPT.md -> `eccode route` = ref: /eccode:ref-build
  - `eccode ref next` -> "Step 1 of 6: the map (not passed)", hands work to ref-mapper. Works.

## Step 2 (checker)
| Check | Expected | Got |
|---|---|---|
| wk-spec validate.js: fixture | 0/119 | 0/119 |
| wk-spec validate.js: _reference | 119/119 | 119/119 |
| wk-spec robustness (hang / crash / stdout) | isolated | 118, 113, 119 /119 |
| wk-spec cross-check vs _crosscheck/invoice.py | 0 disagreements | 3156 scenarios, 0 disagreements; "valid" |
| gx-jq validate.js: fixture | 0/2008 | 0/2008 |
| gx-jq _reference with spawn allowed | 2008/2008 | 2008/2008 |
| gx-jq _reference graded as a build (no spawn) | 0/2008 | 0/2008; "valid" |
| gx-jq _selftest/hasty (info) | - | 864/2008 |
| minisql-xl empty workspace via regrade.js | 0/4475 | 0/4475 |
| minisql-xl _hidden/cases.json sqlite | 3.54.1 | 3.54.1 |
| wk-spec stub (invoice() returns {}) via regrade.js | low, runs to end | 1/119 (passes only an "errors: ... do not overlap" test); ran to end in 5 s |

Logs: val-wk-spec.log, val-gx-jq.log, results/empty-minisql-xl.grade.*, results/stub-wk-spec.grade.*
Verdict: checker trusted on Linux. All Step 2 checks agree.

## Step 3 dry checks on LINUX (no Ollama, no model; 2026-12-13)
Ollama and the model cannot run here (no GPU, ollama.com blocked), so Steps 3.1-3.3 (env vars, Modelfile,
speed probe, `ollama ps`) are NOT done. Instead dry/fake-ollama.js stood in for Ollama on 127.0.0.1:11434: it
records every request and answers "OK" (or asks for an Agent call). Claude Code 2.1.346, started from an
empty environment (env -i) with exactly the Step 4.2 variables (dry/run-arm.sh), CTX=32768.
Every run was traced with `strace -e connect`: the ONLY network connection in every run was 127.0.0.1:11434.

| Check | Result |
|---|---|
| Model name in every request (main + subagents) | only `eccode-qwen3-14b` |
| Subagents: eccode:architecture-reviewer (model: opus), eccode:backend-engineer (model: sonnet) | both sent as `eccode-qwen3-14b` |
| Context window Claude Code uses | 32768 (from CLAUDE_CODE_MAX_CONTEXT_TOKENS); no 1M warning; stderr notes `unrecognized_model` only |
| max_tokens per request | 8192 (CLAUDE_CODE_MAX_OUTPUT_TOKENS honoured) |
| Request carries `thinking: {"type":"adaptive"}` | yes: confirm on the PC that Ollama accepts it |
| Fixed overhead, no plugin (system 7.7K chars + 12 tools 31.3K chars + msgs) | 50,168 chars request body = est. 12.4K tokens at 4 chars/token, ~15.2K at 3.3 |
| Fixed overhead, with --plugin-dir | 59,650 chars = est. 14.7K tokens (4 c/t), ~18.1K (3.3 c/t) |
| Overhead / 32K window | ~38-46% plain, ~45-55% with plugin: under the 60% line, but close. The real count from Ollama on the PC decides |
| Plugin SessionStart hook | ran, exit 0, outcome success |
| Plain arm, fixed form (stdin + "WebSearch,WebFetch") | task text arrived in full (787 chars); WebSearch/WebFetch not in tools |
| Old form (`--disallowedTools WebSearch WebFetch ... "$(cat PROMPT.md)"`) | ALSO worked on 2.1.346: task arrived (786 chars, trailing newline lost), Web* blocked. The feared bug did not reproduce; the fixed form stays (same result, no risk) |
| ECCode arm `/eccode:light PROMPT.md` | arrived as the command, expanded to the light-path instructions; plugin `eccode` loaded; plain arms load no eccode |
| Both arms | same 20 tools, same 4 built-in plugins, same injected reminders |

Not tested here (needs the PC): Ollama env vars, Modelfile, tokens/s, `ollama ps` CONTEXT/PROCESSOR, real token
counts, server.log, and `--permission-mode bypassPermissions` (Claude Code refuses it as root in this
container; the dry runs used default mode, which does not change what is sent while the fake model calls no
tools except Agent).

## Plan changes after the Linux checks (2026-12-13)
- Branch `local/qwen3-14b-A104` pushed to GitHub (with the user's yes): `29b87189` = this plan + this log on
  top of `6b0699b0`. No pull request.
- Plan Step 1.2 changed (commit `00c3e5d0`, pushed): the branch now exists on GitHub, so the PC must NOT run
  `git switch -c local/qwen3-14b-A104` (that would fork a second branch of the same name from `6b0699b0`).
  Instead: `git -C eccode fetch origin local/qwen3-14b-A104` then `git -C eccode switch local/qwen3-14b-A104`,
  and check that `git -C eccode diff --stat 6b0699b0 HEAD` lists only `runner/A104/` files (plugin code is
  exactly `6b0699b0`'s), else STOP.
- Plan Step 1.4 changed with it: `plugin.commit` line 1 = `29b87189`; line 2 = the actual HEAD if later
  (e.g. `00c3e5d0` or a later plan-only commit). Same plugin files either way.
- Step 3 dry-check scripts committed (commit `99208749`, pushed) in `runner/A104/dry/`:
  - `fake-ollama.js`: stands in for Ollama on 127.0.0.1:11434; logs each request (model, sizes, tool names,
    first message; no auth values) to requests.jsonl and answers "OK", or, when the prompt holds `SPAWN_TEST`,
    asks for an `eccode:architecture-reviewer` (opus) then an `eccode:backend-engineer` (sonnet) agent.
    Run: `node fake-ollama.js requests.jsonl 11434`.
  - `run-arm.sh`: starts `claude` from `env -i` with the Step 4.2 variables (`W=` overrides the folder,
    `CTX=` the window). LINUX DRY RUN ONLY: never on Windows (env -i drops SYSTEMROOT; see plan Step 4.2).
    Traced with `strace -f -qq -e trace=connect`.
  - Run outputs (.out/.err, requests.jsonl, strace files) were not committed; their results are the Step 3
    table above. All commits since `6b0699b0` touch only `runner/A104/`, so the plugin code is unchanged.
