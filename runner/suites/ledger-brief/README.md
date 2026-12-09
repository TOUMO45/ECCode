# ledger-brief: a wallet ledger service from one brief (PROTOCOL A89)

ECCode's own project, harder than the shop. In A88, Claude Haiku 5.5 alone scored 88 of 91 on the shop, so the
shop could not show what the plugin adds. This brief asks for an HTTP JSON service that moves money: 17 features,
including idempotency keys, holds with expiry, freezing, exact currency exchange (half to even, no
floating-point error), a daily limit, reversals, closing, statements, persistence across a restart, and
correctness under concurrent requests. Graded by 95 hidden acceptance tests (`_hidden/tests/`), each checking
one rule the brief states.

- `brief.md`: the brief. `c01/task.json` holds it as the prompt (regenerate it after an edit to the brief).
- `_hidden/check.js`: runs every test file. Each file starts the service itself, as the brief says (`npm start`,
  PORT, DATA_DIR, LEDGER_TEST_CLOCK=1), on a fresh data directory.
- `_reference/`: an implementation written from the brief by a separate agent, independently of the tests.

**How it was made fair.** The tests and the reference implementation were written at the same time, by two
agents, each from the brief alone. Where they disagreed, the brief decided: the tests or the reference were
fixed when one of them was wrong, and the brief was made clearer where it allowed two readings. The tests check
only what the brief states, so a build that follows the brief can pass all 95.

**Limit.** ECCode wrote both the brief and the tests. They were written before any build of this project, and
the brief was not tuned to the plugin's method. Still, this is not an outside benchmark: the Web-Bench project
the shop came from is one, and this is not.
