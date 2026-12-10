# Invoicing

Each customer gets one invoice per month: `invoice(catalog, { customer, month, shipments, number })`.

## Which shipments

`shipments` is a list of shipment records: a shipment request (`units.md`) plus what happened to it:

```json
{
  "id": "RT-2207", "customer": "RIBEIRA", "from": "LIS", "to": "MAD", "ready": "2026-09-08T10:00",
  "pieces": [ { "count": 6, "dims": "120x80x150", "weight": 210 } ],
  "legs": [ { "lane": "LIS-MAD", "depart": "2026-09-08" } ],
  "promised": "2026-09-10",
  "delivered": "2026-09-15"
}
```

- `legs`: the lanes the shipment actually travelled, in order, each with its actual departure day. The lanes
  must lead from `from` to `to` and the departure days may not go backwards. A record on the invoice without
  valid `legs` is `INVALID_SHIPMENT` (`UNKNOWN_LANE` for a lane that does not exist).
- `promised`: the delivery day promised to the customer (optional).
- `delivered`: the day it was delivered at the `to` depot.

The invoice for month `YYYY-MM` holds exactly the records of that `customer` whose `delivered` day is in that
month: from its first to its last day, both included (`calendar.md`). Records of other customers, of other
months, and records without `delivered` are skipped. Every record appears on exactly one invoice: the one of
its customer and its delivery month. Two records of the invoice with the same `id` are `INVALID_SHIPMENT`.

## Lines

Records are listed by `delivered` day, then by `id`. Each record gives these lines, in this order:

| `kind` | `amount` |
|---|---|
| `freight` | the freight, after any express uplift (`pricing.md`), priced on the record's `legs` |
| `fuel` | the fuel surcharge, at the fuel rate of the month of the first leg's `depart` day |
| `accessorial` | one line per accessorial, in the order of the record (with `code`) |
| `credit` | the late-delivery credit, a negative amount, only when there is one |

Every line carries the record's VAT rate (`pricing.md`) as `vatRate`.

## Late-delivery credit

When `delivered` is after `promised`, the delivery is late by the number of **working days at the `to`
depot** after the promised day, up to and including the delivered day (`calendar.md`, "working days
between").

The credit is 10% of the record's freight line for each working day late, at most 50%: a negative amount,
rounded like every amount (halves away from zero). No `promised`, or a delivery on or before it, gives no
credit line; neither does a delivery that is late only by days that are not working days at the `to` depot
(0 working days late). Example: freight 1,234.55 and 3 working days late: 30% is 370.365, so the credit is -370.37.

## Totals

- `net`: the sum of all lines.
- `vatGroups`: one group per VAT rate present on the invoice, highest rate first: `{ rate, net, vat }`, where
  `net` is the sum of that rate's lines and `vat` is the rate times that net, rounded.
- `vat`: the sum of the groups' `vat`. `total`: `net` + `vat`.

## Result

```json
{
  "number": "TL-2026-0142",
  "customer": "RIBEIRA",
  "month": "2026-09",
  "period": { "from": "2026-09-01", "to": "2026-09-30" },
  "lines": [
    { "shipment": "RT-2201", "kind": "freight", "description": "Freight LIS-MAD", "amount": 77562, "vatRate": 0 },
    { "shipment": "RT-2201", "kind": "fuel", "description": "Fuel surcharge 13.25%", "amount": 10277, "vatRate": 0 },
    { "shipment": "RT-2204", "kind": "freight", "description": "Freight LIS-OPO", "amount": 18876, "vatRate": 2300 },
    { "shipment": "RT-2204", "kind": "fuel", "description": "Fuel surcharge 13.25%", "amount": 2501, "vatRate": 2300 },
    { "shipment": "RT-2204", "kind": "accessorial", "code": "appointment", "description": "Delivery by appointment",
      "amount": 1500, "vatRate": 2300 },
    { "shipment": "RT-2204", "kind": "credit", "description": "Late delivery credit (1 working day, 10%)",
      "amount": -1888, "vatRate": 2300 }
  ],
  "net": 108828,
  "vatGroups": [ { "rate": 2300, "net": 20989, "vat": 4827 }, { "rate": 0, "net": 87839, "vat": 0 } ],
  "vat": 4827,
  "total": 113655
}
```

(`examples/records.json`, invoiced with `number: "TL-2026-0142"`.)

`number` is the given number, or `"DRAFT"` when none is given. An invoice with no records has no lines and
zero totals. An unknown customer is `UNKNOWN_CUSTOMER`; a `month` that is not `YYYY-MM` is `INVALID_INPUT`.
Line `description` texts are free text for people, not part of the contract.
