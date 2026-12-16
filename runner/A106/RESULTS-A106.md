# A106 RESULTS: closed after S1, no measured run. A dry run reached npm's registry

**Status:** closed by the owner after session 1, before any measured run. There is no A106 verdict. The owner's
next step is A107 (`runner/A107/PROTOCOL-A107.md`), which runs npm, npx and pip offline in the model's
environment.

## S1: setup and checks (2026-12-15 23:33-23:46 UTC, 12.5 GPU minutes, `kaggle/S1/`)
The run was a Kaggle notebook on GPU T4 x2 with internet on, private, on the owner's account, pushed through
the Kaggle API at commit `2270d30`. Every expectation in `kaggle-plan.md` Session 1 was met except the void in
step 4:
- **Setup:** Tesla T4, 15,360 MiB, x2. Node v22.23.5, Claude Code 2.1.346, Ollama 0.40.2. ECCode at `2270d30`,
  plugin code `6b0699b0`, "diff only runner/A104-A106". User `runner` cannot read `/opt/a105`.
- **Model:** `ollama ps` shows `100% GPU`, 15 GB, **CONTEXT 40960**. Eval rate 20.66 tokens/s.
- **Check:** validator valid (3156 scenarios, 0 disagreements); empty minisql 0/1597; wk-spec stub 1/119.
- **Fit:** exactly as planned.
  - `fit-plain: success, input_tokens 10790 = 21% of 49152; auto-compact at ~27960, room 17170`
  - `fit-eccode: success, input_tokens 12090 = 24% of 49152; auto-compact at ~27960, room 15870`
- **Dry plain** (3-minute cap): `cap, 0/119`, no early stop, no compaction. It read `SPEC.md` and was still
  generating when the cap came. Largest context 21,991 tokens on the server, with Ollama `truncated = 0`.
  Localhost only.
- **Dry ECCode** (3-minute cap): `cap, 0/119`, no early stop, no compaction. Largest context 15,733, with
  `truncated = 0`. The init line and the `SessionStart:startup` hook were as expected. It was marked **void:
  connection outside localhost**.

The 48K window works. Neither arm compacted or stopped early in 3 minutes, which is the opposite of A105's S2
and of A105's 48K test.

## The void: what the ECCode arm did (`dry-eccode-1797378146.out.gz`, `strace.1797378146.txt`)
1. `Skill eccode:light PROMPT.md`.
2. `eccode route PROMPT.md` failed with `eccode: command not found`.
3. `ls -l .claude/eccode/bin/eccode.js` found no such file.
4. `find . -name package.json`, then **`npm install`**, which printed "up to date, audited 1 package". The
   project has no dependencies, but npm's audit step made one HTTPS connection to `104.16.2.34:443`, in
   Cloudflare's range for `registry.npmjs.org`. The 12 port-0 connects before it are the resolver sorting
   addresses and send nothing.
5. `eccode route PROMPT.md` (same error), then `npm ls eccode`. The cap came.

This was not model traffic and not paid. Under the pre-registered rule, though, any connection outside
localhost voids a run, and two voids stop the test.

**Finding about ECCode (recorded, not changed):** `commands/light.md` says to "Use `eccode` if it is on PATH,
else `node .claude/eccode/bin/eccode.js` (project install) or `node ${CLAUDE_PLUGIN_ROOT}/bin/eccode.js`
(plugin)". A plugin install puts no `eccode` on PATH. The model tried the first two forms and never the
third. The stream does not show the command text the model received, so whether `${CLAUDE_PLUGIN_ROOT}` was
filled in is not known. With this model, the light path's first step fails in this setup. A107 measures the
plugin as it is.

## Decision
The owner chose to pre-register A107 ("Prepare A107 offline"). npm and npx run cache-only and pip uses no index
in the model's environment, for both arms. The fit step proves this on each machine before any run. A real
outside connection still voids a run. A106 S2-S5 are not run.
