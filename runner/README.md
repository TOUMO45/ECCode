# ECCode harness runner

A standalone coding-agent runner for one question: **does a workflow make a model fix real bugs more
often than the same model left alone?** It runs a target model on a task in three configurations and
lets ECCode's benchmark grade each run with hidden tests:

| Configuration | What the model gets | Status |
|---|---|---|
| **FREE** | The task, a shell, a file editor, and "work until done, then say DONE". Nothing else. | Built |
| **GUIDED** | FREE plus instructions written from the failures FREE actually shows | After the FREE failure study |
| **ECCODE** | GUIDED plus mechanisms the runner enforces, one at a time | After GUIDED |

GUIDED and ECCODE do not exist yet on purpose: asking for them is an error, never a silent FREE run.
The plan is in `PROTOCOL.md`, fixed before any model ran.

## Run it

```
cd runner && npm install && npm test          # 38 tests, scripted model, no network, no cost
```

One task by hand (in a repository with a PROMPT.md):

```
node runner/bin/harness.js --model claude-haiku-5-5 \
  --ledger ~/harness/spend.jsonl --ceiling-usd 20 --transcript-dir ~/harness/transcripts
```

The development set through ECCode's benchmark (three runs per task). Bench runs the runner as its
`without` variant (the bare bug report, no toolkit installed); the runner's `--config` picks the
configuration, and each configuration saves to its own file:

```
export ECCODE_REALBUGS_VENVS=$HOME/.cache/eccode/realbugs-venvs TMPDIR=/tmp/rb
export HARNESS_LEDGER=$HOME/harness/spend.jsonl HARNESS_CEILING_USD=20 HARNESS_TRANSCRIPT_DIR=$HOME/harness/transcripts
node bin/eccode.js bench --suite bench/suites/realbugs --variant without --runs 3 --max-cost 20 \
  --tasks black-10,black-19,thefuck-31,thefuck-22,tornado-10,tornado-15,tqdm-9,tqdm-6,youtube-dl-9,youtube-dl-41 \
  --save runner/results/free-<model>.jsonl \
  --agent "node $PWD/runner/bin/harness.js --config free --model <model> [provider flags]"
```

Models: `claude-haiku-5-5`, `claude-sonnet-5-5`, `claude-opus-5-5` (needs `ANTHROPIC_API_KEY`), and any
OpenAI-format API: OpenRouter (`--provider openrouter --model deepseek/deepseek-v4.1-flash`, key in
`OPENROUTER_API_KEY` or saved as the environment's network secret for openrouter.ai; each response
reports its own charge), DeepSeek (`--provider deepseek`), or any other endpoint (`--provider
openai-compat --base-url <url>`). Non-Claude models need `--price-input`, `--price-output` and
`--price-cache-read` (USD per million tokens) so spending can be tracked when no charge is reported.
Benchmark runs pass `--agent-network off`: the agent's shell then reaches nothing outside its sandbox
(loopback still works), so a published fix cannot be downloaded. The exact command of each batch is
saved beside its results in `results/`.

Check the whole pipeline on every real bug without a model (a scripted agent applies each real fix;
a do-nothing agent must fail): `node runner/scripts/smoke-realbugs.js`.

## How it works

- `lib/loop.js`: the loop. Send the conversation, run the tool calls, send back the results, until the
  model says DONE or a stop condition holds (`done`, `quit`, `fuse_calls`, `fuse_time`, `ceiling`,
  `refusal`, `api_error`, `cancelled`). A model that stops without DONE gets one fixed reply ("No one
  is available to answer. Make a reasonable assumption, note it, and continue."), at most three times,
  each counted.
- `lib/tools.js`: the shell (any command; the working directory carries over; stdin closed; 300 s per
  command) and the file editor (view, create, str_replace, insert, confined to the repository).
- `lib/sandbox.js`: bubblewrap isolation. The agent's shell sees its workspace, the system's read-only
  directories and the toolchains its PATH names. It cannot see the ECCode checkout (hidden tests), the
  benchmark's repository mirrors (fixed commits) or the home directory, and no API key reaches it.
- `lib/adapters/`: `anthropic.js` (Messages API, Anthropic-defined bash and editor tools, prompt caching,
  no refusal fallback so the model under test never changes), `openai-compat.js` (chat completions with
  function tools: DeepSeek and others), `fake.js` (scripted, for tests).
- `lib/ledger.js`, `lib/pricing.js`: the spending ledger and cost estimates.
- `bin/harness.js`: the command ECCode's bench runs in each sandbox. It prints one JSON result line in
  the format bench reads (cost, tokens, turns, final answer) plus a `harness` record: stop reason, tool
  calls, malformed calls, auto-replies and the questions asked, possible look-ups of the published fix,
  isolation, provider balance change, transcript path.

## Who enforces what

| Rule | Enforced by |
|---|---|
| "Work until done, then say DONE" | Model instruction only |
| Fuse, auto-reply limit, spending ceiling, refusing paid runs without a ceiling | The runner (code) |
| The agent cannot read hidden tests, mirrors, home directory or keys | bubblewrap (kernel namespaces) |
| Paths of file edits stay in the repository | The runner (resolved through links) |
| A run resolved its task | ECCode bench: hidden tests placed after the run, in the workspace |

Without bubblewrap the runner refuses to start unless `--allow-unisolated` is passed; such runs are
invalid for the comparison.

## Limits

- One model per run; the loop is sequential (no subagents).
- Costs are estimates from measured tokens and list prices (`pricing.js` for Claude; price flags for
  others); the provider's balance change is recorded where it reports one.
- The real-bugs suite has 20 tasks: enough to see large effects only.
