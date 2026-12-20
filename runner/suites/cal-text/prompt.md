This repository is `daynote`, the text and date helpers of our team diary and the weekly report built from it (see README.md). `docs/RULES.md` is its contract: where the code and RULES.md disagree, RULES.md is right.

Your job: fix the six problems reported below. Each report is a separate problem. Everything else must keep working as RULES.md describes. Keep the public API: the names that `index.js` exports, their arguments and their answers.

`npm test` shows some failures; it must pass when you are done.

No one is available to answer questions: work on your own until the whole job is done.

## Reported problems

The first two come from a code review. The other four come from team messages: they say what people saw, not what causes it, and the cause may sit in a different file from the one you would look at first.

1. `slugify` leaves a hyphen at the end: "Hello world!" gives "hello-world-".
2. `daysBetween('2026-01-01', '2026-01-02')` gives 2; it should give 1.
3. **Ops:** "In the weekly report, a day's entries are not in time order."
4. **Ops:** "Report lines wrap one word too early: a line that would be exactly 40 characters is cut."
5. **Ops:** "The report for the week of 2028-02-26 has no 29 February."
6. **Ops:** "Every day in the weekly report shows the wrong weekday name."
