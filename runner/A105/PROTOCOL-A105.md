# PROTOCOL A105 (pre-registered; copy into runner/PROTOCOL.md when this branch is merged)

**Question:** on the same tasks and checker, does Qwen3 14B with ECCode score clearly higher than Qwen3 14B alone?
A105 is A104 (closed "not run: hardware" on a CPU-only Windows PC) rerun on a free Kaggle GPU notebook.

- **Model:** `eccode-qwen3-14b` = `qwen3:14b` Q4_K_M + Modelfile (num_ctx 32768, temperature 0.6, top_p 0.95,
  top_k 20, min_p 0, seed 42), on Ollama 0.40.2 (`OLLAMA_CONTEXT_LENGTH=32768`, `KEEP_ALIVE=24h`,
  `FLASH_ATTENTION=1`, `KV_CACHE_TYPE=q8_0`, `NUM_PARALLEL=1`), on 127.0.0.1:11434 only.
- **Agent:** Claude Code 2.1.346 on Node v22.23.5, as an unprivileged user, environment of A104 Step 4.2
  (all model aliases mapped to `eccode-qwen3-14b`, window 32768, max output 8192, no API key, telemetry off).
- **Plugin:** ECCode at `6b0699b0`, copied as `cc-build.sh` does. The ECCode clone (hidden tests) is unreadable
  to the model.
- **Arms:** plain = `PROMPT.md` on stdin. ECCode = `--plugin-dir` + first message `<eccode route command> PROMPT.md`.
  Both: `--permission-mode bypassPermissions --disallowedTools "WebSearch,WebFetch" --output-format stream-json`.
- **Tasks and caps:** Phase A wk-spec (119 checks, 4 h); Phase B minisql (1,597 checks, 7 h).
  Order: wk-spec plain, wk-spec ECCode, minisql ECCode, minisql plain.
- **Resume:** on an error end, up to 3 resumes with "Continue the build where you stopped. Do not start over."
  Not interventions.
- **Grading:** `runner/scripts/regrade.js` on the commit "harness final: <suite>", outside the run.
- **Rules:** no room (plain at 95% or more); clear lift (ECCode +5 points or more in each of 2 pairs); signal
  (one pair at +5); no lift otherwise. Second pair only after 5+ points either way. Void: hidden-test read,
  plugin in the plain arm, connection outside localhost, paid or credential error, another model. A session
  stopped by Kaggle before its run ends is "lost (platform)": rerun once.
- **Launcher:** `runner/A105/a105-kaggle.sh` at the commit that adds this file. Plan: `runner/A105/kaggle-plan.md`.
