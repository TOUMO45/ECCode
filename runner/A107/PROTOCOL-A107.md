# PROTOCOL A107 (pre-registered; copy into runner/PROTOCOL.md when this branch is merged)

**Question:** on the same tasks and checker, does Qwen3 14B with ECCode score clearly higher than Qwen3 14B alone?
A107 is A106 (`runner/A106/PROTOCOL-A106.md`; closed after S1 with no measured run, see
`runner/A106/RESULTS-A106.md`) with one change the owner asked for.

- **The change: package managers run offline in the model's environment** (both arms, as part of the A104
  Step 4.2 environment block). The block gains `npm_config_offline=true npm_config_audit=false
  npm_config_fund=false npm_config_update_notifier=false NO_UPDATE_NOTIFIER=1 PIP_NO_INDEX=1
  PIP_DISABLE_PIP_VERSION_CHECK=1`. npm and npx then use only their local cache, and pip uses no package
  index. A model's `npm install` with nothing to fetch still succeeds ("up to date"). With something to fetch,
  it fails in the machine (`ENOTCACHED`) instead of reaching the internet. `npm test` and other local scripts
  are unaffected.
- **Offline guard (part of the fit check):** before any run, as the model's user and in the model's
  environment, under `strace`: `npm install` of a package with one dependency, `npx -y cowsay hi`, and
  `pip download six`. All three must fail with no connection outside localhost, and npm must report
  `ENOTCACHED`. Otherwise the session stops.
- **Unchanged from A106:**
  - Model, Modelfile and Ollama settings: window 49152, and Ollama holds qwen3:14b to 40,960.
  - Claude Code 2.1.346 environment, plugin `6b0699b0`, arms and flags.
  - Tasks, caps and order.
  - Resumes: 3 after an error end, 10 after an early stop, same line.
  - Fit room of at least 8,000 tokens and the 60% limit.
  - Record fields and grading.
  - All rules: lift, no room, second pair, lost (platform), and void. **A connection outside localhost
    still voids a run.** The offline settings remove a known accidental path to one. They do not loosen the
    rule.
- **Not changed, on purpose:** the plugin. A106 found that `/eccode:light`'s first step (`eccode route`) fails
  with this model because no `eccode` is on PATH. A107 measures the plugin as it is.
- **Launcher:** `runner/A107/a107-kaggle.sh` at the commit that adds this file. Plan:
  `runner/A107/kaggle-plan.md`.
