# PROTOCOL A111 (pre-registered; copy into runner/PROTOCOL.md when this branch is merged)

**Question for this entry:** on which tasks does Qwen3 14B alone move the score above the untouched workspace, while
leaving room above it? A111 is a task screen. It makes no claim about ECCode. It picks the tasks for the next pair
entry (A112), where the A104 question is asked again: on the same tasks and checker, does Qwen3 14B with ECCode score
clearly higher than Qwen3 14B alone?

- **Why a screen.** Every wk-spec run with Qwen3 14B so far scored 0 or 1 of 119 tests, on both arms (A105, A107,
  A109, A110). A stub that returns `{}` scores 1/119, and the best file the model ever wrote (A109 S2) grades 8/119
  locally. On that task both arms sit at the floor, so the pair cannot show a lift either way. A task where the plain
  model already scores something, but not everything, can.
- **The harness is A110's.** `runner/A111/a111-kaggle.sh` is `runner/A110/a110-kaggle.sh` with the entry renamed and
  these additions only:
  - the six screen tasks, each with a 90-minute cap and the light path as its expected ECCode route;
  - the check step grades each screen task's untouched workspace on the machine and stops if a score differs from
    the table below;
  - two new record fields, `untouched` ("36/87") and `untouched_pct`;
  - a `screen <suite>...` command that runs `run <suite> plain` for each named suite in order, and refuses a suite
    outside the screen.
  - **the stream idle timeout raised to 30 minutes** (`CLAUDE_STREAM_IDLE_TIMEOUT_MS=1800000` in the model's
    environment; the fit step stops if it is missing). Claude Code ends a request after 5 minutes without streamed
    data, and Ollama sends a tool call only once it is complete. In A110 S2, every `Write` of more than about 4,000
    tokens (about 5 minutes at 13 tokens/s) was cut: 28 requests, about 2.8 of the 4 hours
    (`runner/A110/RESULTS-A110.md`). 1,800,000 ms is the most Claude Code 2.1.346 allows. A reply is at most 8,192
    tokens, which takes under 30 minutes at the speeds seen so far.

  This last change makes A111's runs differ from A110's, so A111 results and A110 results are not compared.

  Unchanged from A110: model, Modelfile, Ollama, Claude Code 2.1.346, plugin `6b0699b0`, offline packages, bundled
  skills off, the four guards (offline, skills, skill-call, first message), resumes (3 after an error end, 10 after an
  early stop), the fit room rule, grading, the overflow rule and the void rule.
- **The six tasks.** All are dependency-free and route to `/eccode:light`. Untouched scores were measured on Linux on
  16 Dec. Haiku scores about 100% on each (A90, A92, A101).

  | Task | Kind | Brief (bytes) | Files at start | Untouched |
  |---|---|---|---|---|
  | wk-async | brownfield | 3,543 | 12 | 36/87 (41.4%) |
  | wk-diagnose | brownfield | 2,858 | 80 | 59/100 (59%) |
  | wk-env | brownfield (needs `make`, `python3`) | 957 | 34 | 2/98 (2%) |
  | gx-secure-api | brownfield | 1,766 | 29 | 72/171 (42.1%) |
  | ledger-fix | brownfield | 4,742 | 9 | 89/134 (66.4%) |
  | wk-hostile | greenfield | 1,213 | 2 | 0/102 (0%) |

  Left out:
  - knex-issues: its `_toolchain/node_modules` is missing.
  - ledger-brief: it has no prompt.
  - gx-jq: it takes the ref path and scores 0/2008 untouched, like minisql.
  - gx-a11y-grid: it needs a browser.
- **One plain run per task, 90-minute cap.** Plain only, so the choice of tasks cannot lean towards either arm. A
  screen result is not a pair arm. Its cap differs from a pair's, and A112 reruns plain on the chosen tasks.
- **Qualify rule.** A task qualifies when its screen run is not void and:
  - its plain score is at least the untouched score plus 5 points (in percent of tests), and
  - its plain score is at most 90%.
- **Floor rule.** A plain score below the untouched score (the model broke working code) does not qualify. Neither
  does a run whose grade has no tests (`total` empty or 0), or a run with `server_overflow_requests` above 0. Such
  runs are reported, not rerun.
- **Choice.** Rank the qualifying tasks by lowest plain score (most room above), then by the larger gain over
  untouched. The top two go to A112.
  - **Fewer than two qualify:** stop and ask the owner. No task is chosen by any other rule.
  - **Lost (platform):** a session that ends for a platform reason runs again once, as in A104.
- **A110's minisql pair is dropped.** The owner chose to screen tasks instead (16 Dec). A110 closes after its wk-spec
  pair.
- **Order.** A111 is pushed only after A110 S3 (wk-spec ECCode) has run. A110's setup stops when the branch holds files
  outside `runner/A104-A110`, so A111's files cannot be on the branch while A110 still runs.
- **Launcher:** `runner/A111/a111-kaggle.sh`, at the commit that adds this file. Plan: `runner/A111/kaggle-plan.md`.

## Local evidence (no GPU; Claude Code 2.1.346 as user `runner`; fake Ollama from `runner/A104/dry/`)
| Test | Result |
|---|---|
| `setup`, `check`, `fit`, `screen wk-async wk-env` from a private clone | Passed. Setup "diff only runner/A104-A111". Check: `screen tasks, untouched: wk-async 36/87, wk-diagnose 59/100, wk-env 2/98, gx-secure-api 72/171, ledger-fix 89/134, wk-hostile 0/102`. Fit 9,324 / 11,817 by the fake server's count, with the four guards as in A110. Both screen runs: cap 90 min, `void false`, records with `untouched` 36/87 (41.4%) and 2/98 (2%) |
| Negative test: a wrong untouched value in the script (wk-async 37/87) | `STOP: wk-async untouched workspace scores '36/87', not 37/87 (Linux baseline)` |
| Claude Code 2.1.346 against a fake API that streams some thinking, then nothing for 330 s | With the default, the request ended at 300 s ("The response stalled before a response was produced"). With `CLAUDE_STREAM_IDLE_TIMEOUT_MS=1800000`, the reply arrived at 330 s. A value below the default (15,000) did not shorten the limit |
| Fit with the new setting | `stream idle timeout in the model's environment: CLAUDE_STREAM_IDLE_TIMEOUT_MS=1800000 (Claude Code's default is 300000)` |
| Negative test: the setting left out of the model's environment | `STOP: the model's environment lacks CLAUDE_STREAM_IDLE_TIMEOUT_MS=1800000` |
| Negative test: `screen wk-spec`, then `screen` with no task | `STOP: wk-spec is not a screen task (…)`, then `STOP: screen needs one or more of: …` |
