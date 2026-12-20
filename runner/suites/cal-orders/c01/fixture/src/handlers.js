'use strict';
// The order API as plain functions. Each handler returns { status, body }; see docs/RULES.md.
const { lineTotal, sumCents } = require('./money');
const { isSku, isQuantity, isAddress } = require('./rules');

const ok = (status, body) => ({ status, body });
const fail = (status, error) => ({ status, body: { error } });

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

/** The handlers over a store and a price list ({ sku: unit price in cents }). */
function createHandlers(store, prices) {
  /** Checks one requested item. Returns { error } or { line } with its prices. */
  function priceLine(item) {
    const { sku, qty } = item || {};
    if (!isSku(sku)) return { error: 'invalid_sku' };
    if (!Object.hasOwn(prices, sku)) return { error: 'unknown_sku' };
    if (!isQuantity(qty)) return { error: 'invalid_quantity' };
    const unitCents = prices[sku];
    return { line: { sku, qty, unitCents, lineCents: lineTotal(unitCents, qty) } };
  }

  const withTotal = (order) => ({ ...order, totalCents: sumCents(order.items.map((l) => l.lineCents)) });
  const addressOf = ({ street, city, zip }) => ({ street, city, zip });

  return {
    createOrder({ items = [], address } = {}) {
      if (!isAddress(address)) return fail(400, 'invalid_address');
      if (!Array.isArray(items)) return fail(400, 'invalid_items');
      const lines = [];
      for (const item of items) {
        const r = priceLine(item);
        if (r.error) return fail(400, r.error);
        lines.push(r.line);
      }
      const order = withTotal({ status: 'open', items: lines, address: addressOf(address) });
      return ok(201, store.insert(order));
    },

    getOrder(id) {
      const order = store.get(id);
      if (order === undefined) return fail(404, 'not_found');
      return ok(200, order);
    },

    listOrders({ limit = DEFAULT_LIMIT, offset = 0 } = {}) {
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) return fail(400, 'invalid_page');
      if (!Number.isInteger(offset) || offset < 0) return fail(400, 'invalid_page');
      const all = store.all();
      const orders = [];
      for (let i = offset; i < all.length && orders.length <= limit; i++) orders.push(all[i]);
      return ok(200, { orders, total: all.length });
    },

    addItem(id, item) {
      const order = store.get(id);
      if (!order) return fail(404, 'not_found');
      if (order.status !== 'open') return fail(409, 'invalid_state');
      const r = priceLine(item);
      if (r.error) return fail(400, r.error);
      return ok(200, store.replace(id, withTotal({ ...order, items: [...order.items, r.line] })));
    },

    updateAddress(id, address) {
      const order = store.get(id);
      if (!order) return fail(404, 'not_found');
      if (order.status !== 'open') return fail(409, 'invalid_state');
      if (!isAddress(address)) return fail(400, 'invalid_address');
      return ok(200, store.patch(id, { address: addressOf(address) }));
    },

    cancelOrder(id) {
      const order = store.get(id);
      if (!order) return fail(404, 'not_found');
      if (order.status === 'cancelled') return fail(409, 'invalid_state');
      return ok(200, store.replace(id, { ...order, status: 'cancelled' }));
    },

    shipOrder(id) {
      const order = store.get(id);
      if (!order) return fail(404, 'not_found');
      if (order.status !== 'open') return fail(409, 'invalid_state');
      if (order.items.length === 0) return fail(409, 'empty_order');
      return ok(200, store.replace(id, { ...order, status: 'shipped' }));
    },
  };
}

module.exports = { createHandlers };
