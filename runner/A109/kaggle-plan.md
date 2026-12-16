# A109 PLAN: A108 with no callable built-in skill. Qwen3 14B alone vs Qwen3 14B + ECCode on Kaggle

A108 (`runner/A108/kaggle-plan.md`) passed every Session 1 check. Its plain dry run, though, called
`plugin-authoring`, one of the two bundled skills A108's switch leaves on (`runner/A108/RESULTS-A108.md`). That skill
teaches the model to write Claude Code mods, which would load on every resumed try. A109 blocks it with a permission
rule, so no built-in skill can load, and it proves this on each machine before any run. Nothing else changes.

**The question (as A104-A108):** on the same tasks and the same checker, does Qwen3 14B with ECCode score clearly
higher than Qwen3 14B alone?

## Hard rules
A108's rules apply, with A109's files: this file, `PROTOCOL-A109.md`, `a109-kaggle.sh` and `skill-probe.js` are
committed and pushed before the first measured run. Any later change to the plugin, the script or these rules
starts a new entry. Results go on branch `local/a105-kaggle`. Push only with the owner's yes. No pull request.
Stop and ask when a step fails for a reason this file does not cover.

## Changes from A108
| A108 | A109 | Why |
|---|---|---|
| `--disallowedTools WebSearch,WebFetch,Workflow` | adds `Skill(plugin-authoring)` | A108 S1's plain dry run called it. Blocked, it loads nothing. |
| Skills guard reads the init line | Also a **skill-call guard**: a fake model makes Claude Code call `plugin-authoring`, `update-config`, `doctor` (plain) and `eccode:light` (ECCode) | A permission rule does not show in the init line. The guard proves the block where it runs. In local tests it stopped the session when the rule was removed, and when ECCode's skill did not load. |
| `/kaggle/working/a108`, `A108.jsonl` | `/kaggle/working/a109`, `A109.jsonl` | New entry. |

Unchanged: everything else in A108.

## GPU budget
About 7.5 GPU hours were left after A108 S1, in the week that resets on 2026-12-19 00:00 UTC. Start a session only
if the quota left covers its cap plus 40 minutes. Otherwise wait for the reset.
| Session | What | Cap | Session time |
|---|---|---|---|
| S1 | setup, check, fit (offline, skills and skill-call guards), two 3-minute dry runs | - | about 15 min |
| S2 | wk-spec, plain | 4 h | up to 4.3 h |
| S3 | wk-spec, ECCode | 4 h | up to 4.3 h |
| S4 | minisql, ECCode | 7 h | up to 7.3 h |
| S5 | minisql, plain | 7 h | up to 7.3 h |

## Session 1: setup and checks
```
!git clone -q --depth 30 --branch local/a105-kaggle https://github.com/TOUMO45/ECCode.git /opt/a105/eccode
!S=/opt/a105/eccode/runner/A109/a109-kaggle.sh; bash $S setup && bash $S check && bash $S fit && bash $S dry plain && bash $S dry eccode
```
Expected, as A108 S1 (`runner/A108/RESULTS-A108.md`), with these differences:
1. **setup:** "diff only runner/A104-A109".
2. **check:** as A108.
3. **fit:**
   - About A108's numbers (8,177 plain, room 19,783; 9,580 ECCode, room 18,380). The rule does not change the
     prompt.
   - The offline and skills guards as in A108.
   - Then `skill-call guard: plain plugin-authoring: Skill execution blocked by permission rules; plain
     update-config: Unknown skill: update-config; plain doctor: Skill doctor cannot be used with Skill tool due to
     disable-model-invocation…; eccode eccode:light: Launching skill: eccode:light`.
4. **dry plain / dry eccode:** as A108: `tools 19`, `skills 2` or `16`, hooks, `void false`, 0 requests over 40,960.
   A dry run that calls `plugin-authoring` now gets "blocked by permission rules".

Anything else: stop and ask.

## Sessions 2-5
```
!git clone -q --depth 30 --branch local/a105-kaggle https://github.com/TOUMO45/ECCode.git /opt/a105/eccode
!S=/opt/a105/eccode/runner/A109/a109-kaggle.sh; bash $S setup && bash $S fit && bash $S run wk-spec plain
```
Last command per session: S2 `run wk-spec plain`, S3 `run wk-spec eccode`, S4 `run minisql eccode`, S5
`run minisql plain`. Each session runs headless as a committed version. Setup and the fit check, with all three
guards, run every time. Results go under `runner/A109/kaggle/S<n>/`. A run with `server_overflow_requests` above 0
keeps its score and is reported; the next session waits for the owner. Rules, stop conditions, known risks and the
final report are as in `runner/A106/kaggle-plan.md`.
