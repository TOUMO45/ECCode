# joinform rules

This file is the contract of the sign-up check. Where the code and this file disagree, this file is right.

The sign-up form has four fields: `email`, `username`, `password` and `birth`.
`validateSignup(form, { today, taken })` checks a form. `today` is the day of the check, written `YYYY-MM-DD`,
and `taken` is the list of usernames already in use.

- For a good form it answers `{ ok: true, value: { email, username, birth } }`, with the email and the username
  cleaned as below.
- Otherwise it answers `{ ok: false, errors }`, with one error `{ field, code }` for each field that is wrong.
  The errors are always listed in this order: email, username, password, birth.

## email

- It is cleaned first: the whitespace around it (spaces, tabs, line breaks) is removed (people paste
  addresses), then it is written in lower case.
- Then it must be a local part, `@` and a domain. The local part has one or more letters, digits, or the signs
  `.` `_` `%` `+` `-`. The domain has two or more labels of letters, digits and `-`, joined by dots, and its
  last label has two or more letters. Example: `ann+news@mail.example.com`. Otherwise the code is `invalid`.

## username

- It is cleaned first: the whitespace around it is removed, and each run of whitespace inside becomes one space.
- Then it must be 3 to 20 characters long, start with a letter, and hold only letters, digits, spaces, `_` and
  `-`. Otherwise the code is `invalid`.
- A username is taken if it is in `taken`, whatever the case of its letters: "anna" is taken when "Anna" is.
  The code is `taken`.

## password

- It is not cleaned.
- It needs at least 8 characters (code `too_short`), at least one digit (code `no_digit`) and at least one
  letter (code `no_letter`). Only the first of these problems, in this order, is reported.

## birth

- It must be a real day written `YYYY-MM-DD`. Otherwise the code is `invalid`.
- The person must be 18 or older on `today`. Otherwise the code is `too_young`.
- Age is counted in whole years, and it goes up on the birthday itself: a person is 18 on their 18th birthday.
  A person born on 29 February has their birthday on 1 March in years without a 29 February.
- Days are calendar days, with no time and no time zone.

## Helpers

`index.js` also exports the helpers that `validateSignup` is built from. Each follows the rules above.

- `normEmail(s)` and `normName(s)` give the email and the username, cleaned as above.
- `isEmail(s)` is true for a cleaned email of the shape above, and false otherwise.
- `passwordProblem(s)` gives the code of the password's first problem, as above, or `null` if it has none.
- `isDay(s)` is true for a real day written `YYYY-MM-DD`, and false otherwise.
- `ageOn(birth, today)` gives the age in whole years, counted as above, on the day `today` of a person born on
  the day `birth` (both written `YYYY-MM-DD`).
- `isTaken(name, taken)` is true if `name` is in the list `taken`, whatever the case of its letters.
