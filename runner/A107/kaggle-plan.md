# A107 PLAN: A106 with package managers offline. Qwen3 14B alone vs Qwen3 14B + ECCode on Kaggle

A106 (`runner/A106/kaggle-plan.md`) passed every Session 1 check, and its 48K window removed A105's compaction
loop. Its ECCode dry run was marked void, though: after the plugin's `eccode route` step failed (no `eccode`
on PATH), the model ran `npm install`, and npm's audit step reached npm's registry
(`runner/A106/RESULTS-A106.md`). A107 runs npm, npx and pip offline in the model's environment, for both arms,
and proves it on each machine before any run. Nothing else changes.

**The question (as A104-A106):** on the same tasks and the same checker, does Qwen3 14B with ECCode score clearly
higher than Qwen3 14B alone?

## Hard rules
A106's six rules, with A107's files: this file, `PROTOCOL-A107.md` and `a107-kaggle.sh` are committed and pushed
before the first measured run. Any later change to the plugin, the script or these rules starts a new entry.
Results go on branch `local/a105-kaggle`. Push only with the owner's yes. No pull request. Stop and ask when a
step fails for a reason this file does not cover.

## Changes from A106
| A106 | A107 | Why |
|---|---|---|
| The model's environment lets npm, npx and pip reach their registries | `npm_config_offline=true`, audit, fund and update notices off, `PIP_NO_INDEX=1`: they never leave the machine | A model's `npm install` voided A106's ECCode dry run, and two voids stop the test. |
| Fit check: both arms answer, room, localhost only | Also an **offline guard**: npm install, npx and pip download as the model's user, under `strace`, must all fail inside the machine | Shows on each machine that the settings hold. In a local test, the guard stopped the session when the settings were removed. |
| `/kaggle/working/a106`, `A106.jsonl` | `/kaggle/working/a107`, `A107.jsonl` | New entry. |

Unchanged: everything else in A106, including the void rule (a connection outside localhost still voids a run).

## GPU budget
About 8.4 GPU hours were left in the week that resets on 2026-12-19 00:00 UTC. Start a session only if the
quota left covers its cap plus 40 minutes. Otherwise wait for the reset.
| Session | What | Cap | Session time |
|---|---|---|---|
| S1 | setup, check, fit (with offline guard), two 3-minute dry runs | - | about 15 min |
| S2 | wk-spec, plain | 4 h | up to 4.3 h |
| S3 | wk-spec, ECCode | 4 h | up to 4.3 h |
| S4 | minisql, ECCode | 7 h | up to 7.3 h |
| S5 | minisql, plain | 7 h | up to 7.3 h |

## Session 1: setup and checks
```
!git clone -q --depth 30 --branch local/a105-kaggle https://github.com/TOUMO45/ECCode.git /opt/a105/eccode
!S=/opt/a105/eccode/runner/A107/a107-kaggle.sh; bash $S setup && bash $S check && bash $S fit && bash $S dry plain && bash $S dry eccode
```
Expected, as A106 S1 (`runner/A106/RESULTS-A106.md`), plus the guard:
1. **setup:** Tesla T4 x2; the three pins; plugin code `6b0699b0` with "diff only runner/A104-A107"; `runner`
   cannot read `/opt/a105`; `ollama ps` shows `100% GPU` and CONTEXT 40960; about 20 tokens/s.
2. **check:** validator valid (3156, 0 disagreements); 0/1597; 1/119.
3. **fit:** `room 17170` plain and `room 15870` ECCode. Then
   `offline guard: npm exit 1 npx exit 1 pip exit 1 - all inside the machine`.
4. **dry plain / dry eccode:** the init line, plugins and hook as in A106, and **`void false` in both**. An
   ECCode dry run that runs `npm install` now gets "up to date" or `ENOTCACHED`, with no outside connection.

Anything else: stop and ask.

## Sessions 2-5
```
!git clone -q --depth 30 --branch local/a105-kaggle https://github.com/TOUMO45/ECCode.git /opt/a105/eccode
!S=/opt/a105/eccode/runner/A107/a107-kaggle.sh; bash $S setup && bash $S fit && bash $S run wk-spec plain
```
Last command per session: S2 `run wk-spec plain`, S3 `run wk-spec eccode`, S4 `run minisql eccode`, S5
`run minisql plain`. Each session runs headless as a committed version, with setup and the fit check (offline
guard included) every time. Results go under `runner/A107/kaggle/S<n>/`. Rules, stop conditions, known risks
and the final report are as in `runner/A106/kaggle-plan.md`.
