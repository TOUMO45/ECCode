# Library API

```js
const tidelane = require('tidelane'); // this package (its main is src/index.js)
```

Every function that can fail throws a `TidelaneError` with a `code` (the codes are listed at the end). Inputs
are never changed. Results are plain JSON-ready objects: amounts in cents, dates as `YYYY-MM-DD`.

## Catalog

- `loadCatalog(dir?)`: reads the six tables from `dir` (default: the package's `data/`) and builds the
  catalog (`data.md`).
- `buildCatalog(tables)`: the same from objects: `{ depots, holidays, lanes, tariffs, fuel, customers }`.

A catalog is read-only and can be used for any number of calls.

## Measuring and routing

- `normalizeShipment(catalog, request)`: checks and measures a request (`units.md`, `dangerous-goods.md`).
  Returns the request's fields plus `grossKg`, `litres`, `volumetricKg`, `chargeableKg`, `quarters` and
  `dgClasses` (the shipment's classes, each once, in the order of the lines).
- `route(catalog, request)`: the route (`routing.md`):
  `{ legs: [ { lane, from, to, depart, arrive } ], eta, km }`.

## Planning

- `plan(catalog, requests)`: the load plan (`consolidation.md`).

## Pricing and invoicing

- `quote(catalog, request)`: routes and prices one request (`pricing.md`):

  ```json
  { "id": "Q-1001", "customer": "RIBEIRA", "from": "LIS", "to": "MAD", "service": "standard",
    "legs": [ { "lane": "LIS-MAD", "from": "LIS", "to": "MAD", "depart": "2026-06-17", "arrive": "2026-06-19",
                "tariffFrom": "2026-01-01", "charge": 74828 } ],
    "eta": "2026-06-19", "chargeableKg": 2878,
    "freight": 74828, "fuelRate": 1325, "fuel": 9915,
    "accessorials": [ { "code": "tail-lift", "amount": 3500 } ],
    "net": 88243, "vatRate": 0, "vat": 0, "total": 88243 }
  ```

  (`examples/quote.json`: 6 pieces of 120x80x150 cm, 210 kg each, ready at Lisbon on 2026-06-17 at 15:00 for
  Madrid, with a tail lift.)

  `legs[].charge` is the leg's charge and `tariffFrom` the `validFrom` of the tariff version used.
- `invoice(catalog, { customer, month, shipments, number? })`: the invoice (`invoicing.md`).

## Calendars and dangerous goods

- `depotCalendar(catalog, code)`: the working-day calendar of a depot (`calendar.md`), with three methods
  that take and return `YYYY-MM-DD` strings:
  - `isWorkingDay(date)` → boolean;
  - `addWorkingDays(date, n)` → date (n = 0, 1, 2, ...);
  - `workingDaysBetween(from, to)` → number.
- `dgCompatible(a, b)`: `true` when classes `a` and `b` may travel in the same vehicle
  (`dangerous-goods.md`). Unknown classes: `INVALID_INPUT`.

## Error codes

| Code | When |
|---|---|
| `INVALID_INPUT` | a malformed argument (a date, a month, a class) |
| `INVALID_SHIPMENT` | a shipment request or record breaks a rule of `units.md`, `pricing.md` or `invoicing.md` |
| `INVALID_CATALOG` | a data table breaks a rule of `data.md` |
| `UNKNOWN_DEPOT`, `UNKNOWN_LANE`, `UNKNOWN_CUSTOMER` | an id that is not in the catalog |
| `DG_CONFLICT` | a shipment holds incompatible dangerous goods |
| `NO_ROUTE`, `NO_DEPARTURE` | routing fails (`routing.md`) |
| `NO_TARIFF`, `NO_FUEL_INDEX` | pricing finds no tariff version or fuel rate |
