# wb-express: a held-out full-stack chain from Web-Bench

Ten chain items built from Web-Bench's `projects/expressjs`
(https://github.com/bytedance/web-bench, commit in `_toolchain/web-bench-commit.txt`,
Apache-2.0, see `LICENSE-web-bench.md`). The app is a shopping mall: Express, Pug pages,
SQLite, JWT auth in a cookie, validation, per-user authorization. Items 1-10 are Web-Bench's
tasks 1-10 (5 easy, 5 moderate), in order, on one repository.

Why this suite: none of its tests were written by us, none of ECCode's rules were written
from it, and it covers what the pantry and planner suites do not: server-rendered pages
checked in a real browser, forms, cookies, login, and access control.

- Each item's prompt is Web-Bench's task text after a short preamble that says how the app
  runs (the same facts Web-Bench's own `scripts/init-db.js` and `scripts/dev.js` encode).
- Hidden checks: `node .bench-hidden/check.js <n>` runs Web-Bench's own Playwright tests for
  task n (target); `node .bench-hidden/check.js 1-<n-1>` runs all earlier tasks' tests
  (regression). The check starts the app the way Web-Bench does, on a free port, with its
  SQLite file outside the app.
- Changes from Web-Bench: the Playwright config reads the app directory, port and database
  file from the check; `scripts/dev.js` keeps a `DB_HOST` it is given; the test utilities'
  `workspace:*` dependencies are replaced by the toolchain's.

Setup once: `cd runner/suites/wb-express/_toolchain && npm install` (Playwright's test runner
at the version of the installed Chromium, Web-Bench's test utilities, sqlite3, jose).

Validated: Web-Bench's reference solution (`reference/`) passes all 39 tests of tasks 1-10;
the starting fixture passes none.

Regenerate the items: `node runner/suites/wb-express/make-items.js <web-bench>/projects/expressjs 10`.
