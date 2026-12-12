# Status (single source of truth; updated 12 Dec 2026)

Goal: [GOAL.md](GOAL.md). Details of every claim: `runner/PROTOCOL.md` (entry in brackets).

## Proven

- **Free GLM model, shop project:** 88 and 90 of 91 hidden tests with ECCode's harness (A80-A81).
- **Haiku alone is strong on most tasks:** shop 88/91 (A88), ledger-brief 95/95, ledger-fix 134/134,
  knex-issues 117/117, five weak-point suites matched Fable (A89-A92b). There ECCode cannot show value;
  on the shop it cost 4x the money and 5x the time for +1 test (A88).
- **One gap task so far, minisql-xl (4,475 checks):** Haiku alone 4,115 (92.0%), Fable mean 4,444 (99.3%) (A93).
- **ECCode's ref-build closes part of that gap:** 4,315 and 4,343 from scratch (A96, A97); A98 failed at
  4,030 on a wrong adapter; the v5.1 repair fixed that adapter in a real Haiku run and lifted the stuck build
  to 4,169 for $0.08 before the user stopped it (A99-A100).

## Open

- No build has reached Fable's level (4,399+ on minisql-xl). Best: 4,343.
- Reliability: 2 of 3 from-scratch ref-builds above the half-gap bar (4,300).
- One gap task only, and the method was shaped on it. A second gap task, ideally one with no answer key, is
  needed (security, frontend, API, vague tickets are untested as gap tasks).
- ref-build needs a reference implementation; most real projects have none.
- Easy tasks: ECCode's overhead is far above the 1.5x target.

## Spend

API: $26.46 of the user's $30 (ledger). From 12 Dec: no API money without the user's yes.

## The user's next decision

None pending. Work in progress: the master prompt of 12 Dec (gap search, adapter checker, light path).
