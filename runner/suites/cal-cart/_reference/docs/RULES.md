# tillsum rules

This file is the contract of the cart's pricing. Where the code and this file disagree, this file is right. All
amounts are whole numbers of cents.

## Catalog

`createCatalog(products)` takes a list of products `{ sku, priceCents, category }`. Its `price(sku)` and
`category(sku)` throw an Error for a sku that is not in the list.

## Cart

`createCart(catalog, { region })` gives an empty cart for the region "north" or "south". Any other region throws.

- `add(sku, qty)`: `qty` must be a whole number of 1 or more, otherwise a RangeError is thrown. An unknown sku
  throws. Adding a sku that is already in the cart adds to the quantity of its line: a sku never has more than
  one line.
- `remove(sku)`: takes the sku's line out of the cart. Nothing happens for a sku that is not in the cart.
- `lines()`: the lines `{ sku, qty, unitCents, amountCents }`, in the order their skus were first added.
  `unitCents` is the catalog price and `amountCents` is `unitCents` times `qty`.
- `totals({ code })`: `{ subtotal, discount, shipping, tax, total }`. `code` is optional; it may be "TENOFF" or
  "B2G1". Any other code throws.

## Totals

Each line is priced on its own:

1. its gross amount is `unitCents` times `qty`;
2. its discount is, with "TENOFF", 10 percent of the gross amount (`percentOff`); with "B2G1", the line's free
   items (`freeItems(qty, 2, 1)`) times `unitCents`; with no code, 0;
3. its tax is `taxCents(gross - discount, rateFor(region, category))`.

Then `subtotal` is the sum of the gross amounts, `discount` the sum of the discounts and `tax` the sum of the
taxes. **Shipping is free from 50.00:** `shipping` is 0 when `subtotal - discount` is 5000 or more, and 499
otherwise. Shipping is not taxed. `total` is `subtotal - discount + shipping + tax`.

## Rounding

`percentOff(cents, pct)` and `taxCents(cents, rate)` give that percent of `cents`, rounded to whole cents, half
up: 10 percent of 1995 is 200 (199.5 rounds up), and 10 percent of 1994 is 199.

## Buy 2, get 1 free

`freeItems(qty, buy, get)`: of every `buy + get` items of one sku, `get` are free. With buy 2, get 1: 2 items
give 0 free items, 3 give 1, 5 give 1 and 6 give 2.

## Tax rates

`rateFor(region, category)` gives the rate in percent. It throws for an unknown region.

| Region | Category "books" | Every other category |
|---|---|---|
| north | 5 | 20 |
| south | 0 | 10 |
