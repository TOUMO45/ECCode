# cal-text: text and date helpers and a weekly report, with six reported bugs (PROTOCOL A113)

A calibrated brownfield task for A113 (`runner/A113/DESIGN-A113.md`). The model gets `daynote`, the text and date
helpers of a team diary and the weekly report built from them, for Node 22 (139 lines of source in five files,
no dependencies), and the task in `prompt.md`: six bug reports. `docs/RULES.md` is the contract, and the prompt
says it wins over the code. The domain and the code are invented for this suite.

## The bugs

Each bug is one changed line in a different function, and each can be fixed alone. B1 and B2 each make a visible
test fail. B3 and B4 are reported by their symptom in the report, with the cause in the report's own code
(`src/report.js` and the wrapping it calls). B5 and B6 are reported by their symptom in the report, with the cause
in `src/dates.js`.

| Bug | Report | Symptom | Cause in the code |
|---|---|---|---|
| B1 | `slugify` leaves a hyphen at the end | "Why?!" gives "why-" | `slug.slugify` trims hyphens at the start only |
| B2 | `daysBetween` of two adjacent days is 2 | every count is one too many | `dates.daysBetween` adds 1, counting both ends |
| B3 | Ops: a day's entries are not in time order | entries keep the order they were given | `report.byTime` returns a boolean, which `sort` reads as "never before" |
| B4 | Ops: lines wrap one word too early | a line of exactly 40 characters is cut | `wrap.wrapText` compares with `<` instead of `<=` |
| B5 | Ops: the week of 2028-02-26 has no 29 February | `addDays` skips 29 February | `dates.daysInMonth` ignores leap years |
| B6 | Ops: every weekday name is wrong | 2026-12-21 shows as Tuesday | `dates.NAMES` starts at Monday, but `getUTCDay` counts from Sunday |

The report tests find a day's section by its date, not its weekday name, and check only their own part (the
order of the entries, the wrapped lines, the list of days or the names), so B6 never changes the other tests.
All dates are calendar days computed by hand or with `Date.UTC`, so no result depends on the time zone.

The bugs are stored as exact edits in `_bugs/B1.json` to `B6.json`; `node runner/A113/cal-make-fixture.js
runner/suites/cal-text` builds `c01/fixture` from `_reference/` with all six planted.

## Grading

40 hidden tests in `_hidden/tests/`, run one file at a time by `_hidden/check.js` (the A113 kit's check) with
node's test runner (TAP):

| Group | Tests | On the fixture | What it checks |
|---|---|---|---|
| B1 to B6 | 5 each | fail | the rule the bug breaks, with inputs other than the visible tests' |
| regression | 10 | pass | slugs without trailing signs, days across month and year ends, common Februaries, wrapping, the report's layout; no test goes through a buggy path |

Untouched, the fixture scores 10/40. Fixing one bug adds exactly 5 tests, whatever the other bugs are.
`node runner/A113/cal-validate.js runner/suites/cal-text` proves these counts for all 64 combinations of bugs, the
visible failures, the file sizes and the time zones, and prints `valid`.
