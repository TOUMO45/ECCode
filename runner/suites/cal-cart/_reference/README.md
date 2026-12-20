# tillsum

The pricing rules of a web shop's shopping cart: lines, discount codes, shipping and sales tax by region.

```js
const { createCatalog, createCart } = require('tillsum');

const catalog = createCatalog([{ sku: 'MUG-01', priceCents: 1250, category: 'kitchen' }]);
const cart = createCart(catalog, { region: 'south' });
cart.add('MUG-01', 2);
cart.totals({ code: 'TENOFF' });
// { subtotal: 2500, discount: 250, shipping: 499, tax: 225, total: 2974 }
```

`docs/RULES.md` is the contract: how a cart is priced, discounted, shipped and taxed.

- `src/cart.js`: the cart and its totals
- `src/catalog.js`: products and their prices
- `src/discounts.js`: discount codes
- `src/tax.js`: tax rates by region and category

Run the tests with `npm test`.
