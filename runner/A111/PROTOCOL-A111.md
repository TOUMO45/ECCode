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
  - **a block on outside traffic for the model's user** (new on 2026-12-20, after A110 S3). In A110 S3, after npm
    refused to install (offline mode), the model ran `curl` and downloaded a file from npm's registry. "Offline" had
    meant npm and pip settings only; the Kaggle machine has internet. A probe on Kaggle (CPU kernel, 2026-12-20) found
    the container without NET_ADMIN or SYS_ADMIN: iptables (nf_tables and legacy) answers "Permission denied", and
    `unshare` (network namespaces) "Operation not permitted". So the block is in user space:
    `runner/A111/netblock.c`, built at setup for the uid of user `runner` and listed in `/etc/ld.so.preload`, a
    root-owned file the model's user cannot change. For that uid only, it refuses every `connect`, `sendto` and
    `sendmsg` to an address outside loopback (127.0.0.0/8, ::1) and every `getaddrinfo` of a name other than
    localhost, and logs each refusal to `/var/log/a111-netblock.log`. Root (setup, Ollama, grading) is not affected.
  - **a network guard** in the fit step: as `runner`, in the model's environment, `curl` by name, by address and over
    IPv6, Node's `https` and Python's `urllib` must all fail; each must leave a line in the block's log (4 or more in
    all) and no connection may reach the kernel; Ollama must still answer on localhost. The fit step stops otherwise,
    and also when the block is not in `/etc/ld.so.preload`. Root's own request to npm's registry is logged, to show
    the machine itself has internet.
  - two more record fields: `net_block` (`intact`, or what is wrong) and `blocked_attempts` (refusals during the run).
  - the network check counts all of 127.0.0.0/8 as loopback, not only 127.0.0.1 (the container's DNS listens on
    127.0.0.11).

  The stream timeout makes A111's runs differ from A110's, so A111 results and A110 results are not compared.

  Unchanged from A110: model, Modelfile, Ollama, Claude Code 2.1.346, plugin `6b0699b0`, offline packages, bundled
  skills off, the four guards (offline, skills, skill-call, first message), resumes (3 after an error end, 10 after an
  early stop), the fit room rule, grading and the overflow rule.
- **Void rule (A111).** As A110 (hidden-test read, the plain run loaded the plugin, a connection outside loopback, a
  paid or credential error, a model other than `eccode-qwen3-14b`), with two changes:
  - "A connection outside loopback" means a `connect` to an outside address that reaches the kernel, as strace sees
    it. With the block in place, such a connection has got past the block (a static binary or a raw system call).
  - New: a run whose block is not intact at its end (`net_block` other than `intact`) is void.
  - An attempt the block refused is not a connection: it is counted in `blocked_attempts` and reported, and does not
    void the run. (In A110 S3 the same attempt reached npm's registry and voided the run.)
  - The block does not cover a static binary, a raw system call or a service on loopback that fetches for the
    caller (Ollama's own `pull`, as root, downloads model weights only). The first two reach the kernel and void the
    run.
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
  outside `runner/A104-A110`, so A111's files cannot be on the branch while A110 still runs. A110 S3 ran on
  2026-12-19 and was void (the `curl` download); the owner closed A110 on 2026-12-20 without the rerun
  (`runner/A110/RESULTS-A110.md`).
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
| Kaggle probe, CPU kernel (no GPU quota), 2026-12-20 | Root; CapEff `a80425fb` (no NET_ADMIN, no SYS_ADMIN). iptables 1.8.10 after `apt-get install`: nf_tables "Permission denied (you must be root)", legacy "can't initialize iptables table `filter'". `unshare -n` and `unshare -rn`: "Operation not permitted". Before any block, a plain user's `curl` to npm's registry: 200 over IPv4; IPv6 has no route. DNS is 127.0.0.11 |
| Block alone, `LD_PRELOAD` for single commands as `runner` | `curl` by name: exit 6 "Could not resolve host"; by address and over IPv6: exit 7; Node: `ENOTFOUND` by name, `ENETUNREACH` by address; Python: "Name or service not known". `localhost` and 127.0.0.1 answer 200, for `runner` and for root. Every refusal logged |
| `setup`, `fit` with the block (`/etc/ld.so.preload`) | `network block: /usr/local/lib/a111-netblock.so in /etc/ld.so.preload refuses connections and lookups outside loopback for uid 30033 (runner)`; `network guard: curl-name exit 6 curl-address exit 7 curl-ipv6 exit 7 node exit 1 python exit 1 - refused (4 in the block's log, none reached the kernel); localhost:11434 answers 200`. The fit calls and the skill-call and first-message guards (Claude Code as `runner`, with the block loaded) pass as before |
| `screen wk-hostile` with a fake model that makes Claude Code run A110 S3's `curl` of the Jest package, then `curl` to npm's address, Node and Python | The tool result: `curl: (6) Could not resolve host`, `curl: (7) Failed to connect to 104.16.6.34`, `ENOTFOUND`, "Name or service not known"; no file written. Record: `net_block` intact, `blocked_attempts` 4, no connection in strace, `void false` |
| Negative test: the same, plus a raw `connect` system call (Python `ctypes`) to 192.0.2.1, a documentation address | Not refused (it skips the library); strace sees it; `void true`, "connection outside localhost" |
| Negative test: the block taken out of `/etc/ld.so.preload`, then `fit` | `STOP: network guard: the block is not in /etc/ld.so.preload` |
| Negative test: the block taken out of `/etc/ld.so.preload`, then a screen run | `void true`, "network block not in /etc/ld.so.preload" |
