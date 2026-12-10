'use strict';
// The errors a task's promise can reject with, besides the function's own errors.

/** The last attempt ran past its time limit. */
class TimeoutError extends Error {
  constructor(timeoutMs) {
    super(`the attempt timed out after ${timeoutMs} ms`);
    this.name = 'TimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

/** The task was cancelled through its signal. `reason` is the signal's reason. */
class AbortError extends Error {
  constructor(reason) {
    super('the task was cancelled');
    this.name = 'AbortError';
    this.reason = reason;
  }
}

/** add() was called after close(). */
class QueueClosedError extends Error {
  constructor() {
    super('the queue is closed');
    this.name = 'QueueClosedError';
  }
}

module.exports = { TimeoutError, AbortError, QueueClosedError };
