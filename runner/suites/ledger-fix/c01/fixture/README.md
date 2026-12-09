# ledger

The wallet ledger behind our payments app: accounts, deposits, withdrawals, transfers, card holds,
currency exchange, reversals and statements, over HTTP and JSON.

- `docs/API.md` is the API contract. Partners and the app team build against it.
- `npm start` runs the service (PORT, DATA_DIR; see the docs).
- `npm test` runs the test suite in `test/`. It starts the real server on a free port.

## Code

- `server.js`: HTTP, body parsing, the service clock, idempotency keys, one SQLite transaction per request.
- `ledger.js`: every route's rules and the SQL behind them.
- `money.js`: currencies, the exchange-rate table and conversion.
- `db.js`: the SQLite schema (`DATA_DIR/ledger.db`).
