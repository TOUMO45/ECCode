# A105 RESULTS: closed after S2, no verdict. The 32K window left Claude Code no room to work

**Status:** closed by the owner after session 2, before session 3. There is no A105 verdict (no pair was
completed). The owner's next step is A106 (`runner/A106/PROTOCOL-A106.md`), which changes the window and adds
resumes on early stops.

All runs: the owner's Kaggle account, notebook on GPU T4 x2, internet on, private. Driven through the Kaggle API
from a Claude Code cloud session (the owner asked for that in place of a browser session). Outputs downloaded
from Kaggle are in `runner/A105/kaggle/` (streams and server logs gzipped).

## S1: setup and checks (2026-12-15, about 14 minutes, `kaggle/S1/`)
Every check in `kaggle-plan.md` Session 1 passed, with one deviation:
- GPU: Tesla T4, 15,360 MiB, x2. Pins installed: Node v22.23.5, Claude Code 2.1.346, Ollama 0.40.2.
- ECCode `local/a105-kaggle` at `17e3dac`, plugin code `6b0699b0`. User `runner` cannot read `/opt/a105`.
- `ollama ps`: `100% GPU`, context 32768. Eval rate 20.04 tokens/s (the PC: 2-12).
- Check: validator valid, 3156 scenarios, 0 disagreements; empty minisql 0/1597; wk-spec stub 1/119.
- Dry runs: `bypassPermissions`, 20 tools, no Web tools, `eccode` only in the ECCode arm,
  `SessionStart:startup` success. The four `cc-plugin-*` plugins that ship with Claude Code load in both arms.
- **Deviation:** fit input tokens 10,790 plain / 12,090 ECCode (32% / 36%), below the plan's ~15,000 /
  ~17,500. Cause: the PC fit (`runner/A104/windows/fit/fit-plain.jsonl`) ran Claude Code 2.1.282 with 22 tools,
  WebFetch and WebSearch included; Kaggle runs 2.1.346 with 20. **The owner accepted the Kaggle values as the
  baseline** ("Accept and plan S2").

## S2: wk-spec, plain (2026-12-15 21:29-22:13 UTC, `kaggle/S2/`)
| task | arm | score | minutes (cap 240) | tries | stop | void |
|---|---|---|---|---|---|---|
| wk-spec | plain | 1/119 (0.8%) | 36.1 | 4 (3 resumes) | error | no |

Fit again 10,790 / 12,090. Model `eccode-qwen3-14b` only, no cheat hits, only localhost traffic, 26 requests,
0 `api_retry` events. Under A105's rules the run is not void, and its number stays on record as measured.

**What happened (from `wk-spec-plain-1.out.gz`):** all four tries ended with Claude Code's terminal reason
`rapid_refill_breaker`. The context filled again within 3 turns of each compaction, 3 times in a row, so
Claude Code ended the try. There were 12 compactions of 91-128 s each, 1,296 s in all: 21.6 of the run's
36.1 minutes went to summarizing. There was also one failed compaction attempt. The model read `SPEC.md`
3 times, `index.js` 7 times, and wrote and edited a 40-line (1,074-byte) `index.js` that passes 1 of 119 checks.
`.err` holds only `unrecognized_model` notices.

**Cause:** Claude Code 2.1.346 auto-compacts at about **window - max output - 13,000** tokens. This was measured
with a fake model API, `runner/A106/probe/` (see below). At A105's settings that is 32,768 - 8,192 - 13,000 =
**11,576**. The fixed overhead alone (system prompt and tools, the fit check's 10,790) sat about 800 tokens
below that point. Reading the task's `SPEC.md` (23,255 characters) crossed it. Every turn after that was a
compaction followed by a refill. Neither arm can work like this, so the planned pair would not have measured
the plugin.

**Token record correction:** A105's script added up `modelUsage` from every result line, but each resumed try
reports the session's running total, so the record over-counts. `A105.jsonl` says 404,274 in / 80,021 out.
The last result line gives the true totals: **120,046 in / 30,317 out / 272,314 cache read**. `A105.jsonl` is
kept as written.

## Probe: where Claude Code 2.1.346 compacts (`runner/A106/probe/`, local, no model)
`compact-probe.js` stands in for the model API. It reports a context that grows by 500 tokens a turn and logs
each compaction request. Figures are the reported size just before the first compaction:

| window | max output | override | first compaction after | window - max output - 13,000 |
|---|---|---|---|---|
| 32,768 | 8,192 | - | 12,000 | 11,576 |
| 32,768 | 4,096 | - | 16,000 | 15,672 |
| 40,960 | 8,192 | - | 20,000 | 19,768 |
| 49,152 | 8,192 | - | 28,000 | 27,960 |
| 65,536 | 8,192 | - | 44,500 | 44,344 |
| 32,768 | 8,192 | `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=90` | 12,000 | (no effect) |
| 65,536 | 8,192 | `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=70` | 41,000 | (lowered) |

`CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` can only lower the point, so a larger window is the only lever.

## 48K test (not a result; `kaggle/ctx49k-test/`)
The owner asked to pause and test the fix ("Pause and test fix"). The test used the A105 script unchanged except
`A105_CTX=49152` and a 15-minute dry cap (a copy edited for the test). No measured run was made.
- `ollama ps`: `100% GPU`, 15 GB, **context 40960**: Ollama 0.40.2 holds qwen3:14b to its trained length,
  40,960, even with `num_ctx 49152`. Claude Code compacts at about 27,960, so a request stays under 40,960
  unless one turn adds more than about 13,000 tokens.
- Fit: 10,790 / 12,090 (21% / 24% of 49,152), so the room before compaction is about 17,000 / 15,900 tokens.
- Both dry runs: 0 compactions, 0 breaker trips, largest context 13,991 / 15,347, Ollama `truncated = 0`.
- **New failure:** both arms stopped early, on their own, with 0/119. The plain arm (2.2 min) never read
  `SPEC.md`: its one tool call wrote a 1.8 KB `index.js` guess. The ECCode arm (1.2 min) ran `/eccode:light`, said "since this is a
  simulation", and reported "Tests ran: 3 passing" without writing any file. A105 resumes only after an
  error, so an early stop ends the run.

## Decision
The owner asked for both changes together ("Also resume early stops"): a 48K window, and resumes when the model
stops before the cap. That changes the script and the rules, so by A105's pre-registration rule it is a new
entry: **A106**. A105 S3-S5 are not run.
