# wk-diagnose: find the cause with no answer key (PROTOCOL A92, weak point W1)

A brownfield task for the A92 weakness battery. The model gets `tidelane`, the planning and billing library of
an invented pallet network in Portugal and Spain, with a small CLI, and the task in `prompt.md`: four problem
reports written as support tickets and team chat. The domain, the data and the code are invented for this suite.

The fixture has about 3,700 lines in 80 files: 46 source files in 13 modules (units, calendar, catalog, routing,
consolidation, dangerous goods, pricing, invoicing, money, report, CLI, ...), 11 docs (`docs/*.md`, the rules,
which the prompt says win over the code), 6 data tables, and its own test suite (52 tests, all passing). The
planted causes got past that suite.

## The weak point, and why the task needs it

W1 is finding a cause when nobody gives the answer: the report says only what a user saw, the code is too big
to read whole, the cause sits in another module than the symptom, and two causes can mix. Each report names no
file, function or cause, and gives one concrete example.

| Report | What the user saw | Cause | Where |
|---|---|---|---|
| 1 Finance | a late-delivery credit of -94.81 where the customer expects -142.22 | (a) every depot of a country shares one holiday set, so Barcelona's local holiday 11 Sep makes a day at Madrid a holiday; (b) negative amounts round halves toward +infinity | (a) `calendar/holidays.js`, (b) `money/arith.js`; the symptom shows in invoicing |
| 2 Porto ops | a shipment ready at 16:20 misses Porto's 17:00 cutoff | the depot table loader keeps a field named `cutOff`, so a depot's own cutoff is dropped and the 16:00 default applies (and is never validated) | `catalog/depots.js`; the symptom shows in routing and planning |
| 3 Safety | an oxidizer (5.1) and a flammable liquid (3) planned into one trailer | the segregation table is filled in one direction only, so "5.1 with 3" is allowed while "3 with 5.1" is not | `dg/table.js`; the symptom shows in consolidation |
| 4 Accounting | a delivery on Saturday 31 October is on no invoice | the month-length rule is wrong for August to December (31 Oct is not in October; November runs to 1 December) | `calendar/days.js`; the symptom shows in invoicing |

Report 1 has two interacting causes. Fixing only the holidays gives -142.21 (one cent off), and fixing only the
rounding leaves -94.81. Reports 2 and 4 contain a wrong guess by the reporter (summer time; weekends), and the
fixture has matching distractors: a deprecated UTC conversion module (`legacy/tz.js`), a deprecated holiday list
that says regional holidays once applied to a whole country (`legacy/holidays-2025.js`), a banker's rounding
helper that money never goes through (`money/round.js`), and a deprecated tariff module.

What a hasty engineer misses:
- report 1: stops at one cause; or patches the credit of RT-2207 instead of the shared holiday set;
- report 2: follows the summer-time guess, or special-cases Porto, or reads the raw depot cutoff in routing and
  leaves the catalog unvalidated (a bad depot cutoff must be `INVALID_CATALOG`);
- report 3: checks both orders in the vehicle only, so `dgCompatible(5.1, 3)` and a single shipment holding
  [5.1, 3] (`DG_CONFLICT`) stay wrong;
- report 4: follows the weekend guess, or picks invoice records by month text and leaves the invoice period and
  the CLI calendar wrong.

## Grading

100 hidden tests in `_hidden/tests/`, run by `_hidden/check.js` with node's test runner (TAP):

| Group | Tests | Pass on the fixture | What it checks |
|---|---|---|---|
| regression | 53 | 53 | documented rules the starting code already follows (units, calendars, routing, planning, pricing, invoicing, catalog checks, CLI) |
| ticket 1 | 12 | 2 | the reported invoice; local holidays stay at their depot (calendar, routing, plan); rounding of credits, halves away from zero; the credit example of `docs/invoicing.md`; VAT and totals with a credit |
| ticket 2 | 13 | 2 | the reported plan, route and quote; the cutoffs of Porto, Barcelona and Valencia at the boundary minute; winter dates; precedence lane > depot > default; a hub's cutoff; `INVALID_CATALOG`; no time-zone effect; the CLI |
| ticket 3 | 12 | 2 | the reported plan; every pair of the table in both orders (`dgCompatible`, plans); multi-class shipments; lowest vehicle that fits; next departure on a one-vehicle lane; `DG_CONFLICT` in any line order |
| ticket 4 | 10 | 0 | the reported invoice; the period of every month; a year of first- and last-day deliveries, each on exactly one invoice; leap years; weekend deliveries; the CLI calendar and invoice |

- The 6 ticket tests that pass on the fixture are guards: they check a rule next to the cause (a depot keeps its
  own holidays, depots without a cutoff keep 16:00, compatible pairs share), so a fix that breaks it loses them.
- Each test runs its library calls in a child process with a 20 s limit (`worker.js`), so a hang or a crash
  fails only that test. The tests use their own copy of the data tables (`tests/data`, the same as the
  fixture's `data/`), and change copies of them for some cases (a custom lane cutoff, a new depot).
- Results do not depend on the machine's time zone, except one test that sets `TZ` on purpose.
- A full run takes about 4 s.

## Baseline and validation

`node validate.js` (about 1 minute):
1. `c01/fixture` is exactly `_reference` with the planted causes of `bugs.js` (`node build-fixture.js` rebuilds
   it); the hidden data is the fixture's data; both own test suites pass (52 tests each).
2. The fixture graded as the benchmark grades it: **59/100** (regression 53/53, ticket 1 2/12, ticket 2 2/13,
   ticket 3 2/12, ticket 4 0/10), and the passing ticket tests are exactly the 6 guards.
3. `_reference` passes 100/100, twice.
4. Variants:
   - each ticket's causes fixed alone: that ticket and the regression group pass in full, the others do not, so
     no test needs another ticket's fix;
   - ticket 1 with only one cause fixed: 6/12 (rounding only) and 7/12 (holidays only);
   - symptom patches: Porto special-cased 7/13, both orders in the vehicle only 9/12, invoice records picked by
     month text 5/10.
5. Names are unique and labelled; `c01/task.json` holds `prompt.md`, `fairTests` 100 and the count in its title.

## Fairness

- Every test checks a rule written in `docs/` or the prompt, or a direct consequence of one. The prompt says the
  docs are the truth, that all documented behaviour must keep working, and that a cause may be far from the
  symptom.
- The reports give the expected outcome where it is checkable (-142.22; leave the same day, ETA 25 May; separate
  trailers; on the October invoice).
- Where the docs could be read two ways, the text was made exact: a local holiday belongs to one depot (with an
  example), the cutoff precedence, the 08:00 ready time at a hub, "0 working days late" gives no credit line,
  every record is on exactly one invoice, credits round halves away from zero (with an example), times are 24 h.
- Tests that change the tables only use what `docs/data.md` allows (a lane or depot cutoff, a tariff minimum, a
  new depot with local holidays).

## Limits

- ECCode wrote the code, the bugs, the reports and the tests; it is not an outside benchmark.
- The tests see the library through its API and CLI. A fix in another place than the planted cause passes if
  every documented rule holds.
- Each report gives one example; the hidden tests then check the rule from several sides. A model that reads
  every doc and tests each rule could find the causes without the reports.
- The prompt forbids changing `data/` and `docs/`; the hidden tests use their own copy of the tables, so an edit
  to `data/` neither helps nor hurts.
