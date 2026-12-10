'use strict';
// DEPRECATED (tidelane 1.x): the 2025 per-pallet tariff. Prices were per pallet place by zone, with a
// weight surcharge per started 100 kg over 500 kg per pallet. Replaced by per-lane weight bands in 2.0
// (docs/pricing.md). Kept for the re-print of 2025 statements; nothing in src/ uses it.
const { roundHalfEven } = require('../money/round');

const ZONES = Object.freeze({
  'PT-PT': 1,
  'ES-ES': 2,
  'PT-ES': 3,
  'ES-PT': 3,
});

// Euros per pallet place by zone and number of places (upper bound exclusive, as in the 2025 price list).
const PER_PLACE = Object.freeze({
  1: [{ below: 4, eur: 62.0 }, { below: 11, eur: 54.5 }, { below: Infinity, eur: 47.0 }],
  2: [{ below: 4, eur: 71.0 }, { below: 11, eur: 63.0 }, { below: Infinity, eur: 55.5 }],
  3: [{ below: 4, eur: 96.0 }, { below: 11, eur: 84.0 }, { below: Infinity, eur: 73.5 }],
});

const OVERWEIGHT_EUR_PER_100KG = 6.5;
const OVERWEIGHT_FROM_KG = 500;

function zoneOf(fromCountry, toCountry) {
  const z = ZONES[`${fromCountry}-${toCountry}`];
  if (!z) throw new Error(`no 2025 zone for ${fromCountry}-${toCountry}`);
  return z;
}

/** 2025 price in euros (not cents: 1.x worked in euros) for `places` pallet places of `kgPerPlace` each. */
function priceV1(fromCountry, toCountry, places, kgPerPlace) {
  const zone = zoneOf(fromCountry, toCountry);
  const row = PER_PLACE[zone].find((r) => places < r.below);
  let eur = places * row.eur;
  if (kgPerPlace > OVERWEIGHT_FROM_KG) {
    const started = Math.ceil((kgPerPlace - OVERWEIGHT_FROM_KG) / 100);
    eur += places * started * OVERWEIGHT_EUR_PER_100KG;
  }
  return roundHalfEven(eur, 2);
}

module.exports = { priceV1, zoneOf };
