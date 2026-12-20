# joinform

Checks the sign-up form of a web shop before an account is made. The web layer calls `validateSignup` and shows
the errors next to the fields, in the order they come.

```js
const { validateSignup } = require('joinform');

validateSignup(
  { email: 'ann@example.com', username: 'Ann', password: 'correct9horse', birth: '1990-04-20' },
  { today: '2026-12-20', taken: ['bob'] },
);
// { ok: true, value: { email: 'ann@example.com', username: 'Ann', birth: '1990-04-20' } }
```

`docs/RULES.md` is the contract: how each field is cleaned and checked, and the error codes.

- `src/signup.js`: the whole form
- `src/fields.js`: checks for single fields
- `src/normalize.js`: cleaning of the text people type

Run the tests with `npm test`.
