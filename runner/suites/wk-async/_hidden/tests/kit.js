'use strict';
// Tools for the hidden tests: the project's exports, a manual clock, promise trackers and instrumented task
// functions. Nothing here uses real time: the queue only sees the FakeClock, and flush() lets promise jobs run.
const path = require('node:path');
const assert = require('node:assert/strict');

const ROOT = process.env.QUAYLINE_ROOT || process.cwd();
function lib() {
  return require(path.resolve(ROOT));
}

/** Lets every pending promise job (and any job they start) run. */
async function flush(rounds = 3) {
  for (let i = 0; i < rounds; i++) await new Promise((resolve) => setImmediate(resolve));
}

/**
 * The clock the queue gets. advance(ms) runs the timers due by then in due order (equal due times in the order
 * they were set), each at its due time, letting promise jobs run after each. jump(ms) moves now() on without
 * running any timer, as a busy process does: the timers then run late, at the next advance() or runDue().
 */
class FakeClock {
  constructor(start = 1000000) {
    this.t = start;
    this.timers = new Map();
    this.nextId = 1;
    this.seq = 0;
    this.now = () => this.t;
    this.setTimeout = (callback, ms) => {
      if (typeof callback !== 'function') throw new TypeError('FakeClock.setTimeout: callback must be a function');
      const delay = Number(ms);
      const id = this.nextId++;
      this.timers.set(id, { id, due: this.t + (Number.isFinite(delay) && delay > 0 ? delay : 0), callback, seq: this.seq++ });
      return id;
    };
    this.clearTimeout = (id) => {
      this.timers.delete(id);
    };
  }

  pending() {
    return this.timers.size;
  }

  /** The due time of the next timer, or null when none is set. */
  nextDue() {
    let due = null;
    for (const tm of this.timers.values()) if (due === null || tm.due < due) due = tm.due;
    return due;
  }

  _next(limit) {
    let best = null;
    for (const tm of this.timers.values()) {
      if (tm.due > limit) continue;
      if (best === null || tm.due < best.due || (tm.due === best.due && tm.seq < best.seq)) best = tm;
    }
    return best;
  }

  async advance(ms) {
    const target = this.t + ms;
    await flush();
    for (let n = 0; ; n++) {
      if (n > 200000) throw new Error('FakeClock: more than 200000 timers ran in one advance()');
      const tm = this._next(Math.max(target, this.t));
      if (tm === null) break;
      this.timers.delete(tm.id);
      if (tm.due > this.t) this.t = tm.due;
      tm.callback();
      await flush();
    }
    if (target > this.t) this.t = target;
    await flush();
  }

  jump(ms) {
    this.t += ms;
  }

  async runDue() {
    await this.advance(0);
  }
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

let settleOrder = 0;
/** Watches a promise: rec.status is 'pending', 'fulfilled' or 'rejected'; rec.order says which settled first. */
function track(p, onSettle) {
  const rec = { status: 'pending', value: undefined, reason: undefined, order: null, promise: p };
  if (!p || typeof p.then !== 'function') throw new assert.AssertionError({ message: `expected a promise, got ${String(p)}` });
  p.then(
    (v) => {
      rec.status = 'fulfilled';
      rec.value = v;
      rec.order = ++settleOrder;
      if (onSettle) onSettle(rec);
    },
    (e) => {
      rec.status = 'rejected';
      rec.reason = e;
      rec.order = ++settleOrder;
      if (onSettle) onSettle(rec);
    },
  );
  return rec;
}
function nextOrder() {
  return ++settleOrder;
}

/**
 * Instrumented task functions. lab.job(name, mode) returns a function for add(); each call is an attempt
 * record { name, n, at, signal, d, ended }, ended once the test settles it or its signal aborts (the moment the
 * queue says the attempt ended). mode 'honor': the function rejects when its signal aborts; 'hang': it ignores
 * its signal and settles only when the test settles it.
 */
class Lab {
  constructor(clock) {
    this.clock = clock;
    this.attempts = [];
    this.byName = new Map();
    this.peak = 0;
    this.log = [];
  }

  active() {
    return this.attempts.filter((a) => !a.ended);
  }

  job(name, mode = 'honor', hooks = {}) {
    return (ctx) => {
      const a = { name, n: ctx && ctx.attempt, ctx, signal: ctx && ctx.signal, at: this.clock.now(), d: deferred(), ended: false, aborted: false };
      if (hooks.onStart) hooks.onStart(a);
      this.attempts.push(a);
      if (!this.byName.has(name)) this.byName.set(name, []);
      this.byName.get(name).push(a);
      this.log.push(`start ${name}`);
      this.peak = Math.max(this.peak, this.active().length);
      if (a.signal && typeof a.signal.addEventListener === 'function') {
        a.signal.addEventListener(
          'abort',
          () => {
            a.aborted = true;
            a.ended = true;
            if (mode === 'honor') a.d.reject(a.signal.reason);
          },
          { once: true },
        );
      }
      return a.d.promise;
    };
  }

  starts(name) {
    return (this.byName.get(name) || []).length;
  }

  last(name) {
    const list = this.byName.get(name);
    if (!list || list.length === 0) throw new assert.AssertionError({ message: `${name} was never started` });
    return list[list.length - 1];
  }

  resolve(name, value) {
    const a = this.last(name);
    a.ended = true;
    a.d.resolve(value);
  }

  reject(name, error) {
    const a = this.last(name);
    a.ended = true;
    a.d.reject(error);
  }

  running(name) {
    const list = this.byName.get(name) || [];
    return list.some((a) => !a.ended);
  }
}

/** A queue on a FakeClock with a Lab. */
function setup(options = {}) {
  const { createQueue } = lib();
  const clock = new FakeClock();
  const q = createQueue({ ...options, clock });
  const lab = new Lab(clock);
  return { q, clock, lab, t0: clock.now() };
}

module.exports = { lib, flush, FakeClock, deferred, track, nextOrder, Lab, setup, assert };
