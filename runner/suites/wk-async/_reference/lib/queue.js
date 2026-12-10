'use strict';
// The work queue. docs/SEMANTICS.md is its contract; the section numbers below refer to it.

const { PriorityLine } = require('./line');
const { TimeoutError, AbortError, QueueClosedError } = require('./errors');
const { resolveClock } = require('./clock');
const { normalizeBackoff, backoffDelay } = require('./backoff');

const isCount = (v) => Number.isInteger(v) && v >= 0;
const isDuration = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isName = (v) => typeof v === 'string' && v !== '';

class WorkQueue {
  constructor(options = {}) {
    if (options === null || typeof options !== 'object') throw new TypeError('options must be an object');
    const { concurrency = 1, timeoutMs = 0, retries = 0, resultTtlMs = 60000 } = options;
    if (!Number.isInteger(concurrency) || concurrency < 1) throw new TypeError('concurrency must be an integer of at least 1');
    if (!isDuration(timeoutMs)) throw new TypeError('timeoutMs must be a number of at least 0');
    if (!isCount(retries)) throw new TypeError('retries must be an integer of at least 0');
    if (!isDuration(resultTtlMs)) throw new TypeError('resultTtlMs must be a number of at least 0');
    this._concurrency = concurrency;
    this._timeoutMs = timeoutMs;
    this._retries = retries;
    this._resultTtlMs = resultTtlMs;
    this._backoff = normalizeBackoff(options.backoff);
    this._clock = resolveClock(options.clock);

    this._line = new PriorityLine(); // queued tasks
    this._running = 0; // attempts holding a slot
    this._unsettled = new Set(); // accepted tasks whose promise has not settled
    this._keys = new Map(); // key -> { task } while in flight, { task: null, value, doneAt, timer } once stored
    this._busyGroups = new Set(); // groups with an attempt holding a slot
    this._idleWaiters = [];
    this._closed = false;
    this._seq = 0;
    this._pumpQueued = false;
  }

  /** Section 3. */
  add(fn, options = {}) {
    if (typeof fn !== 'function') throw new TypeError('add() needs a function');
    const opts = this._taskOptions(options);
    if (this._closed) return Promise.reject(new QueueClosedError());
    if (opts.key !== undefined) {
      const entry = this._keys.get(opts.key);
      if (entry !== undefined) {
        if (entry.task !== null) return entry.task.promise; // in flight: join it (section 8)
        if (this._clock.now() < entry.doneAt + this._resultTtlMs) return Promise.resolve(entry.value);
        this._dropResult(opts.key, entry); // expired; its timer may not have run yet (section 11)
      }
    }
    if (opts.signal !== undefined && opts.signal.aborted) return Promise.reject(new AbortError(opts.signal.reason));

    const task = {
      fn,
      seq: this._seq++,
      key: opts.key,
      group: opts.group,
      priority: opts.priority,
      timeoutMs: opts.timeoutMs,
      retries: opts.retries,
      signal: opts.signal,
      state: 'queued', // queued | running | retrying | settled
      attempts: 0,
      attempt: null,
      retryTimer: null,
      onAbort: null,
      lineIndex: -1,
      promise: null,
      resolve: null,
      reject: null,
    };
    task.promise = new Promise((resolve, reject) => {
      task.resolve = resolve;
      task.reject = reject;
    });
    this._unsettled.add(task);
    // The key is in flight from this call on, while the task waits in line too (section 8).
    if (task.key !== undefined) this._keys.set(task.key, { task });
    if (task.signal !== undefined) {
      task.onAbort = () => this._cancel(task);
      task.signal.addEventListener('abort', task.onAbort, { once: true });
    }
    this._line.push(task);
    this._schedulePump();
    return task.promise;
  }

  /** Section 9: resolves the next time no task is unsettled. */
  drain() {
    if (this._unsettled.size === 0) return Promise.resolve();
    return new Promise((resolve) => this._idleWaiters.push(resolve));
  }

  /** Section 9: no new tasks; resolves when the accepted ones have settled. */
  close() {
    this._closed = true;
    return this.drain();
  }

  /** Section 10. */
  stats() {
    let retrying = 0;
    for (const task of this._unsettled) if (task.state === 'retrying') retrying += 1;
    return { queued: this._line.size, running: this._running, retrying, unsettled: this._unsettled.size, closed: this._closed };
  }

  _taskOptions(options) {
    if (options === null || typeof options !== 'object') throw new TypeError('add() options must be an object');
    const { key, group, priority = 0, timeoutMs = this._timeoutMs, retries = this._retries, signal } = options;
    if (key !== undefined && !isName(key)) throw new TypeError('key must be a non-empty string');
    if (group !== undefined && !isName(group)) throw new TypeError('group must be a non-empty string');
    if (typeof priority !== 'number' || !Number.isFinite(priority)) throw new TypeError('priority must be a finite number');
    if (!isDuration(timeoutMs)) throw new TypeError('timeoutMs must be a number of at least 0');
    if (!isCount(retries)) throw new TypeError('retries must be an integer of at least 0');
    if (signal !== undefined && !(signal instanceof AbortSignal)) throw new TypeError('signal must be an AbortSignal');
    return { key, group, priority, timeoutMs, retries, signal };
  }

  // Tasks start in a microtask, never inside add(), a cancellation or the end of an attempt (section 6).
  _schedulePump() {
    if (this._pumpQueued) return;
    this._pumpQueued = true;
    queueMicrotask(() => {
      this._pumpQueued = false;
      this._pump();
    });
  }

  _pump() {
    const skipped = []; // their group is busy: they keep their place, the tasks behind them may start
    while (this._running < this._concurrency && this._line.size > 0) {
      const task = this._line.shift();
      if (task.group !== undefined && this._busyGroups.has(task.group)) {
        skipped.push(task);
        continue;
      }
      this._startAttempt(task);
    }
    for (const task of skipped) if (task.state === 'queued') this._line.push(task);
  }

  _startAttempt(task) {
    const attempt = { number: task.attempts + 1, controller: new AbortController(), timer: null, ended: false };
    task.attempts = attempt.number;
    task.attempt = attempt;
    task.state = 'running';
    this._running += 1;
    if (task.group !== undefined) this._busyGroups.add(task.group);
    if (task.timeoutMs > 0) {
      attempt.timer = this._clock.setTimeout(() => {
        attempt.timer = null;
        this._endAttempt(task, attempt, 'timeout', new TimeoutError(task.timeoutMs));
      }, task.timeoutMs);
    }
    let result;
    try {
      result = task.fn({ signal: attempt.controller.signal, attempt: attempt.number, key: task.key });
    } catch (err) {
      result = Promise.reject(err);
    }
    Promise.resolve(result).then(
      (value) => this._endAttempt(task, attempt, 'ok', value),
      (err) => this._endAttempt(task, attempt, 'error', err),
    );
  }

  // An attempt ends once: its function settled, it timed out, or its task was cancelled. The slot (and
  // the group) is free from this moment, whatever the function does later (section 4).
  _endAttempt(task, attempt, how, payload) {
    if (attempt.ended) return;
    attempt.ended = true;
    if (attempt.timer !== null) {
      this._clock.clearTimeout(attempt.timer);
      attempt.timer = null;
    }
    task.attempt = null;
    this._running -= 1;
    if (task.group !== undefined) this._busyGroups.delete(task.group);
    this._schedulePump();
    if (how === 'ok') this._settle(task, true, payload);
    else if (how !== 'cancel' && task.attempts <= task.retries) this._waitForRetry(task);
    else this._settle(task, false, payload);
    if (how === 'timeout' || how === 'cancel') attempt.controller.abort(payload);
  }

  _waitForRetry(task) {
    task.state = 'retrying';
    task.retryTimer = this._clock.setTimeout(() => {
      task.retryTimer = null;
      if (task.state !== 'retrying') return;
      task.state = 'queued';
      this._line.push(task); // its sequence number keeps its place (section 5)
      this._schedulePump();
    }, backoffDelay(this._backoff, task.attempts));
  }

  /** Section 7. */
  _cancel(task) {
    const error = new AbortError(task.signal.reason);
    switch (task.state) {
      case 'queued':
        this._line.remove(task);
        this._settle(task, false, error);
        break;
      case 'retrying':
        this._clock.clearTimeout(task.retryTimer);
        task.retryTimer = null;
        this._settle(task, false, error);
        break;
      case 'running':
        this._endAttempt(task, task.attempt, 'cancel', error);
        break;
      default: // settled already: nothing to do
    }
  }

  _settle(task, ok, payload) {
    if (task.state === 'settled') return;
    task.state = 'settled';
    this._unsettled.delete(task);
    if (task.onAbort !== null) task.signal.removeEventListener('abort', task.onAbort);
    if (task.key !== undefined) {
      const entry = this._keys.get(task.key);
      if (entry !== undefined && entry.task === task) {
        if (ok && this._resultTtlMs > 0) this._storeResult(task.key, payload);
        else this._keys.delete(task.key);
      }
    }
    if (ok) task.resolve(payload);
    else task.reject(payload);
    if (this._unsettled.size === 0) this._wakeIdle();
  }

  // Section 8: the value is reused while now() < doneAt + resultTtlMs. The timer only frees memory, and
  // only its own entry: it may run late, after a newer task took the key (section 11).
  _storeResult(key, value) {
    const entry = { task: null, value, doneAt: this._clock.now(), timer: null };
    this._keys.set(key, entry);
    entry.timer = this._clock.setTimeout(() => {
      entry.timer = null;
      if (this._keys.get(key) === entry) this._keys.delete(key);
    }, this._resultTtlMs);
    if (entry.timer && typeof entry.timer.unref === 'function') entry.timer.unref();
  }

  _dropResult(key, entry) {
    if (entry.timer !== null) this._clock.clearTimeout(entry.timer);
    entry.timer = null;
    if (this._keys.get(key) === entry) this._keys.delete(key);
  }

  _wakeIdle() {
    const waiters = this._idleWaiters;
    this._idleWaiters = [];
    for (const resolve of waiters) resolve();
  }
}

function createQueue(options) {
  return new WorkQueue(options);
}

module.exports = { WorkQueue, createQueue };
