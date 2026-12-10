# Shipments and measuring

## A shipment request

```json
{
  "id": "RT-2207",
  "customer": "RIBEIRA",
  "from": "LIS",
  "to": "MAD",
  "ready": "2026-10-07T10:00",
  "service": "standard",
  "pieces": [
    { "count": 6, "dims": "120x80x150", "weight": "210 kg" },
    { "count": 1, "dims": "48x40x60in", "weight": "396.8 lb", "stackable": false, "dg": "3" }
  ],
  "accessorials": ["tail-lift"]
}
```

- `id`: 1 to 40 characters: letters, digits, `.`, `_`, `-`, starting with a letter or digit.
- `customer`: a customer id from the catalog (else `UNKNOWN_CUSTOMER`).
- `from`, `to`: depot codes (else `UNKNOWN_DEPOT`); they must differ.
- `ready`: the timestamp at which the goods are ready at the `from` depot.
- `service`: `standard` (the default) or `express` (`pricing.md`, `consolidation.md`).
- `pieces`: one or more lines. Each line is `count` identical pieces:
  - `count`: an integer from 1 to 999;
  - `dims`: length x width x height of one piece (below);
  - `weight`: the weight of one piece (below);
  - `stackable` (optional, default `true`);
  - `dg` (optional): the dangerous goods class of the line (`dangerous-goods.md`).
- `accessorials` (optional): extra services, each at most once (`pricing.md`).

Invoicing also reads `legs`, `promised` and `delivered` (`invoicing.md`). Any other field is ignored.

A request that breaks one of these rules is refused with `INVALID_SHIPMENT` (or the code named above).

## Dimensions

`dims` is `LxWxH` with an optional unit: `mm`, `cm` (the default), `m` or `in`. Numbers may have decimals
(`.`); spaces around the numbers and the unit are allowed, and `x`, `X` or `×` separate the numbers:
`120x80x150`, `120 x 80 x 150 cm`, `1200x800x1500mm`, `1.2x0.8x1.5 m`, `48x40x60in`.

Each dimension is converted to millimetres (1 in = 25.4 mm) and rounded to the nearest millimetre. Each must
then be between 1 and 13,600 mm.

## Weight

`weight` is a number (kilograms) or a string: a number with an optional unit `kg` (the default), `lb` or
`lbs`. 1 lb = 0.45359237 kg. The weight of one piece is converted to grams and rounded to the nearest gram;
it must be more than 0 and at most 30,000 kg.

## Measures of a shipment

- **Gross weight** (kg): the sum over the lines of `count` x the piece weight in grams, then rounded **up**
  to a whole kilogram.
- **Volume** (litres): the sum over the lines of `count` x L x W x H in mm3, then rounded to the nearest litre
  (1 litre = 1,000,000 mm3; a half litre rounds up). A piece that is **not stackable** is measured as if it
  were 2,200 mm high (nothing can go on top of it), unless it is taller.
- **Volumetric weight** (kg): litres x 333 / 1000, rounded **up** to a whole kilogram.
- **Chargeable weight** (kg): the larger of the gross weight and the volumetric weight.
- **Floor positions**: each piece takes its footprint (L x W, in mm2) divided by 960,000 (one euro pallet,
  1200 x 800 mm), rounded **up** to a quarter position. A line takes `count` times that. Floor positions are
  counted in quarters (a euro pallet takes 4 quarters, a 1200 x 1000 pallet 5).

Example: 6 pieces of 120x80x150 cm, 210 kg each: gross 1,260 kg; volume 6 x 1.44 m3 = 8,640 litres;
volumetric weight 2,878 kg (8640 x 333 / 1000 = 2877.12, rounded up); chargeable 2,878 kg; 24 quarters
(6 positions).
