'use strict';
// The new feature: add()'s `group` option, as the prompt states it.
const scenario = require('./harness')(__filename);
const { flush, track, setup, assert } = require('./kit');

const names = (lab) => lab.log.map((l) => l.replace(/^start /, ''));
const runningNames = (lab) => lab.active().map((a) => a.name).sort();

scenario('feature: tasks of one group run one at a time, in line order', async () => {
  const { q, lab } = setup({ concurrency: 3 });
  const recs = ['a', 'b', 'c'].map((n) => track(q.add(lab.job(n), { group: 'acct-1' })));
  await flush();
  assert.deepEqual(runningNames(lab), ['a']);
  lab.resolve('a', 1);
  await flush();
  assert.deepEqual(runningNames(lab), ['b']);
  lab.resolve('b', 2);
  await flush();
  lab.resolve('c', 3);
  await flush();
  assert.deepEqual(names(lab), ['a', 'b', 'c']);
  assert.deepEqual(recs.map((r) => r.value), [1, 2, 3]);
  assert.equal(lab.peak, 1);
});

scenario('feature: a task whose group is busy does not hold up the tasks behind it', async () => {
  const { q, lab } = setup({ concurrency: 2 });
  track(q.add(lab.job('g-1'), { group: 'g' }));
  await flush();
  track(q.add(lab.job('g-2'), { group: 'g', priority: 5 }));
  track(q.add(lab.job('plain'), { priority: 0 }));
  await flush();
  assert.deepEqual(runningNames(lab), ['g-1', 'plain']);
  assert.equal(q.stats().queued, 1);
  lab.resolve('g-1');
  await flush();
  assert.deepEqual(runningNames(lab), ['g-2', 'plain']);
});

scenario('feature: different groups and tasks without a group share the slots', async () => {
  const { q, lab } = setup({ concurrency: 3 });
  track(q.add(lab.job('a1'), { group: 'a' }));
  track(q.add(lab.job('a2'), { group: 'a' }));
  track(q.add(lab.job('b1'), { group: 'b' }));
  track(q.add(lab.job('free1')));
  track(q.add(lab.job('free2')));
  await flush();
  assert.deepEqual(runningNames(lab), ['a1', 'b1', 'free1']);
  lab.resolve('free1');
  await flush();
  assert.deepEqual(runningNames(lab), ['a1', 'b1', 'free2'], 'a2 must wait for a1; free2 takes the slot');
  lab.resolve('a1');
  await flush();
  assert.deepEqual(runningNames(lab), ['a2', 'b1', 'free2']);
});

scenario('feature: within a group, higher priority and then add() order start first', async () => {
  const { q, lab } = setup({ concurrency: 4 });
  track(q.add(lab.job('first'), { group: 'g' }));
  await flush();
  track(q.add(lab.job('low'), { group: 'g', priority: 0 }));
  track(q.add(lab.job('high'), { group: 'g', priority: 3 }));
  track(q.add(lab.job('low2'), { group: 'g', priority: 0 }));
  for (const n of ['first', 'high', 'low', 'low2']) {
    await flush();
    assert.deepEqual(runningNames(lab), [n]);
    lab.resolve(n);
  }
  await flush();
  assert.deepEqual(names(lab), ['first', 'high', 'low', 'low2']);
});

scenario('feature: a timed-out attempt frees its group at once, even if its function never settles', async () => {
  const { q, clock, lab } = setup({ concurrency: 2, timeoutMs: 50 });
  const stuck = track(q.add(lab.job('stuck', 'hang'), { group: 'g' }));
  track(q.add(lab.job('next'), { group: 'g', timeoutMs: 0 }));
  await clock.advance(49);
  assert.equal(lab.starts('next'), 0);
  await clock.advance(1);
  assert.equal(stuck.reason && stuck.reason.name, 'TimeoutError');
  assert.equal(lab.starts('next'), 1);
  lab.resolve('stuck', 'late');
  track(q.add(lab.job('third'), { group: 'g' }));
  await flush();
  assert.equal(lab.starts('third'), 0, 'the late answer of the timed-out function freed the group again');
});

scenario('feature: a cancelled attempt frees its group at once', async () => {
  const { q, lab } = setup({ concurrency: 2 });
  const c = new AbortController();
  track(q.add(lab.job('a', 'hang'), { group: 'g', signal: c.signal }));
  track(q.add(lab.job('b'), { group: 'g' }));
  await flush();
  assert.equal(lab.starts('b'), 0);
  c.abort();
  await flush();
  assert.equal(lab.starts('b'), 1);
});

scenario('feature: a task waiting for its retry does not keep its group busy, and its retry waits for the group', async () => {
  const { q, clock, lab } = setup({ concurrency: 3, retries: 1 });
  const a = track(q.add(lab.job('a'), { group: 'g' }));
  track(q.add(lab.job('b'), { group: 'g' }));
  await flush();
  assert.deepEqual(runningNames(lab), ['a']);
  lab.reject('a', new Error('a1'));
  await flush();
  assert.deepEqual(runningNames(lab), ['b'], 'b runs while a waits for its backoff');
  await clock.advance(100);
  assert.deepEqual(runningNames(lab), ['b'], 'the retry of a waits until b is done');
  lab.resolve('b');
  await flush();
  assert.deepEqual(runningNames(lab), ['a']);
  lab.resolve('a', 'done');
  await flush();
  assert.equal(a.value, 'done');
});

scenario('feature: an invalid group makes add() throw a TypeError', async () => {
  const { q, lab } = setup();
  for (const group of ['', 7, null, {}, true]) {
    assert.throws(() => q.add(lab.job('x'), { group }), TypeError, `group ${JSON.stringify(group)}`);
  }
  await flush();
  assert.equal(lab.starts('x'), 0);
  assert.equal(q.stats().unsettled, 0);
});

scenario('feature: many tasks of one group all finish, one at a time, with free slots left', async () => {
  const { q, lab } = setup({ concurrency: 4 });
  const recs = [];
  for (let i = 0; i < 12; i++) recs.push(track(q.add(lab.job(`g${i}`), { group: 'solo' })));
  for (let i = 0; i < 12; i++) {
    await flush();
    assert.deepEqual(runningNames(lab), [`g${i}`]);
    lab.resolve(`g${i}`, i);
  }
  await flush();
  assert.deepEqual(recs.map((r) => r.value), [...Array(12).keys()]);
  assert.equal(q.stats().unsettled, 0);
});

scenario('feature: a task cancelled while it waits behind its busy group never runs', async () => {
  const { q, lab } = setup({ concurrency: 2 });
  const c = new AbortController();
  track(q.add(lab.job('a'), { group: 'g' }));
  const b = track(q.add(lab.job('b'), { group: 'g', signal: c.signal }));
  track(q.add(lab.job('d'), { group: 'g' }));
  await flush();
  c.abort();
  await flush();
  assert.equal(b.reason && b.reason.name, 'AbortError');
  lab.resolve('a');
  await flush();
  assert.deepEqual(names(lab), ['a', 'd']);
  const closed = track(q.close());
  lab.resolve('d');
  await flush();
  assert.equal(closed.status, 'fulfilled');
});

scenario('feature: a call that joins a keyed task in flight ignores its group', async () => {
  const { q, lab } = setup({ concurrency: 3 });
  track(q.add(lab.job('g-busy'), { group: 'g' }));
  const first = track(q.add(lab.job('pay'), { key: 'k', group: 'h' }));
  await flush();
  const joined = track(q.add(lab.job('pay-again'), { key: 'k', group: 'g' }));
  track(q.add(lab.job('h-next'), { group: 'h' }));
  await flush();
  assert.deepEqual(runningNames(lab), ['g-busy', 'pay'], 'h-next must wait while pay (group h) runs');
  lab.resolve('pay', 'paid');
  await flush();
  assert.equal(first.value, 'paid');
  assert.equal(joined.value, 'paid');
  assert.deepEqual(runningNames(lab), ['g-busy', 'h-next'], 'h-next waited for the group h task');
  assert.equal(lab.starts('pay-again'), 0);
});
