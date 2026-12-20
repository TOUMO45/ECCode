# A113 PLAN: four small calibrated tasks, a plain screen, then pairs

A111 S1 and A112 S1 screened six tasks with plain Qwen3 14B and none qualified: the tasks were too large for the
model. A113 screens four new small tasks (`runner/suites/cal-*`), each with six independent bugs and a 40-test grade,
then asks A104's question in pairs on the two it picks. Rules: `runner/A113/PROTOCOL-A113.md`. Design:
`runner/A113/DESIGN-A113.md`.

## Hard rules
A112's rules apply, with A113's files: this file, `PROTOCOL-A113.md`, `DESIGN-A113.md`, `a113-kaggle.sh`, the kit
(`cal-kit/`, `cal-make-fixture.js`, `cal-validate.js`, `test/`), the four suites, and the files A113 uses from earlier
entries unchanged (A112's `agent-inplace.js` and `agent-probe.js`, A111's `netblock.c`, A110's `msg-probe.js`, A109's
`skill-probe.js`) are committed and pushed before the first screen run. Any later change to the plugin, the script,
the suites or these rules starts a new entry. Results go on branch `local/a105-kaggle`.
Push only with the owner's yes. No pull request. Stop and ask when a step fails for a reason this file does not cover.
Do not store a GitHub token in Kaggle. Count any manual action during a session as an intervention.

## Changes from A112
| A112 | A113 | Why |
|---|---|---|
| Screen: gx-secure-api, ledger-fix, wk-hostile (90 to 900 lines, briefs up to 4,742 bytes) | Screen: cal-orders, cal-signup, cal-cart, cal-text (101 to 191 lines, prompts about 1,300 characters) | None of A111's and A112's six tasks qualified; three runs broke the code or wrote none that worked. |
| Grades of 87 to 171 tests, bugs that depend on each other | 40 tests: 5 per bug, 10 regression; each bug worth exactly 5 tests whatever the others are | Partial credit that a 14B model can earn one bug at a time. |
| 90-minute cap | 45-minute cap | Small tasks; four runs fit one session. |
| Check step: the six old tasks | The six old tasks, then the four new ones (10/40 each) | Proves the new baselines on the machine. |
| Setup allows `runner/A104-A112` | Allows `runner/A104-A113` and `runner/suites/cal-*` | The suites must sit under `runner/suites/`. |
| Screen only; pairs in a later entry | Screen and pairs in this entry, with the owner's real-fix rule | The pairs are pre-registered now. |
| `/kaggle/working/a112`, `A112.jsonl` | `/kaggle/working/a113`, `A113.jsonl` | New entry. |
| Clone `--depth 30`; the plugin-code check passed when the plugin commit was not in the clone | Clone the whole branch (`--single-branch`); `guard` (run by setup) stops if the plugin commit is missing | A113's branch is more than 30 commits past the plugin commit. |

## GPU budget
On 2026-12-20 at 22:27 UTC the quota left was 18 h 14 min, for this week. Start a session only if the quota left
covers its cap plus 40 minutes: four runs of 45 minutes, 3 h, so 3 h 40 min of quota.
| Session | What | Cap | Session time |
|---|---|---|---|
| S1 | setup, check, fit, `screen cal-orders cal-signup cal-cart cal-text` | 4 × 45 min | up to about 3 h 15 min |
| S2 | setup, check, fit, the first pair on each chosen task | 4 × 45 min | up to about 3 h 15 min |
| S3 | setup, check, fit, the second pairs that the first pairs call for | up to 4 × 45 min | up to about 3 h 15 min |

All three sessions, at their caps, need about 9 h 45 min of the 18 h 14 min. Kaggle timeout per session: 21,600 s.

## S1
```
!git clone -q --single-branch --branch local/a105-kaggle https://github.com/TOUMO45/ECCode.git /opt/a105/eccode
!S=/opt/a105/eccode/runner/A113/a113-kaggle.sh; bash $S setup && bash $S check && bash $S fit && bash $S screen cal-orders cal-signup cal-cart cal-text
```

Expected:
1. **setup:** "diff only runner/A104-A113 and runner/suites/cal-*", the network block line as in A112 S1, then
   `in-place hook: /usr/local/lib/a113-settings.json runs /usr/local/lib/a113-agent-inplace.js before each Agent
   call; a subagent asked for isolation works in the workspace`, 100% GPU.
2. **check:** as A112 S1, then `untouched: wk-async 36/87, wk-diagnose 59/100, wk-env 2/98, gx-secure-api 72/171,
   ledger-fix 89/134, wk-hostile 0/102, cal-orders 10/40, cal-signup 10/40, cal-cart 10/40, cal-text 10/40` and
   "matches the Linux baseline".
3. **fit:** as A112 S1 (8,169 plain and 9,572 ECCode input tokens; the fit's task is unchanged), the guards as in
   A112 S1, the skills guard with `tools 17`, and `in-place guard: plain control: the subagent's file is in the
   worktree; plain hooked: the subagent's file is in the workspace; eccode hooked: the subagent's file is in the
   workspace`.
4. **screen:** per task, the run line and the done line, `<task>-plain-1: done|cap, N/40 (P%; untouched 25%), …,
   isolation dropped N, worktrees left N, void …`, and `screen done: cal-orders cal-signup cal-cart cal-text`.

Anything else: stop and ask.

## After S1
- Results under `runner/A113/kaggle/S1/`, in A112's layout. Fetch the output list with paging (Kaggle returns 100
  files a page). For each run, also report the main agent's reads before its first write
  (`node runner/A109/reads-before-write.js <stream>`), the bugs its final code fixes (grade per group: B1 to B6 and
  regression, from `<label>/<label>.grade.txt`), the block's refusals (`<label>/netblock.txt`) and the hook's drops
  (`<label>/inplace.txt`). This is information, not a rule.
- Apply the qualify, floor and choice rules and write `RESULTS-A113.md` with the screen and the two chosen tasks, in
  the order the choice gives (first task, second task).
  - Fewer than two qualify: stop and ask the owner.
  - All four at 0/40: A113 stops; the owner's next step is a stronger model.
- Push the S1 results with the owner's yes. S2 starts on the owner's go.

## S2: the first pairs
With the chosen tasks `T1` (first) and `T2` (second):
```
!git clone -q --single-branch --branch local/a105-kaggle https://github.com/TOUMO45/ECCode.git /opt/a105/eccode
!S=/opt/a105/eccode/runner/A113/a113-kaggle.sh; bash $S setup && bash $S check && bash $S fit && bash $S run T1 plain && bash $S run T1 eccode && bash $S run T2 eccode && bash $S run T2 plain
```
Expected: setup, check and fit as S1; four run lines and done lines; each ECCode run's record has `first_message`
`/eccode:light + the brief's text (N bytes)`, and each plain run's `PROMPT.md on stdin`. Anything else: stop and ask.

## After S2
- Results under `runner/A113/kaggle/S2/`. For each pair: the two scores, the lead in points, whether the ECCode run
  scores 12/40 or more, and whether the pair counts for ECCode, against it, or is even (the real-fix rule).
- A task whose first pair is even has its verdict: no lift. A task whose first pair counts for or against ECCode
  gets a second pair in S3. If neither task needs one, write the verdicts and close A113.
- Push with the owner's yes. S3 starts on the owner's go.

## S3: the second pairs
Only the tasks that need one, with the arm order reversed: `run T1 eccode && run T1 plain` for the first task,
`run T2 plain && run T2 eccode` for the second, after setup, check and fit. Expected as S2.

## After S3
- Results under `runner/A113/kaggle/S3/`. Each task's verdict from its two pairs; the combined claim only if both
  tasks show a clear lift. Write `RESULTS-A113.md` in full and push with the owner's yes.
- **Everything else:** rules, stop conditions, known risks and the final report are as in
  `runner/A106/kaggle-plan.md`.
