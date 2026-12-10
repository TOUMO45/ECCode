'use strict';
// Parsing `dims` and `weight` of a piece line (docs/units.md). Errors are INVALID_SHIPMENT; the caller adds
// which shipment and line they are about.
const { fail } = require('../errors');
const { toMillimetres, toGrams } = require('./convert');

const NUM = '(\\d+(?:\\.\\d+)?)';
const SEP = '\\s*[xX×]\\s*';
const DIMS_RE = new RegExp(`^\\s*${NUM}${SEP}${NUM}${SEP}${NUM}\\s*(mm|cm|m|in)?\\s*$`);
const WEIGHT_RE = /^\s*(\d+(?:\.\d+)?)\s*(kg|lbs|lb)?\s*$/i;

const MAX_DIM_MM = 13600;
const MAX_PIECE_GRAMS = 30000 * 1000;

/** 'LxWxH[unit]' -> { length, width, height } in whole millimetres. */
function parseDims(text) {
  const m = typeof text === 'string' ? DIMS_RE.exec(text) : null;
  if (!m) fail('INVALID_SHIPMENT', `dims must look like 120x80x150 (unit mm, cm, m or in), got ${JSON.stringify(text)}`);
  const unit = m[4] || 'cm';
  const [length, width, height] = [m[1], m[2], m[3]].map((v) => toMillimetres(Number(v), unit));
  for (const [name, v] of [['length', length], ['width', width], ['height', height]]) {
    if (v < 1 || v > MAX_DIM_MM) fail('INVALID_SHIPMENT', `${name} ${v} mm is outside 1-${MAX_DIM_MM} mm`);
  }
  return { length, width, height };
}

/** A number (kg) or '210', '210 kg', '396.8 lb' -> whole grams. */
function parseWeight(value) {
  let grams;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail('INVALID_SHIPMENT', `weight must be a number, got ${value}`);
    grams = toGrams(value, 'kg');
  } else {
    const m = typeof value === 'string' ? WEIGHT_RE.exec(value) : null;
    if (!m) fail('INVALID_SHIPMENT', `weight must look like 210, "210 kg" or "396.8 lb", got ${JSON.stringify(value)}`);
    grams = toGrams(Number(m[1]), (m[2] || 'kg').toLowerCase());
  }
  if (grams <= 0 || grams > MAX_PIECE_GRAMS) fail('INVALID_SHIPMENT', `piece weight ${grams / 1000} kg is outside the allowed range (more than 0, at most 30000 kg)`);
  return grams;
}

module.exports = { parseDims, parseWeight, MAX_DIM_MM };
