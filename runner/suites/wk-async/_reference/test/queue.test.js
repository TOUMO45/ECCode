'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createQueue, TimeoutError, AbortError, QueueClosedError } = require('..');
const { ManualClock, settle } = require('./helpers/manual-clock');

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('a task fulfils with the value of its function', async () => {
  const queue = createQueue({ clock: new ManualClock() });
  const value = await queue.add(({ attempt, key }) => ({ attempt, key }), { key: 'k1' });
  assert.deepEqual(value, { attempt: 1, key: 'k1' });
});

test('a function that throws rejects the task with its error', async () => {
  const queue = createQueue({ clock: new ManualClock() });
  const boom = new Error('boom');
  await assert.rejects(
    queue.add(() => {
      throw boom;
    }),
    (err) => err === boom,
  );
});

test('the function is not called inside add()', async () => {
  const queue = createQueue({ clock: new ManualClock() });
  let called = false;
  const p = queue.add(() => {
    called = true;
  });
  assert.equal(called, false);
  await p;
  assert.equal(called, true);
});

test('no more than `concurrency` attempts run at once', async () => {
  const queue = createQueue({ concurrency: 2, clock: new ManualClock() });
  const gates = [deferred(), deferred(), deferred()];
  let running = 0;
  let peak = 0;
  const all = gates.map((gate, i) =>
    queue.add(async () => {
      running += 1;
      peak = Math.max(peak, running);
      await gate.promise;
      running -= 1;
      return i;
    }),
  );
  await settle();
  assert.equal(running, 2);
  assert.equal(queue.stats().queued, 1);
  gates.forEach((gate) => gate.resolve());
  assert.deepEqual(await Promise.all(all), [0, 1, 2]);
  assert.equal(peak, 2);
});

test('higher priority starts first, then add() order', async () => {
  const queue = createQueue({ clock: new ManualClock() });
  const order = [];
  const job = (name) => () => order.push(name);
  await Promise.all([
    queue.add(job('a')),
    queue.add(job('b'), { priority: 5 }),
    queue.add(job('c')),
    queue.add(job('d'), { priority: 5 }),
  ]);
  assert.deepEqual(order, ['b', 'd', 'a', 'c']);
});

test('a failed attempt is retried after its backoff', async () => {
  const clock = new ManualClock();
  const queue = createQueue({ retries: 2, clock });
  const starts = [];
  const p = queue.add(({ attempt }) => {
    starts.push(clock.now());
    if (attempt < 3) throw new Error(`attempt ${attempt}`);
    return 'done';
  });
  await clock.advance(1000);
  assert.equal(await p, 'done');
  assert.deepEqual(starts, [0, 100, 300]);
});

test('the last failure rejects the task', async () => {
  const clock = new ManualClock();
  const queue = createQueue({ retries: 1, clock });
  const p = queue.add(({ attempt }) => Promise.reject(new Error(`attempt ${attempt}`)));
  const check = assert.rejects(p, /attempt 2/);
  await clock.advance(1000);
  await check;
});

test('an attempt that runs too long times out and its signal is aborted', async () => {
  const clock = new ManualClock();
  const queue = createQueue({ timeoutMs: 50, clock });
  let signal;
  const p = queue.add((ctx) => {
    signal = ctx.signal;
    return new Promise((resolve, reject) => ctx.signal.addEventListener('abort', () => reject(ctx.signal.reason)));
  });
  const check = assert.rejects(p, (err) => err instanceof TimeoutError);
  await clock.advance(50);
  await check;
  assert.equal(signal.aborted, true);
  assert.ok(signal.reason instanceof TimeoutError);
});

test('a signal that is already aborted rejects at once and runs nothing', async () => {
  const queue = createQueue({ clock: new ManualClock() });
  const controller = new AbortController();
  controller.abort('stop');
  let called = false;
  await assert.rejects(
    queue.add(() => {
      called = true;
    }, { signal: controller.signal }),
    (err) => err instanceof AbortError && err.reason === 'stop',
  );
  await settle();
  assert.equal(called, false);
});

test('cancelling a running task rejects it and aborts its signal', async () => {
  const queue = createQueue({ clock: new ManualClock() });
  const controller = new AbortController();
  let signal;
  const p = queue.add(
    (ctx) => {
      signal = ctx.signal;
      return new Promise((resolve, reject) => ctx.signal.addEventListener('abort', () => reject(ctx.signal.reason)));
    },
    { signal: controller.signal },
  );
  await settle();
  controller.abort('changed my mind');
  await assert.rejects(p, (err) => err instanceof AbortError && err.reason === 'changed my mind');
  assert.equal(signal.aborted, true);
});

test('a second add() with the same key joins the running task', async () => {
  const queue = createQueue({ clock: new ManualClock() });
  const gate = deferred();
  let calls = 0;
  const first = queue.add(() => {
    calls += 1;
    return gate.promise;
  }, { key: 'pay-1' });
  await settle();
  const second = queue.add(() => {
    calls += 1;
    return 'other';
  }, { key: 'pay-1' });
  gate.resolve('receipt');
  assert.deepEqual(await Promise.all([first, second]), ['receipt', 'receipt']);
  assert.equal(calls, 1);
});

test('a stored value is reused until resultTtlMs has passed', async () => {
  const clock = new ManualClock();
  const queue = createQueue({ resultTtlMs: 1000, clock });
  let calls = 0;
  const job = () => {
    calls += 1;
    return calls;
  };
  assert.equal(await queue.add(job, { key: 'k' }), 1);
  await clock.advance(999);
  assert.equal(await queue.add(job, { key: 'k' }), 1);
  await clock.advance(1);
  assert.equal(await queue.add(job, { key: 'k' }), 2);
});

test('close() waits for accepted tasks and refuses new ones', async () => {
  const queue = createQueue({ clock: new ManualClock() });
  const gate = deferred();
  const p = queue.add(() => gate.promise);
  let closed = false;
  const closing = queue.close().then(() => {
    closed = true;
  });
  await assert.rejects(queue.add(() => 1), (err) => err instanceof QueueClosedError);
  await settle();
  assert.equal(closed, false);
  gate.resolve('ok');
  await closing;
  assert.equal(await p, 'ok');
  assert.equal(queue.stats().closed, true);
});

test('drain() resolves at once when the queue is idle', async () => {
  const queue = createQueue({ clock: new ManualClock() });
  await queue.drain();
  assert.deepEqual(queue.stats(), { queued: 0, running: 0, retrying: 0, unsettled: 0, closed: false });
});

test('invalid options throw a TypeError', () => {
  assert.throws(() => createQueue({ concurrency: 0 }), TypeError);
  assert.throws(() => createQueue({ clock: { now: () => 0 } }), TypeError);
  const queue = createQueue();
  assert.throws(() => queue.add('not a function'), TypeError);
  assert.throws(() => queue.add(() => 1, { retries: -1 }), TypeError);
  assert.throws(() => queue.add(() => 1, { key: '' }), TypeError);
});

test('an add() with the key of a queued task joins it', async () => {
  const queue = createQueue({ clock: new ManualClock() });
  const gate = deferred();
  queue.add(() => gate.promise);
  let calls = 0;
  const job = () => ++calls;
  const both = Promise.all([queue.add(job, { key: 'k' }), queue.add(job, { key: 'k' })]);
  gate.resolve();
  assert.deepEqual(await both, [1, 1]);
  assert.equal(calls, 1);
});

test('a timed-out attempt frees its slot once, even if its function hangs or answers late', async () => {
  const clock = new ManualClock();
  const queue = createQueue({ timeoutMs: 50, clock });
  const late = deferred();
  const stuck = queue.add(() => late.promise).catch((err) => err);
  const gate = deferred();
  let started = 0;
  const next = queue.add(() => {
    started += 1;
    return gate.promise;
  }, { timeoutMs: 0 });
  const third = queue.add(() => {
    started += 1;
  }, { timeoutMs: 0 });
  await clock.advance(50);
  assert.ok((await stuck) instanceof TimeoutError);
  assert.equal(started, 1);
  late.resolve('too late');
  await settle();
  assert.equal(started, 1, 'the late answer must not free a second slot');
  gate.resolve();
  await Promise.all([next, third]);
  assert.equal(started, 2);
});

test('a task cancelled during its backoff is never called again', async () => {
  const clock = new ManualClock();
  const queue = createQueue({ retries: 2, clock });
  const controller = new AbortController();
  let calls = 0;
  const p = queue.add(() => {
    calls += 1;
    throw new Error('busy');
  }, { signal: controller.signal });
  const check = assert.rejects(p, (err) => err instanceof AbortError);
  await settle();
  controller.abort();
  await check;
  await clock.advance(10000);
  assert.equal(calls, 1);
});

test('close() resolves when a queued task is cancelled', async () => {
  const queue = createQueue({ clock: new ManualClock() });
  const gate = deferred();
  const running = queue.add(() => gate.promise);
  const controller = new AbortController();
  const queued = queue.add(() => 1, { signal: controller.signal }).catch((err) => err);
  controller.abort();
  assert.ok((await queued) instanceof AbortError);
  const closing = queue.close();
  gate.resolve('done');
  await closing;
  assert.equal(await running, 'done');
  assert.equal(queue.stats().unsettled, 0);
});

test('a late expiry timer does not touch a newer task with the same key', async () => {
  const clock = new ManualClock();
  const queue = createQueue({ resultTtlMs: 100, clock });
  assert.equal(await queue.add(() => 'old', { key: 'k' }), 'old');
  clock.time += 100; // the window is over, but the expiry timer has not run yet
  const gate = deferred();
  let calls = 0;
  const second = queue.add(() => {
    calls += 1;
    return gate.promise;
  }, { key: 'k' });
  await clock.advance(0); // the old timer runs now, late
  const third = queue.add(() => {
    calls += 1;
    return 'third';
  }, { key: 'k' });
  gate.resolve('new');
  assert.deepEqual(await Promise.all([second, third]), ['new', 'new']);
  assert.equal(calls, 1);
});

test('tasks of one group run one at a time without holding up others', async () => {
  const queue = createQueue({ concurrency: 2, clock: new ManualClock() });
  const gates = { a1: deferred(), a2: deferred(), b: deferred() };
  const running = new Set();
  const order = [];
  const job = (name) => async () => {
    running.add(name);
    order.push([...running].sort().join('+'));
    await gates[name].promise;
    running.delete(name);
  };
  const all = [queue.add(job('a1'), { group: 'a' }), queue.add(job('a2'), { group: 'a', priority: 1 }), queue.add(job('b'))];
  await settle();
  assert.deepEqual([...running].sort(), ['a2', 'b']);
  gates.a2.resolve();
  await settle();
  assert.deepEqual([...running].sort(), ['a1', 'b']);
  gates.a1.resolve();
  gates.b.resolve();
  await Promise.all(all);
  assert.throws(() => queue.add(() => 1, { group: '' }), TypeError);
});
