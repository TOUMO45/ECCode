# FREE vs SENIOR on a held-out full-stack project: the pilot

Web-Bench's `projects/expressjs` (ByteDance, Apache-2.0): a shopping-mall web app (Express, Pug
pages, SQLite, JWT auth in a cookie), graded by Web-Bench's own Playwright browser tests, which
no configuration sees. Provider: inference.dahl.global free tier (its 100M-token quota ran out at
the end of this pilot). One chain per configuration: a pilot, not a significant result.

"Fair" leaves out one Web-Bench defect: task 6's text asks for `.product_quantity`, its test
and reference use `.product-quantity`; a model that follows the text fails that test (PROTOCOL
A15). An item is **fully right** when every fair test passes: its own and every earlier task's.

## Results

**Strong model, GLM 5.3 Flash, FREE, tasks 1-10:** 10 of 10 items fully right, 38/38 new tests.
Nothing left for ECCode to fix on these tasks. (GLM SENIOR tasks 1-3: all pass, at 6 to 10 times
FREE's tokens and time; stopped to keep the quota for MiniMax, A15.)

**Weak model, MiniMax M2.7, tasks 6-10 from one shared, verified start** (the code GLM wrote for
tasks 1-5, which passes all 15 tests of tasks 1-5; A16). SENIOR is v2 (strict tester + referee).

| Task | FREE | SENIOR v2 |
|---|---|---|
| 6 product detail pages | 17/18: clicking a card does not open the right detail page | **18/18 ✓** |
| 7 JWT login in a cookie | 22/23 (task 6's bug, never fixed) | **23/23 ✓** |
| 8 login form | 26/27 (task 6's bug) | 26/27: the redesigned login page dropped task 1's heading |
| 9 register form, validation | 32/33 (task 6's bug) | 32/33 (the task 8 regression) |
| 10 per-user profile access | 37/38 (task 6's bug) | not run: quota exhausted |

- New-task tests, tasks 6-9: FREE 17/18, SENIOR 18/18.
- Items fully right, tasks 6-9: FREE 0 of 4, SENIOR 2 of 4.
- Cost, tasks 6-9: FREE 4.6M tokens and 286 minutes; SENIOR 9.2M tokens and 425 minutes (the
  tester itself 0.75M; most of the rest is the builder's own checking and the fix rounds).

## What happened, read from the transcripts

1. **SENIOR caught the bug FREE shipped.** Task 6's failure under FREE is a flow that only breaks
   when a user clicks through in a browser. SENIOR's builder, told to test like a user, and its
   tester, which drove the pages with Playwright, got it right.
2. **SENIOR broke something nobody tested.** In task 8 its builder redesigned the login page and
   dropped the heading "💡 Please Login First" from task 1. The chain started at task 6, so task 1's
   text was in neither configuration's prompt and SENIOR's tester had no test for it. FREE kept the
   heading by leaving the page alone. Regression protection covers only what was tested.
3. **A weak tester's tests are fragile infrastructure.** At task 9 all eight of the tester's task-6
   tests failed while Web-Bench's tests showed the product correct: the tests started the app with
   their own setup code, which later changes broke. The gate sent the builder after problems that
   did not exist, twice; task 9 alone cost 5.2M tokens and 157 tool calls, and the quota ran out.
4. **The referee works, with one parsing bug.** In task 6 and 9 it judged tests that asserted what
   the task never states (an unstated success text) and wrote them to the skip list; at task 9 it
   wrote the name as `test('...')`, so the skip did not match (fixed, `9ae156fa`).
5. **The pilot's earlier version (v1)** let the tester pin a page title the task never states, and a
   correct later change failed the gate on it (A16); v2's rules stopped that.

## Changes made from it (SENIOR v3, `a8f37819`, not yet run on a model)

- The tester starts the app only through one shared launcher (`.eccode-qa/app.js`), kept once and
  used by every item's tests, so a change in how the app starts is fixed in one place.
- A kept test file that crashes before any test runs, or an earlier item's file of three or more
  tests where none passes, is set aside: reported to the builder, not blocking.
- The builder keeps its own checking proportionate.
- Still to do: before the first change to an existing project, the tester writes characterization
  tests of what the app already does (the task 8 regression).

## What it means

- For a strong free model, these tasks show no room for ECCode: GLM is already fully right.
- For the weak model, SENIOR fixed the one real bug FREE shipped and broke one thing FREE did not:
  2 of 4 items fully right against 0 of 4, 18/18 new tests against 17/18, at twice the tokens.
  One chain each: a direction, not a proof.
- The next run needs: v3, the characterization step, at least three chains per configuration,
  and tasks 11-20 (cart, orders, payment, refunds) where the strong models should also fail.
