# A109: why the ECCode main agent never read SPEC.md (investigation, 16 Dec)

**Question.** In A109 S3 (wk-spec, ECCode arm, 0/119), the main agent read `PROMPT.md` and wrote `index.js`
without ever reading `SPEC.md`, the file that holds all 65 rules. It did not read it in any of the 11 tries.
Why?

**Answer in short.** Qwen3 14B makes at most one read before it starts writing. On the plain arm the brief
is the first message, so that one read is `SPEC.md`. On the ECCode arm the first message is the light-path
command with the file name `PROMPT.md` in place of the brief, so the one read goes to `PROMPT.md` and the next
action is `Write`. After that, the light path hands rule-by-rule checking to the reviewer. The main agent
guesses at `SPEC.md` instead of opening it. The reviewer did read it, but in a separate worktree whose work
never came back. No change was made: this note only explains. Each fix below would start a new entry.

## 1. What the model says

From `kaggle/S3/wk-spec-eccode-1/wk-spec-eccode-1.out.gz`, main agent, try 1:

- **Before any tool call:** "Looking at the PROMPT.md content, the user provided a CLI instruction and steps 0 to 4"
  (it took the command's own text for the brief). It went on: "since I can't actually execute code here, I'll
  have to simulate the process".
- **After `Read PROMPT.md`:** "First, I need to understand the rules in SPEC.md. Since I can't read the actual
  SPEC.md file, I'll have to assume that it's similar to typical billing rules." The next tool call is `Write index.js`.
- **Tries 2 to 11:** "The SPEC.md might have specific tax rules for different currencies or regions"; "The
  SPEC.md might have specific rates for team accounts". These are guesses, never followed by a read.

The A108 and A109 S1 dry runs (ECCode arm) show the same step without the "can't". After `Read PROMPT.md`
they say "First, I need to read the SPEC.md to understand the rules" (A108) or "First, I need to read the
SPEC.md file to understand the rules thoroughly" (A109). The next tool call is still `Write index.js`.

## 2. One read before the first write: every saved stream

Main agent, first try, the reads before its first `Write`/`Edit`. Produced by
`node runner/A109/reads-before-write.js <streams>`.

| stream | arm | reads before first write | first write |
|---|---|---|---|
| A105 S2 wk-spec-plain-1 | plain | 0 | Write (then `Read SPEC.md`) |
| A105 ctx49k dry-plain | plain | 0 | Write |
| A106 S1 dry-plain | plain | 1: SPEC.md | (dry cap) |
| A107 S1 dry-plain | plain | 1: SPEC.md | (dry cap) |
| A107 S2 wk-spec-plain-1 | plain | 0 | Write (then `Read SPEC.md`) |
| A108 S1 dry-plain | plain | 0 | Write |
| A109 S1 dry-plain | plain | 0 | Write |
| A109 S2 wk-spec-plain-1 | plain | 1: SPEC.md | Write |
| A105 ctx49k dry-eccode | ECCode | 0 | (Skill only) |
| A106 S1 dry-eccode | ECCode | 1: `ls .claude/eccode` | (route attempts) |
| A107 S1 dry-eccode | ECCode | 0 | (route attempts) |
| A108 S1 dry-eccode | ECCode | 1: PROMPT.md | Write |
| A109 S1 dry-eccode | ECCode | 1: PROMPT.md | Write |
| **A109 S3 wk-spec-eccode-1** | **ECCode** | **1: PROMPT.md** | **Write** |

Two patterns:

- **No stream has more than one read before the first write.**
- **SPEC.md reads by the main agent:**
  - Plain: in 5 of 8 streams, the main agent reads SPEC.md first or right after its first write.
  - ECCode: in 0 of 6. Every ECCode opening that got as far as writing (A108 dry, A109 dry, S3) read
    PROMPT.md and then wrote.

Over all of S3, SPEC.md was read 0 times by the main agent and 20 times by the two reviewers.

## 3. What each arm's model receives first

Captured locally (Claude Code 2.1.346, A109 flags, `probe-setup.sh wk-spec`, a fake server that records the request):

- **Plain:** the 787-character brief as the user message: "This repository holds `SPEC.md`... SPEC.md is
  the only source of truth...". The model is one step away from the rules.
- **ECCode:** the expanded `commands/light.md`, with `$ARGUMENTS` replaced by `PROMPT.md`:
  `...from start to finish, without asking the user anything:` / `PROMPT.md` / `**CLI.** Use eccode...`.
  The brief is absent, so the rules are two steps away (PROMPT.md, then SPEC.md). The environment block that follows is
  13,134 characters against plain's 3,172, because it lists 24 more agent types and 32 more skills.

The launch is as pre-registered in `runner/A104/qwen3-14b-test-plan.md` (Step 4, item 3): the first message is the
routed command "passed as the prompt": `/eccode:light PROMPT.md`.

## 4. Contributing factors

1. **"Read the whole brief once"** (`commands/light.md` step 1). The brief is PROMPT.md, and reading it once
   meets the step. Nothing says to read the files the brief names. `eccode route` also sizes the brief as
   "787 characters, 9 sentences", although `lib/route.js`'s own comment counts wk-spec as 23K characters (the
   spec). A103 measured the light path only with Haiku probes given the steps directly, never with a weak
   model through the slash command.
2. **The bare `PROMPT.md` line reads as a heading over the command's text.** In all three ECCode openings
   that read PROMPT.md, the model was unsure what the brief was:
   - S3 took the steps for the brief.
   - The A109 dry run invented one: "Let's say the brief is a simple CLI tool that takes a command-line
     argument and outputs a greeting".
   - The A108 dry run took the `eccode` CLI line for the brief.
3. **Step 3 delegates the rule check.** "It checks the brief rule by rule against the code." After its first
   write the main agent relied on the reviewer and never opened SPEC.md.
   - **What the main agent did with the reviewer:** it added `isolation: "worktree"` and `model: "sonnet"`
     to the reviewer call, although step 3 says "with this prompt and nothing else". So the reviewer's
     12,899-byte, spec-based `index.js` stayed in its worktree (RESULTS-A109, S3).
   - **That version also scores 0/119.** A faulty OUT_OF_MONTH check rejects valid events.
4. **Not only ECCode: a belief that the file can't be opened.** "Since I can't access external files" also
   appears in plain streams: 8 times in A105 S2 and 2 in A107 S2. Part of it comes after compaction. Claude
   Code's note that a file "was read ... but its contents aren't included" gets read as "I can't directly
   access SPEC.md's details" (A105 S2, try 2).

**What this does not explain.** The 0/119 itself. The plain arm read SPEC.md in S2 and also scored 0/119: its
last write replaced a 357-line implementation with a 7-line stub. Reading the spec is necessary, not
sufficient.

## 5. Side check (not a result): the same launch on another server

- **Setup:** the same Claude Code 2.1.346, plugin copy, flags and offline npm settings, with the model
  `qwen/qwen3-14b` through the session's OpenRouter connection. The serving stack differs from Kaggle's Ollama
  Q4_K_M, which has seed 42 and temperature 0.6.
- **Plan:** 8 samples each of four openings, each stopped at the main agent's first `Write`/`Edit`/`Agent`. The four openings:
  - ECCode as run;
  - plain as run;
  - ECCode with the brief text in place of `PROMPT.md`;
  - ECCode with step 1 extended to "then read in full every file it names as the source of the rules".
- **Stopped early:** the account has no OpenRouter credits, and most requests were refused with HTTP 402. Spend about $0.02.
- **Usable samples, one per opening:**
  - Plain read SPEC.md, then wrote.
  - Brief inline: read SPEC.md.
  - Reworded step 1: read PROMPT.md, said "First, I need to read the SPEC.md", then wrote. This repeats the
    S3 pattern on a different server, and suggests the reworded line alone may not be enough.
- One sample each proves nothing about the fixes. It only shows the pattern is not specific to Kaggle's server.

## 6. Fix candidates (each is a new entry; nothing changed)

- **A. Put the brief in the first message.** The launcher passes `/eccode:light <brief text>` instead of
  `/eccode:light PROMPT.md`. Both arms then start with the same text, and the model's one read can go to
  SPEC.md as on the plain arm. This changes the A104 launch rule.
- **B. Make step 1 name the files.** For example: "Your first tool calls read the brief and, in full, every
  file it names as the source of the rules. Write nothing before that." The one side sample says wording
  alone may fail, so pair it with A or C.
- **C. Let the command carry the content.** `commands/light.md` embeds the brief file's text, and route lists
  the files it names, so the model never has to choose to open them.
- **D. Keep the reviewer in this workspace.** Step 3 says "no `isolation`, no `model`". A reviewer whose fixes
  are stranded in a worktree cannot help, whatever it reads.

A test of A and B that is not limited to one sample needs either the same side check with a few cents of
OpenRouter credit (about $0.15 for 32 samples), or Kaggle quota, which is set aside for S4 and S5.
