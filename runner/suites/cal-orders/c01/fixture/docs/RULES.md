# orderdesk rules

This file is the contract of the order API. Where the code and this file disagree, this file is right.

## Orders

An order is `{ id, status, items, address, totalCents }`.

- `id` comes from the store: "o1", "o2", ... in the order the orders were created.
- `status` is "open", "shipped" or "cancelled". A new order is "open".
- `items` is the list of lines `{ sku, qty, unitCents, lineCents }`, in the order they were added. `unitCents` is
  the SKU's price on the price list, and `lineCents` is `unitCents` times `qty`.
- `address` is `{ street, city, zip }`.
- `totalCents` is the sum of the lines' `lineCents`.

All amounts are whole numbers of cents.

## Values

- A **SKU** is three capital letters, a hyphen and three digits, like "TEA-001". A SKU that is not on the price
  list is unknown.
- A **quantity** is a whole number from 1 to 99.
- An **address** has a `street`, a `city` and a `zip`, each a string that is not empty or blank.
- `formatCents(n)` writes cents as the units, a point and exactly two digits: 1205 gives "12.05", 5 gives
  "0.05", 100 gives "1.00" and -250 gives "-2.50".

## Handlers

`createHandlers(store, prices)` gives the handlers below. Each returns `{ status, body }`. On success the body is
the order (for `listOrders`, the page). On an error the body is `{ error: code }`, and nothing is changed.

| Handler | Success | Errors, checked in this order |
|---|---|---|
| `createOrder({ items, address })` | 201 | 400 `invalid_address`, 400 `invalid_items`, then per item 400 `invalid_sku`, `unknown_sku`, `invalid_quantity` |
| `getOrder(id)` | 200 | 404 `not_found` |
| `listOrders({ limit, offset })` | 200 | 400 `invalid_page` |
| `addItem(id, { sku, qty })` | 200 | 404 `not_found`, 409 `invalid_state`, 400 `invalid_sku`, `unknown_sku`, `invalid_quantity` |
| `updateAddress(id, address)` | 200 | 404 `not_found`, 409 `invalid_state`, 400 `invalid_address` |
| `cancelOrder(id)` | 200 | 404 `not_found`, 409 `invalid_state` |
| `shipOrder(id)` | 200 | 404 `not_found`, 409 `invalid_state`, 409 `empty_order` |

- `createOrder`: `items` is optional (an empty list by default). If given, it must be a list.
- **Only an open order changes.** `addItem`, `updateAddress`, `cancelOrder` and `shipOrder` answer 409
  `invalid_state` for an order that is not open. A shipped order can never be cancelled.
- `addItem` adds one line at the end and updates `totalCents`.
- `updateAddress` changes the address only. The items, the status and the total stay as they were.
- `shipOrder` answers 409 `empty_order` for an open order with no items.
- `listOrders` answers `{ orders, total }`. `orders` holds the orders in the order they were created: it skips
  the first `offset` orders (default 0) and then holds at most `limit` orders (default 20, at most 100).
  `total` is the number of all orders. A `limit` that is not a whole number from 1 to 100, or an `offset` that
  is not a whole number of 0 or more, is 400 `invalid_page`.
