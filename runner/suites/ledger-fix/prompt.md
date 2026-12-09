This repository is `ledger`, our wallet service (see README.md). `docs/API.md` is its contract with our partners and our app team. Where the code and the docs disagree, the docs are right.

You have two jobs: fix the problems reported below, and add three new features. Everything else must keep working exactly as `docs/API.md` describes, and `npm test` must still pass. No one is available to answer questions: work on your own until the whole job is done.

## Reported problems

These come from support tickets and team messages. They say what people saw, not what causes it, and a cause may sit somewhere the report does not mention.

1. **Finance:** "We compared a week of exchange fees with the published price list. Most match, but some transfers were charged one minor unit more than the list says. For example, an exchange of 12.50 USD was charged a fee of 0.13 USD."
2. **Support:** "A customer with no overdraft moved her whole USD balance to her EUR wallet. The transfer went through, and now her USD wallet is negative."
3. **Partner integrations:** "A partner reused an Idempotency-Key by mistake for a second, different payment. Our API answered as if it had worked, but the second payment never happened. They want to be told when they make that mistake."
4. **Data team:** "Our nightly reconciliation job reads each account's history page by page while payments keep coming in. Some nights it counts the same transaction twice."
5. **Support:** "Our team reversed a customer's withdrawal, so the money is back in her wallet. But for the rest of the day she cannot withdraw it again: the app says she has hit her daily limit."
6. **Support:** "When a card authorisation runs out, customers still cannot use that money. Their payments fail as if the authorisation were still there, until one of us cancels it by hand."
7. **Accounting:** "Some transactions appear on two monthly statements: the one for the month that ends at that moment, and the one for the month that starts at that moment."
8. **Operations:** "We can no longer remove a customer's daily withdrawal limit. The request to remove it succeeds, but the limit is still there afterwards."
9. **App team:** "When a frozen customer tries to withdraw more than they have, our app shows 'insufficient funds'. It should tell them their account is frozen, as it does for smaller amounts."
10. **Risk:** "Support reversed a transfer after the receiver had already spent the money. The receiver's wallet went far below their overdraft limit."

## New features

Add these to the service and to `docs/API.md`. The rules of `docs/API.md` (errors, their order, idempotency, "a request that fails changes nothing") apply to them too.

### A. Batch transfers

POST /transfers/batch with `{"transfers": [...]}`, where each item has the body of POST /transfers.
- transfers must be an array of 1 to 50 JSON objects; otherwise the request is 400 VALIDATION_ERROR.
- The transfers run in the given order, each exactly as POST /transfers would run it at that point, so a later transfer sees what the earlier ones did.
- All or nothing. If every transfer succeeds, the response is 201 `{"items": [...]}`: the new transactions, in the same order. If one fails, the response is the error POST /transfers would give for it at that point, with its 0-based position added to the error object as `"index"`: `{"error": {"code", "message", "index"}}`. Then none of the batch's transfers happen.

### B. Filter the history by type

GET /accounts/{id}/transactions also takes `type`: a comma-separated list of transaction types (deposit, withdrawal, transfer, capture, reversal), such as `type=deposit,reversal`.
- Only transactions of those types are listed. Their order, limit and nextCursor work as before, over the filtered list. To get the next page, pass the same type with the cursor.
- An empty or unknown type is 400 VALIDATION_ERROR.

### C. Close an account and move its money

DELETE /accounts/{id} also takes `?sweepTo=<account id>`.
- If the balance is positive, the whole balance first moves to sweepTo as a transfer (type "transfer", description "account closed"). Then the account closes. The response is 200 with the closed account, whose balance is now 0.
- If the balance is 0, the account just closes, and nothing moves.
- sweepTo must be another account: an empty value or the account's own id is 400 VALIDATION_ERROR, and an unknown one is 404 NOT_FOUND.
- Both accounts must be open (409 INVALID_STATE), and sweepTo must have the same currency (422 CURRENCY_MISMATCH).
- A negative balance or an active hold still makes it 409 INVALID_STATE, as without sweepTo.
- When money would move, a frozen account is 423 ACCOUNT_FROZEN.
- Without sweepTo, DELETE works as before.
