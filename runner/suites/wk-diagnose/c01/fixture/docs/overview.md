# tidelane: overview

tidelane is the planning and billing library of our pallet network. It has a small command line tool on top
(`bin/tidelane.js`, see `cli.md`). Operations, sales and finance all use it.

These documents are the contract. When the code and a document disagree, the document is right.

## What it does

1. **Measure** a shipment: units, gross weight, volume, floor positions, chargeable weight (`units.md`).
2. **Route** it over our lanes to the earliest arrival, using each depot's calendar and cutoff times
   (`calendar.md`, `routing.md`).
3. **Plan** the loads: which vehicle of which departure carries each shipment, within the vehicle's
   capacity and the dangerous goods rules (`consolidation.md`, `dangerous-goods.md`).
4. **Price** it: tariffs, express, fuel surcharge, accessorials, VAT (`pricing.md`).
5. **Invoice** a customer for a month: one line per charge, late-delivery credits, VAT (`invoicing.md`).

The library API is in `api.md`. The tables it works from (depots, holidays, lanes, tariffs, fuel index,
customers) are JSON files in `data/`; their formats are in `data.md`.

## Conventions used everywhere

- **Money** is in euro cents, as integers. Whenever an amount is computed from a rate or a percentage it is
  rounded to the nearest cent, and **halves are rounded away from zero**: 12.345 becomes 12.35 and -12.345
  becomes -12.35. This applies to every amount, charges and credits alike.
- **Rates and percentages** are in basis points (1 bp = 0.01%): 2300 means 23%.
- **Dates** are `YYYY-MM-DD`. **Times** are `HH:MM` (24 h). A **timestamp** is `YYYY-MM-DDTHH:MM`.
- Every date and time is the local wall-clock time of the depot where the event happens. tidelane does no
  time-zone conversion at all, and the time zone of the machine it runs on must never change a result.
- Weights are in kilograms and volumes in litres (1 litre = 0.001 m3) unless a document says otherwise.

## Modules

| Directory | What it holds |
|---|---|
| `src/money` | integer cents arithmetic and formatting |
| `src/units` | parsing dimensions and weights, measuring shipments |
| `src/calendar` | day numbers, clock times, holidays, depot working-day calendars |
| `src/catalog` | loading and checking the data tables |
| `src/shipments` | turning a shipment request into a checked, measured shipment |
| `src/dg` | dangerous goods classes and segregation |
| `src/routing` | departures, arrivals, route choice |
| `src/consolidation` | load planning |
| `src/pricing` | freight, fuel, accessorials, VAT, quotes |
| `src/invoicing` | monthly invoices and credits |
| `src/report` | text and CSV output |
| `src/cli` | the command line tool |
| `src/legacy` | deprecated code kept for old reports; nothing in the library uses it |
