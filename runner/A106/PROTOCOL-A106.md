# PROTOCOL A106 (pre-registered; copy into runner/PROTOCOL.md when this branch is merged)

**Question:** on the same tasks and checker, does Qwen3 14B with ECCode score clearly higher than Qwen3 14B alone?
A106 is A105 (closed after S2, no verdict: `runner/A105/RESULTS-A105.md`) with two changes the owner asked for:
a 48K window, and resumes when the model stops before the cap. A106 also fixes A105's token count.

- **Model:** `eccode-qwen3-14b` = `qwen3:14b` Q4_K_M + Modelfile (**num_ctx 49152**, temperature 0.6, top_p 0.95,
  top_k 20, min_p 0, seed 42), on Ollama 0.40.2 (**`OLLAMA_CONTEXT_LENGTH=49152`**, `KEEP_ALIVE=24h`,
  `FLASH_ATTENTION=1`, `KV_CACHE_TYPE=q8_0`, `NUM_PARALLEL=1`), on 127.0.0.1:11434 only. Ollama holds
  qwen3:14b to its trained length, **40,960** (`ollama ps` shows it). That is the server's real limit.
- **Agent:** Claude Code 2.1.346 on Node v22.23.5, as an unprivileged user, environment of A104 Step 4.2 (all
  model aliases mapped to `eccode-qwen3-14b`, **window 49152**, max output 8192, no API key, telemetry off).
  Claude Code auto-compacts at about 49,152 - 8,192 - 13,000 = **27,960** tokens (measured:
  `runner/A106/probe/`).
- **Plugin:** ECCode at `6b0699b0`, copied as `cc-build.sh` does. The ECCode clone (hidden tests) is unreadable
  to the model.
- **Arms:** plain = `PROMPT.md` on stdin. ECCode = `--plugin-dir` + first message `<eccode route command> PROMPT.md`.
  Both: `--permission-mode bypassPermissions --disallowedTools "WebSearch,WebFetch" --output-format stream-json`.
- **Tasks and caps:** Phase A wk-spec (119 checks, 4 h); Phase B minisql (1,597 checks, 7 h).
  Order: wk-spec plain, wk-spec ECCode, minisql ECCode, minisql plain.
- **Resume (both arms, automatic, not interventions):** one line, "Continue the build where you stopped. Do not
  start over.", sent to the same session.
  - After an **error** end, at most 3 times (as A105).
  - **New:** after a **success** end before the cap (the model stopped on its own), at most 10 times. The next
    early stop ends the run with `stop: done`.
  - A try that writes no result line counts as an error end. Without a session to resume, the run stops.
- **Fit check:** one "Reply with the single word OK." call per arm. It must succeed and connect only to
  localhost. **New:** the room between the fixed overhead (its input tokens) and the auto-compact point must
  be at least 8,000 tokens. A105's "60% of the window or less" stays; at this window the room check is the
  stricter of the two.
- **Record:** one line per run in `A106.jsonl`. Tokens come from the last result line, because the session total
  is cumulative (A105 added them up and over-counted). Also recorded: `error_resumes`, `early_resumes`,
  `tokens_cache_read`, `ollama_max_ctx` (largest context the server held) and `ollama_truncated` (prompts the
  server cut). These are reported, not void conditions.
- **Grading:** `runner/scripts/regrade.js` on the commit "harness final: <suite>", outside the run.
- **Rules (as A105):**
  - No room: plain at 95% or more.
  - Clear lift: ECCode +5 points or more in each of 2 pairs. Signal: one pair at +5. No lift otherwise.
  - Second pair only after 5+ points either way.
  - Void: hidden-test read, plugin in the plain arm, connection outside localhost, paid or credential error,
    another model.
  - A session stopped by Kaggle before its run ends is "lost (platform)": rerun once.
- **Launcher:** `runner/A106/a106-kaggle.sh` at the commit that adds this file. Plan: `runner/A106/kaggle-plan.md`.
