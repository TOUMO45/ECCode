# quayline semantics

This is the contract of quayline. Other teams build on exactly what it says, so a change to the code that
breaks a rule here is a bug, and a new behaviour needs a rule here first.

## 1. Words

- A **task** is what one accepted `add()` call creates. It runs its function one or more times; each run is
  an **attempt**.
- A task is always in one of four states:
  - **queued**: waiting for a slot;
  - **running**: one of its attempts holds a slot;
  - **retrying**: waiting for its backoff (section 5) before its next attempt;
  - **settled**: its promise has fulfilled or rejected. This is final.
- A task that is not settled is **unsettled**.
- The queue is **idle** when no task is unsettled.

## 2. Creating a queue

`createQueue(options)` (the same as `new WorkQueue(options)`). Every option is optional:

| Option | Default | Meaning |
|---|---|---|
| `concurrency` | `1` | integer >= 1: the most attempts that hold a slot at once |
| `timeoutMs` | `0` | finite number >= 0: the time limit of one attempt (section 4); `0` means no limit |
| `retries` | `0` | integer >= 0: how many more attempts a task makes after a failed first one |
| `backoff` | `{ initialMs: 100, factor: 2, maxMs: 30000 }` | the wait between attempts (section 5); each field is optional |
| `resultTtlMs` | `60000` | finite number >= 0: how long a keyed task's value is reused (section 8) |
| `clock` | the system clock | `{ now, setTimeout, clearTimeout }` (section 11) |

`backoff.initialMs` and `backoff.maxMs` are finite numbers >= 0, `backoff.factor` a finite number >= 1. An invalid
option makes `createQueue()` throw a `TypeError`.

## 3. Adding a task

`queue.add(fn, options)` returns a promise. `options` is optional:

| Option | Default | Meaning |
|---|---|---|
| `key` | none | a non-empty string: the idempotency key (section 8) |
| `priority` | `0` | a finite number: higher starts first (section 6) |
| `timeoutMs` | the queue's | as the queue option, for this task |
| `retries` | the queue's | as the queue option, for this task |
| `signal` | none | an `AbortSignal` that cancels the task (section 7) |
| `group` | none | a non-empty string: tasks of one group never run at the same time (section 12) |

- If `fn` is not a function, or an option is invalid, `add()` throws a `TypeError` and does nothing else.
  Leaving an option out, or passing `undefined`, means its default.
  Options it does not know are ignored.
- Otherwise `add()` decides, in this order:
  1. the queue is closed (section 9): the promise rejects with a `QueueClosedError`;
  2. `key` is in flight, or has a stored value (section 8): no task is created, see section 8;
  3. `signal` is already aborted: the promise rejects with an `AbortError` and `fn` is never called;
  4. otherwise a new task is queued.
- The function is called as `fn({ signal, attempt, key })`: `signal` is an `AbortSignal` for this attempt only,
  `attempt` is the attempt's number (1 for the first), `key` is the task's key or `undefined`. It may return a
  value or a promise, or throw. A throw counts as a rejection.
- The promise settles exactly once. It fulfils with the value of the attempt that succeeded. It rejects with the
  error of the last attempt (a `TimeoutError` if that attempt timed out), or with an `AbortError` if the task
  was cancelled.

## 4. Slots and timeouts

- At most `concurrency` attempts hold a slot at once.
- An attempt holds its slot from the moment its function is called until the attempt ends. An attempt ends
  when the first of these happens:
  - the promise its function returned settles (or the function throws);
  - it times out;
  - its task is cancelled (section 7).
- When an attempt times out or is cancelled, at that moment its signal is aborted and its slot is freed, even if
  the function ignores its signal and never settles. Whatever the function's promise does later is ignored: it
  frees no slot, settles nothing and starts no retry.
- With `timeoutMs` > 0, an attempt that has not ended `timeoutMs` after its function was called times out (when
  the clock's timer for it runs, see section 11). It fails with a `TimeoutError`, which is also the reason of its
  aborted signal.
- A task that is retrying holds no slot.

## 5. Retries and backoff

- A task makes at most `1 + retries` attempts. An attempt fails when its function throws or rejects, or when it
  times out.
- After failed attempt `n`, if the task has attempts left, it waits
  `min(maxMs, initialMs * factor ** (n - 1))` ms (so 100, 200, 400, ... with the defaults), then it is queued
  again **at its old place** in line (section 6).
- If its last attempt fails, the task's promise rejects with that attempt's error.
- A cancelled task is never retried.

## 6. Order

- Whenever a slot is free and tasks are queued, the queue starts the first queued task in line: the highest
  priority first; among equal priorities, the one whose `add()` call came first. A task queued again for a retry
  keeps the place its `add()` call gave it.
- The queue never calls a function synchronously inside `add()`, inside a cancellation, or at the end of another
  attempt: it starts tasks in a microtask. So all `add()` calls made in one synchronous block are put in line
  before the first of them starts.

## 7. Cancellation

When the `signal` given to `add()` aborts while the task is unsettled, the task is cancelled. Its promise
rejects at once with an `AbortError` whose `reason` is the signal's reason, and:

- a queued task leaves the line, and its function is never called;
- a retrying task drops its backoff, and its function is never called again;
- a running task's attempt ends at once (section 4): its signal is aborted, with the `AbortError` as reason, and
  its slot is freed.

A cancelled task never starts again, and it is never retried. Aborting the signal after the task settled does
nothing.

## 8. Idempotency keys

- A key is **in flight** while a task with that key is unsettled: from the `add()` call that created the task
  until the task settles, whether it is queued, running or retrying.
- `add()` with a key in flight creates no task: it returns a promise with the same outcome as the task in
  flight (the same value, or the same error). All its other options are ignored. In particular its `signal`
  cannot cancel that task, while the signal of the `add()` that created the task still can. So there is never
  more than one unsettled task per key, and its function runs once per attempt, however many callers wait for
  it.
- When a keyed task fulfils at time `t` (the clock's `now()`), its value is stored. Until `t + resultTtlMs`
  (while `now() < t + resultTtlMs`), `add()` with that key creates no task and fulfils with that value. From
  `t + resultTtlMs` on, `add()` with that key creates a new task.
- A keyed task that rejects (an error, a timeout or a cancellation) stores nothing: the next `add()` with its
  key creates a new task.
- With `resultTtlMs: 0` nothing is stored.

## 9. drain() and close()

- `drain()` returns a promise that resolves the next time the queue is idle, at once if it is idle now. Tasks
  added before that moment are waited for too. It never rejects and does not stop the queue.
- `close()` stops the queue from accepting tasks: every later `add()` rejects with a `QueueClosedError`, even
  with a key that is in flight or has a stored value. The tasks it already accepted carry on as before: queued
  tasks start, and retries happen. `close()` returns a promise that resolves when the queue is idle, that is
  after the promise of the last accepted task has settled. Calling `close()` again returns a promise that
  resolves at the same time.
- Neither waits for a function whose attempt timed out or was cancelled (section 4).

## 10. stats()

`queue.stats()` returns `{ queued, running, retrying, unsettled, closed }`:

- `queued`, `running`, `retrying`: how many tasks are in each state (for `running`, that is how many attempts
  hold a slot);
- `unsettled`: how many tasks are unsettled, so always `queued + running + retrying`;
- `closed`: whether `close()` was called.

## 11. The clock

- The queue reads the time with `clock.now()` and sets every timer it needs with `clock.setTimeout(callback,
  ms)` and `clock.clearTimeout(handle)`: attempt timeouts, retry backoffs, and the expiry of stored values. It
  uses no other timer. The default is `Date.now` with the global timers; tests pass a manual clock.
- Like Node's timers, the clock's timers may run late. When a callback runs, `now()` may already be past its
  due time, and other work (`add()` calls, settlements, other timers) may have happened in between. Every rule
  of this document holds whatever the delay.

## 12. Groups

- Tasks with the same `group` never run at the same time: at any moment, at most one attempt of the tasks of a
  group holds a slot.
- A group is **busy** while one of its tasks' attempts holds a slot: from the call of the function until the
  attempt ends (section 4: it settles, it times out, or its task is cancelled). A retrying task does not keep its
  group busy.
- Whenever a slot is free, the queue starts the first queued task in line (section 6) whose group is not busy.
  A task whose group is busy keeps its place in line, but it does not hold up the tasks behind it.
- Tasks without a group are not affected by groups.
- An `add()` call that joins a task in flight through its key (section 8) ignores its group, as it ignores its
  other options.
- A `group` that is not a non-empty string makes `add()` throw a `TypeError` (section 3).
