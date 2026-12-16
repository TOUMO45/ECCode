# A108 RESULTS: stopped after S1, no measured run. The model called the one bundled skill still open

**Status:** stopped by the owner after session 1, before any measured run ("Prepare A109 fix first"). There is no
A108 verdict. S1 met every expectation in `kaggle-plan.md`, but its plain dry run called `plugin-authoring`, one of
the two bundled skills the switch leaves on. The next entry is A109 (`runner/A109/PROTOCOL-A109.md`), which blocks
that skill and proves on each machine that no built-in skill loads.

## S1: setup and checks (2026-12-16 10:45-10:59 UTC, about 14 GPU minutes, `kaggle/S1/`)
This was a Kaggle notebook on GPU T4 x2 with internet on, private, on the owner's account, pushed through the
Kaggle API at commit `7758322`.
- **Setup:** Tesla T4 x2. Node v22.23.5, Claude Code 2.1.346, Ollama 0.40.2. ECCode at `7758322`, plugin code
  `6b0699b0`, "diff only runner/A104-A108". User `runner` cannot read `/opt/a105`. `ollama ps`: `100% GPU`, CONTEXT
  40960. Eval rate 20.34 tokens/s.
- **Check:** validator valid (3156 scenarios, 0 disagreements); empty minisql 0/1597; wk-spec stub 1/119.
- **Fit:** smaller prompts than A107, as predicted from the local test.

  | Arm | A108 input | A108 room | A107 input | A107 room |
  |---|---|---|---|---|
  | plain | 8,177 | 19,783 | 10,790 | 17,170 |
  | ECCode | 9,580 | 18,380 | 12,090 | 15,870 |

- **Offline guard:** `npm exit 1 npx exit 1 pip exit 1 - all inside the machine`.
- **Skills guard:** `fit-plain: tools 19, skills 2 (0 plugin, built-in: doctor,plugin-authoring); fit-eccode:
  tools 19, skills 16 (14 plugin, built-in: doctor,plugin-authoring)`.
- **Dry plain** (3-minute cap): `cap, 0/119`, 1 try, largest server context 12,906, reported max input 10,633,
  0 over 40,960, **void false**.
- **Dry ECCode** (3-minute cap): `cap, 0/119`, 1 try, largest server context 13,819, reported max input 14,602,
  0 over, **void false**.
  - The light path ran end to end, up to the review: it read `PROMPT.md`, wrote `index.js` and `tests.js`, ran the
    tests, and started ECCode's `eccode:light-reviewer` subagent. That subagent asked for model "sonnet", which
    the environment maps to the local model; every assistant message came from `eccode-qwen3-14b`. Then the cap
    came.
  - `SessionStart:startup` hook exit 0.
- All five strace files show localhost only.

(The two context numbers measure different things. Ollama's server number counts the prompt plus the tokens it
generated. The reported number is the prompt as Claude Code was told. The last request of a capped run may also
end before the server logs it.)

## The finding: a call to `plugin-authoring` (`dry-plain-1797418356.out.gz`)
1. The model wrote a placeholder `index.js` before reading `SPEC.md`, as in A107 S2.
2. It called `Skill plugin-authoring` with "Create a mod to display invoice calculation steps for debugging".
3. The skill launched and put 10,172 characters (about 2.5K tokens) into the conversation. The cap came soon after.

Nothing overflowed, and the run is valid under A108's rules. The protocol had noted that `plugin-authoring`
survives the switch. Even so, the skill teaches the model to write Claude Code "mods" (hooks and panels). A mod
written into the model's own Claude Code configuration would load on every resumed try, which would change the
harness during a measured run.

## Decision
A local test (no GPU, Claude Code 2.1.346, as `runner`) showed that adding `Skill(plugin-authoring)` to
`--disallowedTools` blocks the skill: "Skill execution blocked by permission rules", and the next request stays at
4,262 characters instead of about 14,900. ECCode's `eccode:light` still launches, adding the same 1,585 characters.
`doctor` already cannot be called by the model. The owner chose to fix first: A109 adds the rule, plus a fit-step
guard that calls the skills on each machine.
