'use strict';
// Cost of one response from its measured token counts and list prices (USD per
// million tokens, Anthropic first-party rates as listed on 2026-11-03). Tokens
// are measured; the dollar figure is an estimate from these prices and is
// reported as such (costBasis). Cache writes are taken at 1.25x the input rate
// (2x for the one-hour cache) and cache reads at 0.1x unless a model lists its own read rate.

const PRICES = {
  // Haiku 5.5: prompts above 100K tokens are billed at the higher rates.
  'claude-haiku-5-5': { input: 0.1, output: 0.5, longInput: 0.5, longOutput: 2.5, longAbove: 100000 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  fake: { input: 0, output: 0, cacheRead: 0 },
};

const COST_BASIS = 'estimate: measured tokens x list prices of 2026-11-03';

function priceOf(model, override = null) {
  if (override) return override;
  return PRICES[model] || null;
}

/** USD for one response's usage, or null when the model has no price. */
function costOf(model, usage, override = null) {
  const p = priceOf(model, override);
  if (!p) return null;
  const input = Number(usage.input_tokens || 0);
  const output = Number(usage.output_tokens || 0);
  const read = Number(usage.cache_read_input_tokens || 0);
  const write = Number(usage.cache_creation_input_tokens || 0);
  const long = p.longAbove && input + read + write > p.longAbove;
  const inRate = long ? p.longInput : p.input;
  const outRate = long ? p.longOutput : p.output;
  const readRate = p.cacheRead !== undefined && !long ? p.cacheRead : inRate * 0.1;
  // Writes to the one-hour cache cost 2x the input rate (five-minute writes 1.25x); the usage splits them when
  // the API reports the split (cache_creation), and the whole write is taken at 1.25x otherwise.
  const split = usage.cache_creation && typeof usage.cache_creation === 'object' ? usage.cache_creation : null;
  const write1h = split ? Math.min(write, Number(split.ephemeral_1h_input_tokens || 0)) : 0;
  return (input * inRate + output * outRate + read * readRate + (write - write1h) * inRate * 1.25 + write1h * inRate * 2) / 1e6;
}

module.exports = { PRICES, COST_BASIS, priceOf, costOf };
