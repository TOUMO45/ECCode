This repository is `joinform`, the check of a web shop's sign-up form (see README.md). `docs/RULES.md` is its contract: where the code and RULES.md disagree, RULES.md is right.

Your job: fix the six problems reported below. Each report is a separate problem. Everything else must keep working as RULES.md describes. Keep the public API: the names that `index.js` exports, their arguments and their answers.

`npm test` shows some failures; it must pass when you are done.

No one is available to answer questions: work on your own until the whole job is done.

## Reported problems

The first two come from a code review. The other four come from team messages: they say what people saw, not what causes it, and the cause may sit in a different file from the one you would look at first.

1. `isEmail` rejects addresses with a plus sign, such as a+b@x.io.
2. `passwordProblem` says an 8-character password is too short.
3. **App team:** "The form shows the password error above the username error."
4. **Support:** "Two people signed up as 'Anna' and 'anna'."
5. **Support:** "People who paste their email address get 'invalid email'."
6. **Support:** "A customer was told she is too young on her 18th birthday."
