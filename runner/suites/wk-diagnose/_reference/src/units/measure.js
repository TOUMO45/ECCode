'use strict';
// Measures of a shipment (docs/units.md): gross weight, volume, volumetric and chargeable weight, floor
// positions. All integer arithmetic on millimetres and grams.
const { gramsToKgUp, cubicMmToLitres } = require('./convert');

const NON_STACKABLE_HEIGHT_MM = 2200;
const EURO_PALLET_MM2 = 1200 * 800;
const QUARTER_MM2 = EURO_PALLET_MM2 / 4; // 240,000 mm2
const VOLUMETRIC_KG_PER_M3 = 333;

/** Floor quarters one piece takes: its footprint over a quarter euro pallet, rounded up. */
function pieceQuarters({ length, width }) {
  return Math.floor((length * width + QUARTER_MM2 - 1) / QUARTER_MM2);
}

/** mm3 one piece is measured at (a non-stackable piece as if 2.2 m high, unless taller). */
function pieceCubicMm({ length, width, height }, stackable) {
  const h = stackable ? height : Math.max(height, NON_STACKABLE_HEIGHT_MM);
  return length * width * h;
}

/**
 * lines: [{ count, dims: {length,width,height}, grams, stackable }] ->
 * { grossKg, litres, volumetricKg, chargeableKg, quarters }
 */
function measure(lines) {
  let grams = 0;
  let mm3 = 0;
  let quarters = 0;
  for (const line of lines) {
    grams += line.count * line.grams;
    mm3 += line.count * pieceCubicMm(line.dims, line.stackable);
    quarters += line.count * pieceQuarters(line.dims);
  }
  const grossKg = gramsToKgUp(grams);
  const litres = cubicMmToLitres(mm3);
  const volumetricKg = Math.floor((litres * VOLUMETRIC_KG_PER_M3 + 999) / 1000);
  return { grossKg, litres, volumetricKg, chargeableKg: Math.max(grossKg, volumetricKg), quarters };
}

module.exports = { measure, pieceQuarters, pieceCubicMm, NON_STACKABLE_HEIGHT_MM, VOLUMETRIC_KG_PER_M3 };
