'use strict';
// The clock the queue reads the time from and sets its timers with (docs/SEMANTICS.md, section 11).

const systemClock = Object.freeze({
  now: () => Date.now(),
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle),
});

/** The clock option, checked; the system clock when it is not given. */
function resolveClock(clock) {
  if (clock === undefined) return systemClock;
  if (clock === null || typeof clock !== 'object') throw new TypeError('clock must be an object with now, setTimeout and clearTimeout');
  for (const name of ['now', 'setTimeout', 'clearTimeout']) {
    if (typeof clock[name] !== 'function') throw new TypeError(`clock.${name} must be a function`);
  }
  return {
    now: () => clock.now(),
    setTimeout: (callback, ms) => clock.setTimeout(callback, ms),
    clearTimeout: (handle) => clock.clearTimeout(handle),
  };
}

module.exports = { resolveClock, systemClock };
