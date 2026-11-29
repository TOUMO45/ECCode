# Handoff: ECCode lean pipeline, round 4 ready to run (29 Nov 2026)

## The goal

The plugin makes a weak free model (GLM-5.3-Flash on `https://inference.dahl.global/v1`) build
mid-size projects like a senior engineer: high quality, little human interaction, few tokens, little time.

| Goal | Target | Status |
|---|---|---|
| G1 | fair score >= 85/91 | met: g1 87, d1 86 |
| G2 | <= 2.5M tokens per full build | not met: best 5.55M |
| G3 | <= 3 h per full build | not met: 7.7 h |
| G4 | holds on a second project and a second model | not tried |

## Where we are

- The code is in the bundle `eccode-A55-all.bundle`, branch `plugin/lean`, tag `bench-r4`. Nothing
  is pushed to GitHub.
- The full record of every round, each with the rule written before its runs, is in
  `runner/PROTOCOL.md`. The latest entries are A53 (round 3), A54 (timeout fix and round-3 results)
  and A55 (round 4).
- The fast bench `wb-express-tail3` replays the last three slices (S10–S12) from a frozen start
  (`runner/suites/wb-express-tail3/start.bundle`). The start passes 76/92 tests. The target is the
  13 failing tests in tasks 17–20. task-6, task-13 and task-14 always fail.

| Round | What changed | Target s1/s2 (of 13) | Mean tokens | Kept |
|---|---|---|---|---|
| r0 (baseline `--gates smoke`) | none | 11 / 10 | 2.76M | the baseline |
| r1b | batched check runs | 9 / 11 | — | no |
| r2 | a limit on check runs | 11 / 5 | 2.38M | no (quality fell) |
| r3 (`--gates frozen`) | checks written first, then frozen | 11 / 11 | 5.10M | no (cost) |
| r4 (`--gates frozen --check-format json`) | A55, below | not run | — | — |

**Lesson of round 3.** Freezing the checks protected quality. But a check with a bug in it cost a
whole debug loop: about 3.5M tokens in s1. 57% of tokens were spent on turns that run the app or a
check and debug it; 19% were spent reading files.

**Round 4 (A55, built and tested; no tokens spent yet).**
1. Checks as JSON data, carried out by a fixed runner (`runner/lib/checkrun.js`, `/tmp/check <id>`).
2. Failure reports name the exact step.
3. A check is refused if it uses element names found neither in the code nor in the plan.
4. Every acceptance criterion must be covered by a flow or skipped with a reason.
5. A project map made by a script (`runner/lib/projmap.js`).
6. A `CHECK DISPUTE:` line goes straight to the fix step.
7. A progress fuse ends the gate when a round does not lower the failing flows.

Tests: runner 149 pass, plugin 1777 pass.

**Rule (A55).**
1. Kept as the new loop: mean tokens <= 2.21M, target >= 10 in each seed, no test broken.
2. Kept as the frozen variant (replaces round 3, not the loop): mean < 5.10M with the same quality bar.
3. Otherwise not kept; name the slices whose check was wrong.

## Why the session moved

The old API key's budget was nearly used up (77.5M of the 85M stop). A new key with 100M tokens was
added, but every request in the old session failed with `401 Missing API token`. The new key must be
saved correctly in the new session.

## Steps for the new session

1. **Save the key.** Environment settings → Network secrets: host `inference.dahl.global`, header
   `Authorization`, value `Bearer <key>` with "Bearer" written once and no spaces around the key.
   Never paste the key in chat.
2. **Test it** with one small request (the proxy adds the key):
   `curl -s https://inference.dahl.global/v1/chat/completions -H 'content-type: application/json' -d '{"model":"zai-org/GLM-5.3-Flash","messages":[{"role":"user","content":"ok"}],"max_tokens":50}'`
   It must answer HTTP 200, not 401.
3. **Restore the code.** Upload the bundle, then:
   `git clone eccode-A55-all.bundle ECCode-lean && cd ECCode-lean && git checkout plugin/lean`
4. **Install.** Run `cd runner/suites/wb-express-brief20/_toolchain && npm install`. This is the
   grading toolchain. Playwright and Chromium are already on the machine.
5. **Check.** `cd runner && npm test` must show 149 pass. `npm test` in the repository root must
   show 1777 pass.
6. **Run round 4**, from a frozen copy so no running script is edited:
   ```
   git worktree add ../ECCode-r4 bench-r4
   ln -s $PWD/runner/suites/wb-express-brief20/_toolchain/node_modules ../ECCode-r4/runner/suites/wb-express-brief20/_toolchain/node_modules
   mkdir -p /home/user/harness/transcripts-wbx
   cd ../ECCode-r4/runner
   export HARNESS_LEDGER=/home/user/harness/dahl-ledger-4.jsonl HARNESS_CEILING_TOKENS=100000000
   for s in 1 2; do nohup bash scripts/replay-tail.sh r4-json-s$s --gates frozen --check-format json > /home/user/harness/replay-r4-json-s$s.log 2>&1 & done
   ```
   The new key starts a new ledger (`dahl-ledger-4.jsonl`). The old one is kept in
   `runner/results/ledger/`.
7. **Watch** with a background wait, not `sleep` polling. A seed that is quiet for more than 25
   minutes is stuck: read its transcript. A stopped seed resumes from its checkpoint with
   `runner/scripts/resume-tail.sh <label> <runner dir> --gates frozen --check-format json`.
8. **Report** by the A55 rule, with:
   - tokens and turns per step (check, slice, checkfix);
   - flows and steps per check;
   - names refused and criteria skipped;
   - disputes and fast-path ends;
   - fuse ends;
   - gates left failing.

   Write PROTOCOL A56, commit with the attribution lines, make a fresh bundle and send it.

## Standing rules

- Answer in short, plain sentences.
- Write each rule before its result exists, grade every product the same way, report limits
  honestly, and never present a simulated or partial result as real.
- If a run misbehaves (burning tokens with no progress), read the transcript, fix the cause on the
  branch with a test, record it in PROTOCOL, and resume from the checkpoint. Never edit a script a
  run is using.
- Secrets go only through the credential form or the environment settings, never in chat. A paid
  top-up is the user's decision.
- Do not push to GitHub unless asked. After each code change, make a fresh bundle and send it.
- Commit messages end with:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
  and the `Claude-Session:` line of the new session.
- Before spending budget on a new change, write the change and its rule in PROTOCOL and send it.

## Open items, not done

- Second project and second model (G4): MiniMax-M2.7 and DeepSeek-V4-Flash are on the same server.
- The time per build (G3): with this model, a reply of up to 32,000 tokens takes over 15 minutes.
- Earlier ideas, not run:
  - independent-tester wording (needs an A/B test);
  - quarantine of a fully failing earlier suite;
  - an `eccode build gate` that passes with no tests;
  - a default profile with no shell;
  - agent model pins.
