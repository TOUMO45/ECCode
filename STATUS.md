# Status (single source of truth; updated 13 Dec 2026)

Goal: [GOAL.md](GOAL.md). Details of every claim: `runner/PROTOCOL.md` (entry in brackets).

## Proven

- **Free GLM model, shop project:** 88 and 90 of 91 hidden tests with ECCode's harness (A80-A81).
- **Haiku alone is at a top model's level on spec-sized tasks.** Shop 88/91 (A88), ledger-brief 95/95,
  ledger-fix 134/134, knex-issues 117/117, W1-W5 matched Fable (A89-A92b), and in the 13 Dec search
  gx-secure-api 171/171, gx-a11y-grid 382/382, wk-spec 119/119, gx-jq 97.2% (A101, A103).
- **One gap task: minisql-xl (4,475 checks).** Haiku alone 4,115 (92.0%), Fable mean 4,444 (99.3%) (A93).
- **ECCode's ref-build closes part of that gap:** 4,315 and 4,343 from scratch (A96, A97); A98 failed at
  4,030 on a wrong adapter; the v5.1 repair fixed it in a real Haiku run, 4,169 for $0.08 before the stop (A100).
- **The checker is checked:** a vetter now checks the adapter before the builder (A102). In a free replay a
  Haiku vetter caught A98's "0 rows changed" adapter and found a second fault (trigger bodies) that A100's
  repaired adapter still has. A lead's stop is accepted when the fix rounds stalled, and the build ends cleanly.

## Open

- No build has reached Fable's level on minisql-xl (best 4,343; Fable level 4,399+). v5.2 (with the vetter)
  has not run as a real build.
- No second gap task: four candidates in A101 were all within Haiku's reach.
- The light path for easy tasks (A103): equal quality at 1.75x plain tokens, above the 1.5x target; not the
  default. Untested idea: review only when the build gives a reason.
- ref-build needs a reference implementation; most real projects have none.

## Spend

API: $26.46 of the user's $30 (ledger). Since 12 Dec: no API money without the user's yes.

## The user's next decision

Where to look for the gap, since Haiku is already strong on spec-sized tasks:
1. **A paid v5.2 build on minisql-xl** (the vetter's first real run), cap $3.00, within the $30.
2. **A larger free task** (minisql-xl scale, or multi-session work), probed free first.
3. **A weaker model than Haiku** (the goal names weak and free models), where gaps are large; needs a model
   source the user allows.
