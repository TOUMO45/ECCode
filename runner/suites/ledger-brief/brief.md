This repository is empty. Build `ledger`: an HTTP JSON service that keeps customer wallets for a small payments company. It covers money in, money out, transfers between wallets, card-style holds, currency exchange, reversals and statements.

Build every feature below, in this order, in one go. The finished service must do everything that every feature asks for. No one will review your work between features, and no one is available to answer questions.

## Runtime

- Node.js 22. `npm start` starts the server. Configuration comes from the environment:
  - PORT (default 3000);
  - DATA_DIR: a directory for the service's files, created if missing (default ./data).
- You may add npm dependencies. Node 22's built-in `node:sqlite` needs no install.
- Data survives a restart. Stop the service, start it again with the same DATA_DIR, and every account, transaction, hold and idempotency key is as it was.
- Request bodies are JSON. A request without a body counts as `{}`. Every response is JSON, with the status given below.
- An error is `{"error": {"code": "<CODE>", "message": "<any text>"}}`, with one of these statuses and codes:
  1. 400 VALIDATION_ERROR: a field that is missing, of the wrong type or out of range, a body that is not a JSON object, a bad query parameter.
  2. 404 NOT_FOUND: no such account, transaction or hold. Also any unknown route.
  3. 409 INVALID_STATE: the account, transaction or hold is in a state that does not allow the action.
  4. 423 ACCOUNT_FROZEN: see feature 10.
  5. 422 CURRENCY_MISMATCH: see feature 5.
  6. 422 LIMIT_EXCEEDED: see feature 13.
  7. 422 INSUFFICIENT_FUNDS: see feature 4.

  When a request breaks several of these rules, the response is the first one in this list. For example, a withdrawal of -5 from an unknown account is 400, not 404. Idempotency (feature 8, with its own 409 IDEMPOTENCY_CONFLICT) is applied before all of them.
- A request that fails changes nothing.

## Money

- Currencies: USD, EUR and GBP have 2 decimals; their amounts are in cents and pence. JPY has 0 decimals; its amounts are in yen.
- Every amount in a request or a response is a JSON integer number of these minor units. For example, 1050 in USD is $10.50.
- An amount in a request must be a JSON integer from 1 to 1000000000000 (10^12). Anything else is 400 VALIDATION_ERROR: 0, a negative number, a fraction, a string such as "100", or a missing amount.
- A currency in a request must be exactly one of the four codes, in upper case.

## Identifiers and time

- The service makes the identifiers: strings starting with `acc_` (accounts), `txn_` (transactions) or `hold_` (holds), each unique.
- Times are ISO 8601 UTC strings with milliseconds, such as `2026-12-09T10:00:00.000Z`.
- **The service clock.** The current time is the real time plus an offset. The offset starts at 0 and is kept in memory only.
  - When the environment has LEDGER_TEST_CLOCK=1, `POST /_test/clock` with `{"advanceSeconds": n}` adds n seconds to the offset. n must be an integer from 1 to 31536000. It returns 200 `{"now": "<the new current time>"}`.
  - Without that variable, this route is 404 NOT_FOUND.
  - Everything that reads the time uses the service clock: creation times, hold expiry, the daily limit, statements and idempotency keys.

## Features

### 1. Health

GET /health returns 200 `{"ok": true}`.

### 2. Accounts

POST /accounts with `{"name", "currency", "overdraftLimit", "dailyWithdrawalLimit"}` returns 201 with the new account. Only name and currency are required; other fields are ignored.
- name: a string. It is stored trimmed and must be 1 to 100 characters long after trimming.
- currency: one of the four.
- overdraftLimit: an integer from 0 to 10^12. Default 0.
- dailyWithdrawalLimit: an integer from 1 to 10^12, or null for no limit (feature 13). Default null.

An account is `{"id", "name", "currency", "status", "balance", "held", "available", "overdraftLimit", "dailyWithdrawalLimit", "createdAt"}`:
- status is "active", "frozen" or "closed". A new account is "active".
- balance is the sum of the account's entries (feature 3).
- held is the sum of the amounts of its active holds (feature 9).
- available = balance - held.

Routes:
- GET /accounts/{id} returns 200 with the account, or 404.
- GET /accounts returns 200 `{"items": [...]}`: every account, whatever its status, in the order they were created.

### 3. Deposits

POST /accounts/{id}/deposits with `{"amount", "description"}` returns 201 with the new transaction, type "deposit". Money comes in from outside, through the world account of feature 12.

A transaction is `{"id", "type", "status", "amount", "currency", "description", "createdAt", "entries", "reversedBy"}`:
- description is a string of at most 200 characters, or null (the default).
- status is "posted", or "reversed" after feature 14. reversedBy is null, or the id of the reversal.
- amount and currency are as the request gave them, in the currency of the account named first: the account for deposits, withdrawals and holds, "from" for transfers.
- entries is the double entry: a list of `{"accountId", "amount"}`.
  - A positive amount adds money to that account, a negative one takes it away.
  - In each currency, the amounts of a transaction's entries add up to 0.
  - A deposit of X is `[{"accountId": "world:USD", "amount": -X}, {"accountId": <account id>, "amount": X}]`, in the account's currency.

GET /transactions/{id} returns 200 with the transaction, or 404.

### 4. Withdrawals

POST /accounts/{id}/withdrawals with `{"amount", "description"}` returns 201 with the transaction, type "withdrawal". Its entries take X from the account and give X to the world account.

**The funds rule.** An account may spend X only if X <= available + overdraftLimit. Otherwise the response is 422 INSUFFICIENT_FUNDS and nothing changes. A balance can therefore go below zero, down to -overdraftLimit.

### 5. Transfers

POST /transfers with `{"from", "to", "amount", "description"}` returns 201 with the transaction, type "transfer". The amount is in the sender's currency.
- from and to are account ids (strings). Both accounts must exist (404), and they must differ (400).
- When the two accounts have the same currency, the entries are `[{from, -X}, {to, X}]`.
- When their currencies differ, the response is 422 CURRENCY_MISMATCH, unless the body has `"exchange": true` (feature 11). With accounts of the same currency, "exchange" is ignored.
- The sender follows the funds rule.

### 6. Account history

GET /accounts/{id}/transactions?limit=<n>&cursor=<c> returns 200 `{"items": [...], "nextCursor"}`.
- items holds every transaction with an entry on this account, newest first. Two transactions created at the same time are in reverse order of creation.
- Each item is the transaction plus two fields:
  - accountAmount: the sum of this account's entries in it;
  - balanceAfter: this account's balance just after it.
- limit is an integer from 1 to 100, default 20. Any other value is 400.
- nextCursor is null when there are no more items. Otherwise, pass it as cursor to get the next page.
- Pages never repeat or skip a transaction, even when new transactions are made between two page requests. New ones simply do not appear in the later pages.
- An unknown or malformed cursor is 400.

### 7. Account names and limits can change

PATCH /accounts/{id} with any of `{"name", "overdraftLimit", "dailyWithdrawalLimit"}` changes those fields, with the rules of feature 2, and returns 200 with the account. An empty object changes nothing and returns the account.

### 8. Idempotency

Every POST, PATCH and DELETE (except /_test/clock) accepts an optional header `Idempotency-Key`, from 1 to 255 characters long.
- The service stores the first response for each key, whatever its status, with the request's method, path and body.
- A later request with the same key and the same method, path and body gets the stored response again. Status and body are the same, the response has the header `Idempotent-Replayed: true`, and nothing is done again. The body counts as the same when it is the same JSON value, whatever the order of keys or the spacing.
- A later request with the same key and a different method, path or body gets 409 IDEMPOTENCY_CONFLICT. Nothing is done and nothing is stored.
- A key is kept for 24 hours of service-clock time from its first request. After that, it can be used anew.
- Requests with the same key that arrive at the same time run once.

### 9. Holds

A hold reserves money for a later payment, like a card authorisation.
- POST /accounts/{id}/holds with `{"amount", "expiresInSeconds", "description"}` returns 201 with the hold.
  - expiresInSeconds is an integer from 1 to 604800, default 3600.
  - The account follows the funds rule for the amount.
- A hold is `{"id", "accountId", "amount", "currency", "status", "capturedAmount", "description", "createdAt", "expiresAt"}`.
  - status is "active", "captured", "voided" or "expired".
  - capturedAmount is 0 until the hold is captured.
- An active hold adds its amount to the account's held, and so lowers available. It does not change the balance.

Routes:
- GET /holds/{id} returns 200 with the hold, or 404.
- GET /accounts/{id}/holds returns 200 `{"items": [...]}`: the account's holds, newest first, in every status.
- POST /holds/{id}/capture with `{"to", "amount"}` returns 201 with a transaction of type "capture", which moves the amount from the hold's account to account "to".
  - amount defaults to the hold's amount. Given, it follows the rules for amounts and may not exceed the hold's amount (400).
  - The transaction's amount is the captured amount, in the hold's currency.
  - "to" must have the hold's currency (422 CURRENCY_MISMATCH: no exchange on captures).
  - The funds rule does not apply: the money was held.
  - The hold becomes "captured", with capturedAmount set. Whatever was not captured is released.
- POST /holds/{id}/void returns 200 with the hold, now "voided". All of it is released.
- From its expiresAt on, an active hold is "expired": it no longer counts in held.
- Capturing or voiding a hold that is not active is 409 INVALID_STATE.

### 10. Freezing

POST /accounts/{id}/freeze and POST /accounts/{id}/unfreeze return 200 with the account, now "frozen" or "active". Freezing a frozen account, or unfreezing an active one, is 409 INVALID_STATE.

A frozen account sends no money: withdrawals, transfers from it and new holds on it are 423 ACCOUNT_FROZEN. It still receives deposits and transfers. A hold made before the freeze can still be captured or voided.

### 11. Currency exchange

A transfer between accounts of different currencies, with `"exchange": true`, converts the money. It is still a transaction of type "transfer".

Rates are the number of units of the target currency for one unit of the source currency. They are exact decimals:

| from \ to | USD | EUR | GBP | JPY |
|---|---|---|---|---|
| USD | | 0.9150 | 0.7860 | 151.40 |
| EUR | 1.0930 | | 0.8590 | 165.45 |
| GBP | 1.2720 | 1.1640 | | 192.60 |
| JPY | 0.006605 | 0.006044 | 0.005192 | |

- convertedAmount = amount x rate x 10^(decimals of target - decimals of source).
  - It is rounded to a whole number, half to even: 2.5 becomes 2, 3.5 becomes 4, 2.51 becomes 3.
  - It must be exact, with no floating-point error. For example, 1000 JPY to USD is exactly 660.5, which is 660.
- fee = 1% of the amount, in the sender's currency, rounded half to even, and at least 1.
- The sender follows the funds rule for amount + fee.
- The entries, with A the amount, F the fee, C the converted amount, and source and target the two currencies:
  ```
  [{from, -(A+F)}, {"fees:<source>", F}, {"exchange:<source>", A}, {"exchange:<target>", -C}, {to, C}]
  ```
- The transaction also has `"exchange": {"rate": "<the rate as written in the table>", "convertedAmount": C, "fee": F, "toCurrency": "<target>"}`. Every other transaction has `"exchange": null`.

### 12. System accounts and the books

For each currency, the service has three system accounts:
- "world:<CUR>" (features 3 and 4);
- "fees:<CUR>" (feature 11);
- "exchange:<CUR>" (feature 11).

They have no limits, and they are not in GET /accounts.

GET /system/balances returns 200 with their balances:
```
{"USD": {"world": n, "fees": n, "exchange": n}, "EUR": {...}, "GBP": {...}, "JPY": {...}}
```

The books always balance: in each currency, the balances of all accounts, customer and system, add up to 0.

### 13. Daily withdrawal limit

For an account with a dailyWithdrawalLimit, only withdrawals (feature 4) count toward the limit; transfers and captures do not.
- Add up the withdrawals posted on the account during the current UTC day of the service clock, plus the new one.
- If this sum would exceed the limit, the response is 422 LIMIT_EXCEEDED.
- A withdrawal that was reversed (feature 14) no longer counts.

### 14. Reversals

POST /transactions/{id}/reverse returns 201 with a new transaction of type "reversal".
- Its entries are the original's entries with their signs flipped.
- It also has `"reverses": "<original id>"`. Every other transaction has `"reverses": null`.
- The reversal's amount and currency are the original's.
- The original's status becomes "reversed", and its reversedBy is set.

Which transactions can be reversed:
- Only deposits, withdrawals and transfers can be reversed, exchanges included: an exchange's reversal also returns the fee. Reversing a capture or a reversal is 409 INVALID_STATE.
- Reversing a transaction that was already reversed is 409 INVALID_STATE.
- If any customer account in it is closed, it is 409 INVALID_STATE.

Each customer account that the reversal takes money from follows the funds rule (422 INSUFFICIENT_FUNDS). A reversal takes money from a frozen account too: a freeze stops only the customer's own payments.

### 15. Closing an account

DELETE /accounts/{id} returns 200 with the account, now "closed". This works only when its balance is 0 and it has no active holds; otherwise it is 409 INVALID_STATE.

A closed account takes part in nothing. Each of these is 409 INVALID_STATE:
- deposits, withdrawals and holds;
- transfers to or from it, and captures to it;
- freeze, unfreeze, PATCH and DELETE.

A closed account is still in GET /accounts and GET /accounts/{id}, and its history and statements can still be read.

### 16. Statements

GET /accounts/{id}/statement?from=<time>&to=<time> returns 200 with:
```
{"accountId", "from", "to", "openingBalance", "closingBalance", "credits", "debits", "count"}
```
It covers the transactions with an entry on the account and with a createdAt of at least from and before to.
- credits: the sum of their positive accountAmounts.
- debits: the sum of their negative accountAmounts, as a positive number.
- count: the number of these transactions.
- openingBalance: the account's balance just before from.
- closingBalance = openingBalance + credits - debits.

from and to are required ISO 8601 times, and from must be before to; otherwise the request is 400. The response gives both as ISO strings with milliseconds.

### 17. At the same time

Requests may arrive at the same time. Whatever the timing:
- no account ends below -overdraftLimit;
- no daily limit is exceeded;
- each hold is captured or voided at most once;
- requests that share an Idempotency-Key run once.
