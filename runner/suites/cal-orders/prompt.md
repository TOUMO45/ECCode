This repository is `orderdesk`, the order API of a small online shop, written as plain handler functions (see README.md). `docs/RULES.md` is its contract: where the code and RULES.md disagree, RULES.md is right.

Your job: fix the six problems reported below. Each report is a separate problem. Everything else must keep working as RULES.md describes. Keep the public API: the names that `index.js` exports, and the handlers' arguments and answers.

`npm test` shows some failures; it must pass when you are done.

No one is available to answer questions: work on your own until the whole job is done.

## Reported problems

The first two come from a code review. The other four come from team messages: they say what people saw, not what causes it, and the cause may sit in a different file from the one you would look at first.

1. `listOrders` returns one order more than `limit`.
2. `formatCents(5)` gives "0.5"; RULES.md says "0.05".
3. **Support:** "We cancelled an order by mistake. It had already shipped, and the API let us."
4. **App team:** "Opening an order that does not exist shows an empty page instead of 'not found'."
5. **Finance:** "An order's total went down after someone added an item to it."
6. **Warehouse:** "After a customer changed the delivery address, the order had no items left."
