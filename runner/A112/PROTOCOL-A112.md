# PROTOCOL A112 (pre-registered; copy into runner/PROTOCOL.md when this branch is merged)

**Question for this entry:** the same as A111's. On which tasks does Qwen3 14B alone move the score above the
untouched workspace, while leaving room above it? A112 finishes A111's task screen with one harness change: a
subagent works in the workspace that is graded. It makes no claim about ECCode. The two tasks it picks go to the next
pair entry (A113), where the A104 question is asked again.

- **Why a new entry.** In A111 S1 (`runner/A111/RESULTS-A111.md`), wk-async's plain main agent made no edit itself. It
  called the `Agent` tool four times with `isolation: "worktree"`, so each subagent worked in a git worktree under
  `.claude/worktrees/`, and the run was graded on a workspace that never changed (36/87, the untouched score).
  wk-diagnose also called one. ECCode lost its reviewer's fixes the same way in A109 S3 and A110 S3. The plugin's
  reviewer is meant to fix and commit in place, and its agent file asks for no isolation. The model added it. Nothing
  in A111's protocol or harness stopped either arm from doing so. The owner closed A111 after S1 on 2026-12-20 and
  chose this fix before screening the other three tasks.
- **The harness is A111's.** `runner/A112/a112-kaggle.sh` is `runner/A111/a111-kaggle.sh` with the entry renamed and
  these changes only:
  - **an in-place hook in both arms.** `runner/A112/agent-inplace.js` is a Claude Code `PreToolUse` hook on the
    `Agent` tool (matcher `Agent|Task`). When a call carries `isolation`, the hook passes it on without that field
    (`updatedInput`), so the subagent works in the run's workspace. Nothing else in the call changes. Setup installs
    the hook and a settings file that loads it (`/usr/local/lib/a112-agent-inplace.js`,
    `/usr/local/lib/a112-settings.json`), root owned and read-only for the model's user, and keeps their checksums.
    Every `claude` call (fit, the guards, the runs) gets `--settings /usr/local/lib/a112-settings.json`. Each drop is
    a line in `/var/log/a112-inplace.log`. The stream still shows the call as the model wrote it.
  - **`EnterWorktree` and `ExitWorktree` are disallowed** in both arms, as `Workflow` is. They move the main agent
    itself into a worktree. No saved run from A105 to A111 called them, and ECCode does not use them. The model's
    tool list goes from 19 tools to 17, so the fit numbers will differ a little from A111's. The fit room rule still
    applies.
  - **an in-place guard** in the fit step. A fake model (`runner/A112/agent-probe.js`) makes Claude Code call `Agent`
    with `isolation: "worktree"`, and the subagent write a file in its working directory, as user `runner`, in the
    model's environment. Without the settings file (control), the file must land in a worktree: that proves this
    machine's Claude Code makes them. With the run's flags, plain and ECCode, it must land in the workspace, with one
    more line in the hook's log and no worktree. No connection may leave loopback. The fit step stops otherwise, and
    when the hook or the settings file differs from what setup installed.
  - three more record fields: `in_place_hook` (`intact`, or what is wrong), `isolation_dropped` (the hook's drops
    during the run) and `worktrees_left` (git worktrees in the workspace at the end, made by any route, such as
    `git worktree add` in Bash). Each run also saves the hook's log lines (`<label>/inplace.txt`).
  - setup accepts a branch that differs from the plugin commit in `runner/A104-A112` only.

  Unchanged from A111: model, Modelfile, Ollama, Claude Code 2.1.346, plugin `6b0699b0`, offline packages, bundled
  skills off, the network block and its guard, the 30-minute stream idle timeout, the other four guards, resumes
  (3 after an error end, 10 after an early stop), the fit room rule, the untouched check, grading and the overflow
  rule.
- **Void rule (A112).** As A111, plus: a run whose hook is not intact at its end (`in_place_hook` other than
  `intact`) is void. `worktrees_left` above 0 is reported and does not void the run: a worktree the hook cannot see is
  the model's own action, and its work counts only if it reaches the workspace.
- **The three tasks.** The ones A111 did not reach, with their untouched scores as measured on Linux on 16 Dec (the
  check step proves them on the machine):

  | Task | Kind | Brief (bytes) | Files at start | Untouched |
  |---|---|---|---|---|
  | gx-secure-api | brownfield | 1,766 | 29 | 72/171 (42.1%) |
  | ledger-fix | brownfield | 4,742 | 9 | 89/134 (66.4%) |
  | wk-hostile | greenfield | 1,213 | 2 | 0/102 (0%) |

- **A111 S1's three tasks are not rerun.** None qualified in A111 S1 (each scored exactly its untouched score), and
  the code that stayed in worktrees would not have changed that. A run with the hook could still go another way; that
  is not measured, and the owner chose to screen the other three tasks first.
  - wk-async: the code its subagents left in worktrees grades 0/87 and 21/87, below untouched (36/87). Had it reached
    the workspace, the floor rule would exclude the run.
  - wk-diagnose: its one worktree had no change.
  - wk-env: no subagent.
- **One plain run per task, 90-minute cap.** Plain only, as in A111.
- **Qualify, floor and choice rules: as A111.** A task qualifies when its run is not void, its plain score is at least
  the untouched score plus 5 points and at most 90%. A plain score below untouched, a grade with no tests, or
  `server_overflow_requests` above 0 does not qualify; such runs are reported, not rerun. Qualifying tasks are ranked
  by lowest plain score, then the larger gain. The top two go to A113.
  - **Fewer than two qualify:** stop and ask the owner. No task is chosen by any other rule.
  - **Lost (platform):** a session that ends for a platform reason runs again once, as in A104.
- **Order.** A111 was closed after S1 by the owner (2026-12-20); its S1 results were pushed at `5753797`. A112 is
  pushed only with the owner's yes, before its first run.
- **Launcher:** `runner/A112/a112-kaggle.sh`, at the commit that adds this file. Plan: `runner/A112/kaggle-plan.md`.

## Local evidence (no GPU; as user `runner`; fake Ollama from `runner/A104/dry/` unless named)
| Test | Result |
|---|---|
| Claude Code 2.1.346 (`/opt/cc346`) with `agent-probe.js`: `Agent` with `isolation: "worktree"`, the subagent writes a file. No hook (control) | The subagent's working directory is `<ws>/.claude/worktrees/agent-ac015368bfe8fd21d`; the file lands there. A111 S1's failure, reproduced |
| The same, with `--settings` loading the hook | The hook logs `Agent isolation="worktree"`; the subagent's working directory is the workspace; the file lands in it; no `.claude` folder. The stream keeps the model's call with `"isolation":"worktree"`; the result line is `success` |
| `setup`, `check`, `fit` from a private clone (the harness puts the local Claude Code, 2.1.353, first in PATH) | Passed. "diff only runner/A104-A112"; `in-place hook: … runs /usr/local/lib/a112-agent-inplace.js before each Agent call …`; untouched scores as A111; skills guard `tools 17` in both arms; `in-place guard: plain control: the subagent's file is in the worktree; plain hooked: the subagent's file is in the workspace; eccode hooked: the subagent's file is in the workspace`; the other guards as A111 |
| The same `setup` and `fit` with `/opt/cc346` first in the model's PATH (a test copy only) | Passed, with the same lines. Fit 9,317 / 11,809 by the fake server's count. The guard's streams report `claude_code_version` 2.1.346 |
| `screen gx-secure-api` (2.1.353) and `screen wk-hostile` (2.1.346), with `agent-probe.js` as the model | Both: `isolation dropped 1, worktrees left 0, void false`; the subagent's file is in the graded workspace; `<label>/inplace.txt` holds the drop |
| Negative test: the settings file replaced by `{}`, then `screen ledger-fix` with `agent-probe.js` (2.1.346) | The file lands in `.claude/worktrees/agent-…/`; `worktrees left 1`, `void true`, "in-place hook changed or missing (hook or settings file)". Also `blocked 3`: making one worktree made git look up the machine's hostname three times, which the network block refused. This matches A111 S1's 15 refusals, one group of three per worktree subagent |
| Negative test: the hook script removed, then `fit` | `STOP: in-place guard: the hook is changed or missing (hook or settings file)` |
