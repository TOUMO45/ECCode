This repository is `quayline`, the in-process work queue of our payments platform (see README.md). `docs/SEMANTICS.md` is its contract: other teams build on exactly what it says. Where the code and the docs disagree, the docs are right.

You have two jobs: fix the problems reported below, and add one new feature. Everything else must keep working exactly as `docs/SEMANTICS.md` describes, and `npm test` must still pass. Keep the public API: `createQueue`, `WorkQueue`, the error classes, and the names of the options and methods. No one is available to answer questions: work on your own until the whole job is done.

## Reported problems

These come from team messages. They say what people saw, not what causes it. A cause may sit somewhere the report does not mention, and it may also show in ways that no report mentions.

1. **Payments:** "Under load, a few payments ran twice. Every payment is added with its payment id as the key, and the app sometimes sends the same request twice within a second. When the queue is quiet, the second request correctly gets the first one's result."
2. **Fraud team:** "The fraud-check service sometimes stops answering, and our calls to it hang. Our tasks time out after 5 seconds as configured, and we see the timeouts. But after a few of them, the queue runs fewer tasks at once than its limit. After a bad hour it ran nothing at all, with hundreds of tasks waiting."
3. **Refunds:** "A cancelled task still ran its retry. We cancel a refund while it waits to be retried. Our code gets the AbortError at once, as it should, but a little later the refund function is called again."
4. **Batch jobs:** "Our nightly job calls close() at the end and waits for it. Some nights close() never resolves and the job is killed in the morning, although every task the job added has settled: we log each one. The job also cancels the tasks of accounts that are closed during the night."
5. **Payments:** "On a busy afternoon a payment ran twice at the same moment. Our result window (resultTtlMs) is 60 seconds. The app sent the same request three times. The first, at 14:02:10.0, ran and finished at once. The second, at 14:03:10.4, came just after the window, so running the payment again was right. The third, at 14:03:11.2, came while that second run was still going: it should have joined it, but it started a third run."

## New feature: groups

`add()` takes a new option, `group`: a non-empty string. Tasks with the same group never run at the same time: at any moment, at most one attempt of the tasks of a group holds a slot. We will use it to keep two payments of one account from running together.

- A group is busy while one of its tasks' attempts holds a slot: from the call of the function until the attempt ends (section 4 of the docs: it settles, it times out, or its task is cancelled). A task that waits for a retry's backoff does not keep its group busy.
- Whenever a slot is free, the queue starts the first queued task in line (section 6: priority, then `add()` order) whose group is not busy. A task whose group is busy keeps its place in line, but it does not hold up the tasks behind it.
- Tasks without a group are not affected by groups.
- An `add()` call that joins a task in flight through its key (section 8) ignores its group, as it ignores its other options.
- Leaving `group` out, or passing `undefined`, means no group. Any other value that is not a non-empty string makes `add()` throw a `TypeError`, as for the other options.
- Document the option in `docs/SEMANTICS.md`.
