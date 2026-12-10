# Data tables

The catalog is built from six JSON tables. `loadCatalog(dir)` reads them from the files below (default: the
package's `data/` directory). `buildCatalog(tables)` takes the same content as objects, with the same names
(`{ depots, holidays, lanes, tariffs, fuel, customers }`). The files in `data/` are our live tables.

A table that breaks a rule on this page makes `loadCatalog`/`buildCatalog` throw `INVALID_CATALOG`.
Unknown extra fields are ignored.

## depots.json

```json
{
  "defaults": { "cutoff": "16:00" },
  "depots": [
    { "code": "LIS", "name": "Lisboa (Alverca)", "country": "PT" },
    { "code": "OPO", "name": "Porto (Maia)", "country": "PT", "cutoff": "17:00" }
  ]
}
```

- `code`: three capital letters, unique.
- `country`: `PT` or `ES`.
- `cutoff` (optional): the depot's cutoff time, `HH:MM`. A depot without one uses `defaults.cutoff`.
  `defaults.cutoff` is required.

## holidays.json

```json
{
  "national": { "PT": ["2026-01-01", "..."], "ES": ["2026-01-01", "..."] },
  "local": { "MAD": ["2026-05-15", "..."], "BCN": ["2026-09-11", "..."] }
}
```

- `national`: holidays of each country, for every depot in that country.
- `local`: holidays of one depot only (a city or regional holiday), by depot code. A local holiday of one
  depot is a normal day at every other depot, even in the same country.
- A depot's holidays are its country's national holidays plus its own local holidays (`calendar.md`).

## lanes.json

```json
{
  "vehicles": {
    "trailer": { "maxKg": 24000, "maxLitres": 86000, "positions": 33 }
  },
  "lanes": [
    { "id": "LIS-OPO", "from": "LIS", "to": "OPO", "km": 313, "transitDays": 1,
      "departs": ["Mon", "Tue", "Wed", "Thu", "Fri"], "vehicle": "trailer", "vehicles": 2, "cutoff": "18:30" }
  ]
}
```

- `vehicles`: vehicle types. `maxKg` (gross weight), `maxLitres` (volume) and `positions` (floor positions)
  are positive integers.
- A lane is one direct linehaul from depot `from` to depot `to` (different known depots). `id` is unique.
- `km`: positive integer. `transitDays`: integer, 1 or more.
- `departs`: the weekdays it runs, from `Mon`, `Tue`, `Wed`, `Thu`, `Fri` (no weekend departures).
- `vehicle`: a vehicle type; `vehicles`: how many such vehicles run on each departure (1 or more).
- `cutoff` (optional): the lane's own cutoff time. Without it the lane uses its origin depot's cutoff
  (`calendar.md`).

## tariffs.json

```json
{
  "tariffs": [
    { "lane": "LIS-MAD", "validFrom": "2026-01-01", "minimum": 6500,
      "bands": [ { "upToKg": 100, "per100Kg": 5200 }, { "upToKg": 500, "per100Kg": 3900 },
                 { "upToKg": null, "per100Kg": 1980 } ] }
  ]
}
```

- Each entry is one version of a lane's tariff, valid from `validFrom` until the next version of the same
  lane. A lane may have several versions; two versions of one lane may not share a `validFrom`.
- `minimum` and `per100Kg` are cents (integers, `minimum` 0 or more, `per100Kg` more than 0).
- `bands` are in increasing `upToKg`; the last band has `upToKg: null` (no upper limit), and only the last.

## fuel.json

```json
{ "index": { "2026-07": 1300, "2026-08": 1300 } }
```

The fuel surcharge rate for each month (`YYYY-MM`), in basis points (`pricing.md`).

## customers.json

```json
{ "customers": [ { "id": "RIBEIRA", "name": "Ribeira Texteis, Lda.", "country": "PT", "vatNumber": "PT509876543" } ] }
```

- `id`: unique. `vatNumber` is optional: a customer without one is a consumer for VAT (`pricing.md`).
