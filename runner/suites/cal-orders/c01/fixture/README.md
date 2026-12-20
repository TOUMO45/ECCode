# orderdesk

The order API of a small online shop. It is written as plain handler functions, with no HTTP server: the web
layer that calls them lives elsewhere. Orders are kept in memory.

```js
const { createStore, createHandlers } = require('orderdesk');

const api = createHandlers(createStore(), { 'TEA-001': 450, 'MUG-002': 1299 });
const { status, body } = api.createOrder({
  items: [{ sku: 'TEA-001', qty: 2 }],
  address: { street: '1 Main St', city: 'Springfield', zip: '12345' },
});
// status 201, body.id "o1", body.totalCents 900
```

`docs/RULES.md` is the contract: what each handler answers, and the rules for SKUs, quantities, addresses and
amounts.

- `src/handlers.js`: the handlers
- `src/store.js`: the in-memory store
- `src/money.js`: amounts in cents
- `src/rules.js`: checks for values that come from clients

Run the tests with `npm test`.
