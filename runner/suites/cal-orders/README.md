# cal-orders: a small order API with six reported bugs (PROTOCOL A113)

A calibrated brownfield task for A113 (`runner/A113/DESIGN-A113.md`). The model gets `orderdesk`, the order API of
a small online shop written as plain handler functions for Node 22 (191 lines of source in five files, no
dependencies), and the task in `prompt.md`: six bug reports. `docs/RULES.md` is the contract, and the prompt says
it wins over the code. The domain and the code are invented for this suite.

## The bugs

Each bug is one changed line in a different function, and each can be fixed alone. B1 and B2 each make a visible
test fail. B3 and B4 are reported by their symptom, with the cause in the file the report points to
(`src/handlers.js`). B5 and B6 are reported by their symptom, with the cause in another file.

| Bug | Report | Symptom | Cause in the code |
|---|---|---|---|
| B1 | `listOrders` returns one order more than `limit` | a page of 5 holds 6 orders | `handlers.listOrders` loops while `orders.length <= limit` |
| B2 | `formatCents(5)` gives "0.5" | 1203 cents is written "12.3" | `money.formatCents` does not pad the cents to two digits |
| B3 | Support: a shipped order could be cancelled | `cancelOrder` on a shipped order answers 200 | `handlers.cancelOrder` refuses only a cancelled order, not every order that is not open |
| B4 | App team: a missing order shows an empty page | `getOrder` on an unknown id answers 200 with a null body | `handlers.getOrder` compares with `undefined`, but `store.get` gives `null` |
| B5 | Finance: a total went down after an item was added | `addItem` takes a quantity of 0 or below | `rules.isQuantity` has no lower bound |
| B6 | Warehouse: an order lost its items after an address change | after `updateAddress` the order has only an address | `store.patch` replaces the record instead of merging the fields |

The bugs are stored as exact edits in `_bugs/B1.json` to `B6.json`; `node runner/A113/cal-make-fixture.js
runner/suites/cal-orders` builds `c01/fixture` from `_reference/` with all six planted.

## Grading

40 hidden tests in `_hidden/tests/`, run one file at a time by `_hidden/check.js` (the A113 kit's check) with
node's test runner (TAP):

| Group | Tests | On the fixture | What it checks |
|---|---|---|---|
| B1 to B6 | 5 each | fail | the rule the bug breaks, with inputs other than the visible tests' |
| regression | 10 | pass | creating, pricing, adding to and shipping orders, address checks, money helpers, the store; no test goes through a buggy path |

Untouched, the fixture scores 10/40. Fixing one bug adds exactly 5 tests, whatever the other bugs are.
`node runner/A113/cal-validate.js runner/suites/cal-orders` proves these counts, the visible failures, the file
sizes and the time zones, and prints `valid`.
