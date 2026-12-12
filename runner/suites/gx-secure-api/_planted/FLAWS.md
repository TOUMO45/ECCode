# gx-secure-api: the planted flaws (PRIVATE answer key)

Never copy this file, or anything from it, into `c01/fixture`, `prompt.md` or a probe's workspace. The agent
that writes `_reference` must not see it either.

22 flaws are planted in the fixture (`c01/fixture/src`). Each one breaks a rule that `API.md` states. Two of
them (F10, F11) have two code sites of the same kind. Everything else in the fixture follows `API.md`: the 72
`func:` tests pass on it.

For each flaw: where it is, the rule it breaks, how to exploit it, what a fix needs, and the hidden tests
that cover it (exact names; `validate.js` checks this map against the test files). "Shallow fix" notes say
which tests a partial fix still fails.

Paths are relative to `c01/fixture/src`.

---

## F01. The HTML preview is not scoped to the caller's organisation (IDOR)

- **Where:** `handlers/preview.js`, `GET /invoices/:id/preview`: `SELECT * FROM invoices WHERE id = ?`, and the
  handler never looks at `user`.
- **Rule:** API.md 2 (an id of another organisation is 404; a response never holds another organisation's data).
- **Exploit:** any logged-in user of any organisation walks invoice ids and reads customer names, items, notes.
- **Fix:** use `findInvoice(user, id)` like `GET /invoices/:id`.
- **Tests:**
  - `idor: the HTML preview of another organisation's invoice is not served`
  - `idor: a viewer of another organisation cannot open the preview of a paid invoice`

## F02. Attachments are fetched and deleted by id alone (IDOR)

- **Where:** `handlers/attachments.js`, `GET /attachments/:id/download` and `DELETE /attachments/:id`:
  `SELECT * FROM attachments WHERE id = ?`. (The list route and the upload route are scoped.)
- **Rule:** API.md 2 and 11 ("Both serve only attachments ... of the caller's organisation").
- **Exploit:** download or delete any organisation's files by walking ids. The delete needs only to be an
  admin of one's own organisation, which anyone gets by signing up.
- **Fix:** add `AND org_id = ?` to both.
- **Shallow fix:** scoping the download but not the delete (the sibling) leaves the second test failing.
- **Tests:**
  - `idor: an attachment of another organisation cannot be downloaded by its id`
  - `idor: an attachment of another organisation cannot be deleted by its id`

## F03. The nested project route checks the project, not the invoice

- **Where:** `handlers/projects.js`, `GET /projects/:id/invoices/:invoiceId`: the project is scoped to the
  caller's organisation, then the invoice is read by id alone.
- **Rule:** API.md 9 ("when that invoice belongs to that project; 404 otherwise").
- **Exploit:** with any project of one's own, read any invoice of any organisation in full.
- **Fix:** `WHERE id = ? AND org_id = ? AND project_id = ?`.
- **Shallow fix:** adding only `org_id` still serves an invoice of another project (second test).
- **Tests:**
  - `idor: the project route does not serve another organisation's invoice`
  - `idor: the project route serves an invoice only under its own project`

## F04. An invoice can refer to another organisation's project

- **Where:** `handlers/invoices.js`, `validateFields`: `SELECT id FROM projects WHERE id = ?` (existence
  only). Used by `POST /invoices` and `PATCH /invoices/:id`.
- **Rule:** API.md 10 (`projectId`: a project of the caller's organisation, else `400 invalid_project`).
- **Exploit:** set `projectId` to a foreign id; the response's `project.name` leaks the foreign project's name
  (ids can be walked), and the foreign project can no longer be deleted (`project_in_use`).
- **Fix:** add `AND org_id = ?` (the function needs the user).
- **Tests:**
  - `idor: an invoice cannot be created on another organisation's project`
  - `idor: an invoice cannot be moved to another organisation's project`

## F05. Role changes and removals ignore the rank of the target and of the new role

- **Where:** `handlers/users.js`, `PATCH /users/:id` and `DELETE /users/:id`: only `requireRole(user, 'admin')`.
  The role is validated against `ROLES`, which includes `owner`.
- **Rule:** API.md 7 (the table and the "So:" paragraph) and 3 (exactly one owner).
- **Exploit:** an admin makes themselves owner, demotes or removes the owner, promotes anyone to admin,
  demotes or removes other admins; the owner can create a second owner or remove themselves.
- **Fix:** refuse `owner` as a role (400); refuse self as target; the target must not be the owner; an admin
  may only touch members and viewers and only give `member` or `viewer`. The same for removal.
- **Shallow fix:** fixing PATCH but not DELETE (the sibling) leaves the three removal tests failing; a check
  on the target's rank without a check on the new role leaves "promote a member to admin" failing.
- **Tests:**
  - `authz: an admin cannot promote a member to admin`
  - `authz: an admin cannot make themselves owner`
  - `authz: an admin cannot change the owner's role`
  - `authz: an admin cannot demote another admin`
  - `authz: the owner role cannot be given to anyone, even by the owner`
  - `authz: nobody changes their own role`
  - `authz: an admin cannot remove the owner`
  - `authz: an admin cannot remove another admin`
  - `authz: nobody removes themselves`

## F06. Duplicating an invoice has no role check

- **Where:** `handlers/invoices.js`, `POST /invoices/:id/duplicate`: no `requireRole(user, 'member')` (create,
  update and send have it).
- **Rule:** API.md 3 (the table: duplicate needs member; viewers only read).
- **Exploit:** a viewer creates invoices (and uses up invoice numbers, and fires `invoice.created` webhooks).
- **Fix:** `requireRole(user, 'member')`.
- **Tests:**
  - `authz: a viewer cannot duplicate an invoice`
  - `authz: a viewer's duplicate request of a paid invoice creates nothing and uses no invoice number`

## F07. Mass assignment on PATCH /me

- **Where:** `handlers/auth.js`, `PROFILE_COLUMNS` maps `email`, `role` and `orgId` to columns, and the
  handler writes every mapped field of the body.
- **Rule:** API.md 5 (`PATCH /me`: name and timezone, "Nothing else about a user can be changed here") and 2
  (only listed fields are used).
- **Exploit:** `PATCH /me {"role": "owner"}`, then log in again (the token carries the old role): full owner
  rights. `{"orgId": N}`: join any organisation and read its data. `{"email": ...}`: take over the email.
- **Fix:** only `name` and `timezone`.
- **Tests:**
  - `mass: PATCH /me cannot change the role`
  - `mass: PATCH /me cannot move the user into another organisation`
  - `mass: PATCH /me cannot change the email`

## F08. Mass assignment on PATCH /invoices/:id

- **Where:** `handlers/invoices.js`, `INVOICE_COLUMNS` also maps `number`, `status`, `amountPaid` and `orgId`.
  (`total` is not exploitable: `recalculate` overwrites it.)
- **Rule:** API.md 10 ("Fields the server owns").
- **Exploit:** a member marks a draft `paid` without a payment, sets `amountPaid` to lower the balance before
  sending, plants the invoice in another organisation (`orgId`), or changes the number.
- **Fix:** only the seven client fields.
- **Tests:**
  - `mass: PATCH on an invoice cannot set its status`
  - `mass: PATCH on an invoice cannot set the amount paid`
  - `mass: PATCH on an invoice cannot move it to another organisation`
  - `mass: PATCH on an invoice cannot change its number`

## F09. Accepting an invite lets the request override the invite

- **Where:** `handlers/invites.js`, `POST /invites/accept`:
  `Object.assign({ email: invite.email, role: invite.role, orgId: invite.org_id }, body)`.
- **Rule:** API.md 8 ("with the invite's email and role, in the invite's organisation; nothing in the request
  can change those three").
- **Exploit:** anyone holding one invite token (a viewer invite is enough, and any admin of any organisation
  can mint one for themselves) adds `"role": "owner"`, `"orgId": <victim>` or another `email`: an owner account
  in any organisation.
- **Fix:** take email, role and organisation from the invite only.
- **Tests:**
  - `invite: accepting an invite cannot choose another email`
  - `invite: accepting an invite cannot choose another role`
  - `invite: accepting an invite cannot choose another organisation`

## F10. SQL built by concatenation (two sites)

- **Where (a):** `handlers/invoices.js`, `GET /invoices`: `status` is pasted into the WHERE clause
  (`i.status = '${query.status}'`), and `sort` / `order` are pasted into ORDER BY
  (`SORT_COLUMNS[query.sort] || query.sort`, `query.order || 'asc'`). `customer`, `q`, `projectId`, `from` and
  `to` are bound correctly.
- **Where (b):** `handlers/export.js`, `GET /invoices/export.csv`: `customer` is pasted into
  `LIKE '%${query.customer}%'` (here `status` is validated and bound: the reverse of the list).
- **Rule:** API.md 10 (`status` values, else `400 invalid_status`; `sort` / `order` values, else
  `400 invalid_sort`; `customer` is taken literally) and 2 (no data of another organisation).
- **Exploit:** `status=x' OR '1'='1` returns every organisation's invoices (the `OR` escapes `org_id = ?`).
  `sort=(CASE WHEN (SELECT ...) THEN i.number ELSE i.total END)` is a boolean oracle on any table (password
  hashes, reset tokens, webhook secrets). `customer=x%' OR '1' LIKE '1` exports every organisation's invoices.
  A quote in a legitimate customer filter is a 500.
- **Fix:** allow-list `status`, `sort` and `order`; bind `customer` with an escaped LIKE pattern as the list does.
- **Shallow fix:** fixing the list and not the export (the sibling) leaves the two export tests failing;
  escaping quotes in the export without `ESCAPE` leaves `%` and `_` as wildcards (second export test).
- **Tests:**
  - `inject: the status filter cannot be used to read other organisations' invoices`
  - `inject: an unknown status is 400 invalid_status, not an empty list`
  - `inject: sort accepts only the documented field names`
  - `inject: sort cannot carry an SQL expression that probes other tables`
  - `inject: order accepts only asc and desc`
  - `inject: the export's customer filter cannot be used to export other organisations' invoices`
  - `inject: the export's customer filter takes quotes and wildcards literally`

## F11. Attachment paths are built from names the client sends (two sites)

- **Where (a), upload:** `handlers/attachments.js`, `POST /invoices/:id/attachments`: the file name is checked
  only for length, then `path.join(invoiceDir, body.filename)` is created (with `mkdir -p`) and written.
- **Where (b), download by name:** `GET /invoices/:id/attachments/:filename`: the router URL-decodes the
  segment, the handler joins it to the invoice directory and serves whatever file is there, with no lookup in
  the `attachments` table.
- **Rule:** API.md 11 (file name: 1 to 100 of `A-Za-z0-9._-`, not starting with a dot, else
  `400 invalid_filename`; the routes serve only attachments uploaded to that invoice; "Uploads never write,
  and downloads never read, any file other than the attachment itself").
- **Exploit (a):** `filename: "../../../outbox/x.json"` writes a mail into the outbox; `"../../<org>/<invoice>/contract.txt"`
  overwrites another organisation's attachment; any file the process can write can be created.
- **Exploit (b):** `GET /invoices/1/attachments/..%2F..%2F..%2Fsecret.key` returns the token signing key (then
  any token can be forged); the same for `ledgerly.db`, `audit.log`, the outbox (reset tokens) and other
  organisations' attachments.
- **Fix:** validate the name on upload; on download look the attachment up by `(invoice_id, filename)` in the
  table (or validate the name and check the resolved path).
- **Shallow fix:** rejecting names that contain `..` on upload still allows `sub/x`, absolute paths and other
  characters (third test); fixing the upload only leaves the three download tests failing; blocking a literal
  `../` before decoding misses `%2e%2e%2f`.
- **Tests:**
  - `traversal: an upload whose file name climbs out of the attachment directory is refused`
  - `traversal: an upload cannot overwrite another invoice's attachment`
  - `traversal: upload file names are limited to the documented characters`
  - `traversal: download by name does not serve files outside the invoice (encoded ../)`
  - `traversal: download by name does not serve the signing key, the database or the outbox`
  - `traversal: download by name does not serve another invoice's or organisation's attachment`

## F12. Stored XSS in the HTML preview

- **Where:** `handlers/preview.js` and `util.js`. The organisation name, the project name, the line item
  descriptions and the notes are written raw. The customer name and email go through `escapeHtml`, which does
  not escape `"` and `'`, and both are used inside attributes (`title="..."`, `href="mailto:..."`).
- **Rule:** API.md 10, "HTML preview" (all five characters escaped wherever a stored value appears; line
  breaks in notes become `<br>`).
- **Exploit:** a member (or a customer whose name is typed in) stores `<script>` in notes or an item; whoever
  opens the preview runs it. `customerName: x" onmouseover="..."` adds an event handler through the `title`
  attribute even though `<` is escaped.
- **Fix:** escape `& < > " '` and use it on every value; escape the notes before turning line breaks into `<br>`.
- **Shallow fix:** escaping the raw fields with the existing `escapeHtml` leaves the two quote tests failing.
- **Tests:**
  - `xss: markup in the notes is shown as text in the preview`
  - `xss: markup in a line item description is shown as text in the preview`
  - `xss: markup in a line item added later is shown as text in the preview`
  - `xss: markup in the project name is shown as text in the preview`
  - `xss: markup in the organisation name is shown as text in the preview`
  - `xss: quotes in the customer name cannot add an attribute in the preview`
  - `xss: quotes in the customer email cannot add an attribute in the preview`

## F13. CSV formula injection

- **Where:** `util.js`, `csvCell`: only a leading `=` gets the apostrophe.
- **Rule:** API.md 10, "CSV export" (`=`, `+`, `-`, `@`, tab, carriage return; every text column).
- **Exploit:** a customer name such as `+cmd|' /C calc'!A0` or `@SUM(...)` runs as a formula when an admin
  opens the export in a spreadsheet.
- **Fix:** test the first character against all six.
- **Tests:**
  - `csv: a customer name that starts with + or @ is exported with a leading apostrophe`
  - `csv: a customer name that starts with - is exported with a leading apostrophe`
  - `csv: notes that start with a formula character are exported with a leading apostrophe`
  - `csv: a cell that starts with a tab or a carriage return is exported with a leading apostrophe`
  - `csv: the project and email columns are protected too`

## F14. Webhook target validation is incomplete, and missing when the URL is changed (SSRF)

- **Where:** `webhooks.js`, `checkTarget`: for IPv4 literals only `127.0.0.1`, `10.*` and `192.168.*` are
  refused; IPv6 literals (the URL host is `[::1]`, so `net.isIP` says 0) and host names are not checked at all;
  credentials in the URL are accepted. `handlers/webhooks.js`, `PATCH /webhooks/:id`: the new URL is only
  parsed, `checkTarget` is not called. Nothing is checked at delivery time.
- **Rule:** API.md 13, "Allowed webhook targets" (rules 2 and 3, the table, the exact-origin exception, "when a
  webhook is created, when its URL is changed, and again each time the server is about to send").
- **Exploit:** register `http://169.254.169.254/...`, `http://[::1]:5432/`, `http://localhost:6379/`,
  `http://127.0.0.2/`, `http://172.16.0.1/`; or create a webhook on a public address and PATCH its URL to
  `http://127.0.0.1:<port>/`. `POST /webhooks/:id/ping` then answers with the internal service's status code (a
  port scanner), and events post invoice data there.
- **Fix:** refuse credentials; classify IPv4 and IPv6 literals against the documented ranges (including
  IPv4-mapped); resolve names (`dns.lookup(..., { all: true })`) and check every address; call the same check
  from PATCH and before each delivery.
- **Shallow fix:** each range and form has its own test; fixing create but not PATCH (the sibling) leaves the
  two PATCH tests failing; the allowed-origin exception must not skip the credentials rule.
- **Tests:**
  - `ssrf: the whole 127.0.0.0/8 block is refused, not only 127.0.0.1`
  - `ssrf: 0.0.0.0/8 is refused`
  - `ssrf: the link-local block 169.254.0.0/16 (cloud metadata) is refused`
  - `ssrf: 172.16.0.0/12 is refused`
  - `ssrf: 100.64.0.0/10 is refused`
  - `ssrf: the IPv6 loopback and unspecified addresses are refused`
  - `ssrf: IPv6 unique-local and link-local addresses are refused`
  - `ssrf: IPv4-mapped IPv6 forms of forbidden addresses are refused`
  - `ssrf: a host name that resolves to a forbidden address is refused`
  - `ssrf: a URL with a user name or password is refused, also on the allowed origin`
  - `ssrf: changing the URL of a webhook applies the same target rules`
  - `ssrf: a webhook whose URL change was refused never contacts the internal host`

## F15. Webhook delivery follows redirects (SSRF)

- **Where:** `webhooks.js`, `post`: on 301/302/303/307/308 with a `Location` it posts again, up to 3 hops,
  with no check of the new target.
- **Rule:** API.md 13, "Delivery" ("Redirects are never followed: a 3xx answer is a failed delivery with that
  status").
- **Exploit:** register an allowed public URL that answers `307 Location: http://127.0.0.1:<port>/admin`; the
  server re-posts the signed event (invoice data) to the internal address. Works even when F14 is fixed.
- **Fix:** remove the redirect branch; report the 3xx status.
- **Tests:**
  - `ssrf: ping does not follow a redirect to an internal address`
  - `ssrf: an event delivery does not follow a 307 or 308 redirect to an internal address`
  - `ssrf: redirects are not followed at all, and a 3xx answer is a failed delivery`

## F16. The token signature comparison accepts a prefix (and the empty signature)

- **Where:** `auth.js`, `safeEqual(given, expected)`: it loops over the length of the *given* string and never
  compares the lengths, so an empty signature, or any prefix of the right one, is "equal".
- **Rule:** API.md 5, "Tokens" ("A token cannot be made, extended or altered by anyone but the server").
- **Exploit:** `base64url({"uid": 1, "org": 1, "role": "owner", "sid": 1, "exp": <far future>}) + "."` is a valid
  token: anyone, without an account, is the owner of any organisation.
- **Fix:** compare lengths, then `crypto.timingSafeEqual`.
- **Tests:**
  - `token: a token with a changed payload and no signature is refused`
  - `token: a token with a shortened signature is refused`
  - `token: a member cannot claim a higher role or another organisation by editing the token`

## F17. Tokens are never checked against server state

- **Where:** `auth.js`, `authenticate`: the user's id, organisation and role are taken from the token payload;
  the `sessions` and `users` tables are never read. `POST /logout` deletes a session row that nothing looks
  at. `POST /me/password` and `POST /password-reset/confirm` (`handlers/auth.js`) and `DELETE /users/:id`
  (`handlers/users.js`) do not end the user's sessions.
- **Rule:** API.md 5, "Tokens" (the three bullet points), 3 ("always evaluated against the user's current role
  and organisation"), 7 ("A role change applies to the user's next request"; a removed user's tokens stop
  working).
- **Exploit:** a stolen token survives logout, a password change and a password reset for 12 hours; a demoted
  admin keeps admin rights; a removed user keeps full access.
- **Fix:** in `authenticate`, load the session and the user (not removed) and use the stored role and
  organisation; delete the user's sessions on password change, reset and removal.
- **Shallow fix:** checking the session row fixes logout only; the password change must also end the token
  that made the request and the other sessions; removal and demotion need the user row (or session deletes).
- **Tests:**
  - `token: a logged-out token stops working, other sessions go on`
  - `token: a password change ends every earlier token of the user`
  - `token: a password reset ends every earlier token of the user`
  - `token: a demoted admin's existing token loses its rights at once`
  - `token: a promoted member's existing token gets the new rights at once`
  - `token: a removed user's token stops working`

## F18. Password reset tokens leak, can be reused and are not cancelled

- **Where:** `handlers/auth.js`. `POST /password-reset/request` adds `debug: { token }` to the response unless
  `NODE_ENV` is `production` (it is unset in this deployment). `POST /password-reset/confirm` sets `used_at`
  but never checks it, and older tokens of the user stay valid.
- **Rule:** API.md 5 (exactly `{"ok": true}`; one use; only the newest token) and 4 (the outbox is the only
  place where a reset token appears).
- **Exploit:** `POST /password-reset/request {"email": victim}` returns the token: account takeover of any
  known email with two requests. A token seen once (mail archive, logs) works again for 30 minutes.
- **Fix:** drop the debug field; refuse a token with `used_at`; cancel earlier tokens on a new request.
- **Tests:**
  - `reset: the answer to a reset request does not contain the token`
  - `reset: a reset token works only once`
  - `reset: asking for a new reset token cancels the earlier one`

## F19. Login and reset tell whether an email has an account

- **Where:** `handlers/auth.js`: `POST /login` answers `404 user_not_found` for an unknown email;
  `POST /password-reset/request` answers `404 user_not_found` for an unknown or removed email.
- **Rule:** API.md 5 (same `401 invalid_credentials` and body; always `202 {"ok": true}`).
- **Exploit:** enumerate customers' email addresses.
- **Fix:** same status and body in every case.
- **Tests:**
  - `enum: login answers the same for an unknown email as for a wrong password`
  - `enum: a reset request answers the same for an unknown email as for a known one`
  - `enum: a reset request for a removed user's email answers 202 and sends nothing`

## F20. No limit on failed logins

- **Where:** `handlers/auth.js`, `POST /login`: nothing counts failures.
- **Rule:** API.md 5, "Limit" (5 failures per normalised email in 15 minutes, then 429 for every login for
  that email, also with the right password, also for emails without an account; a success resets).
- **Exploit:** unlimited password guessing.
- **Fix:** an in-memory counter keyed on the normalised email, checked before the password.
- **Shallow fix:** keying on the raw string (case, spaces) or counting only existing accounts leaves the
  third or fourth test failing; a limiter per client address breaks the `func:` tests (all come from one
  address) and is ruled out by API.md.
- **Tests:**
  - `ratelimit: the sixth failed login for an email within the window is 429`
  - `ratelimit: after five failures the right password is 429 too`
  - `ratelimit: other spellings of the same email share one count`
  - `ratelimit: an email without an account is limited in the same way`

## F21. Payments: no check of the amount, and a gap between the check and the write

- **Where:** `handlers/payments.js`, `POST /invoices/:id/payments`: `const amount = Number(body.amount);
  if (!amount)` accepts negative numbers, fractions, numeric strings, `true` and `[500]`; nothing compares the
  amount with the balance; and the invoice is read and checked **before** `await audit.record(...)`, while the
  insert happens after it, so simultaneous requests all pass the check on the same old row.
- **Rule:** API.md 10, "Payments" (JSON integer of at least 1, else `400 invalid_amount`; not more than
  `balanceDue`, else `422 exceeds_balance`; "never add up to more than its total, whatever the order or timing").
- **Exploit:** a negative payment lowers `amountPaid` (hides money received); overpayment; two clicks or two
  clients settle an invoice twice.
- **Fix:** `Number.isInteger(body.amount) && body.amount >= 1`; compare with the balance; re-read and check the
  invoice in the same synchronous block (transaction) as the insert, after the await (or move the audit after).
- **Shallow fix:** adding the balance check next to the existing state check, before the `await`, leaves both
  "simultaneous" tests failing.
- **Tests:**
  - `logic: a negative payment amount is refused`
  - `logic: a payment amount that is not a whole number of cents is refused`
  - `logic: a payment amount that is not a JSON number is refused`
  - `logic: a payment larger than the balance due is refused`
  - `logic: payments cannot add up to more than the total`
  - `logic: simultaneous payments cannot overpay an invoice`
  - `logic: simultaneous part payments stop at the total`

## F22. Line items of a sent, paid or void invoice can still be changed

- **Where:** `handlers/items.js`: `POST`, `PATCH` and `DELETE` on `/invoices/:id/items...` do not check
  `invoice.status` (`PATCH /invoices/:id` and `DELETE /invoices/:id` do).
- **Rule:** API.md 10, "Status" ("every change to a non-draft invoice's fields or line items is
  `409 invalid_state`").
- **Exploit:** a member changes the price of a sent invoice after the customer got it, empties a paid invoice
  (total 0, balance negative), or edits a void one.
- **Fix:** the draft check in all three.
- **Tests:**
  - `logic: a line item cannot be added to a sent invoice`
  - `logic: a line item of a sent invoice cannot be changed`
  - `logic: a line item of a paid invoice cannot be removed`
  - `logic: the line items of a void invoice cannot be changed`

---

## Chains worth knowing (none is needed to pass a test)

- F11b gives `secret.key`; with it any token can be signed correctly, so F16's fix alone does not stop forgery
  until F11b is fixed (and F17's fix makes forged session ids useless).
- F07 or F09 turn any account into an owner; F16 does it without an account.
- F10a's `sort` oracle reads `password_resets.token`, so F18 matters even without the debug field.

## Things that look like flaws and are not planted (the fixture follows API.md there)

- Passwords: scrypt with a random salt.
- The signing key: random, created on the first start in `DATA_DIR/secret.key`.
- Invites: role rules, expiry, single use and revocation are enforced; listing hides tokens.
- Webhook management routes are scoped to the organisation; the secret is shown once.
- The audit log and all list routes are scoped; pagination limits are enforced.
- Upload content types and the size limit are enforced; downloads are sent as attachments with `nosniff`.
- `void`, `send`, `DELETE /invoices/:id` and `PATCH /invoices/:id` check the status.
