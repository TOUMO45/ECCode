'use strict';

// The service clock: real time plus an in-memory offset that starts at 0.
class Clock {
  constructor() {
    this.offsetMs = 0;
  }

  nowMs() {
    return Date.now() + this.offsetMs;
  }

  advanceSeconds(seconds) {
    this.offsetMs += seconds * 1000;
  }
}

module.exports = { Clock };
