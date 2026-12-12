# Handoff: continuing the ECCode proof runs in a new session

## State on 2026-12-12 (read this first; the rest of the file is the older GLM work)

- The current question: can Claude Haiku 5.5 with ECCode reach Fable 5.2's level inside Claude Code?
  The record is `runner/PROTOCOL.md`, entries A87 to A99. The test project is `runner/suites/minisql-xl`
  (a SQL engine, 4,475 hidden tests).
- Numbers: plain Haiku 4,115 (92.0%, one paid build; the two free probes gave 4,005 and 4,145). Fable's mean 4,444
  (99.3%); Fable's level starts at 4,399; the bar is 4,300. Haiku with `/eccode:ref-build`, from an empty
  project: v4 4,315 (96.4%), $7.16, 2 h 49 min; v5 4,343 (97.1%), $2.07, 5 h 30 min, no request above 100K
  tokens. A resumed v4 build: 4,328. A second v5 build (A98): 4,030 (90.1%), $1.03, below plain Haiku. So
  v5 reached the bar in one build of two, and by the rule written before A98 the gain is not reliable.
- Why A98 failed: its mapper wrote an adapter that answers 0 changed rows for every write; 4,405 of its
  4,987 mismatches came from that. All eleven fixers and the lead named the cause; v5 gave them no way to
  repair the adapter. The stop gate refused the lead's stop 12 times, then the build ended without a report.
- Paid spend: $26.38 of the user's $30 cap; $3.62 is left. The ledger is `/home/user/harness/haiku-ledger.jsonl`. The key
  is the environment variable `ECCODE_ANTHROPIC_KEY`; never print it, never rename it.
- One paid build: `bash runner/scripts/cc-build.sh <label> <ref-build|plain> anthropic minisql-xl [cap usd] [seed dir]`,
  started detached. Zero-cost end-to-end checks use a scripted model behind the router (PROTOCOL A96).
- ref-build v5 (PROTOCOL A97) keeps each agent's prompt under 100K tokens (82% of v4's cost was above
  that line): the lead only runs `eccode ref next` and starts the agents it names. Checked at zero cost
  (`runner/ops/e2e-ref-build/run.sh <label> [5000]`). One paid from-scratch build with it ran; its
  result and its limits are in A97 (50 accepted mismatches, one a judgement call; a tester trimmed 56
  cases, 2 of which the final product fails; the builder alone scored 3,942 and the fix loop added 401).
- ref-build v5.1 (PROTOCOL A99) is the repair: a fixer records a doubt about the reference
  (`eccode ref doubt`), `eccode ref next` sends the mapper to check the adapter, the mapper answers
  (`eccode ref answer`), every case runs again. Checked at zero cost only (unit tests, a replay on the stuck
  A98 build, the end-to-end check with a scripted model). No paid run has tested it with Haiku.
- Open after that: (1) a paid test of v5.1 on the real failure: resume A98's workspace with v5.1. The
  workspace is kept as `runner/results/cc-a98-ref5-s2.workspace.bundle` (`git clone` it to get the seed
  directory, the 6th argument of `cc-build.sh`); A97's fix rounds cost about $1.1; (2) a second suite, to see
  whether the gain carries over. No paid run is decided; the user decides. Known weak points to work on at
  zero cost: the adapter's comparison calls an integer and a real of the same size equal; nothing stops a
  tester from trimming a failing case; the stop gate answers a real blocker with a refusal.

Written 2026-11-25. The session that made this could no longer take an API key (too long for the
secure form), so the work continues in a new one. Everything needed is in the bundle
`eccode-all-branches.bundle` (branches `harness/v1`, `harness/v2`, `harness/v4`, `plugin/senior`,
`plugin/lean`). The newest code is `plugin/lean`; the test record is `runner/PROTOCOL.md` on
`plugin/senior` (entries A27-A34) and the result summary is in A34.

## Where things stand

- Proven once: on the 20-feature Web-Bench Express brief with GLM 5.3 Flash, the pipeline's product
  passed 85/91 fair hidden tests; the plain model 73 and 59 (two runs). Rule and data: PROTOCOL A28-A34.
- Not proven: cost. That run (b4) used 20.7M tokens across four versions of the pipeline and never ran
  its Verify stage (the key's quota ran out). The plain runs used 2.25M and 1.59M.
- `plugin/lean` holds every fix since: context clearing (reasoning first, then superseded reads, then
  command outputs, files last; budget 64,000 characters), slim slice tasks with a file map, /tmp kept
  between commands, bounded integration and verify steps, soft and hard budgets of tool calls,
  checkpoints and resume, a gate error ending a step cleanly. 89 runner tests pass.
- The last change (3ec99d3b, clearing order and the 64,000 budget) has unit tests but no live run yet.

## Restore (same paths as before, so the scripts work unchanged)

```bash
mkdir -p /home/user/eccode-work /home/user/harness/transcripts-wbx /home/user/harness/snapshots /tmp/rb
cd /home/user/eccode-work && git clone <path>/eccode-all-branches.bundle ECCode && cd ECCode
git checkout plugin/senior && git worktree add ../ECCode-plugin plugin/senior 2>/dev/null || true
git worktree add ../ECCode-lean plugin/lean
cd /home/user/eccode-work/ECCode-lean/runner && npm ci
cd suites/wb-express/_toolchain && npm ci
for s in wb-express-from5 wb-express-from10 wb-express-brief wb-express-brief20; do ln -s /home/user/eccode-work/ECCode-lean/runner/suites/wb-express/_toolchain/node_modules /home/user/eccode-work/ECCode-lean/runner/suites/$s/_toolchain/node_modules; done
cp /home/user/eccode-work/ECCode-lean/runner/ops/*.sh /home/user/harness/ && chmod +x /home/user/harness/*.sh
cd /home/user/eccode-work/ECCode-lean/runner && npm test          # expect 89 passing
```

The API key is a network secret of the environment for the host `inference.dahl.global`
(`Authorization: Bearer`); the harness sends a placeholder and the proxy puts the key in. Test it:

```bash
curl -sS https://inference.dahl.global/v1/chat/completions -H "content-type: application/json" -H "authorization: Bearer proxy-injected" -d '{"model":"zai-org/GLM-5.3-Flash","max_tokens":32,"messages":[{"role":"user","content":"Reply: ready"}]}'
```

## Next runs, in order

1. **Clean pipeline run** (the real cost, and the score with Verify):
   ```bash
   cd /home/user/harness && nohup ./snapshot-loop.sh >> snapshot-loop.log 2>&1 &
   HARNESS_DIR=/home/user/eccode-work/ECCode-lean CONFIG=pipeline EXTRA_ARGS="--max-minutes 1440 --max-calls 2000" nohup ./run-wbx3.sh wb-express-brief20 glm-5.3-flash pipeline zai-org/GLM-5.3-Flash c1 > wbx-c1.log 2>&1 &
   ```
   Watch with `watch-resume3.sh <workspace name> <log>`. If the machine restarts, resume with
   `HARNESS_DIR=/home/user/eccode-work/ECCode-lean ./resume-wbx3.sh /tmp/rb/<workspace> wb-express-brief20-pipeline-glm-5.3-flash-c1`
   (it continues from the pipeline's checkpoint). Grade with
   `node runner/scripts/regrade.js <workspace or mirror> runner/suites/wb-express-brief20 --out ...`
   and compare with `runner/scripts/compare.js` against the two FREE regrade files in
   `runner/results/` on `plugin/senior`.
2. Record the result in PROTOCOL (next entry A35: the clearing order of 3ec99d3b went in before this
   run; say what it cost per slice against A34's 0.9M-1.5M).
3. A second model (FREE twice, then PIPELINE once), then a second stack.

## Rules that held throughout

- Write the comparison rule before the result exists; grade every product the same way (regrade.js).
- The provider counts about 10% more tokens than the answered calls report: the ledger stops at 85%.
- Secrets only through the environment's network secrets, never in chat or in files.
