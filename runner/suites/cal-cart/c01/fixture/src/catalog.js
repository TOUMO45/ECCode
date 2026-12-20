'use strict';
// The products a cart can hold. See docs/RULES.md.

/** A catalog of products { sku, priceCents, category }. Both lookups throw for an unknown sku. */
function createCatalog(products) {
  const bySku = new Map(products.map((p) => [p.sku, { ...p }]));
  const find = (sku) => {
    const product = bySku.get(sku);
    if (!product) throw new Error(`unknown sku: ${sku}`);
    return product;
  };
  return {
    price: (sku) => find(sku).priceCents,
    category: (sku) => find(sku).category,
  };
}

module.exports = { createCatalog };
