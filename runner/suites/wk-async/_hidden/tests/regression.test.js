'use strict';
// Rules of docs/SEMANTICS.md that the starting code already follows. They must keep holding after the fixes.
const scenario = require('./harness')(__filename);
const { lib, flush, FakeClock, deferred, track, setup, assert } = require('./kit');

const names = (lab) => lab.log.map((l) => l.replace(/^start /, ''));
const counts = (s) => ({ queued: s.queued, running: s.running, retrying: s.retrying, unsettled: s.unsettled, closed: s.closed });

scenario('regression: createQueue() throws a TypeError for an invalid option', async () => {
  const { createQueue } = lib();
  const bad = [
    { concurrency: 0 },
    { concurrency: 1.5 },
    { concurrency: '2' },
    { timeoutMs: -1 },
    { timeoutMs: Infinity },
    { retries: -1 },
    { retries: 0.5 },
    { resultTtlMs: -5 },
    { backoff: null },
    { backoff: { factor: 0.5 } },
    { backoff: { initialMs: -1 } },
    { clock: { now: () => 0, setTimeout: () => 1 } },
    { clock: 'system' },
  ];
  for (const options of bad) assert.throws(() => createQueue(options), TypeError, JSON.stringify(options));
  assert.doesNotThrow(() => createQueue());
  assert.doesNotThrow(() => createQueue({ concurrency: 3, timeoutMs: 0, retries: 2, backoff: { factor: 1 }, resultTtlMs: 0 }));
});

scenario('regression: add() throws a TypeError for a bad function or option and creates nothing', async () => {
  const { q, lab } = setup({ concurrency: 2 });
  const fn = lab.job('x');
  assert.throws(() => q.add('not a function'), TypeError);
  for (const options of [{ priority: NaN }, { priority: '1' }, { timeoutMs: -5 }, { retries: 'a' }, { retries: -1 }, { key: 5 }, { key: '' }, { signal: {} }]) {
    assert.throws(() => q.add(fn, options), TypeError, JSON.stringify(options));
  }
  await flush();
  assert.equal(lab.starts('x'), 0);
  assert.equal(q.stats().unsettled, 0);
  assert.doesNotThrow(() => q.add(fn, { colour: 'blue' }).catch(() => {}), 'unknown options are ignored');
});

scenario('regression: a task fulfils with its value; the function gets signal, attempt and key', async () => {
  const { q, lab } = setup();
  const plain = track(q.add(lab.job('plain')));
  const keyed = track(q.add(lab.job('keyed'), { key: 'k-1' }));
  await flush();
  const a = lab.last('plain');
  assert.ok(a.signal instanceof AbortSignal);
  assert.equal(a.signal.aborted, false);
  assert.equal(a.n, 1);
  assert.equal(a.ctx.key, undefined);
  lab.resolve('plain', { id: 7 });
  await flush();
  assert.equal(plain.status, 'fulfilled');
  assert.deepEqual(plain.value, { id: 7 });
  assert.equal(lab.last('keyed').ctx.key, 'k-1');
  lab.resolve('keyed', 'v');
  await flush();
  assert.equal(keyed.value, 'v');
});

scenario('regression: a function that throws or rejects rejects its task with that error', async () => {
  const { q } = setup({ concurrency: 2 });
  const e1 = new Error('thrown');
  const e2 = new Error('rejected');
  const thrown = track(q.add(() => {
    throw e1;
  }));
  const rejected = track(q.add(async () => {
    throw e2;
  }));
  const plain = track(q.add(() => 42));
  await flush();
  assert.equal(thrown.status, 'rejected');
  assert.equal(thrown.reason, e1);
  assert.equal(rejected.reason, e2);
  assert.equal(plain.value, 42);
});

scenario('regression: functions start in a microtask, never inside add()', async () => {
  const { q } = setup({ concurrency: 4 });
  let calls = 0;
  for (let i = 0; i < 3; i++) track(q.add(() => calls++));
  assert.equal(calls, 0);
  await flush();
  assert.equal(calls, 3);
});

scenario('regression: no more than `concurrency` attempts run at once, and every task finishes', async () => {
  const { q, lab } = setup({ concurrency: 3 });
  const recs = [];
  for (let i = 0; i < 10; i++) recs.push(track(q.add(lab.job(`t${i}`))));
  await flush();
  assert.equal(lab.active().length, 3);
  assert.equal(q.stats().running, 3);
  assert.equal(q.stats().queued, 7);
  for (const i of [1, 0, 2, 4, 3, 6, 5, 9, 8, 7]) {
    await flush();
    lab.resolve(`t${i}`, i);
    await flush();
    assert.ok(lab.active().length <= 3);
  }
  await flush();
  assert.equal(lab.peak, 3);
  assert.deepEqual(recs.map((r) => r.value), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

scenario('regression: queued tasks start by priority, then in add() order', async () => {
  const { q, lab } = setup({ concurrency: 1 });
  track(q.add(lab.job('blocker')));
  await flush();
  for (const [name, priority] of [['a', 0], ['b', 5], ['c', 0], ['d', 5], ['e', -1], ['f', 10]]) track(q.add(lab.job(name), { priority }));
  for (const name of ['blocker', 'f', 'b', 'd', 'a', 'c', 'e']) {
    await flush();
    lab.resolve(name);
  }
  await flush();
  assert.deepEqual(names(lab), ['blocker', 'f', 'b', 'd', 'a', 'c', 'e']);
});

scenario('regression: all add() calls of one synchronous block are in line before the first starts', async () => {
  const { q, lab } = setup({ concurrency: 1 });
  track(q.add(lab.job('low'), { priority: 1 }));
  track(q.add(lab.job('high'), { priority: 9 }));
  await flush();
  assert.deepEqual(names(lab), ['high']);
});

scenario('regression: retries wait min(maxMs, initialMs * factor ** (n - 1)) between attempts', async () => {
  const { q, clock, lab, t0 } = setup({ retries: 4, backoff: { initialMs: 30, factor: 3, maxMs: 200 } });
  const rec = track(q.add(lab.job('t')));
  const errors = [];
  const waits = { 2: 30, 3: 90, 4: 200, 5: 200 }; // 30 * 3 ** 2 = 270 and 810 are capped at 200
  await flush();
  for (let n = 1; n <= 5; n++) {
    if (n > 1) {
      await clock.advance(waits[n] - 1);
      assert.equal(lab.starts('t'), n - 1, `attempt ${n} started early`);
      await clock.advance(1);
    }
    assert.equal(lab.starts('t'), n);
    assert.equal(lab.last('t').n, n);
    const e = new Error(`fail ${n}`);
    errors.push(e);
    lab.reject('t', e);
    await flush();
  }
  assert.deepEqual(lab.byName.get('t').map((a) => a.at - t0), [0, 30, 120, 320, 520]);
  await clock.advance(10000);
  assert.equal(lab.starts('t'), 5);
  assert.equal(rec.status, 'rejected');
  assert.equal(rec.reason, errors[4]);
});

scenario('regression: the default backoff is 100, 200 then 400 ms', async () => {
  const { q, clock, lab, t0 } = setup({ retries: 3 });
  const rec = track(q.add(lab.job('t')));
  for (let n = 1; n <= 3; n++) {
    await clock.advance(n === 1 ? 0 : 100 * 2 ** (n - 2));
    lab.reject('t', new Error(`fail ${n}`));
    await flush();
  }
  await clock.advance(400);
  lab.resolve('t', 'ok');
  await flush();
  assert.deepEqual(lab.byName.get('t').map((a) => a.at - t0), [0, 100, 300, 700]);
  assert.equal(rec.value, 'ok');
});

scenario('regression: a task\'s own retries and timeoutMs override the queue\'s', async () => {
  const { q, clock, lab } = setup({ retries: 0, timeoutMs: 0, backoff: { initialMs: 10 } });
  const r = track(q.add(lab.job('r'), { retries: 2 }));
  await flush();
  lab.reject('r', new Error('1'));
  await clock.advance(10);
  lab.reject('r', new Error('2'));
  await clock.advance(20);
  lab.resolve('r', 'third time');
  await flush();
  assert.equal(r.value, 'third time');
  const t = track(q.add(lab.job('t'), { timeoutMs: 40 }));
  await clock.advance(39);
  assert.equal(t.status, 'pending');
  await clock.advance(1);
  assert.equal(t.status, 'rejected');
  assert.equal(t.reason.name, 'TimeoutError');
  const { q: q2, clock: c2, lab: lab2 } = setup({ retries: 3, timeoutMs: 30 });
  const none = track(q2.add(lab2.job('n'), { retries: 0, timeoutMs: 0 }));
  await c2.advance(5000);
  assert.equal(none.status, 'pending', 'timeoutMs 0 on the task means no time limit');
  lab2.reject('n', new Error('once'));
  await c2.advance(5000);
  assert.equal(lab2.starts('n'), 1);
  assert.equal(none.reason.message, 'once');
});

scenario('regression: a retrying task holds no slot', async () => {
  const { q, clock, lab } = setup({ concurrency: 1, retries: 1 });
  const a = track(q.add(lab.job('a')));
  const b = track(q.add(lab.job('b')));
  await flush();
  lab.reject('a', new Error('a1'));
  await flush();
  assert.equal(lab.starts('b'), 1, 'b starts while a waits for its retry');
  assert.deepEqual(counts(q.stats()), { queued: 0, running: 1, retrying: 1, unsettled: 2, closed: false });
  await clock.advance(100);
  assert.equal(lab.starts('a'), 1, 'a waits for the slot');
  lab.resolve('b', 'b');
  await flush();
  assert.equal(lab.starts('a'), 2);
  lab.resolve('a', 'a');
  await flush();
  assert.equal(a.value, 'a');
  assert.equal(b.value, 'b');
});

scenario('regression: a task queued again for a retry keeps its place in line', async () => {
  const { q, clock, lab } = setup({ concurrency: 1, retries: 1 });
  track(q.add(lab.job('a')));
  track(q.add(lab.job('b')));
  track(q.add(lab.job('c')));
  await flush();
  lab.reject('a', new Error('a1'));
  await flush();
  assert.deepEqual(names(lab), ['a', 'b']);
  await clock.advance(100);
  lab.resolve('b');
  await flush();
  assert.deepEqual(names(lab), ['a', 'b', 'a'], 'the retry of a goes before c, which was added after it');
  lab.resolve('a');
  await flush();
  assert.deepEqual(names(lab), ['a', 'b', 'a', 'c']);
});

scenario('regression: a timed-out attempt rejects with a TimeoutError that is also its signal\'s reason', async () => {
  const { TimeoutError } = lib();
  const { q, clock, lab } = setup({ timeoutMs: 50 });
  const rec = track(q.add(lab.job('t')));
  await clock.advance(49);
  assert.equal(rec.status, 'pending');
  assert.equal(lab.last('t').signal.aborted, false);
  await clock.advance(1);
  const a = lab.last('t');
  assert.equal(a.signal.aborted, true);
  assert.equal(rec.status, 'rejected');
  assert.ok(rec.reason instanceof TimeoutError);
  assert.equal(rec.reason.name, 'TimeoutError');
  assert.equal(a.signal.reason, rec.reason);
});

scenario('regression: an attempt that settles in time does not time out', async () => {
  const { q, clock, lab } = setup({ timeoutMs: 50, retries: 2 });
  const rec = track(q.add(lab.job('t')));
  await clock.advance(10);
  lab.resolve('t', 'quick');
  await flush();
  await clock.advance(1000);
  assert.equal(rec.value, 'quick');
  assert.equal(lab.starts('t'), 1);
});

scenario('regression: a timed-out attempt is retried after its backoff', async () => {
  const { q, clock, lab, t0 } = setup({ timeoutMs: 50, retries: 1 });
  const rec = track(q.add(lab.job('t')));
  await clock.advance(50);
  assert.equal(rec.status, 'pending');
  assert.equal(q.stats().retrying, 1);
  await clock.advance(100);
  assert.equal(lab.starts('t'), 2);
  assert.equal(lab.last('t').at - t0, 150);
  assert.equal(lab.last('t').n, 2);
  lab.resolve('t', 'second');
  await flush();
  assert.equal(rec.value, 'second');
});

scenario('regression: close() does not wait for a function abandoned by its timeout', async () => {
  const { q, clock, lab } = setup({ timeoutMs: 50 });
  const rec = track(q.add(lab.job('stuck', 'hang')));
  await flush();
  const closed = track(q.close());
  await clock.advance(50);
  assert.equal(rec.status, 'rejected');
  assert.equal(rec.reason.name, 'TimeoutError');
  assert.equal(closed.status, 'fulfilled');
  assert.ok(closed.order > rec.order);
});

scenario('regression: an aborted signal rejects add() with an AbortError carrying its reason', async () => {
  const { AbortError } = lib();
  const { q, lab } = setup();
  const c = new AbortController();
  const why = new Error('not needed');
  c.abort(why);
  const rec = track(q.add(lab.job('x'), { signal: c.signal }));
  await flush();
  assert.equal(rec.status, 'rejected');
  assert.ok(rec.reason instanceof AbortError);
  assert.equal(rec.reason.name, 'AbortError');
  assert.equal(rec.reason.reason, why);
  assert.equal(lab.starts('x'), 0);
  assert.equal(q.stats().unsettled, 0);
});

scenario('regression: cancelling a queued task rejects it at once and its function never runs', async () => {
  const { q, lab } = setup({ concurrency: 1 });
  track(q.add(lab.job('blocker')));
  const c = new AbortController();
  const rec = track(q.add(lab.job('b'), { signal: c.signal }));
  await flush();
  c.abort('stop b');
  await flush();
  assert.equal(rec.status, 'rejected');
  assert.equal(rec.reason.name, 'AbortError');
  assert.equal(rec.reason.reason, 'stop b');
  assert.equal(q.stats().queued, 0);
  lab.resolve('blocker');
  await flush();
  assert.equal(lab.starts('b'), 0);
});

scenario('regression: cancelling a running task rejects it at once, aborts its attempt and never retries', async () => {
  const { q, clock, lab } = setup({ retries: 3 });
  const c = new AbortController();
  const rec = track(q.add(lab.job('t'), { signal: c.signal }));
  await flush();
  const a = lab.last('t');
  c.abort('enough');
  await flush();
  assert.equal(rec.status, 'rejected');
  assert.equal(rec.reason.name, 'AbortError');
  assert.equal(rec.reason.reason, 'enough');
  assert.equal(a.signal.aborted, true);
  assert.equal(a.signal.reason, rec.reason);
  await clock.advance(60000);
  assert.equal(lab.starts('t'), 1);
});

scenario('regression: a cancelled running task frees its slot for the next one', async () => {
  const { q, lab } = setup({ concurrency: 1 });
  const c = new AbortController();
  track(q.add(lab.job('a'), { signal: c.signal }));
  const b = track(q.add(lab.job('b')));
  await flush();
  c.abort();
  await flush();
  assert.equal(lab.starts('b'), 1);
  lab.resolve('b', 'b');
  await flush();
  assert.equal(b.value, 'b');
});

scenario('regression: aborting a signal after its task settled changes nothing', async () => {
  const { q, clock, lab } = setup();
  const c = new AbortController();
  const rec = track(q.add(lab.job('t'), { signal: c.signal, key: 'k' }));
  await flush();
  lab.resolve('t', 'done');
  await flush();
  c.abort();
  await flush();
  assert.equal(rec.value, 'done');
  const again = track(q.add(lab.job('t2'), { key: 'k' }));
  await clock.advance(1);
  assert.equal(again.value, 'done', 'the stored value is still there');
  assert.equal(lab.starts('t2'), 0);
});

scenario('regression: an add() with the key of a running task joins it, whatever its other options', async () => {
  const { q, lab } = setup({ concurrency: 2 });
  const first = track(q.add(lab.job('first'), { key: 'pay-9' }));
  await flush();
  const c = new AbortController();
  const second = track(q.add(lab.job('second'), { key: 'pay-9', priority: 100, retries: 5, timeoutMs: 1, signal: c.signal }));
  await flush();
  c.abort();
  await flush();
  assert.equal(second.status, 'pending', 'the signal of a joining add() is ignored');
  lab.resolve('first', 'receipt');
  await flush();
  assert.equal(first.value, 'receipt');
  assert.equal(second.value, 'receipt');
  assert.equal(lab.starts('second'), 0);
});

scenario('regression: an add() that joins a running task gets the same error', async () => {
  const { q, lab } = setup();
  const first = track(q.add(lab.job('first'), { key: 'k' }));
  await flush();
  const second = track(q.add(lab.job('second'), { key: 'k' }));
  const err = new Error('declined');
  lab.reject('first', err);
  await flush();
  assert.equal(first.reason, err);
  assert.equal(second.reason, err);
  assert.equal(lab.starts('second'), 0);
});

scenario('regression: a stored value is reused while now() < t + resultTtlMs, then a new task runs', async () => {
  const { q, clock, lab } = setup({ resultTtlMs: 500 });
  track(q.add(lab.job('a'), { key: 'k' }));
  await clock.advance(20);
  lab.resolve('a', 'first');
  await flush();
  await clock.advance(499);
  const reused = track(q.add(lab.job('b'), { key: 'k' }));
  await flush();
  assert.equal(reused.value, 'first');
  assert.equal(lab.starts('b'), 0);
  await clock.advance(1);
  const fresh = track(q.add(lab.job('c'), { key: 'k' }));
  await flush();
  assert.equal(lab.starts('c'), 1);
  lab.resolve('c', 'second');
  await flush();
  assert.equal(fresh.value, 'second');
});

scenario('regression: a keyed task that fails, times out or is cancelled stores nothing', async () => {
  const { q, clock, lab } = setup({ concurrency: 3, timeoutMs: 100 });
  const c = new AbortController();
  track(q.add(lab.job('fails'), { key: 'f' }));
  track(q.add(lab.job('times-out'), { key: 't' }));
  track(q.add(lab.job('cancelled'), { key: 'c', signal: c.signal }));
  await flush();
  lab.reject('fails', new Error('no'));
  c.abort();
  await clock.advance(100);
  for (const key of ['f', 't', 'c']) track(q.add(lab.job(`again-${key}`), { key }));
  await flush();
  for (const key of ['f', 't', 'c']) assert.equal(lab.starts(`again-${key}`), 1, key);
});

scenario('regression: resultTtlMs 0 stores nothing', async () => {
  const { q, lab } = setup({ resultTtlMs: 0 });
  track(q.add(lab.job('a'), { key: 'k' }));
  await flush();
  lab.resolve('a', 1);
  await flush();
  track(q.add(lab.job('b'), { key: 'k' }));
  await flush();
  assert.equal(lab.starts('b'), 1);
});

scenario('regression: a keyed task cancelled while queued frees its key', async () => {
  const { q, lab } = setup({ concurrency: 1 });
  track(q.add(lab.job('blocker')));
  const c = new AbortController();
  const cancelled = track(q.add(lab.job('a'), { key: 'k', signal: c.signal }));
  await flush();
  c.abort();
  await flush();
  assert.equal(cancelled.reason.name, 'AbortError');
  const next = track(q.add(lab.job('b'), { key: 'k' }));
  lab.resolve('blocker');
  await flush();
  assert.equal(lab.starts('b'), 1);
  lab.resolve('b', 'b');
  await flush();
  assert.equal(next.value, 'b');
});

scenario('regression: add() checks a closed queue first, then the key, then the signal', async () => {
  const { q, clock, lab } = setup({ concurrency: 2 });
  const aborted = new AbortController();
  aborted.abort();
  track(q.add(lab.job('running'), { key: 'run' }));
  track(q.add(lab.job('stored'), { key: 'stored' }));
  await flush();
  lab.resolve('stored', 'S');
  await clock.advance(1);
  const joins = track(q.add(lab.job('x'), { key: 'run', signal: aborted.signal }));
  const reuses = track(q.add(lab.job('y'), { key: 'stored', signal: aborted.signal }));
  await flush();
  assert.equal(reuses.value, 'S');
  assert.equal(joins.status, 'pending');
  lab.resolve('running', 'R');
  await flush();
  assert.equal(joins.value, 'R');
  track(q.close());
  const closedJoin = track(q.add(lab.job('z'), { key: 'run' }));
  const closedStored = track(q.add(lab.job('w'), { key: 'stored' }));
  await flush();
  assert.equal(closedJoin.reason.name, 'QueueClosedError');
  assert.equal(closedStored.reason.name, 'QueueClosedError');
  assert.equal(lab.starts('x') + lab.starts('y') + lab.starts('z') + lab.starts('w'), 0);
});

scenario('regression: drain() resolves at once when idle and does not stop the queue', async () => {
  const { q, lab } = setup();
  const d = track(q.drain());
  await flush();
  assert.equal(d.status, 'fulfilled');
  const rec = track(q.add(lab.job('after')));
  await flush();
  lab.resolve('after', 1);
  await flush();
  assert.equal(rec.value, 1);
  assert.equal(q.stats().closed, false);
});

scenario('regression: drain() waits for queued, running and retrying tasks and for tasks added meanwhile', async () => {
  const { q, clock, lab } = setup({ concurrency: 1, retries: 1 });
  const recs = [track(q.add(lab.job('a'))), track(q.add(lab.job('b')))];
  await flush();
  const d = track(q.drain());
  lab.reject('a', new Error('a1'));
  await flush();
  recs.push(track(q.add(lab.job('c'))));
  lab.resolve('b');
  await clock.advance(100); // c runs; a, back from its backoff, waits in line
  assert.equal(d.status, 'pending');
  lab.resolve('c');
  await flush();
  assert.equal(lab.starts('a'), 2);
  assert.equal(d.status, 'pending');
  lab.resolve('a');
  await flush();
  assert.equal(d.status, 'fulfilled');
  for (const r of recs) assert.ok(r.status === 'fulfilled' && r.order < d.order);
});

scenario('regression: close() refuses new tasks with a QueueClosedError and runs nothing for them', async () => {
  const { QueueClosedError } = lib();
  const { q, lab } = setup();
  const closed = track(q.close());
  const late = track(q.add(lab.job('late')));
  await flush();
  assert.equal(closed.status, 'fulfilled');
  assert.ok(late.reason instanceof QueueClosedError);
  assert.equal(late.reason.name, 'QueueClosedError');
  assert.equal(lab.starts('late'), 0);
  assert.equal(q.stats().closed, true);
});

scenario('regression: after close(), accepted tasks still start and retry, and close() resolves after the last', async () => {
  const { q, clock, lab } = setup({ concurrency: 1, retries: 1 });
  const a = track(q.add(lab.job('a')));
  const b = track(q.add(lab.job('b')));
  await flush();
  const closed = track(q.close());
  lab.reject('a', new Error('a1'));
  await flush();
  assert.equal(lab.starts('b'), 1, 'queued b starts after close()');
  lab.resolve('b', 'b');
  await clock.advance(100);
  assert.equal(lab.starts('a'), 2, 'a is retried after close()');
  assert.equal(closed.status, 'pending');
  lab.resolve('a', 'a');
  await flush();
  assert.equal(closed.status, 'fulfilled');
  assert.ok(closed.order > a.order && closed.order > b.order);
});

scenario('regression: close() called twice resolves both times, together', async () => {
  const { q, lab } = setup();
  track(q.add(lab.job('a')));
  await flush();
  const one = track(q.close());
  const two = track(q.close());
  await flush();
  assert.equal(one.status, 'pending');
  assert.equal(two.status, 'pending');
  lab.resolve('a');
  await flush();
  assert.equal(one.status, 'fulfilled');
  assert.equal(two.status, 'fulfilled');
});

scenario('regression: stats() counts queued, running and retrying tasks', async () => {
  const { q, lab } = setup({ concurrency: 2, retries: 1 });
  track(q.add(lab.job('a')));
  track(q.add(lab.job('c')));
  track(q.add(lab.job('b')));
  track(q.add(lab.job('d')));
  await flush();
  lab.reject('c', new Error('c1'));
  await flush();
  assert.deepEqual(counts(q.stats()), { queued: 1, running: 2, retrying: 1, unsettled: 4, closed: false });
});

scenario('regression: a stored value expires on the injected clock', async () => {
  const clock = new FakeClock();
  const { createQueue } = lib();
  const q = createQueue({ clock, resultTtlMs: 1000, timeoutMs: 10 });
  const d = deferred();
  const rec = track(q.add(() => d.promise, { key: 'k' }));
  await flush();
  d.resolve('v');
  await flush();
  assert.equal(rec.value, 'v');
  await clock.advance(1000);
  let ran = 0;
  const again = track(q.add(() => ++ran, { key: 'k' }));
  await flush();
  assert.equal(again.value, 1);
});
