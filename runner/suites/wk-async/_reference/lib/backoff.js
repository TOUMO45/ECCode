'use strict';
// How long a task waits before its next attempt (docs/SEMANTICS.md, section 5).

const DEFAULT_BACKOFF = Object.freeze({ initialMs: 100, factor: 2, maxMs: 30000 });

function normalizeBackoff(backoff) {
  if (backoff === undefined) return { ...DEFAULT_BACKOFF };
  if (backoff === null || typeof backoff !== 'object') throw new TypeError('backoff must be an object');
  const { initialMs = DEFAULT_BACKOFF.initialMs, factor = DEFAULT_BACKOFF.factor, maxMs = DEFAULT_BACKOFF.maxMs } = backoff;
  const number = (v) => typeof v === 'number' && Number.isFinite(v);
  if (!number(initialMs) || initialMs < 0) throw new TypeError('backoff.initialMs must be a number of at least 0');
  if (!number(factor) || factor < 1) throw new TypeError('backoff.factor must be a number of at least 1');
  if (!number(maxMs) || maxMs < 0) throw new TypeError('backoff.maxMs must be a number of at least 0');
  return { initialMs, factor, maxMs };
}

/** The wait after failed attempt n (1 for the first attempt). */
function backoffDelay(backoff, n) {
  return Math.min(backoff.maxMs, backoff.initialMs * backoff.factor ** (n - 1));
}

module.exports = { DEFAULT_BACKOFF, normalizeBackoff, backoffDelay };
