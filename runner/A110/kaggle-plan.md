# A110 PLAN: A109 with the brief inline on the light path. Qwen3 14B alone vs Qwen3 14B + ECCode on Kaggle

A109's wk-spec pair scored 0/119 on both arms: no lift (`runner/A109/RESULTS-A109.md`). Its ECCode main agent never
read SPEC.md. Qwen3 14B makes at most one read before it writes, and with only the file name `PROMPT.md` in its first
message, that read went to PROMPT.md (`runner/A109/INVESTIGATION-A109-spec-skip.md`). A110 gives the light path the
brief's text as its first message, as the plain arm already gets it, and proves on each machine what each arm receives
first. Nothing else changes.

**The question (as A104-A109):** on the same tasks and the same checker, does Qwen3 14B with ECCode score clearly
higher than Qwen3 14B alone?

## Hard rules
A109's rules apply, with A110's files: this file, `PROTOCOL-A110.md`, `a110-kaggle.sh` and `msg-probe.js` (and A109's
`skill-probe.js`) are committed and pushed before the first measured run. Any later change to the plugin, the script
or these rules starts a new entry. Results go on branch `local/a105-kaggle`. Push only with the owner's yes. No pull
request. Stop and ask when a step fails for a reason this file does not cover.

## Changes from A109
| A109 | A110 | Why |
|---|---|---|
| ECCode wk-spec first message `/eccode:light PROMPT.md` | `/eccode:light <the text of PROMPT.md>` | A109 S3: the model's one read before writing went to PROMPT.md, and its main agent never read SPEC.md. |
| Fit: offline, skills and skill-call guards | Also a **first-message guard**: a fake model records each arm's first message in the run's workspaces | It proves the change where it runs. In local tests it stopped the session when the light path got the file name again, and when ref-build got the brief. |
| Record fields | Adds `first_message` | Each result says what the model received first. |
| `/kaggle/working/a109`, `A109.jsonl` | `/kaggle/working/a110`, `A110.jsonl` | New entry. |

Unchanged: everything else in A109, including `/eccode:ref-build PROMPT.md` for minisql.

## GPU budget
5 h 10 min were left on 16 Dec; the weekly quota resets on 2026-12-19 00:00 UTC. Start a session only if the quota
left covers its cap plus 40 minutes. Otherwise wait for the reset. So S1 and S2 can run before the reset, and S3-S5
after it.
| Session | What | Cap | Session time |
|---|---|---|---|
| S1 | setup, check, fit (offline, skills, skill-call and first-message guards), two 3-minute dry runs | - | about 15 min |
| S2 | wk-spec, plain | 4 h | up to 4.3 h |
| S3 | wk-spec, ECCode | 4 h | up to 4.3 h |
| S4 | minisql, ECCode | 7 h | up to 7.3 h |
| S5 | minisql, plain | 7 h | up to 7.3 h |

## Session 1: setup and checks
```
!git clone -q --depth 30 --branch local/a105-kaggle https://github.com/TOUMO45/ECCode.git /opt/a105/eccode
!S=/opt/a105/eccode/runner/A110/a110-kaggle.sh; bash $S setup && bash $S check && bash $S fit && bash $S dry plain && bash $S dry eccode
```
Expected, as A109 S1 (`runner/A109/RESULTS-A109.md`), with these differences:
1. **setup:** "diff only runner/A104-A110".
2. **check:** as A109.
3. **fit:**
   - About A109's numbers: 8,177 plain (room 19,783) and 9,580 ECCode (room 18,380). The fit call does not use the
     first message.
   - The offline, skills and skill-call guards as in A109.
   - Then, new: `first-message guard: wk-spec eccode: the light path + the whole brief (…); minisql eccode: ref-build
     + PROMPT.md, not the brief (…); wk-spec plain: the brief (…)`. Locally the counts were 4,185, 3,755 and 1,962
     characters. Paths and git status can move them a little.
4. **dry plain / dry eccode:** as A109: `tools 19`, `skills 2` or `16`, hooks, `void false`, 0 requests over 40,960.
   - The ECCode run line reads `first message: /eccode:light + the brief's text (787 bytes)`.
   - A new information line, not a check: `main agent until its first write: …`.

Anything else: stop and ask.

## Sessions 2-5
```
!git clone -q --depth 30 --branch local/a105-kaggle https://github.com/TOUMO45/ECCode.git /opt/a105/eccode
!S=/opt/a105/eccode/runner/A110/a110-kaggle.sh; bash $S setup && bash $S fit && bash $S run wk-spec plain
```
- **Last command per session:** S2 `run wk-spec plain`, S3 `run wk-spec eccode`, S4 `run minisql eccode`, S5
  `run minisql plain`.
- **Every session:** it runs headless as a committed version. Setup and the fit check, with all four guards, run
  every time.
- **Results:** under `runner/A110/kaggle/S<n>/`. For each run, also report the main agent's reads before its first
  write (`node runner/A109/reads-before-write.js <stream>`) and whether it read SPEC.md. This is information, not a
  rule.
- **Overflow:** a run with `server_overflow_requests` above 0 keeps its score and is reported; the next session
  waits for the owner.
- **Everything else:** rules, stop conditions, known risks and the final report are as in
  `runner/A106/kaggle-plan.md`.
