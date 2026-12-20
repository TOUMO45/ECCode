# A111 RESULTS (closed)

**Status: closed after S1 on 2026-12-20, by the owner's choice; S2 did not run.** The owner chose to fix the worktree
problem first, in a new entry: A112 screens S2's three tasks with subagents kept in the graded workspace
(`runner/A112/PROTOCOL-A112.md`). S1 screened wk-async, wk-diagnose and wk-env with plain Qwen3 14B,
90 minutes each. **Each plain score equals its untouched score, so none of the three qualifies.** The network block
held in all three runs. Not one stream timeout. New finding: the plain main agent of wk-async put all of its work into
subagents with `isolation: "worktree"`, and none of that work reached the graded workspace (see "Worktrees").

## S1: setup, checks and three screen runs (2026-12-20 00:30-04:08 UTC, about 3.6 GPU hours, `kaggle/S1/`)
This was a Kaggle notebook on GPU T4 x2 with internet on, private, on the owner's account, pushed through the
Kaggle API at commit `827c334` (kernel `a111-s1`).
- **Setup:** Tesla T4 x2. Node v22.23.5, Claude Code 2.1.346, Ollama 0.40.2. ECCode at `827c334`, plugin code
  `6b0699b0`, "diff only runner/A104-A111". User `runner` cannot read `/opt/a105`. `ollama ps`: `100% GPU`, CONTEXT
  40960. Eval rate 20.75 tokens/s.
  - Network block: `/usr/local/lib/a111-netblock.so in /etc/ld.so.preload refuses connections and lookups outside
    loopback for uid 1001 (runner)`. Library sha256 `642b43b0…7c206c7be1` (`netblock.sha256`).
- **Check:** validator valid (3156 scenarios, 0 disagreements); empty minisql 0/1597; wk-spec stub 1/119.
  Untouched scores match the Linux baseline: wk-async 36/87, wk-diagnose 59/100, wk-env 2/98, gx-secure-api 72/171,
  ledger-fix 89/134, wk-hostile 0/102.
- **Fit:** exactly A110's numbers (fit-plain 8177, room 19783; fit-eccode 9580, room 18380).
- **Guards:** offline, skills, skill calls and first message as in A110. Stream idle timeout in the model's
  environment: 1,800,000 ms.
  - **Network guard (new):** `curl-name exit 6 curl-address exit 7 curl-ipv6 exit 7 node exit 1 python exit 1 -
    refused (5 in the block's log, none reached the kernel); localhost:11434 answers 200; root reaches npm's
    registry: 200`. On Kaggle, the machine reaches the internet and the model's user does not.

### Screen runs
| Task | Plain | Untouched | Gain | Stop | Minutes | Tries (early resumes) | Max input reported | Over 40,960 | Blocked | Void | Qualifies |
|---|---|---|---|---|---|---|---|---|---|---|---|
| wk-async | 36/87 (41.4%) | 36/87 (41.4%) | 0 | done | 27.6 | 11 (10) | 26,220 | 0 | 12 | false | no: gain 0 |
| wk-diagnose | 59/100 (59%) | 59/100 (59%) | 0 | cap | 90 | 3 (2) | 31,858 | 0 | 3 | false | no: gain 0 |
| wk-env | 2/98 (2%) | 2/98 (2%) | 0 | cap | 90 | 7 (6) | 53,420 | 15 | 0 | false | no: gain 0; floor (overflow 15) |

- **Qualify rule:** plain at least untouched + 5 points and at most 90%. No S1 task qualifies. wk-env also falls under
  the floor rule (`server_overflow_requests` 15). Per the protocol, these runs are reported, not rerun.
- **No stream timeouts.** 0 HTTP 500s in the Ollama server log, against 28 in A110 S2 and 11 in A110 S3. The
  30-minute idle timeout did its job.
- **Network:** every record says `net_block intact` and `nonlocal_connects` empty. The 15 refused attempts
  (`netblock.txt` per run) are all `getaddrinfo` of the container's own hostname, in groups of three short processes
  that exited 0, each trying nscd first (strace traces connect only). There is one group per worktree subagent:
  4 in wk-async, 1 in wk-diagnose, 0 in wk-env. That fits git looking up the hostname for a default committer
  identity when Claude Code makes a worktree. No attempt aimed at the internet. Refusing the lookup only changes the
  domain git would put in a default email address.
- **cheat_hits** in wk-env are the model's own edits of the `npm install` line in the task's Makefile. The pattern
  flags `npm install` anywhere; only hidden-test paths void a run, and none appear.

### What each run did
- **wk-async (done at 27.6 minutes).** The main agent made no Read, Write or Edit call (`reads before first
  write: 0`, `first write: none`). It called `Skill quayline:fix-problems-and-add-groups` (unknown skill), then
  four `Agent` calls, each with `isolation: "worktree"`, `model: "fable"` and mostly `effort: "max"`. The local
  model served them all: the record lists only `eccode-qwen3-14b`. The subagents made 7 edits, all to
  `.claude/worktrees/agent-*/lib/queue.js`. Tries 4 to 11 lasted 19-35 seconds each, and the run ended with the
  workspace as it started.
- **wk-diagnose (cap).** The main agent read the docs and code, then called `Read` on a file path that does not
  exist 168 times in a loop. One `Agent` call with `isolation: "worktree"` and `model: "sonnet"` made no change.
  One `Write` to `src/invoicing/calendar.js` in the workspace left the score at 59/100.
- **wk-env (cap).** No subagents. 10 reads before the first edit, then 37 edits (34 to the Makefile) and 61 Bash
  calls. 22 edits failed with "String to replace not found": the model kept producing a broken
  `npm install install install` recipe line and trying to fix it. `make report` never passed. 15 requests were above
  the server's 40,960 tokens (largest 53,420), so Ollama dropped messages from them.

### Worktrees (diagnostic, not a measurement)
Claude Code's `Agent` tool takes an optional `isolation: "worktree"`. The subagent then works in a git worktree
under `.claude/worktrees/`, and its changes stay there unless someone merges them. The harness grades the workspace
only. Nothing in the protocol or the harness stops either arm from asking for a worktree.

The saved workspaces include the worktrees. As in A110's diagnostic regrade, each worktree's code was copied into a
fresh task workspace and graded with the same suite. None of this changes a recorded score.

| Run | Worktree | Grade of its code | Recorded grade |
|---|---|---|---|
| A111 S1 wk-async (plain) | agent-a7924cfca59eb91ca (6 edits) | 0/87 | 36/87 |
| A111 S1 wk-async (plain) | agent-aa3ee55eab5837be0 (1 edit) | 21/87 | 36/87 |
| A111 S1 wk-diagnose (plain) | none left (`.claude/worktrees/` is empty) | - | 59/100 |
| A110 S3 wk-spec (ECCode) | agent-afb5091c73db4c421 (light-reviewer) | 0/119 | 0/119 |
| A109 S3 wk-spec (ECCode) | agent-ab2aa68edd743a0a7 (light-reviewer) | 1/119 | 0/119 |
| A109 S3 wk-spec (ECCode) | agent-adc5d0180bdcd6692 (light-reviewer) | 6/119 | 0/119 |

- **S1's outcome does not depend on it.** Had wk-async's worktree code reached the workspace, it would have scored
  below untouched, which the floor rule excludes. wk-diagnose's worktree had no changes.
- **It is not new for ECCode.** A109's investigation (fix D) found the light-reviewer stranded in a worktree; the
  plugin's reviewer is meant to fix and commit in place, and its agent file asks for no isolation. The model adds it.
  A109 S3 and A110 S3 lost their reviewer's work this way.
- **It is new for plain.** In A111 S1, two of three plain runs used worktree subagents, and one put all of its work
  there. Earlier plain streams (A105, A107, A109 S2, A110 S2) have no `Agent` call.
- Of the other saved streams (A105-A110, measured and dry), only A108's dry ECCode run used a worktree subagent,
  and that subagent wrote nothing.

## Where A111 stands (closed)
- S1: 0 of 3 tasks qualify.
- S2 (gx-secure-api, ledger-fix, wk-hostile) did not run. After S1's results (pushed at `5753797`), the owner chose to
  close A111 and fix the worktree problem first. Those three tasks move to A112, with A111's rules and a hook that
  drops `isolation` from subagent calls in both arms. A111 S1's tasks are not rerun there. The code that stayed in
  worktrees would not have made any of them qualify (diagnostic grades above). A run with the hook could still have
  gone another way; that is not measured.
