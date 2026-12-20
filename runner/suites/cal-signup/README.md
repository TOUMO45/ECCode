# cal-signup: a sign-up form check with six reported bugs (PROTOCOL A113)

A calibrated brownfield task for A113 (`runner/A113/DESIGN-A113.md`). The model gets `joinform`, the check of a
web shop's sign-up form for Node 22 (101 lines of source in four files, no dependencies), and the task in
`prompt.md`: six bug reports. `docs/RULES.md` is the contract, and the prompt says it wins over the code. The
domain and the code are invented for this suite.

## The bugs

Each bug is one changed line (B4: two) in a different function, and each can be fixed alone. B1 and B2 each make
a visible test fail. B3 and B4 are reported by their symptom, with the cause in the file the report points to
(`src/signup.js`, the form check). B5 and B6 are reported by their symptom, with the cause in another file.

| Bug | Report | Symptom | Cause in the code |
|---|---|---|---|
| B1 | `isEmail` rejects a plus sign | `ann+news@mail.example.com` is invalid | `fields.isEmail`'s pattern leaves `+` out of the local part |
| B2 | an 8-character password is too short | `pa55word` gives `too_short` | `fields.passwordProblem` compares with `<= 8` |
| B3 | App team: the password error shows above the username error | errors come as email, password, username, birth | `signup.FIELDS`, the order the errors are listed in, has password before username |
| B4 | Support: 'Anna' and 'anna' both signed up | a name taken in another case is free | `signup.isTaken` uses `includes`, which is case-sensitive |
| B5 | Support: pasted email addresses are invalid | an address with spaces around it fails | `normalize.normEmail` lowercases but does not trim |
| B6 | Support: too young on the 18th birthday | `ageOn` is one year short on the birthday | `fields.ageOn` subtracts a year when the day is `<=` the birth day |

The B3 tests pair the username error with a password error other than `too_short`, so B2 never changes them.
Dates are parsed from `YYYY-MM-DD` and checked with `Date.UTC`, so no result depends on the time zone.

The bugs are stored as exact edits in `_bugs/B1.json` to `B6.json`; `node runner/A113/cal-make-fixture.js
runner/suites/cal-signup` builds `c01/fixture` from `_reference/` with all six planted.

## Grading

40 hidden tests in `_hidden/tests/`, run one file at a time by `_hidden/check.js` (the A113 kit's check) with
node's test runner (TAP):

| Group | Tests | On the fixture | What it checks |
|---|---|---|---|
| B1 to B6 | 5 each | fail | the rule the bug breaks, with inputs other than the visible tests' |
| regression | 10 | pass | a good form and its cleaned value, each single-field error code, real days, too young; no test goes through a buggy path |

Untouched, the fixture scores 10/40. Fixing one bug adds exactly 5 tests, whatever the other bugs are.
`node runner/A113/cal-validate.js runner/suites/cal-signup` proves these counts, the visible failures, the file
sizes and the time zones, and prints `valid`.
