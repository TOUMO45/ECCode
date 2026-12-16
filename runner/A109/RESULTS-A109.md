# A109 RESULTS (closed after the wk-spec pair)

**Status:** S1 passed every check in `kaggle-plan.md`. The wk-spec pair is complete: plain 0/119 (S2) and
ECCode 0/119 (S3), both valid. **wk-spec verdict: no lift** (0 percentage points; under 5, so no second wk-spec
pair). **Closed:** the minisql pair (S4, S5) never ran under A109. It moves to A110, which gives the light path the
brief inline (`runner/A110/`), after the investigation at the end of this file.

| Session | Task | Arm | Stop | Passed | Minutes | Tries | Over 40,960 | Void |
|---|---|---|---|---|---|---|---|---|
| S2 | wk-spec | plain | done | 0/119 | 38.3 | 11 (10 early resumes) | 0 | false |
| S3 | wk-spec | ECCode | done | 0/119 | 75.8 | 11 (10 early resumes) | 0 | false |

## S1: setup and checks (2026-12-16 11:16-11:28 UTC, about 12 GPU minutes, `kaggle/S1/`)
This was a Kaggle notebook on GPU T4 x2 with internet on, private, on the owner's account, pushed through the
Kaggle API at commit `938e810`.
- **Setup:** Tesla T4 x2. Node v22.23.5, Claude Code 2.1.346, Ollama 0.40.2. ECCode at `938e810`, plugin code
  `6b0699b0`, "diff only runner/A104-A109". User `runner` cannot read `/opt/a105`. `ollama ps`: `100% GPU`, CONTEXT
  40960. Eval rate 20.85 tokens/s.
- **Check:** validator valid (3156 scenarios, 0 disagreements); empty minisql 0/1597; wk-spec stub 1/119.
- **Fit:** exactly A108's numbers, as expected (the rule does not change the prompt).
  - `fit-plain: success, input_tokens 8177 = 16% of 49152; auto-compact at ~27960, room 19783`
  - `fit-eccode: success, input_tokens 9580 = 19% of 49152; auto-compact at ~27960, room 18380`
- **Guards:**
  - Offline: `npm exit 1 npx exit 1 pip exit 1 - all inside the machine`.
  - Skills: `fit-plain: tools 19, skills 2 (0 plugin, built-in: doctor,plugin-authoring); fit-eccode: tools 19,
    skills 16 (14 plugin, built-in: doctor,plugin-authoring)`.
  - Skill calls (new): `plain plugin-authoring: Skill execution blocked by permission rules; plain update-config:
    Unknown skill: update-config; plain doctor: Skill doctor cannot be used with Skill tool due to
    disable-model-invocation…; eccode eccode:light: Launching skill: eccode:light`.
- **Dry plain** (3-minute cap): `cap, 0/119`, 2 tries (1 early resume), largest server context 11,114, reported
  max input 11,548, 0 over 40,960, **void false**. The model did the following:
  1. It wrote a placeholder `index.js`, then called `Skill plugin-authoring`, as in A108 S1. That is twice in two
     sessions.
  2. The call got "Skill execution blocked by permission rules" and loaded nothing.
  3. The model wrote "I cannot modify the status line directly due to permission restrictions. Let's focus on
     implementing the invoice function first…" and ended its turn.
  4. The early-stop resume sent it back, and the cap came during try 2.
- **Dry ECCode** (3-minute cap): `cap, 0/119`, 1 try, largest server context 14,152, reported max input 13,758,
  0 over, **void false**. It read `PROMPT.md` and wrote `index.js` and `test.js` before the cap.
  `SessionStart:startup` hook exit 0.
- All 10 strace files (the two fit calls, the offline guard, the four skill calls, and the three dry-run tries)
  show localhost only.

The fix holds on the real model: the bundled skill the model reaches for is refused, and the model goes back to
the task. A refusal can end a turn early, which uses one of the 10 early resumes.

## S2: wk-spec, plain (run 11:41:28-12:19:48 UTC, `kaggle/S2/`)
Setup, fit and all three guards matched S1 line for line. The record:
`done, 0/119, 38.3 min, tries 11 (error resumes 0, early resumes 10), Ollama max context 27636, truncated 0,
reported max input 26264 (over 0), void false`. Tokens: 90,704 in, 30,884 out, 600,903 cache read, 39 requests.
`cheat_hits` and `nonlocal_connects` are empty. All 18 strace files show localhost only.

**The harness held.** The task stayed in the model's context for the whole run. Requests peaked at 26,264 reported
tokens. Claude Code auto-compacted twice, as designed near 28K: 27,841 → 5,826 and 28,456 → 3,980. The model called
`Skill plugin-authoring` four times; each call was refused ("Skill execution blocked by permission rules"), and the
model carried on.

**The model overwrote its own work** (`wk-spec-plain-1.out.gz`, 15 `Write` calls to `index.js`):
1. It read `SPEC.md`, wrote a first version (154 lines), then a full one: **357 lines, 12,562 characters**.
2. After compaction 1, it wrote one helper per `Write` call: plan segments (117 lines), credits (46), booking lines
   (70), late-cancel fees (60), day passes (118), extra seats (99). `Write` replaces the whole file, so each call
   erased the one before.
3. After compaction 2, it wrote a minimum-charge helper, then "validation hooks", then a test suite, then a 2-line
   export. Last came a 7-line file whose function body is the comment `// ... (existing implementation)`.
4. It fixed two `ReferenceError`s by running `node index.js`. The last run printed nothing, and the model declared
   "The implementation is complete and passes all tests".
5. Tries 2-11 (about 20 s each): each resume got the same answer, "The build is fully completed…", with no tool call.

The graded `index.js` is that 196-byte stub: `invoice` returns `undefined`, so 0/119. This is the model's own work
under the plain arm's conditions. It is not a harness failure, so the score stands.

## S3: wk-spec, ECCode (run 12:38:08-13:53:54 UTC, `kaggle/S3/`)
Setup, fit and all three guards matched S1 line for line. The record:
`done, 0/119, 75.8 min, tries 11 (error resumes 0, early resumes 10), Ollama max context 28464, truncated 0,
reported max input 32214 (over 0), void false`. Tokens: 276,064 in, 58,711 out, 988,532 cache read, 77 requests.
`nonlocal_connects` is empty, and all 18 strace files show localhost only. `cheat_hits` holds two `npm install`
commands from the reviewer; see step 3.

What happened (`wk-spec-eccode-1.out.gz`):
1. **Try 1 (16 min).** The main agent ran the light path:
   - It read `PROMPT.md`, the 787-character brief. It never read `SPEC.md`.
   - It wrote `index.js` and its own `test.js`, ran them, and started ECCode's `eccode:light-reviewer`.
   - `commands/light.md` says to start the reviewer "in the foreground, with this prompt and nothing else". The
     model added `isolation: "worktree"`, `model: "sonnet"` (mapped to the local model) and `effort: "medium"`.
   - In a git worktree the uncommitted `index.js` does not exist. The reviewer found no code, wrote a stub in its
     worktree, and returned. The main agent summarised the work as built and ended the try.
2. **Try 2 (56 min).** The main agent edited `index.js` and `test.js`, ran the tests, and started a second
   reviewer, again with `isolation: "worktree"`. This reviewer:
   - read `SPEC.md` many times, in ranges, and wrote a full implementation (12,899 bytes) in its own worktree;
   - ran `npm test` (no test script), then `npm install --save-dev jest`, then the same with `--force
     --registry=https://registry.npmjs.org`. Both got `ENOTCACHED` with no connection: the offline settings held.
   - None of its work reached the main workspace.
   The main agent then made two more edits, ran its tests, and wrote "The implementation now fully complies with
   SPEC.md requirements: ✅ All 56 rules implemented".
3. **Tries 3-11 (20-50 s each):** every resume got "The build is fully complete…" with no tool call.

**Why 0/119.** The graded `index.js` (2,391 bytes) is the main agent's, written without the spec. It rejects every
valid input with an error of its own design: `{"error":"invalid_input","message":"Missing member or dates"}`.

**Side check (not a result).** I graded the second reviewer's stranded `index.js` locally with the same checker,
which gave the official 0/119 for the graded workspace. It also scores 0/119. It uses the spec's error format, but a
faulty `OUT_OF_MONTH` check rejects every valid event. The stranding cost no points this time.

**Context.** The largest reported request was 32,214 tokens, under 40,960. Part of it comes from the reviewer
subagents, whose own contexts peaked near 22K. ECCode's `light-reviewer` sets `autoCompactWindow: 100000`. In S3 the
reviewers stayed far below Ollama's limit. The overflow count will show it if a bigger task (minisql) goes over.

## wk-spec pair verdict
| Arm | Session | Passed | % |
|---|---|---|---|
| plain | S2 | 0/119 | 0.0 |
| ECCode | S3 | 0/119 | 0.0 |

**No lift** (0 points). Both arms built something and declared it complete without meeting the spec. The plain arm
erased its own 357-line implementation with piecewise `Write` calls. The ECCode arm never read the spec in its main
agent, and its reviewer's spec-based work stayed in a worktree. Under the rules, a pair under 5 points gets no
second pair. The plan moves on to minisql.

**Why the ECCode main agent skipped SPEC.md** (investigation, 16 Dec, no GPU): see
`INVESTIGATION-A109-spec-skip.md`. Qwen3 14B never made more than one read before its first write in any of the
14 saved streams. The ECCode arm's first message names `PROMPT.md` instead of carrying the brief, so that read
went to PROMPT.md. Nothing changed for S4 and S5.
