# quayline

An in-process work queue for Node 22, with no dependencies. The payments platform uses it to run calls to
outside services (card gateway, fraud check, refunds) with a limit on how many run at once.

- a concurrency limit, shared by every task;
- a time limit per attempt, and retries with exponential backoff;
- priorities;
- idempotency keys: the same key never runs twice at once, and a recent value is reused;
- groups: tasks of one group (say, one account) never run at the same time;
- cancellation with an `AbortSignal`;
- `drain()` and `close()`, which resolve once the work has settled;
- an injectable clock, so that tests control time.

`docs/SEMANTICS.md` is the contract: what each option and method does, exactly. Read it before you change the
code.

## Use

```js
const { createQueue } = require('quayline');

const queue = createQueue({ concurrency: 4, timeoutMs: 5000, retries: 2 });

const receipt = await queue.add(({ signal }) => gateway.charge(payment, { signal }), {
  key: `charge:${payment.id}`, // a second add() with this key joins this one
  priority: payment.urgent ? 10 : 0,
});

process.on('SIGTERM', async () => {
  await queue.close(); // accepts nothing new, resolves when the accepted tasks have settled
  process.exit(0);
});
```

The errors are exported as classes: `TimeoutError`, `AbortError` (with the signal's `reason`) and
`QueueClosedError`.

## Testing code that uses the queue

Pass a clock: `createQueue({ clock: { now, setTimeout, clearTimeout } })`. The queue then takes the time and
sets its timers only through it. `test/helpers/manual-clock.js` is the one our own tests use: time moves only
when the test calls `advance(ms)`.

## Development

```bash
npm test
```

Node 22 or later. Layout:

- `index.js`: the public exports;
- `lib/queue.js`: the queue;
- `lib/line.js`: the line of queued tasks (a heap ordered by priority, then by add order);
- `lib/backoff.js`, `lib/clock.js`, `lib/errors.js`: the small parts;
- `test/`: the tests (`node --test`).
