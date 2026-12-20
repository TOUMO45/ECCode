# A112 PLAN: the rest of the task screen, with subagents kept in the graded workspace

A111 S1 screened three tasks and none qualified. It also found that the plain model can put all of its work into
subagents that run in git worktrees, which the grader never sees. The owner closed A111 after S1 and chose to fix that
first. A112 is A111's harness plus a hook that keeps subagents in the workspace, and it screens the three tasks A111
did not reach. The two tasks it picks go to A113, the pairs. Rules: `runner/A112/PROTOCOL-A112.md`.

## Hard rules
A111's rules apply, with A112's files: this file, `PROTOCOL-A112.md`, `a112-kaggle.sh`, `agent-inplace.js` and
`agent-probe.js` (and A111's `netblock.c`, A110's `msg-probe.js`, A109's `skill-probe.js`) are committed and pushed
before the first screen run. Any later change to the plugin, the script or these rules starts a new entry. Results go
on branch `local/a105-kaggle`.
Push only with the owner's yes. No pull request. Stop and ask when a step fails for a reason this file does not cover.

## Changes from A111
| A111 | A112 | Why |
|---|---|---|
| A subagent may run in a git worktree (`isolation`) | A `PreToolUse` hook on `Agent`, in both arms, drops `isolation`; loaded from a root-owned settings file with `--settings` | In A111 S1, wk-async's work stayed in worktrees and was never graded; A109 S3 and A110 S3 lost ECCode's reviewer the same way. |
| `EnterWorktree`, `ExitWorktree` offered | Disallowed in both arms | They move the main agent into a worktree. Never used so far; ECCode does not use them. |
| Five guards at fit | Adds the in-place guard: control in a worktree, both arms in the workspace | Proves the hook on the machine, with its Claude Code. |
| Record fields | Adds `in_place_hook`, `isolation_dropped`, `worktrees_left`; per run `inplace.txt` | A run without the hook is void; drops and leftover worktrees are reported. |
| Two screen sessions | One session: `screen gx-secure-api ledger-fix wk-hostile` | A111 S1's tasks are not rerun (protocol). |
| `/kaggle/working/a111`, `A111.jsonl` | `/kaggle/working/a112`, `A112.jsonl` | New entry. |

## GPU budget
On 2026-12-20 at 04:12 UTC the quota left was 22 h 18 min, for this week. Start a session only if the quota left
covers its cap plus 40 minutes: three runs of 90 minutes, 4.5 h, so 5.2 h of quota.
| Session | What | Cap | Session time |
|---|---|---|---|
| S1 | setup, check, fit, `screen gx-secure-api ledger-fix wk-hostile` | 3 × 90 min | up to 5 h |

Kaggle timeout per session: 21,600 s.

## Session
```
!git clone -q --depth 30 --branch local/a105-kaggle https://github.com/TOUMO45/ECCode.git /opt/a105/eccode
!S=/opt/a105/eccode/runner/A112/a112-kaggle.sh; bash $S setup && bash $S check && bash $S fit && bash $S screen gx-secure-api ledger-fix wk-hostile
```

Expected:
1. **setup:** "diff only runner/A104-A112", the network block line as in A111, then `in-place hook:
   /usr/local/lib/a112-settings.json runs /usr/local/lib/a112-agent-inplace.js before each Agent call; a subagent
   asked for isolation works in the workspace`, 100% GPU.
2. **check:** as A111 S1, ending with the six untouched scores and "matches the Linux baseline".
3. **fit:** a little below A111 S1's 8,177 plain and 9,580 ECCode (two tools fewer), then the guards as in A111 S1,
   the skills guard with `tools 17`, and `in-place guard: plain control: the subagent's file is in the worktree; plain
   hooked: the subagent's file is in the workspace; eccode hooked: the subagent's file is in the workspace`.
4. **screen:** per task, the run line and the done line, which now ends with `blocked N, isolation dropped N,
   worktrees left N, void …`, and `screen done: …` at the end.

Anything else: stop and ask.

## After S1
- Results under `runner/A112/kaggle/S1/`, in A111's layout. Fetch the output list with paging (Kaggle returns 100
  files a page; A111 S1 had 108). For each run, also report the main agent's reads before its first write
  (`node runner/A109/reads-before-write.js <stream>`), the block's refusals (`<label>/netblock.txt`) and the hook's
  drops (`<label>/inplace.txt`). This is information, not a rule.
- Apply the qualify and floor rules, rank with A111 S1's results (none qualified), and write `RESULTS-A112.md` with
  the two chosen tasks. If fewer than two qualify: stop and ask.
- A113 is registered and pushed (pairs on the two tasks, caps and order) before its first run.
- **Everything else:** rules, stop conditions, known risks and the final report are as in
  `runner/A106/kaggle-plan.md`.
