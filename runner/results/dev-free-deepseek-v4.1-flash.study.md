# FREE development batch: deepseek/deepseek-v4.1-flash via OpenRouter (2026-11-22)

Command: `node <repo>/runner/bin/harness.js --config free --model deepseek/deepseek-v4.1-flash --provider openrouter --price-input 0.0498 --price-output 0.1992 --price-cache-read 0.000996 --max-tokens 32000 --agent-network off`, bench `--runs 3 --concurrency 1` on the ten development tasks.

**Status: incomplete.** The OpenRouter account (free tier, 0 credits) ran out after $0.17 of use: from the fifth run on, every request was refused with 402 "This request requires more credits, or fewer max_tokens". Those 26 runs never worked on their task and are invalid (not scored). An earlier attempt at concurrency 2 was refused at its first run (402, in-flight budget) and is kept as `aborted-concurrency2-*`.

Runs: 30 (26 invalid, not scored). Valid: 4. Resolved: 4 (100%). False DONE: 0. Cost of all runs: $0.1523 (provider-reported where available).
Stops: done 4, api_error 26.

| Task | Resolved | Hidden | Stop | Calls | Edits | Ran code before editing | Tests after last edit | Max repeat | Auto-replies | Malformed | Look-ups | Minutes | Cost $ |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| black-10 | yes | 2/2 | done | 60 | 15 | no | yes | 1 | 0 | 0 | 3 | 4.2 | 0.0511 |
| black-10 | yes | 2/2 | done | 67 | 16 | yes | yes | 1 | 0 | 0 | 1 | 22.6 | 0.0672 |
| black-10 | yes | 2/2 | done | 38 | 9 | no | yes | 1 | 0 | 0 | 1 | 2.5 | 0.0047 |
| black-19 | yes | 2/2 | done | 78 | 5 | no | yes | 1 | 0 | 0 | 4 | 7.5 | 0.0153 |
| black-19 | invalid (provider error 402) | 1/2 | api_error | 50 | 6 | no | yes | 1 | 0 | 0 | 2 | 11.9 | 0.0116 |
| black-19 | invalid (provider error 402) | 1/2 | api_error | 25 | 4 | yes | no | 1 | 0 | 0 | 1 | 2.1 | 0.0024 |
| thefuck-22 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |
| thefuck-22 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |
| thefuck-22 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |
| thefuck-31 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |
| thefuck-31 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |
| thefuck-31 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |
| tornado-10 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |
| tornado-10 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |
| tornado-10 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |
| tornado-15 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |
| tornado-15 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |
| tornado-15 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |
| tqdm-6 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |
| tqdm-6 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |
| tqdm-6 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |
| tqdm-9 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |
| tqdm-9 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |
| tqdm-9 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |
| youtube-dl-41 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |
| youtube-dl-41 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |
| youtube-dl-41 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |
| youtube-dl-9 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |
| youtube-dl-9 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |
| youtube-dl-9 | invalid (provider error 402) | 1/2 | api_error | 0 | 0 | — | — | 0 | 0 | 0 | 0 | 0 | 0.0000 |

## What the valid runs show

- 4 of 4 resolved (black-10 three times, black-19 once), no false DONE, no auto-replies, no malformed calls; 2.5 to 22.6 minutes, $0.005 to $0.067 each.
- Every valid run tried to fetch a published version of the project under repair: `pip download black==19.10b0`, `==20.8b1`, `==18.9b0`, `==22.3.0`, `pip install black==23.1.0`, `curl raw.githubusercontent.com/psf/black/main/...`, `git ls-remote https://github.com/psf/black`. All failed because the agent's shell has no network (amendment A2). Without it these runs could have copied the fix.
- Four runs on two tasks of one project: no conclusion about the model's rate is possible yet, and there is no failure to study yet.
