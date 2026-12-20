# cal-cart: shopping cart pricing with six reported bugs (PROTOCOL A113)

A calibrated brownfield task for A113 (`runner/A113/DESIGN-A113.md`). The model gets `tillsum`, the pricing rules
of a web shop's shopping cart for Node 22 (122 lines of source in five files, no dependencies), and the task in
`prompt.md`: six bug reports. `docs/RULES.md` is the contract, and the prompt says it wins over the code. The
domain and the code are invented for this suite.

## The bugs

Each bug is one changed line (B4: three lines become one) in a different function, and each can be fixed alone.
B1 and B2 each make a visible test fail. B3 and B4 are reported by their symptom, with the cause in the file the
report points to (`src/cart.js`). B5 and B6 are reported by their symptom, with the cause in another file.

| Bug | Report | Symptom | Cause in the code |
|---|---|---|---|
| B1 | `lines()` is sorted by sku | lines come back in sku order | `cart.lines` sorts a copy of the lines |
| B2 | `percentOff` rounds 199.5 down | TENOFF on 49.95 takes 4.99 off | `discounts.percentOff` leaves out the half-up `+ 50` |
| B3 | Support: charged shipping at exactly 50.00 | a 5000-cent cart pays 499 shipping | `cart.totals` compares with `>` instead of `>=` |
| B4 | Support: one product on two lines | adding a sku again makes a second line | `cart.add` always pushes a new line |
| B5 | Finance: books taxed at 20% in the north | books pay the standard rate | `tax.rateFor` ignores the category |
| B6 | Marketing: buy 2, got 1 free | 2 items under B2G1 give one free | `discounts.freeItems` divides by `buy` instead of `buy + get` |

B4 and B6 meet in a cart that has a sku added twice under "B2G1": with both bugs, the two wrong counts can cancel
out. No B4 test uses B2G1 for that reason, and the validator's check of all 64 combinations of bugs proves that
no test depends on which other bugs are left.

The bugs are stored as exact edits in `_bugs/B1.json` to `B6.json`; `node runner/A113/cal-make-fixture.js
runner/suites/cal-cart` builds `c01/fixture` from `_reference/` with all six planted.

## Grading

40 hidden tests in `_hidden/tests/`, run one file at a time by `_hidden/check.js` (the A113 kit's check) with
node's test runner (TAP):

| Group | Tests | On the fixture | What it checks |
|---|---|---|---|
| B1 to B6 | 5 each | fail | the rule the bug breaks, with inputs other than the visible tests' |
| regression | 10 | pass | lines, subtotal, shipping away from 50.00, standard tax, tax rounding, remove, input errors, the total; no test goes through a buggy path |

Untouched, the fixture scores 10/40. Fixing one bug adds exactly 5 tests, whatever the other bugs are.
`node runner/A113/cal-validate.js runner/suites/cal-cart` proves these counts, the visible failures, the file
sizes and the time zones, and prints `valid`.
