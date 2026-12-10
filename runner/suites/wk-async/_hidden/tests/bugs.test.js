'use strict';
// The five reported problems. Each test checks a rule of docs/SEMANTICS.md that the report breaks.
const scenario = require('./harness')(__filename);
const { flush, track, setup, assert } = require('./kit');

const names = (lab) => lab.log.map((l) => l.replace(/^start /, ''));

// Report 1: "under load, a few payments ran twice" (section 8: a key is in flight from add(), queued too).

scenario('bug 1: an add() with the key of a queued task joins it instead of running again', async () => {
  const { q, lab } = setup({ concurrency: 1 });
  track(q.add(lab.job('blocker')));
  await flush();
  const first = track(q.add(lab.job('pay'), { key: 'pay-1' }));
  await flush();
  const second = track(q.add(lab.job('pay-again'), { key: 'pay-1' }));
  lab.resolve('blocker');
  await flush();
  assert.equal(lab.starts('pay'), 1);
  lab.resolve('pay', 'receipt');
  await flush();
  assert.equal(lab.starts('pay-again'), 0, 'the payment ran twice');
  assert.equal(first.value, 'receipt');
  assert.equal(second.value, 'receipt');
});

scenario('bug 1: many add() calls with one key in the same moment run its function once', async () => {
  const { q, lab } = setup({ concurrency: 3 });
  const recs = [];
  for (let i = 0; i < 5; i++) recs.push(track(q.add(lab.job(`p${i}`), { key: 'pay-2' })));
  await flush();
  assert.equal(lab.attempts.length, 1, `${lab.attempts.length} functions ran for one key`);
  lab.attempts[0].ended = true;
  lab.attempts[0].d.resolve('once');
  await flush();
  for (const r of recs) assert.equal(r.value, 'once');
});

scenario('bug 1: callers that joined a queued task get its error too', async () => {
  const { q, lab } = setup({ concurrency: 1 });
  track(q.add(lab.job('blocker')));
  await flush();
  const first = track(q.add(lab.job('a'), { key: 'k' }));
  const second = track(q.add(lab.job('b'), { key: 'k' }));
  lab.resolve('blocker');
  await flush();
  assert.equal(lab.starts('b'), 0, 'the second add() ran its own function');
  const err = new Error('card declined');
  lab.reject('a', err);
  await flush();
  assert.equal(first.reason, err);
  assert.equal(second.reason, err);
});

scenario('bug 1: the signal of the add() that created a queued keyed task cancels it for those who joined', async () => {
  const { q, lab } = setup({ concurrency: 1 });
  track(q.add(lab.job('blocker')));
  await flush();
  const c = new AbortController();
  const first = track(q.add(lab.job('a'), { key: 'k', signal: c.signal }));
  const second = track(q.add(lab.job('b'), { key: 'k' }));
  await flush();
  c.abort('customer left');
  await flush();
  assert.equal(first.reason && first.reason.name, 'AbortError');
  assert.equal(second.status, 'rejected', 'the caller that joined still waits');
  assert.equal(second.reason, first.reason);
  lab.resolve('blocker');
  await flush();
  assert.equal(lab.starts('a') + lab.starts('b'), 0);
});

scenario('bug 1: an add() that joins a queued task does not change its place in line', async () => {
  const { q, lab } = setup({ concurrency: 1 });
  track(q.add(lab.job('blocker')));
  await flush();
  track(q.add(lab.job('k-low'), { key: 'k', priority: 0 }));
  track(q.add(lab.job('x'), { priority: 1 }));
  track(q.add(lab.job('k-high'), { key: 'k', priority: 5 }));
  for (const name of ['blocker', 'x']) {
    await flush();
    lab.resolve(name);
  }
  await flush();
  assert.deepEqual(names(lab), ['blocker', 'x', 'k-low']);
});

scenario('bug 1: one unsettled task per key, also in stats()', async () => {
  const { q, lab } = setup({ concurrency: 1 });
  track(q.add(lab.job('blocker')));
  await flush();
  for (let i = 0; i < 3; i++) track(q.add(lab.job(`k${i}`), { key: 'k' }));
  await flush();
  const s = q.stats();
  assert.equal(s.queued, 1);
  assert.equal(s.unsettled, 2);
});

// Report 2: "after some timeouts the queue runs fewer tasks at once" (section 4: a timed-out attempt frees its
// slot at that moment, even if its function never settles, and only once).

scenario('bug 2: a timed-out attempt frees its slot at once, even if its function never settles', async () => {
  const { q, clock, lab } = setup({ concurrency: 2, timeoutMs: 100 });
  const hung = [track(q.add(lab.job('h1', 'hang'))), track(q.add(lab.job('h2', 'hang')))];
  track(q.add(lab.job('q1'), { timeoutMs: 0 }));
  track(q.add(lab.job('q2'), { timeoutMs: 0 }));
  await clock.advance(100);
  for (const h of hung) assert.equal(h.reason && h.reason.name, 'TimeoutError');
  assert.equal(lab.starts('q1'), 1);
  assert.equal(lab.starts('q2'), 1);
  assert.equal(q.stats().running, 2);
});

scenario('bug 2: a retry after a timeout runs although the timed-out function still hangs', async () => {
  const { q, clock, lab, t0 } = setup({ concurrency: 1, timeoutMs: 50, retries: 1 });
  let calls = 0;
  const hangThenAnswer = lab.job('t', 'hang', { onStart: () => calls++ });
  const rec = track(q.add(hangThenAnswer));
  await clock.advance(150);
  assert.equal(calls, 2, 'the retry did not start');
  assert.equal(lab.last('t').at - t0, 150);
  lab.resolve('t', 'second try');
  await flush();
  assert.equal(rec.value, 'second try');
});

scenario('bug 2: stats().running drops the moment an attempt times out', async () => {
  const { q, clock, lab } = setup({ concurrency: 3, timeoutMs: 30 });
  for (let i = 0; i < 3; i++) track(q.add(lab.job(`h${i}`, 'hang')));
  await clock.advance(29);
  assert.equal(q.stats().running, 3);
  await clock.advance(1);
  assert.equal(q.stats().running, 0);
  assert.equal(q.stats().unsettled, 0);
});

scenario('bug 2: a late fulfilment of a timed-out function does not free a second slot', async () => {
  const { q, clock, lab } = setup({ concurrency: 1, timeoutMs: 50 });
  track(q.add(lab.job('a', 'hang')));
  track(q.add(lab.job('b'), { timeoutMs: 0 }));
  track(q.add(lab.job('c'), { timeoutMs: 0 }));
  await clock.advance(50);
  assert.equal(lab.starts('b'), 1, 'b did not get the slot of the timed-out attempt');
  lab.resolve('a', 'too late');
  await flush();
  assert.equal(lab.starts('c'), 0, 'c started while b still runs: the slot was freed twice');
  assert.equal(q.stats().running, 1);
  lab.resolve('b');
  await flush();
  assert.equal(lab.starts('c'), 1);
});

scenario('bug 2: a late rejection of a timed-out function does not free a second slot', async () => {
  const { q, clock, lab } = setup({ concurrency: 2, timeoutMs: 50, retries: 1 });
  track(q.add(lab.job('a', 'hang')));
  track(q.add(lab.job('b'), { timeoutMs: 0 }));
  track(q.add(lab.job('c'), { timeoutMs: 0 }));
  track(q.add(lab.job('d'), { timeoutMs: 0 }));
  await clock.advance(50);
  assert.equal(lab.starts('c'), 1, 'c did not get the slot of the timed-out attempt');
  lab.reject('a', new Error('too late'));
  await flush();
  assert.equal(lab.starts('d'), 0, 'd started while b and c run: the slot was freed twice');
  assert.equal(q.stats().running, 2);
  await clock.advance(100);
  assert.equal(lab.starts('a'), 1, 'the late rejection must not count; the retry waits for a slot');
  assert.equal(q.stats().retrying + q.stats().queued, 2);
});

scenario('bug 2: a cancelled attempt frees its slot at once, even if its function ignores its signal', async () => {
  const { q, lab } = setup({ concurrency: 1 });
  const c = new AbortController();
  const a = track(q.add(lab.job('a', 'hang'), { signal: c.signal }));
  track(q.add(lab.job('b')));
  await flush();
  c.abort();
  await flush();
  assert.equal(a.reason && a.reason.name, 'AbortError');
  assert.equal(lab.starts('b'), 1);
  assert.equal(q.stats().running, 1);
});

scenario('bug 2: after many timeouts the queue still runs `concurrency` tasks at once', async () => {
  const { q, clock, lab } = setup({ concurrency: 3, timeoutMs: 20 });
  for (let i = 0; i < 9; i++) track(q.add(lab.job(`h${i}`, 'hang')));
  const quick = [];
  for (let i = 0; i < 12; i++) quick.push(track(q.add(lab.job(`q${i}`), { timeoutMs: 0 })));
  await clock.advance(60);
  for (let wave = 0; wave < 4; wave++) {
    const now = lab.active();
    assert.equal(now.length, 3, `wave ${wave}: ${now.length} quick tasks running`);
    assert.equal(q.stats().running, 3);
    for (const a of now) {
      a.ended = true;
      a.d.resolve(a.name);
    }
    await flush();
  }
  for (const r of quick) assert.equal(r.status, 'fulfilled');
});

// Report 3: "a cancelled task still ran its retry" (section 7: a retrying task drops its backoff and is never
// called again).

scenario('bug 3: a task cancelled during its backoff is never called again', async () => {
  const { q, clock, lab } = setup({ retries: 2 });
  const c = new AbortController();
  const rec = track(q.add(lab.job('refund'), { signal: c.signal }));
  await flush();
  lab.reject('refund', new Error('gateway busy'));
  await clock.advance(50);
  c.abort('order changed');
  await flush();
  assert.equal(rec.reason && rec.reason.name, 'AbortError');
  assert.equal(rec.reason.reason, 'order changed');
  await clock.advance(10000);
  assert.equal(lab.starts('refund'), 1);
  assert.equal(q.stats().unsettled, 0);
  assert.equal(q.stats().running, 0);
});

scenario('bug 3: a task cancelled during the backoff after a timeout is never called again', async () => {
  const { q, clock, lab } = setup({ retries: 3, timeoutMs: 40 });
  const c = new AbortController();
  const rec = track(q.add(lab.job('t'), { signal: c.signal }));
  await clock.advance(40);
  assert.equal(q.stats().retrying, 1);
  c.abort();
  await flush();
  assert.equal(rec.reason && rec.reason.name, 'AbortError');
  await clock.advance(10000);
  assert.equal(lab.starts('t'), 1);
});

scenario('bug 3: a task cancelled during its backoff takes no slot from the others', async () => {
  const { q, clock, lab } = setup({ concurrency: 1, retries: 1 });
  const c = new AbortController();
  track(q.add(lab.job('a'), { signal: c.signal }));
  await flush();
  lab.reject('a', new Error('a1'));
  await clock.advance(10);
  c.abort();
  track(q.add(lab.job('b')));
  track(q.add(lab.job('c')));
  await clock.advance(500);
  assert.deepEqual(names(lab), ['a', 'b']);
  lab.resolve('b');
  await flush();
  assert.deepEqual(names(lab), ['a', 'b', 'c']);
});

scenario('bug 3: after close() resolved, a task cancelled during its backoff does not run', async () => {
  const { q, clock, lab } = setup({ retries: 1 });
  const c = new AbortController();
  track(q.add(lab.job('a'), { signal: c.signal }));
  await flush();
  lab.reject('a', new Error('a1'));
  await flush();
  c.abort();
  const closed = track(q.close());
  await flush();
  assert.equal(closed.status, 'fulfilled');
  await clock.advance(1000);
  assert.equal(lab.starts('a'), 1);
  assert.equal(q.stats().running, 0);
});

scenario('bug 3: a keyed task cancelled during its backoff leaves the next task with its key alone', async () => {
  const { q, clock, lab } = setup({ concurrency: 2, retries: 1 });
  const c = new AbortController();
  track(q.add(lab.job('old'), { key: 'refund-7', signal: c.signal }));
  await flush();
  lab.reject('old', new Error('busy'));
  await clock.advance(10);
  c.abort();
  const fresh = track(q.add(lab.job('new'), { key: 'refund-7' }));
  await flush();
  lab.resolve('new', 'refunded');
  await clock.advance(1000);
  assert.equal(fresh.value, 'refunded');
  assert.equal(lab.starts('old'), 1, 'the cancelled task ran again');
  const reuse = track(q.add(lab.job('third'), { key: 'refund-7' }));
  await flush();
  assert.equal(reuse.value, 'refunded');
  assert.equal(lab.starts('third'), 0);
});

// Report 4: "close() sometimes never resolves" (sections 7 and 9: a cancelled task is settled, and close()
// resolves when every accepted task has settled).

scenario('bug 4: close() resolves when a queued task was cancelled before it started', async () => {
  const { q, lab } = setup({ concurrency: 1 });
  const a = track(q.add(lab.job('a')));
  const c = new AbortController();
  const b = track(q.add(lab.job('b'), { signal: c.signal }));
  await flush();
  c.abort();
  const closed = track(q.close());
  lab.resolve('a', 'a');
  await flush();
  assert.equal(b.reason && b.reason.name, 'AbortError');
  assert.equal(a.value, 'a');
  assert.equal(closed.status, 'fulfilled', 'close() never resolved');
  assert.ok(closed.order > a.order);
});

scenario('bug 4: drain() resolves when the last queued task is cancelled', async () => {
  const { q, lab } = setup({ concurrency: 1 });
  track(q.add(lab.job('a')));
  const c = new AbortController();
  track(q.add(lab.job('b'), { signal: c.signal }));
  await flush();
  const drained = track(q.drain());
  lab.resolve('a');
  await flush();
  assert.equal(lab.starts('b'), 1);
  lab.resolve('b');
  await flush();
  assert.equal(drained.status, 'fulfilled');
  const c2 = new AbortController();
  track(q.add(lab.job('x')));
  track(q.add(lab.job('y'), { signal: c2.signal }));
  await flush();
  const drained2 = track(q.drain());
  lab.resolve('x');
  c2.abort();
  await flush();
  assert.equal(lab.starts('y'), 0);
  assert.equal(drained2.status, 'fulfilled', 'drain() never resolved');
});

scenario('bug 4: stats() stops counting a task cancelled while queued', async () => {
  const { q, lab } = setup({ concurrency: 1 });
  track(q.add(lab.job('a')));
  const c = new AbortController();
  track(q.add(lab.job('b'), { signal: c.signal }));
  await flush();
  c.abort();
  await flush();
  const s = q.stats();
  assert.equal(s.queued, 0);
  assert.equal(s.unsettled, 1);
});

scenario('bug 4: close() resolves after cancelling many queued tasks with one controller', async () => {
  const { q, lab } = setup({ concurrency: 2 });
  const batch = new AbortController();
  const kept = [track(q.add(lab.job('r1'))), track(q.add(lab.job('r2')))];
  const dropped = [];
  for (let i = 0; i < 6; i++) dropped.push(track(q.add(lab.job(`d${i}`), { signal: batch.signal })));
  await flush();
  const closed = track(q.close());
  batch.abort('account closed');
  await flush();
  for (const d of dropped) assert.equal(d.reason && d.reason.reason, 'account closed');
  lab.resolve('r1');
  lab.resolve('r2');
  await flush();
  assert.ok(kept.every((k) => k.status === 'fulfilled'));
  assert.equal(closed.status, 'fulfilled', 'close() never resolved');
  assert.equal(q.stats().unsettled, 0);
});

// Report 5: "a payment ran twice at the same moment" just after the result window (sections 8 and 11: timers
// may run late; a stored value expires by now(), and one key has one unsettled task).

scenario('bug 5: the late expiry timer of an old value does not free the key of a newer task in flight', async () => {
  const { q, clock, lab } = setup({ concurrency: 4, resultTtlMs: 60000 });
  track(q.add(lab.job('first'), { key: 'pay-3' }));
  await flush();
  lab.resolve('first', 'r1');
  await flush();
  clock.jump(60000); // the window is over, but the busy process has not run the expiry timer yet
  const second = track(q.add(lab.job('second'), { key: 'pay-3' }));
  await flush();
  assert.equal(lab.starts('second'), 1);
  await clock.runDue(); // now the old timer runs, late
  const third = track(q.add(lab.job('third'), { key: 'pay-3' }));
  await flush();
  assert.equal(lab.starts('third'), 0, 'the third request ran while the second was still running');
  lab.resolve('second', 'r2');
  await flush();
  assert.equal(second.value, 'r2');
  assert.equal(third.value, 'r2');
});

scenario('bug 5: the late expiry timer of an old value does not drop a newer stored value', async () => {
  const { q, clock, lab } = setup({ resultTtlMs: 1000 });
  track(q.add(lab.job('first'), { key: 'k' }));
  await flush();
  lab.resolve('first', 'old');
  await flush();
  clock.jump(1000);
  track(q.add(lab.job('second'), { key: 'k' }));
  await flush();
  lab.resolve('second', 'new');
  await flush();
  await clock.runDue();
  await clock.advance(500);
  const reuse = track(q.add(lab.job('third'), { key: 'k' }));
  await flush();
  assert.equal(lab.starts('third'), 0, 'the newer value was dropped before its window ended');
  assert.equal(reuse.value, 'new');
});

scenario('bug 5: a caller who comes after the old timer ran joins the newer task and gets its error', async () => {
  const { q, clock, lab } = setup({ concurrency: 2, resultTtlMs: 300 });
  track(q.add(lab.job('first'), { key: 'k' }));
  await flush();
  lab.resolve('first', 'old');
  await clock.advance(299);
  clock.jump(5);
  const second = track(q.add(lab.job('second'), { key: 'k' }));
  await flush();
  await clock.runDue();
  const joined = track(q.add(lab.job('late'), { key: 'k' }));
  await flush();
  const err = new Error('gateway down');
  lab.reject('second', err);
  await flush();
  assert.equal(second.reason, err);
  assert.equal(joined.reason, err, 'the late caller did not join the task in flight');
  assert.equal(lab.starts('late'), 0);
});
