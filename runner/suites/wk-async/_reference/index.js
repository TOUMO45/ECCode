'use strict';
// quayline: an in-process work queue. See README.md and docs/SEMANTICS.md.

const { WorkQueue, createQueue } = require('./lib/queue');
const { TimeoutError, AbortError, QueueClosedError } = require('./lib/errors');

module.exports = { createQueue, WorkQueue, TimeoutError, AbortError, QueueClosedError };
