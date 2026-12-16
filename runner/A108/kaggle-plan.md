# A108 PLAN: A107 with Claude Code's bundled skills and Workflow tool off. Qwen3 14B alone vs Qwen3 14B + ECCode on Kaggle

A107 (`runner/A107/kaggle-plan.md`) passed every Session 1 check, and its offline settings held. Its S2 (wk-spec,
plain) lost the task, though: the model called Claude Code's bundled `update-config` skill, whose ~87K tokens of
text overflowed the 40,960 tokens Ollama holds. Ollama then silently dropped the oldest messages, the task among
them (`runner/A107/RESULTS-A107.md`). A108 turns the bundled skills and the Workflow tool off for both arms. It
proves this on each machine before any run, and it counts requests over Ollama's limit. Nothing else changes.

**The question (as A104-A107):** on the same tasks and the same checker, does Qwen3 14B with ECCode score clearly
higher than Qwen3 14B alone?

## Hard rules
A107's rules apply, with A108's files: this file, `PROTOCOL-A108.md` and `a108-kaggle.sh` are committed and pushed
before the first measured run. Any later change to the plugin, the script or these rules starts a new entry.
Results go on branch `local/a105-kaggle`. Push only with the owner's yes. No pull request. Stop and ask when a
step fails for a reason this file does not cover.

## Changes from A107
| A107 | A108 | Why |
|---|---|---|
| 16 bundled Claude Code skills offered to both arms | `CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1`: only `doctor` (not model-invocable) and `plugin-authoring` remain, plus the plugin's own skills | A107 S2's `update-config` call added ~87K tokens and Ollama dropped the task. |
| `--disallowedTools WebSearch,WebFetch` in runs only | `WebSearch,WebFetch,Workflow` in runs and the fit call | With the skills off, 2.1.346 puts ~4.4K tokens of workflow-authoring text into the Workflow tool on every request. |
| Fit check: answers, room, localhost, offline guard | Also a **skills guard**: no other built-in skill and no disallowed tool in either arm's init line | Shows on each machine that the switch holds. In local tests it stopped the session when the switch or the flag was removed. |
| `ollama_truncated` only | Also `reported_max_input` and `server_overflow_requests` (requests above 40,960) | `truncated` stayed 0 while Ollama cut A107 S2's prompts from ~106K to ~17K tokens. |
| `/kaggle/working/a107`, `A107.jsonl` | `/kaggle/working/a108`, `A108.jsonl` | New entry. |

Unchanged: everything else in A107, including the offline guard and the void rule.

## GPU budget
About 7.7 GPU hours were left after A107 S2, in the week that resets on 2026-12-19 00:00 UTC. Start a session only
if the quota left covers its cap plus 40 minutes. Otherwise wait for the reset.
| Session | What | Cap | Session time |
|---|---|---|---|
| S1 | setup, check, fit (offline and skills guards), two 3-minute dry runs | - | about 15 min |
| S2 | wk-spec, plain | 4 h | up to 4.3 h |
| S3 | wk-spec, ECCode | 4 h | up to 4.3 h |
| S4 | minisql, ECCode | 7 h | up to 7.3 h |
| S5 | minisql, plain | 7 h | up to 7.3 h |

## Session 1: setup and checks
```
!git clone -q --depth 30 --branch local/a105-kaggle https://github.com/TOUMO45/ECCode.git /opt/a105/eccode
!S=/opt/a105/eccode/runner/A108/a108-kaggle.sh; bash $S setup && bash $S check && bash $S fit && bash $S dry plain && bash $S dry eccode
```
Expected, as A107 S1 (`runner/A107/RESULTS-A107.md`), with these differences:
1. **setup:** as A107, with "diff only runner/A104-A108".
2. **check:** as A107.
3. **fit:**
   - Input tokens below A107's 10,790 plain and 12,090 ECCode, so room above 17,170 and 15,870. Locally, with
     the same Claude Code and a fake server's count, the change saved about 2,900 and 2,800 tokens. Kaggle's real
     numbers are measured here. The pass rule is unchanged: room of at least 8,000.
   - Then the offline guard as in A107.
   - Then `skills guard: fit-plain: tools 19, skills 2 (0 plugin, built-in: doctor,plugin-authoring);
     fit-eccode: tools 19, skills 16 (14 plugin, built-in: doctor,plugin-authoring)`.
4. **dry plain / dry eccode:**
   - The init line shows `tools 19 | Web* none`, and `skills 2` plain or `skills 16` ECCode, with
     `built-in: doctor,plugin-authoring`.
   - Hooks and plugins as in A107.
   - `void false` in both.
   - The log line shows `reported max input N (over 0)`.

Anything else: stop and ask.

## Sessions 2-5
```
!git clone -q --depth 30 --branch local/a105-kaggle https://github.com/TOUMO45/ECCode.git /opt/a105/eccode
!S=/opt/a105/eccode/runner/A108/a108-kaggle.sh; bash $S setup && bash $S fit && bash $S run wk-spec plain
```
Last command per session: S2 `run wk-spec plain`, S3 `run wk-spec eccode`, S4 `run minisql eccode`, S5
`run minisql plain`. Each session runs headless as a committed version. Setup and the fit check, with both guards,
run every time. Results go under `runner/A108/kaggle/S<n>/`. A run with `server_overflow_requests` above 0 keeps
its score and is reported; the next session waits for the owner. Rules, stop conditions, known risks and the
final report are as in `runner/A106/kaggle-plan.md`.
