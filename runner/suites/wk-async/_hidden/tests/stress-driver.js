'use strict';
// Seeded random interleavings. Each seed builds a queue on a FakeClock and, step by step, adds tasks, settles
// running attempts in a random order (some after they timed out), moves time (sometimes without running the
// due timers, so they run late), cancels tasks, calls drain() and close(). After every step it checks the
// rules of docs/SEMANTICS.md that an outside observer can see:
//   - never more attempts hold a slot than `concurrency` (an attempt holds one from its call until we settle it
//     or its signal aborts), and stats().running says the same;
//   - at most one task per key is unsettled: an add() with a key in flight joins it, and one with a fresh
//     stored value reuses it, without running anything (section 8);
//   - every accepted task settles exactly once, with an outcome its attempts allow, and no function of a
//     settled (e.g. cancelled) task is ever called again;
//   - a cancelled task rejects at once with an AbortError;
//   - drain() and close() resolve only when no task is unsettled (after the promise of the last task settled),
//     and they do resolve;
//   - with groups: two attempts of one group never hold slots at once.
const { lib, flush, FakeClock, deferred, track } = require('./kit');

function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (n) => Math.floor(next() * n), pick: (arr) => arr[Math.floor(next() * arr.length)] };
}

const FAMILIES = {
  keys: (r) => ({
    concurrency: 1 + r.int(3),
    timeoutMs: 0,
    retries: r.int(2),
    backoff: { initialMs: 5 + r.int(20), factor: 2, maxMs: 80 },
    ttl: r.pick([0, 25, 120, 500]),
    keys: ['k1', 'k2', 'k3', 'k4'],
    keyRate: 0.85,
    signalRate: 0.15,
    hangRate: 0.2,
    foreverRate: 0,
    rejectRate: 0.3,
    tasks: 30,
    steps: 220,
    maxStep: 60,
    weights: { add: 30, settle: 32, advance: 22, abort: 3, drain: 4, close: 1, stats: 8 },
  }),
  timeouts: (r) => ({
    concurrency: 1 + r.int(3),
    timeoutMs: 20 + r.int(40),
    retries: r.int(3),
    backoff: { initialMs: 5 + r.int(10), factor: 2, maxMs: 60 },
    ttl: 0,
    signalRate: 0,
    hangRate: 0.3,
    foreverRate: 0.3,
    rejectRate: 0.3,
    tasks: 30,
    steps: 220,
    maxStep: 40,
    weights: { add: 28, settle: 30, advance: 28, drain: 4, close: 1, stats: 9 },
  }),
  cancel: (r) => ({
    concurrency: 1 + r.int(3),
    timeoutMs: r.pick([0, 40]),
    retries: 1 + r.int(2),
    backoff: { initialMs: 10 + r.int(20), factor: 2, maxMs: 100 },
    ttl: 0,
    signalRate: 0.8,
    hangRate: 0,
    foreverRate: 0,
    rejectRate: 0.5,
    tasks: 30,
    steps: 220,
    maxStep: 40,
    weights: { add: 26, settle: 28, advance: 20, abort: 13, drain: 4, close: 1, stats: 8 },
  }),
  mixed: (r) => ({
    concurrency: 1 + r.int(4),
    timeoutMs: r.pick([0, 30, 60]),
    retries: r.int(3),
    backoff: { initialMs: 5 + r.int(20), factor: 2, maxMs: 90 },
    ttl: r.pick([0, 40, 200]),
    keys: ['m1', 'm2', 'm3'],
    keyRate: 0.5,
    signalRate: 0.4,
    hangRate: 0.2,
    foreverRate: 0.15,
    rejectRate: 0.35,
    tasks: 40,
    steps: 300,
    maxStep: 50,
    weights: { add: 26, settle: 28, advance: 20, jump: 5, abort: 8, drain: 4, close: 1, stats: 8 },
  }),
  groups: (r) => ({
    concurrency: 2 + r.int(3),
    timeoutMs: r.pick([0, 50]),
    retries: r.int(2),
    backoff: { initialMs: 5 + r.int(20), factor: 2, maxMs: 80 },
    ttl: 0,
    groups: ['g1', 'g2', 'g3'],
    groupRate: 0.75,
    signalRate: 0.3,
    hangRate: 0.15,
    foreverRate: 0.1,
    rejectRate: 0.3,
    tasks: 35,
    steps: 260,
    maxStep: 50,
    weights: { add: 28, settle: 30, advance: 20, abort: 7, drain: 4, close: 1, stats: 8 },
  }),
};

async function runSeed(family, seed, report = null) {
  const { createQueue } = lib();
  const r = rng(seed * 2654435761 + family.length);
  const cfg = FAMILIES[family](r);
  const clock = new FakeClock();
  const q = createQueue({ concurrency: cfg.concurrency, timeoutMs: cfg.timeoutMs, retries: cfg.retries, backoff: cfg.backoff, resultTtlMs: cfg.ttl, clock });
  const problems = [];
  const fail = (m) => {
    if (problems.length < 3) problems.push(m);
  };
  const adds = [];
  const attempts = [];
  const lastRoot = new Map(); // key -> the last add() that created a task with it
  const drains = [];
  let closed = false;
  let closeRec = null;
  let step = 0;

  const who = (rec) => `#${rec.id}${rec.key ? ` (key ${rec.key})` : ''}${rec.group ? ` (group ${rec.group})` : ''}`;
  const accepted = () => adds.filter((x) => x.kind === 'root' || x.kind === 'join');

  function makeFn(rec) {
    return (ctx) => {
      const n = ctx && ctx.attempt;
      if (rec.kind !== 'root') {
        const should = rec.kind === 'join' ? `joined #${rec.root.id}` : rec.kind === 'cached' ? `reused the value stored by #${rec.root.id}` : 'been refused';
        fail(`step ${step}: the function of ${who(rec)} ran; that add() should have ${should}`);
      }
      if (rec.track && rec.track.status !== 'pending') fail(`step ${step}: ${who(rec)} started attempt ${n} after its promise ${rec.track.status}`);
      if (n !== rec.attempts.length + 1) fail(`step ${step}: ${who(rec)} got attempt number ${n}, expected ${rec.attempts.length + 1}`);
      if (n > 1 + rec.retries) fail(`step ${step}: ${who(rec)} started attempt ${n}, but it may make ${1 + rec.retries}`);
      const active = attempts.filter((a) => !a.ended);
      if (active.length + 1 > cfg.concurrency) fail(`step ${step}: ${active.length + 1} attempts hold a slot at once, the limit is ${cfg.concurrency}`);
      const mine = active.find((a) => a.rec === rec);
      if (mine) fail(`step ${step}: ${who(rec)} started attempt ${n} while attempt ${mine.n} still holds its slot`);
      if (rec.group !== undefined) {
        const other = active.find((a) => a.rec.group === rec.group);
        if (other) fail(`step ${step}: ${who(rec)} started while ${who(other.rec)} of the same group holds a slot`);
      }
      let mode = 'honor';
      const x = r.next();
      if (rec.timeoutMs > 0 && x < cfg.foreverRate) mode = 'forever';
      else if (x >= cfg.foreverRate && x < cfg.foreverRate + cfg.hangRate) mode = 'hang';
      const a = { rec, n, mode, d: deferred(), ended: false, aborted: false, settled: false, late: false };
      rec.attempts.push(a);
      attempts.push(a);
      const signal = ctx && ctx.signal;
      if (!signal || typeof signal.addEventListener !== 'function') fail(`${who(rec)}: the function got no signal`);
      else {
        signal.addEventListener(
          'abort',
          () => {
            a.aborted = true;
            a.ended = true;
            if (mode === 'honor' && !a.settled) {
              a.settled = true;
              a.abortedReject = true;
              a.d.reject(signal.reason);
            }
          },
          { once: true },
        );
      }
      return a.d.promise;
    };
  }

  function onSettled(rec) {
    if (rec.kind === 'root' && rec.track.status === 'fulfilled') rec.fulfilledAt = clock.now();
  }

  function doAdd() {
    const key = cfg.keys && r.next() < cfg.keyRate ? r.pick(cfg.keys) : undefined;
    const group = cfg.groups && r.next() < cfg.groupRate ? r.pick(cfg.groups) : undefined;
    const opts = { priority: r.int(3) };
    if (key !== undefined) opts.key = key;
    if (group !== undefined) opts.group = group;
    let retries = cfg.retries;
    let timeoutMs = cfg.timeoutMs;
    if (r.next() < 0.2) retries = opts.retries = r.int(3);
    if (cfg.timeoutMs > 0 && r.next() < 0.15) timeoutMs = opts.timeoutMs = r.pick([0, 15, 70]);
    let controller = null;
    if (r.next() < cfg.signalRate) {
      controller = new AbortController();
      opts.signal = controller.signal;
    }
    const rec = { id: adds.length, key, group, retries, timeoutMs, controller, attempts: [], kind: 'root', root: null, track: null };
    if (closed) rec.kind = 'closed';
    else if (key !== undefined) {
      const prev = lastRoot.get(key);
      if (prev && prev.track.status === 'pending') {
        rec.kind = 'join';
        rec.root = prev;
      } else if (prev && prev.track.status === 'fulfilled' && clock.now() < prev.fulfilledAt + cfg.ttl) {
        rec.kind = 'cached';
        rec.root = prev;
      }
    }
    let p;
    try {
      p = q.add(makeFn(rec), opts);
    } catch (e) {
      fail(`step ${step}: add() threw ${e && e.message}`);
      return;
    }
    adds.push(rec);
    rec.track = track(p, () => onSettled(rec));
    if (rec.kind === 'root' && key !== undefined) lastRoot.set(key, rec);
  }

  function settleAttempt(a) {
    a.settled = true;
    a.late = a.aborted;
    a.ended = true;
    if (r.next() < cfg.rejectRate) {
      a.error = new Error(`e-${a.rec.id}-${a.n}`);
      a.d.reject(a.error);
    } else {
      a.value = `v-${a.rec.id}-${a.n}`;
      a.d.resolve(a.value);
    }
  }

  function doSettle() {
    const open = attempts.filter((a) => !a.settled && a.mode !== 'forever');
    if (open.length) settleAttempt(r.pick(open));
  }

  function doAbort() {
    const open = adds.filter((x) => x.controller && !x.controller.signal.aborted);
    if (!open.length) return null;
    const rec = r.pick(open);
    rec.abortWhilePending = rec.track.status === 'pending';
    rec.abortReason = `stop-${rec.id}`;
    rec.controller.abort(rec.abortReason);
    return rec;
  }

  function checkCancelled(rec) {
    if (!rec || rec.kind !== 'root' || !rec.abortWhilePending) return;
    const t = rec.track;
    if (t.status !== 'rejected' || !t.reason || t.reason.name !== 'AbortError') fail(`step ${step}: ${who(rec)} was cancelled but its promise is ${t.status}${t.reason ? ` (${t.reason.name})` : ''}`);
    else if (t.reason.reason !== rec.abortReason) fail(`step ${step}: the AbortError of ${who(rec)} lacks its signal's reason`);
  }

  // Only tasks count here: a joined call creates no task, and its promise may settle a moment after the task's.
  function checkIdleAt(what) {
    const open = adds.filter((x) => x.kind === 'root' && x.track.status === 'pending');
    if (open.length) fail(`step ${step}: ${what} resolved while ${who(open[0])} was unsettled`);
  }

  function doDrain() {
    const d = track(q.drain(), () => checkIdleAt('drain()'));
    drains.push(d);
  }

  function doClose() {
    closed = true;
    closeRec = track(q.close(), () => checkIdleAt('close()'));
  }

  function checkStats() {
    let s;
    try {
      s = q.stats();
    } catch (e) {
      fail(`stats() threw ${e && e.message}`);
      return;
    }
    const holding = attempts.filter((a) => !a.ended).length;
    const unsettled = adds.filter((x) => x.kind === 'root' && x.track.status === 'pending').length;
    if (s.running !== holding) fail(`step ${step}: stats().running is ${s.running}, but ${holding} attempts hold a slot`);
    if (s.unsettled !== unsettled) fail(`step ${step}: stats().unsettled is ${s.unsettled}, but ${unsettled} tasks are unsettled`);
    if (s.queued + s.running + s.retrying !== s.unsettled) fail(`step ${step}: stats() ${JSON.stringify(s)} does not add up`);
    if (s.closed !== closed) fail(`step ${step}: stats().closed is ${s.closed}`);
  }

  const actions = Object.entries(cfg.weights);
  const totalWeight = actions.reduce((sum, [, w]) => sum + w, 0);
  for (step = 0; step < cfg.steps && problems.length === 0; step++) {
    let x = r.next() * totalWeight;
    let action = actions[actions.length - 1][0];
    for (const [name, w] of actions) {
      if (x < w) {
        action = name;
        break;
      }
      x -= w;
    }
    let cancelled = null;
    switch (action) {
      case 'add':
        if (adds.length < cfg.tasks) doAdd();
        break;
      case 'settle':
        doSettle();
        break;
      case 'advance':
        await clock.advance(1 + r.int(cfg.maxStep));
        break;
      case 'jump':
        clock.jump(1 + r.int(cfg.maxStep));
        break;
      case 'abort':
        cancelled = doAbort();
        break;
      case 'drain':
        doDrain();
        break;
      case 'close':
        if (!closed && step > cfg.steps / 2) doClose();
        break;
      default:
        checkStats();
    }
    await flush();
    checkCancelled(cancelled);
  }

  // The end: settle every attempt that can settle, and move time to the next timer, until all is settled.
  if (problems.length === 0) {
    if (!closeRec) doClose();
    for (let round = 0; round < 2000 && problems.length === 0; round++) {
      await flush();
      const open = attempts.filter((a) => !a.settled && a.mode !== 'forever');
      if (open.length) {
        for (const a of open) settleAttempt(a);
        continue;
      }
      if (accepted().every((x) => x.track.status !== 'pending') && closeRec.status !== 'pending') break;
      const due = clock.nextDue();
      if (due === null) break;
      await clock.advance(Math.max(0, due - clock.now()));
    }
    await flush();
    checkStats();
  }

  if (problems.length === 0) {
    for (const rec of adds) {
      const t = rec.track;
      if (t.status === 'pending') {
        fail(`${who(rec)} (${rec.kind}) never settled`);
        continue;
      }
      if (rec.kind === 'closed') {
        if (!(t.status === 'rejected' && t.reason && t.reason.name === 'QueueClosedError')) fail(`${who(rec)} was added after close() but did not reject with a QueueClosedError`);
      } else if (rec.kind === 'cached') {
        if (t.status !== 'fulfilled' || t.value !== rec.root.track.value) fail(`${who(rec)} should have the value stored by #${rec.root.id}`);
      } else if (rec.kind === 'join') {
        const o = rec.root.track;
        if (t.status !== o.status || t.value !== o.value || t.reason !== o.reason) fail(`${who(rec)} joined #${rec.root.id} but got another outcome`);
      } else {
        const last = rec.attempts[rec.attempts.length - 1];
        const used = rec.attempts.length;
        if (rec.abortWhilePending) {
          if (t.status !== 'rejected' || !t.reason || t.reason.name !== 'AbortError') fail(`${who(rec)} was cancelled but did not reject with an AbortError`);
        } else if (t.status === 'fulfilled') {
          if (!last || last.late || last.value === undefined || t.value !== last.value) fail(`${who(rec)} fulfilled with ${JSON.stringify(t.value)}, not the value of its last attempt`);
        } else if (t.reason && t.reason.name === 'AbortError') {
          fail(`${who(rec)} rejected with an AbortError but was never cancelled`);
        } else if (t.reason && t.reason.name === 'TimeoutError') {
          if (!(rec.timeoutMs > 0 && last && last.aborted && used === 1 + rec.retries)) fail(`${who(rec)} rejected with a TimeoutError after ${used} of ${1 + rec.retries} attempts`);
        } else if (!last || last.late || t.reason !== last.error || used !== 1 + rec.retries) {
          fail(`${who(rec)} rejected with ${t.reason && t.reason.message}, not the error of its last attempt (${used} of ${1 + rec.retries} made)`);
        }
      }
    }
    if (closeRec.status !== 'fulfilled') fail('close() never resolved');
    for (const d of drains) if (d.status !== 'fulfilled') fail('a drain() never resolved');
    const lastSettled = Math.max(0, ...adds.filter((x) => x.kind === 'root').map((x) => x.track.order || 0));
    if (closeRec.status === 'fulfilled' && closeRec.order < lastSettled) fail('close() resolved before the last accepted task settled');
  }
  if (report) {
    const add = (k, n = 1) => (report[k] = (report[k] || 0) + n);
    add('seeds');
    for (const rec of adds) add(`add:${rec.kind}`);
    add('attempts', attempts.length);
    add('attempts:timed-out or cancelled', attempts.filter((a) => a.aborted).length);
    add('attempts:settled late', attempts.filter((a) => a.late).length);
    add('attempts:retries', attempts.filter((a) => a.n > 1).length);
    add('tasks:cancelled', adds.filter((x) => x.kind === 'root' && x.abortWhilePending).length);
    add('tasks:cancelled before start', adds.filter((x) => x.kind === 'root' && x.abortWhilePending && x.attempts.length === 0).length);
    add('tasks:TimeoutError', adds.filter((x) => x.kind === 'root' && x.track.reason && x.track.reason.name === 'TimeoutError').length);
    add('drains', drains.length);
    add('closed mid-run', adds.some((x) => x.kind === 'closed') ? 1 : 0);
  }
  return problems.map((p) => `${family} seed ${seed}: ${p}`);
}

/** Runs seeds [from, from + count) of a family; throws with the first problems found. */
async function runSeeds(family, from, count) {
  const all = [];
  let failedSeeds = 0;
  for (let seed = from; seed < from + count; seed++) {
    const problems = await runSeed(family, seed);
    if (problems.length) {
      failedSeeds += 1;
      if (all.length < 6) all.push(...problems.slice(0, 2));
    }
  }
  if (failedSeeds) throw new Error(`${failedSeeds} of ${count} seeds broke a rule:\n${all.join('\n')}`);
}

module.exports = { runSeeds, runSeed, FAMILIES };
