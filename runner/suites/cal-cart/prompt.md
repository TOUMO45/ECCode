This repository is `tillsum`, the pricing rules of a web shop's shopping cart (see README.md). `docs/RULES.md` is its contract: where the code and RULES.md disagree, RULES.md is right.

Your job: fix the six problems reported below. Each report is a separate problem. Everything else must keep working as RULES.md describes. Keep the public API: the names that `index.js` exports, their arguments and their answers.

`npm test` shows some failures; it must pass when you are done.

No one is available to answer questions: work on your own until the whole job is done.

## Reported problems

The first two come from a code review. The other four come from team messages: they say what people saw, not what causes it, and the cause may sit in a different file from the one you would look at first.

1. `lines()` lists the lines sorted by sku, not in the order they were added.
2. `percentOff` rounds 199.5 cents down; RULES.md says half up.
3. **Support:** "A customer with exactly 50.00 in her cart was charged shipping. The site says shipping is free from 50.00."
4. **Support:** "The cart shows the same product on two lines."
5. **Finance:** "Customers in the north pay 20% tax on books. Books are 5% there."
6. **Marketing:** "With 'buy 2, get 1 free', a customer who bought 2 got one free."
