# A111 PLAN: a task screen for Qwen3 14B alone on Kaggle

Every wk-spec run with Qwen3 14B scored 0 or 1 of 119 tests, with and without ECCode. On a task where both arms sit at
the floor, the A104 question (does ECCode lift Qwen3 14B?) cannot be answered. A111 runs the plain model once on six
smaller tasks, with A110's harness, and picks the two where it moves the score but leaves room above. A112 then runs
the pairs on those two. Rules: `runner/A111/PROTOCOL-A111.md`.

## Hard rules
A110's rules apply, with A111's files: this file, `PROTOCOL-A111.md` and `a111-kaggle.sh` (and A110's `msg-probe.js`,
A109's `skill-probe.js`) are committed and pushed before the first screen run, and only after A110 S3 has run. Any
later change to the plugin, the script or these rules starts a new entry. Results go on branch `local/a105-kaggle`.
Push only with the owner's yes. No pull request. Stop and ask when a step fails for a reason this file does not cover.

## Changes from A110
| A110 | A111 | Why |
|---|---|---|
| Tasks wk-spec and minisql, both arms | Six screen tasks, plain only, one run each | Find tasks off the floor before pairing. |
| Caps 240 and 420 min | 90 min per screen task | Enough to see movement; three tasks fit one session. |
| Check: minisql and wk-spec baselines | Also each screen task's untouched score, which must match the protocol's table | The qualify rule compares with it. |
| Record fields | Adds `untouched`, `untouched_pct` | Each record carries its baseline. |
| `run`, `dry` | Adds `screen <suite>...` | One command per session; refuses a task outside the screen. |
| Claude Code's stream idle timeout: 5 minutes (default) | 30 minutes, checked at fit | In A110 S2 every `Write` over about 4,000 tokens timed out, about 2.8 of 4 hours. |
| `/kaggle/working/a110`, `A110.jsonl` | `/kaggle/working/a111`, `A111.jsonl` | New entry. |

## GPU budget
The weekly quota resets on 2026-12-19 00:00 UTC. A110 S3 (4 h cap) runs first. Start a session only if the quota left
covers its cap plus 40 minutes. A screen session's cap is three runs of 90 minutes: 4.5 h, so 5.2 h of quota.
| Session | What | Cap | Session time |
|---|---|---|---|
| S1 | setup, check, fit, `screen wk-async wk-diagnose wk-env` | 3 × 90 min | up to 5 h |
| S2 | setup, check, fit, `screen gx-secure-api ledger-fix wk-hostile` | 3 × 90 min | up to 5 h |

Kaggle timeout per session: 21,600 s.

## Sessions
```
!git clone -q --depth 30 --branch local/a105-kaggle https://github.com/TOUMO45/ECCode.git /opt/a105/eccode
!S=/opt/a105/eccode/runner/A111/a111-kaggle.sh; bash $S setup && bash $S check && bash $S fit && bash $S screen wk-async wk-diagnose wk-env
```
S2 ends with `screen gx-secure-api ledger-fix wk-hostile`.

Expected:
1. **setup:** "diff only runner/A104-A111", 100% GPU.
2. **check:** as A110 (validator valid; minisql 0/1597; wk-spec 1/119), then `screen tasks, untouched: wk-async 36/87,
   wk-diagnose 59/100, wk-env 2/98, gx-secure-api 72/171, ledger-fix 89/134, wk-hostile 0/102`.
3. **fit:** as A110 S1. About 8,177 plain and 9,580 ECCode, then the four guards, then `stream idle timeout in the
   model's environment: CLAUDE_STREAM_IDLE_TIMEOUT_MS=1800000 …`.
4. **screen:** per task, `run <task>-plain-1: <task> / plain, cap 90 min, first message: PROMPT.md on stdin`, then the
   done line with `untouched X%`, and `screen done: …` at the end.

Anything else: stop and ask.

## After S2
- Results under `runner/A111/kaggle/S<n>/`, in A110's layout. For each run, also report the main agent's reads before
  its first write (`node runner/A109/reads-before-write.js <stream>`). This is information, not a rule.
- Apply the qualify and floor rules, rank, and write `RESULTS-A111.md` with the two chosen tasks. If fewer than two
  qualify: stop and ask.
- A112 is registered and pushed (pairs on the two tasks, caps and order) before its first run.
- **Everything else:** rules, stop conditions, known risks and the final report are as in
  `runner/A106/kaggle-plan.md`.
