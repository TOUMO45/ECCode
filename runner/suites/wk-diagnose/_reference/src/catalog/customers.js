'use strict';
// customers.json (docs/data.md).
const check = require('./check');

function normalizeCustomers(table) {
  check.object(table, 'customers');
  const customers = check.list(table.customers, 'customers.customers').map((raw, i) => {
    const where = `customers[${i}]`;
    check.object(raw, where);
    const vatNumber = raw.vatNumber === undefined || raw.vatNumber === null || raw.vatNumber === '' ? null : check.text(raw.vatNumber, `${where}.vatNumber`);
    return Object.freeze({
      id: check.text(raw.id, `${where}.id`),
      name: check.text(raw.name, `${where}.name`),
      country: check.text(raw.country, `${where}.country`),
      vatNumber,
    });
  });
  check.unique(customers, (c) => c.id, 'customers');
  return new Map(customers.map((c) => [c.id, c]));
}

module.exports = { normalizeCustomers };
