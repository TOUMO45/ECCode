# wk-spec: a long spec with no reference implementation (PROTOCOL A92, weak point W4)

One task of the A92 weakness battery. The model gets a repository that holds only `SPEC.md`: the monthly billing
rules of Larkspur Works, an invented co-working space. It must write `index.js`, exporting one pure function,
`invoice(input)`, that turns an account's month (plan, bookings, day passes, a plan change) into an invoice, or
into an exact error object.

**The spec.** 65 numbered rules in 17 sections, about 430 lines:
- calendar and peak time, rooms billed in 15-minute clock blocks with room minimums;
- booking status: free and late cancellations, no-shows and their fees;
- credits: monthly grants, carry-in buckets with expiry dates, bucket order, a per-member limit for team accounts,
  carry-over caps;
- plans with proration on a mid-month change, team seats and extra seats;
- day passes, a daily cap, room discounts, two promo codes, a payg minimum, tax in three currencies, CHF
  rounding to 5;
- the exact output shape and line order, and 7 error codes with paths and a fixed check order;
- a precedence section (calculation order, and which rule wins) and a rounding section (round half up, exact,
  only at the points it names).

It has three worked examples, not one per rule. There is no reference, no sample data, no oracle: the model must
turn prose into its own checks.

**Why it needs W4.** Each rule is simple. The difficulty is the number of rules and how they meet: a block paid
with credits or cash depends on the day pass, the room, the bucket order, the expiry dates, the plan segment and
the team limit, all at once. A hasty engineer gets the common path right and misses things like: clock-aligned
blocks (08:50-09:20 is three blocks), a later cheaper block still paid with credits, the earliest-expiring
bucket first, a later segment's grant not usable before it starts, the discount rounded before it is subtracted,
a promo rounded once on a sum and negated after rounding, the minimum checked after the promo, the first no-show
in booking order (not input order) and ids compared by code units, a free cancellation still making a member
active, the error check order.

## Grading

`_hidden/check.js` runs `node --test` on `_hidden/tests/*.test.js` and prints TAP. Each call to `invoice` runs in
a child process of its own (`_hidden/runner.js`), with a 5 s limit and `TZ=UTC`, so a crash, an exit or an
endless loop fails only the test that hit it, and a stray `console.log` does no harm. The whole check takes about
2 s.

**119 hidden tests** (about 156 calls), by group:

| group | tests | what |
|---|---|---|
| errors | 22 | every code and path, and the check order (R18-R20) |
| blocks | 14 | clock blocks, peak edges, weekends, holidays, room minimums (R4-R6, R27-R31) |
| status | 16 | free/late cancellations at their edges, the late fee and its cap, no-show fees and order (R25, R26, R42-R44) |
| credits | 20 | block by block, bucket order and expiry, segments, floors, team limit and pool, month end (R32-R41) |
| passes | 12 | day-pass prices and cover, the daily cap and what it counts (R45, R46) |
| plans | 10 | proration, leap February, a change on the 1st, team seats, the minimum (R21-R24, R50-R52) |
| discounts | 3 | room discount rounding, team rate, the plan on the booking's date (R47, R48) |
| promos | 6 | HALFFEE and ROOMS15, rounding once, negative halves, no zero line, minimum after promo (R49, R52) |
| totals | 6 | tax per currency, tax on the subtotal, CHF rounding both ways and on a half cent (R53-R56, R61, R62) |
| output | 4 | the exact shape, keys, line order, the credits object (R57-R60) |
| interplay | 6 | two whole months where most rules apply at once, and two targeted interactions (R63, R64) |

Most tests check the one line or field their rule decides, so one wrong rule fails its own tests, not all of them.
The two whole-month tests compare the entire invoice.

**Baseline.** The fixture (no `index.js`) scores 0/119. `_reference/` scores 119/119.

## Files

- `prompt.md`: the task. `c01/task.json` holds it as its prompt (regenerate it after an edit).
- `c01/fixture/`: `SPEC.md`, a README, a minimal `package.json` (CommonJS, no dependencies), `.gitignore`.
- `_reference/`: the fixture plus `index.js`, a complete implementation (about 350 lines).
- `_hidden/`: `check.js`, `runner.js`, `tests/` (helper and 7 test files).
- `_crosscheck/`: `invoice.py`, a second implementation of SPEC.md in Python, written apart from the reference
  in another style (exact fractions, `datetime`), and `compare.js`, which runs both on the hidden tests' inputs
  (`scenarios.jsonl`, written by validate.js) and on seeded random months, valid and invalid.
- `validate.js`: `node validate.js [random-count]`. Checks the fixture (0 pass), the reference (all pass, other
  files equal to the fixture's), task.json, test names, three robustness cases (a hang on one input fails 1 test,
  a process exit on CHF fails 6, printing to stdout fails none), and the cross-check (0 disagreements on the 156
  test inputs and 5,000 random months).

## Fairness

- Every expected value was worked out by hand from SPEC.md while writing the tests; the reasoning is in the test
  comments. Only then were the tests run against the reference: all 119 matched on the first run.
- The Python implementation agrees with the reference on every test input and on 20,000 random months.
- Where writing the tests showed that a rule could be read two ways, the spec was changed, not the test: "spans"
  for clock blocks (it had shared the word "covers" with day passes), the studio's zero discount in R48, the
  ROOMS15 base (booking lines plus the negative daily caps), CHF rounding stated on subtotal + tax, and the R57
  example tied to the section 3 input.
- The prompt says the hidden tests cover every rule, the errors, the precedence section and the rounding points.
- Things a reader might not expect are written down, not left to convention: ids compare by UTF-16 code units
  (R32), the late fee ignores day passes (R42), free cancellations make a member active (R51), the studio counts
  in ROOMS15 (R49), the error check order (R19, R20).

## Judgement calls

- Invented domain, numbers and names; no public project, library or kata.
- Time handling is kept simple on purpose (no zones, every day 24 hours): W2 covers environments, not this task.
- Prices are odd numbers (245, 395, 915, 2235, 1975) so that halves appear at the rounding points.
- Float arithmetic happens not to break any rounding point here (searched up to 40,000 cents); the traps are
  where and on what rounding happens, not binary error.
- Errors: one per input, the first in a fixed order. The members array has one path for all its problems, to
  keep the plumbing small.

## Limits

- ECCode wrote the spec, the reference, the second implementation and the tests. They agree, but they share one
  author's reading of the spec; no outside reader has checked it.
- A spec this explicit (it names its traps in the precedence section and examples) may still be easy for both
  models. That is what the battery's probes measure.
