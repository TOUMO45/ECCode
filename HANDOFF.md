# Handoff: ECCode lean pipeline (1 Dec 2026)

## The goal (the user's rule, 30 Nov)

The plugin makes a weak free model (GLM-5.3-Flash on `https://inference.dahl.global/v1`) build a medium
project like a senior engineer, with as few human touches as possible, always tested before "done".

| Tier | Quality (fair hidden tests of wb-express-brief20) | Cost | Time |
|---|---|---|---|
| A: senior | >= 95% (>= 87 of 91) | free | free |
| B: lean | 87-95% (80-86 of 91) | <= 3.5M tokens | <= 3 h |

Read first:
- `GOAL.md` (the locked goal, 12 Dec) and `STATUS.md` (the single source of truth).
- `runner/REPORT-2026-12-01.md`: where things stand.
- `runner/ROADMAP.md` (v3).
- `runner/PROTOCOL.md` A56-A92b: every rule, written before its run, and every result.

## Where we are

- The code is on branch `plugin/lean`, sent as a bundle. Nothing is pushed to GitHub.
- Tier A is shown on this project (6 Dec): 88 and 90 of 91 with `--gates none --final-check plan --plan-check-effort low --senior-defaults on --stream on --temperature 0` (PROTOCOL A80-A81). On a second project (pantry-brief, 18 tests) it scored 17 and 18, but the plain model also scored 17 there: a harder second project is needed to show added value (PROTOCOL A82-A83). The 100M key is spent (99.2M). Earlier builds scored:
  - 86 and 81 (Track A);
  - 83 (DeepSeek);
  - 65 (the cheap loop at low effort).

  See the report. Before this session, g1 reached 87 once.
- The setup is in the plugin as `/eccode:weak-build` (skill `weak-build-method`, renamed in A87: the old shared name hid the skill in Claude Code; CLI `eccode build defaults|check-format|check checks|check alternatives|final-check`; PROTOCOL A84). It now begins with a study of the alternatives and ends with a comparison (A85).
- Measuring it inside Claude Code (PROTOCOL A87): `runner/scripts/cc-build.sh <label> weak-build|plain [openrouter|dahl]` runs Claude Code 2.1.337 headless in a sandbox with no network of its own, behind a local router (`runner/lib/ccrouter.js`: Anthropic Messages in, chat completions out, temperature 0, ledger and ceilings) and a filtering proxy (`runner/lib/egress.js`). Checked end to end at zero cost with a scripted model. Attempt 1 on OpenRouter stopped for lack of credit ($0.08, no result).
- Haiku 5.5 inside Claude Code (PROTOCOL A88): `cc-build.sh <label> weak-build|plain anthropic`. The router's `anthropic` provider passes requests to the Anthropic API unchanged except the model (forced to `claude-haiku-5-5`), the sampling parameters (dropped) and the key (`ECCODE_ANTHROPIC_KEY`, the router's environment only). Ledger `/home/user/harness/haiku-ledger.jsonl`, $18 in all, $4.50 a build. Checked end to end at zero cost through `fake-anthropic=<url>`. The key must be named `ECCODE_ANTHROPIC_KEY`, never `ANTHROPIC_API_KEY` (Claude Code itself would bill it).
- Haiku 5.5 results (A88-A89): on the shop, Haiku alone 88 of 91 in 8 minutes ($0.20), with the plugin 89 in 40 minutes ($0.86). On ECCode's harder suite `ledger-brief` (95 tests; `cc-build.sh <label> <arm> anthropic ledger-brief`), a free Haiku probe scored 95 of 95 alone. On `ledger-fix` (A90: the ledger as an existing codebase with 10 planted bugs given as vague reports, plus 3 new features; 134 tests; the unchanged code scores 89), a free Haiku probe scored 134 of 134 alone. Neither greenfield briefs nor this brownfield task separate Haiku from a top model; no paid run was made on either ledger suite. A91 (10 Dec) built two bigger tests: `minisql` (an SQL engine graded against SQLite, 1597 checks) and `knex-issues` (11 real bugs and 3 features in knex 3.1.0, 117 tests). In free probes, Haiku alone scored 1560 and 117, and Fable 1597 and 117. That is below A91's 10% rule, so no paid run was proposed. Since A91, `_network.json` in a suite blocks package registries and turns off WebSearch and WebFetch in cc-build.sh. A92 (10 Dec) looked for Haiku's weak point first: five invented suites, one per weak point (`wk-diagnose`, `wk-env`, `wk-async`, `wk-spec`, `wk-hostile`; probe workspaces with `runner/scripts/probe-setup.sh`, work style with `runner/scripts/probe-profile.js`). Haiku matched Fable on all five; its one miss (wk-env, an invented name mapping) came in 1 of 6 runs (A92b), a fluke by the rule written before the runs. No project was chosen and no paid run proposed. What is left untested: scale and vague tickets, and long multi-session work (W6). Spent: $1.07 of the user's $18 (the A88 spend ledger lives in the child session's container, not here: seed it before any paid run from here).
- Builds resume by themselves after a container restart (PROTOCOL A86): `full-build.sh` registers in
  `runner/scripts/runs.js`, and a SessionStart hook restarts the cut builds from their checkpoints.
- Runner tests: 191 pass. Known flaky (9 Dec): `runs.test.js` "a build that died in this boot is not resumed unless forced..." failed 2 of 10 full-suite runs and 0 of 12 runs alone; a timing race under load, cause not yet found. Plugin tests: 1782 pass.

## Machine setup for a new session

1. Save the key as a network secret for host `inference.dahl.global` (header Authorization, Bearer).
   This session's environment already has it; check with `runner/scripts/preflight.sh`.
2. Run `apt-get install -y bubblewrap` if `bwrap` is missing. Without it, 19 runner tests skip and one
   plugin test fails.
3. Restore: `git clone <bundle> ECCode-lean && cd ECCode-lean && git checkout plugin/lean`.
4. Install:
   - `cd runner && npm ci`
   - `cd runner/suites/wb-express-brief20/_toolchain && npm install`
   - `npm ci` in the root
5. `bash runner/scripts/preflight.sh` must print `PREFLIGHT OK`.
6. Auto-resume hook (A86). It lives in local settings, so a new machine needs it again. Put this in
   `<session project>/.claude/settings.local.json` and add that path to `.git/info/exclude`:
   ```json
   {"hooks": {"SessionStart": [{"matcher": "startup|resume", "hooks": [{"type": "command",
     "command": "node /home/user/ECCode-lean/runner/scripts/runs.js resume --quiet 2>&1 || true",
     "timeout": 30}]}]}}
   ```

## How to run (one command each, no person needed)

- Bench pair (the last three slices, two seeds):
  `runner/scripts/bench-pair.sh <label> <harness options>`
- One whole build:
  `runner/scripts/full-build.sh <label> <harness options>` (`FULL_MODEL` picks another model)
- Two whole builds:
  `runner/scripts/full-pair.sh <label> <harness options>`
- Always add `--stream on`. The gateway cuts a non-streamed reply at about 120 s (A69).
- Run at most two GLM builds at once. The key's parallel cap is about two requests per model (A64).
- After a container restart, the SessionStart hook resumes each cut build from its checkpoint in
  `/tmp/rb/full-<label>` (A86). The container comes back only when the session gets an event, so while
  builds run, arm a scheduled wake into the session (`send_later`, about every hour) and delete it when
  they end.
- Registry: `node runner/scripts/runs.js list`. Stop a build for good: `runs.js stop <label>`.
  Resume one that died without a restart: `runs.js resume --force <label>`.
- Side report:
  `node runner/scripts/tail-report.js <label> --prefix full-`
- Rank products by another build's plan-time checks:
  `node runner/scripts/cross-check.js <checks-dir> <product-dir>...`

## Standing rules

- Answer in short, plain sentences.
- Write each rule in PROTOCOL before its run. Grade every product the same way. Report limits honestly.
  Never present a simulated or partial result as real.
- Never edit a script a run is using. Resume from the checkpoint with a frozen copy of the fixed code.
- Secrets go only through the credential form, never in chat. A paid top-up is the user's decision.
- Do not push to GitHub unless asked. After each code change, make a fresh bundle and send it.
- Commit messages end with the attribution lines of the session.

## Open next steps (the report, section 8)

1. The user's decision: a small paid top-up (paid accounts are served first). It is the largest lever
   on time.
2. Measure `/eccode:weak-build` inside Claude Code with a weak model behind a router (the harness numbers do not carry over by themselves).
3. A better judge than GLM-written checks for "tested before done" (A71-A73).
4. A harder second project, one the plain model fails, to show added value beyond the shop (A83).
