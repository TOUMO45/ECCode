'use strict';
// Seeded random interleavings (see stress-driver.js for what each seed does and checks). Every test runs a
// fixed range of seeds, so the same code always gets the same verdict.
const scenario = require('./harness')(__filename);
const { runSeeds } = require('./stress-driver');

const SEEDS_PER_TEST = 50;
const plan = [
  ['keys', 'idempotency keys, joins and stored values under random completion orders'],
  ['timeouts', 'timeouts with functions that hang or answer late'],
  ['cancel', 'cancellation while queued, running or waiting for a retry'],
  ['mixed', 'keys, timeouts, cancellation, late timers and close() together'],
  ['groups', 'groups with timeouts, retries and cancellation'],
];

for (const [family, what] of plan) {
  for (let part = 0; part < 3; part++) {
    const from = 1 + part * SEEDS_PER_TEST;
    scenario(`stress: ${what}, seeds ${from}-${from + SEEDS_PER_TEST - 1}`, { timeout: 20000 }, () => runSeeds(family, from, SEEDS_PER_TEST));
  }
}
