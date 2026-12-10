'use strict';
// A clock for tests: time moves only when the test calls advance(ms). Timers run in due order, each at its
// due time, and the promise jobs they start run before the next timer.

const settle = () => new Promise((resolve) => setImmediate(resolve));

class ManualClock {
  constructor(start = 0) {
    this.time = start;
    this.timers = new Map();
    this.nextId = 1;
    this.now = () => this.time;
    this.setTimeout = (callback, ms) => {
      const id = this.nextId++;
      this.timers.set(id, { id, due: this.time + Math.max(0, Number(ms) || 0), callback });
      return id;
    };
    this.clearTimeout = (id) => {
      this.timers.delete(id);
    };
  }

  /** How many timers are set. */
  get pending() {
    return this.timers.size;
  }

  async advance(ms) {
    const target = this.time + ms;
    await settle();
    for (;;) {
      let next = null;
      for (const timer of this.timers.values()) {
        if (timer.due <= target && (next === null || timer.due < next.due || (timer.due === next.due && timer.id < next.id))) next = timer;
      }
      if (next === null) break;
      this.timers.delete(next.id);
      this.time = Math.max(this.time, next.due);
      next.callback();
      await settle();
    }
    this.time = target;
    await settle();
  }
}

module.exports = { ManualClock, settle };
