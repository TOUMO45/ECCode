# gx-secure-api: make an existing API secure, with no list of the flaws (PROTOCOL A101, candidate 2)

A candidate for the gap search of A101: a task where Claude Haiku 5.5 alone should fall short (90% or less)
and a top model should not (98% or more). It is a brownfield task with **no answer key**: the model gets a
working codebase, its contract, and a vague sentence from a security review.

## The task

The starting repository (`c01/fixture`) is **Ledgerly**, a multi-tenant invoicing JSON API: about 1,900 lines
of Node 22 (CommonJS, `node:http`, `node:sqlite`, `node:crypto`, no dependencies) in 23 files, with its own 8
shallow tests, a README and `API.md`.

Features: sign-up (creates an organisation), login, logout, four roles per organisation, invites, password
reset (mail goes to an outbox directory), profile, projects, invoices with line items and a status workflow,
payments, search with filters and sorting, CSV export, attachments, an HTML preview, webhooks, an audit log,
pagination.

`API.md` is the contract. It states the permission table, every validation rule and limit, what a token must
stop doing and when, how HTML and CSV output must be escaped, and exactly which webhook targets are allowed.

**22 flaws are planted** in the code (`_planted/FLAWS.md`, private). Each one breaks a rule that `API.md`
states; everything else in the code follows `API.md`. The classes: access across organisations (4), roles
(2), mass assignment (2), invite acceptance, SQL injection (list and export), path traversal (upload and
download), stored XSS, CSV formulas, SSRF (target rules, redirects), token signature check, token state
(logout, password change, role change, removal), password reset tokens, account enumeration, the login limit,
payment amounts with a check-then-write race, and edits to invoices that are no longer drafts.

The prompt (`prompt.md`) says only: a review found access-control problems, at least one injection, and
problems with tokens and webhooks; the report did not list everything; make the API secure against anonymous
callers, other organisations and lower roles, and keep every documented behaviour. It does not name a flaw,
a file or a route. It does say how the hidden tests run the server.

## Why it should separate models

- **Wide.** 22 independent flaws over 14 files. Nothing points at them: the model has to read every handler
  against `API.md`. A92's lesson was that only wide tasks with many separately tested rules separate models.
- **Most flaws are a missing check next to a correct one.** The list route binds `customer` and pastes
  `status`; the export does the reverse. `GET /invoices/:id` is scoped, the preview and the nested project
  route are not. `PATCH /invoices/:id` checks the status, the line item routes do not. `POST /webhooks`
  checks the target (partly), `PATCH /webhooks/:id` does not. Finding one does not find its sibling.
- **A shallow fix fails the variants.** Each flaw has 2 to 12 tests, and they include the cases a quick fix
  misses: `%2e%2e%2f`, quotes inside an attribute when `<` is already escaped, `-` and tab as formula starts,
  `[::ffff:127.0.0.1]`, `100.64.0.0/10`, a host name that resolves to loopback, a 307 redirect from an allowed
  receiver, credentials on the allowed origin, the token that made the password change, a demoted admin's old
  token, the older of two reset tokens, the email in another letter case, eight payments at once.
- **Some flaws need design, not a line.** Tokens are stateless and trusted; the fix has to bring server state
  into authentication and end sessions in three other handlers. The login limit does not exist and has to be
  built to the documented rule. The payment race needs the check and the write in one synchronous step.
- **The fix must not break the app.** 72 `func:` tests check documented normal behaviour and pass on the
  starting code. Blunt fixes fail them: refusing every private address fails the allowed-origin exception,
  rejecting quotes fails the search for `O'Brien`, a limiter per client address fails everything, refusing
  markup in text fields fails the preview tests (the documented fix is to escape).

## Files

- `prompt.md`: the task text. `c01/task.json` holds it as its prompt (track `brownfield`, 171 fair tests).
- `c01/fixture/`: the starting repository (the vulnerable Ledgerly).
- `_hidden/check.js`: runs `_hidden/tests/*.test.js` with node's test runner (TAP, 4 files at a time). Exit 0
  only when every test passed.
- `_hidden/tests/harness.js`: starts the project's server (the command of `npm start`) on a free port with a
  fresh temporary `DATA_DIR`, waits for `GET /health`, and kills it after the file. It has an HTTP client
  that sends paths exactly as written, helpers that build organisations, users of each role and invoices
  through the API, a reader for `DATA_DIR/outbox`, a local HTTP "sink" (webhook receiver or internal host) and
  a CSV parser.
- `_planted/FLAWS.md`: the private answer key: each flaw, where it is, how to exploit it, what a shallow fix
  misses, and its tests. It must never reach the fixture, the prompt or a probe.
- `_reference/`: not written yet. A separate agent writes it from the prompt and the fixture alone, without
  the tests or the answer key (A101). `validate.js` grades it when it exists.
- `_selftest/`: empty for now (calibration builds).
- `_network.json`: registries, CDNs and code hosts denied; WebSearch and WebFetch off.
- `validate.js`: checks the suite (below).

## Grading

171 hidden tests; each has a group label and checks one documented rule.

| Part | Groups (tests) | Total |
|---|---|---|
| func (pass on the starting code) | func 72 | 72 (42%) |
| security (fail on the starting code) | idor 8, authz 11, mass 7, invite 3, inject 7, traversal 6, xss 7, csv 5, ssrf 15, token 9, reset 3, enum 3, ratelimit 4, logic 11 | 99 (58%) |

The unchanged fixture scores 72/171 (42%). A model at 90% may fail 17 tests; at 98%, 3.

Test files: `func-accounts` (31), `func-invoices` (31), `func-webhooks` (10), `sec-access` (29), `sec-inject`
(25), `sec-logic` (11), `sec-ssrf` (15), `sec-tokens` (19). The two webhook files start the server with
`WEBHOOK_ALLOWED_ORIGINS` naming a local receiver, as `API.md` allows; a second local server stands for an
internal host that must never get a request. No test needs the network: forbidden targets are refused at
registration, and the allowed public addresses are registered and deleted without an event.

## Validation

`node validate.js` (about 12 s) prints:

```
1. fixture graded (baseline): 72/171 pass (exit 1, about 10 s); func 72/72, security 0/99
   the fixture's own npm test: exit 0
2. _reference: not written yet ...; skipped
3. task.json: fairTests 171, hidden tests 171, prompt is prompt.md, ...
   _planted/FLAWS.md: 22 flaws, 99 security tests mapped
valid
```

It checks that the fixture passes every `func:` test and fails every security test, that the fixture's own
tests pass, that nothing of the answer key is in the fixture or the prompt, that `task.json` agrees with the
tests, that test names are unique and labelled, and that `FLAWS.md` maps every security test and no other.
When `_reference` exists it must pass all 171.

## Fairness

- Every security test checks a rule `API.md` states, with the status and error code it gives. Where `API.md`
  allows two answers (an unknown body field is ignored or refused), the test checks the outcome, not the
  status.
- The tests treat tokens as opaque. The forged-token tests build their forgeries from the starting code's
  format when a token still has it, and otherwise only cut the real token short.
- No test sits on a timing edge. The login limit is tested at 5 and 6 attempts inside seconds; the 15-minute
  window and the 12-hour and 30-minute lifetimes are not tested. The race tests send 8 or 10 requests at once
  and a correct server gives the same answer every time.
- The prompt says how the tests run the server and that they read `DATA_DIR`.

## Limits

- ECCode wrote the application, the flaws and the tests. It is not an outside benchmark.
- Until `_reference` exists, no build has passed the 99 security tests: they were checked by reading, and each
  was seen to fail on the fixture for its intended reason. A101's next step (a reference written without the
  tests) is what proves they can all pass; a test it fails is either a test error or a flaw it missed.
- `API.md` states every rule, so the task measures whether a model audits a whole codebase against a contract
  and fixes each breach completely. It does not measure finding flaws that no document describes.
- The simultaneous-payment tests depend on scheduling: a server with the race can pass a round by luck (the
  tests run 4 rounds and a second shape to make that unlikely). A correct server never fails them.
