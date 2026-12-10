# Pricing

A shipment's charges, in this order:

1. **Freight**, from the tariffs of the lanes it travels on.
2. **Express** uplift, for `service: "express"`.
3. **Fuel surcharge**.
4. **Accessorials**.
5. **VAT**.

All amounts are cents; rounding as in `overview.md` (nearest cent, halves away from zero).

## Freight

Each lane of the route (each **leg**) is priced on its own, and the shipment's freight is the sum of its legs.

- **Tariff version**: the leg uses its lane's tariff version with the latest `validFrom` on or before the
  leg's **departure day**. If the lane has no such version: `NO_TARIFF`.
- **Band**: the first band (in the order of the table) whose `upToKg` is at least the shipment's chargeable
  weight; `upToKg: null` takes any weight. A weight of exactly 500 kg falls in the band `upToKg: 500`.
- **Leg charge**: chargeable weight x `per100Kg` / 100, rounded; but never less than the version's `minimum`.

## Express

For `service: "express"` the freight (the sum of the legs) is multiplied by 150% and rounded. Express
shipments are also loaded first (`consolidation.md`).

## Fuel surcharge

The fuel surcharge is the freight (after any express uplift) times the fuel rate of the month of the
shipment's **first departure day**, from `fuel.json`, rounded. A month that is missing from the table:
`NO_FUEL_INDEX`.

## Accessorials

Flat fees per shipment:

| Code | Fee |
|---|---|
| `tail-lift` | 35.00 |
| `residential` | 22.50 |
| `appointment` | 15.00 |

Any other code, or the same code twice, is `INVALID_SHIPMENT`.

## VAT

The shipment's **net** is freight + fuel surcharge + accessorials.

- The VAT rate is the standard rate of the country of the shipment's `from` depot: PT 23% (2300 bp),
  ES 21% (2100 bp).
- Except: when the `from` and `to` depots are in different countries **and** the customer has a
  `vatNumber`, the rate is 0% (reverse charge). A customer without a `vatNumber` always pays the rate of
  the `from` country.

## Quotes

`quote(catalog, shipment)` routes the shipment (`routing.md`) and prices it on the legs and departure days of
that route. VAT on a quote is the VAT rate times the quote's net, rounded. See `api.md` for the result.
