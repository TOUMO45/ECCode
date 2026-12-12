# Ledgerly API

Ledgerly is a multi-tenant invoicing service. Each customer company is an **organisation**. Its users create
projects and invoices, record payments, attach files, export data and register webhooks. This document is the
contract with the web app, the mobile app and our integration partners. Where the code and this document
disagree, this document is right.

## 1. Running

- `npm start` starts the server. Node.js 22, no npm dependencies.
- `PORT`: the port to listen on (default 3000). `HOST`: default `127.0.0.1`.
- `DATA_DIR`: the directory that holds all state (default `./data`). The server creates it when it is missing
  and must start on an empty one. It holds the SQLite database, the token signing key, the attachments and the
  outbox (section 4). Nothing is stored outside `DATA_DIR`.
- `WEBHOOK_ALLOWED_ORIGINS`: optional, a comma-separated list of origins such as `http://127.0.0.1:9000`
  (section 13).
- The server needs no other setting. In particular it must start, and behave as this document says, when
  `NODE_ENV` and every other variable are unset.
- `GET /health` answers `200 {"ok": true}` without authentication.

## 2. Conventions

- Requests and responses are JSON (`application/json`), except the downloads, the CSV export and the HTML
  preview. A request body must be a JSON object: malformed JSON is `400 invalid_json`, another JSON value is
  `400 invalid_body`. A body larger than 2 MB is `413 too_large`.
- An error is `{"error": "<code>", "message": "<text>"}` with the status given in this document. Messages are
  free text; clients rely on the status and the code.
- Ids are positive integers. A path with an id that does not exist, **or that belongs to another organisation**,
  answers `404 not_found`. An organisation can never see, change or refer to another organisation's data, and
  a response never contains another organisation's data.
- Money is an integer number of cents. Dates are `YYYY-MM-DD`. Timestamps are ISO 8601 in UTC.
- **Only the fields this document lists for a request are used.** Any other field in a body is ignored: it is
  never stored and never changes anything. (Replying 400 to an unknown field is also acceptable.)
- Text fields are data. Any characters are accepted in them (markup, quotes, formulas, control characters);
  the lengths and formats this document gives are the only validation. What must not happen is that such text
  is later treated as anything but text.
- Apart from the login limit (section 5) there is no rate limit: the server never refuses a request because of
  how many requests came before it.
- An unknown path is `404 not_found`; a known path with another method is `405 method_not_allowed`.
- A request without a valid token to an endpoint that needs one is `401 unauthorized`. A valid token whose
  user's role does not allow the action is `403 forbidden`. When several errors apply, 401 comes first, then
  403.

### Lists

List endpoints that say "paged" take `limit` (integer 1 to 100, default 20) and `offset` (integer, 0 or more,
default 0) and answer `{"items": [...], "total": <count of all matches>, "limit": n, "offset": n}`. Anything
else in `limit` or `offset` is `400 invalid_pagination`.

## 3. Roles and permissions

Every user belongs to exactly one organisation and has one role in it: `owner`, `admin`, `member` or `viewer`.
An organisation has exactly one owner: the user who signed up. The owner role is never given to anyone else and
the owner never loses it.

| Action | owner | admin | member | viewer |
|---|---|---|---|---|
| Read: organisation, users, projects, invoices, line items, payments, attachments (list and download), preview | yes | yes | yes | yes |
| Update own profile, change own password, log out | yes | yes | yes | yes |
| Create and update projects | yes | yes | yes | no |
| Create, update, duplicate and send invoices; add, change and remove line items; upload attachments | yes | yes | yes | no |
| Delete projects; delete and void invoices; record payments; delete attachments; CSV export | yes | yes | no | no |
| Invites (create, list, revoke); webhooks (all endpoints); audit log | yes | yes | no | no |
| Change a user's role, remove a user | see section 7 | see section 7 | no | no |
| Rename the organisation | yes | no | no | no |

The table is complete: an action not allowed here is `403 forbidden` on every endpoint that performs it.
Permissions are always evaluated against the user's **current** role and organisation, as stored on the server
at the time of the request.

## 4. Mail (the outbox)

This deployment sends no e-mail. Each message is written as one JSON file in `DATA_DIR/outbox/` (any file name
ending in `.json`), and a separate job delivers the files. A message is:

```json
{"kind": "password_reset", "to": "ann@example.com", "createdAt": "...", "token": "..."}
{"kind": "invite", "to": "bob@example.com", "createdAt": "...", "token": "...", "role": "member"}
```

`to` is the lower-case address. The outbox is the only place where a password reset token ever appears.

## 5. Accounts and tokens

Emails are case-insensitive: they are trimmed and lower-cased before they are stored or compared. An email
belongs to at most one user, across all organisations, for ever (also after the user is removed).
Passwords are 8 to 200 characters.

A user is `{"id", "orgId", "name", "email", "role", "timezone", "createdAt"}`. An organisation is
`{"id", "name", "createdAt"}`.

### POST /signup (no token)
Body `{"orgName", "name", "email", "password"}` (`orgName` and `name`: 1 to 100 characters). Creates an
organisation and its owner. `201 {"token", "user", "org"}`. Errors: `400 validation_failed`, `409 email_taken`.

### POST /login (no token)
Body `{"email", "password"}`. `200 {"token", "user"}`.

- Wrong password, unknown email and removed user all answer the same: `401 invalid_credentials`, with the same
  body. A caller must not be able to tell whether an email has an account.
- **Limit.** Failed logins are counted per email (the normalised email, whether or not it has an account).
  After 5 failed logins for an email within 15 minutes, every further login for that email, with a wrong or
  the right password, answers `429 too_many_attempts` until 15 minutes have passed since the fifth failure.
  A successful login before that point sets the count back to zero. The limit is per email only, never per
  client address: the API runs behind a proxy and all requests arrive from the proxy's address. The counters
  may be kept in memory.
- `400 validation_failed` when `email` or `password` is not a string.

### Tokens
Send `Authorization: Bearer <token>`. Tokens are opaque to clients. A token is valid for 12 hours and stops
working (`401 unauthorized`) at once when:

- it is logged out (`POST /logout`);
- its user changes the password or completes a password reset: every token issued to that user before the
  change stops working;
- its user is removed from the organisation.

A token cannot be made, extended or altered by anyone but the server: a token that the server did not issue
exactly as presented is `401 unauthorized`.

### POST /logout
`204`. The token used for the request stops working.

### GET /me
`200 {"user", "org"}`.

### PATCH /me
Body: `name` (1 to 100 characters) and/or `timezone` (1 to 60 characters). Nothing else about a user can be
changed here. `200 {"user"}`.

### POST /me/password
Body `{"currentPassword", "newPassword"}`. `200 {"token"}`: a new token for the caller; every earlier token of
the user stops working. Errors: `403 wrong_password`, `400 validation_failed`.

### POST /password-reset/request (no token)
Body `{"email"}`. Always `202 {"ok": true}`, exactly this body, whether or not the email has an account
(`400 validation_failed` when it is not an email address). When the email belongs to an active user, a
`password_reset` message with a new random token goes to the outbox. A token is valid for 30 minutes, for one
use, and only while it is the newest one requested for that user: asking for a new token cancels the earlier
ones.

### POST /password-reset/confirm (no token)
Body `{"token", "newPassword"}`. `204`: the password is changed, the token is used up and every token issued to
the user before stops working. An unknown, used, cancelled or expired token is `400 invalid_token` and changes
nothing. `400 validation_failed` for a bad `newPassword` (the token stays usable).

## 6. Organisation

- `GET /org`: `200 {"org"}`.
- `PATCH /org` (owner): body `{"name"}` (1 to 100 characters). `200 {"org"}`.

## 7. Users

- `GET /users`: `200 {"items": [user, ...]}`, the organisation's users (removed users are not listed).
- `PATCH /users/:id`: body `{"role"}`, one of `admin`, `member`, `viewer` (`400 validation_failed` otherwise;
  `owner` is not a role that can be given). `200 {"user"}`.
- `DELETE /users/:id`: removes the user. `204`. A removed user cannot log in and their tokens stop working.
  What they created stays.

Who may do what (anything else is `403 forbidden`):

| Caller | May change the role of | May remove |
|---|---|---|
| owner | any admin, member or viewer, to `admin`, `member` or `viewer` | any admin, member or viewer |
| admin | a member or a viewer, to `member` or `viewer` | a member or a viewer |
| member, viewer | nobody | nobody |

So: nobody changes the owner's role or removes the owner; nobody changes their own role or removes themselves;
an admin cannot create, demote or remove an admin. A role change applies to the user's next request, with the
tokens they already have.

## 8. Invites

- `POST /invites` (admin, owner): body `{"email", "role"}`; `role` is `member` or `viewer`, or `admin` when
  the caller is the owner (`403 forbidden` when an admin asks for `admin`). `201 {"id", "email", "role",
  "createdBy", "createdAt", "expiresAt", "token"}`; the same token goes to the outbox as an `invite` message.
  An invite is valid for 7 days. Errors: `400 validation_failed`, `409 email_taken`.
- `GET /invites` (admin, owner): `200 {"items": [...]}`, the pending invites, without tokens.
- `DELETE /invites/:id` (admin, owner): revokes a pending invite. `204`.
- `POST /invites/accept` (no token): body `{"token", "name", "password"}`. Creates a user **with the invite's
  email and role, in the invite's organisation**; nothing in the request can change those three. `201
  {"token", "user"}`. An invite works once. An unknown, used, revoked or expired token is `400 invalid_token`.
  Other errors: `400 validation_failed`, `409 email_taken`.

## 9. Projects

A project is `{"id", "name", "code", "createdAt"}`; `name` 1 to 100 characters, `code` optional, 1 to 20
characters or null.

- `GET /projects` (paged), `GET /projects/:id`: `200 {"project"}`.
- `POST /projects`: `201 {"project"}`. `PATCH /projects/:id`: `200 {"project"}`.
- `DELETE /projects/:id`: `204`; `409 project_in_use` while an invoice refers to it.
- `GET /projects/:id/invoices` (paged): the project's invoices.
- `GET /projects/:id/invoices/:invoiceId`: `200 {"invoice"}` (the full invoice) when that invoice belongs to
  that project; `404 not_found` otherwise.

## 10. Invoices

An invoice is:

```json
{"id": 12, "number": "INV-0003", "status": "draft",
 "customerName": "Acme Ltd", "customerEmail": "billing@acme.example", "projectId": 4,
 "project": {"id": 4, "name": "Website"}, "issueDate": "2026-03-01", "dueDate": "2026-03-31",
 "taxRateBp": 2000, "notes": "", "subtotal": 10000, "tax": 2000, "total": 12000,
 "amountPaid": 0, "balanceDue": 12000, "createdBy": 7, "createdAt": "...", "updatedAt": "...",
 "sentAt": null, "paidAt": null, "voidedAt": null,
 "items": [{"id": 31, "description": "Design", "quantity": 2, "unitPrice": 5000, "amount": 10000}]}
```

Lists return invoices without `items`.

**Fields a client may set** (on create and on update): `customerName` (1 to 200 characters), `customerEmail`
(an email address or null), `projectId` (a project of the caller's organisation, or null; anything else is
`400 invalid_project`), `issueDate`, `dueDate` (not before `issueDate`), `taxRateBp` (integer 0 to 10000, in
hundredths of a percent), `notes` (at most 2000 characters). On create also `items`: at most 100 line items.

**Fields the server owns.** `number` (`INV-0001`, `INV-0002`, ... per organisation, never changed), `status`,
the organisation, `amountPaid`, the totals and the timestamps cannot be set or changed through any request
body. `status` changes only through send, void and payments.

**Amounts.** `subtotal` is the sum of `quantity × unitPrice` over the line items. `tax` is
`subtotal × taxRateBp / 10000`, rounded half up to a whole cent. `total = subtotal + tax`.
`balanceDue = total − amountPaid`. `amountPaid` is the sum of the invoice's payments.

**Status.** `draft` → `sent` → `paid`; a `draft`, or a `sent` invoice without payments, can become `void`.
Only a draft can be edited: every change to a non-draft invoice's fields or line items is `409 invalid_state`.
`paid` and `void` are final.

- `POST /invoices`: `201 {"invoice"}`. `customerName`, `issueDate` and `dueDate` are required.
- `GET /invoices` (paged): search. Query parameters, all optional:
  - `status`: `draft`, `sent`, `paid` or `void`; anything else is `400 invalid_status`;
  - `customer`: invoices whose `customerName` contains this text (case-insensitive for ASCII; every character,
    also `%`, `_` and `'`, is taken literally);
  - `q`: the same kind of match over `number`, `customerName` and `notes`;
  - `projectId`; `from`, `to`: `issueDate` range, inclusive;
  - `sort`: `number` (default), `issueDate`, `dueDate`, `total`, `customerName`, `status` or `createdAt`;
    `order`: `asc` (default) or `desc`. Anything else in `sort` or `order` is `400 invalid_sort`.
- `GET /invoices/:id`: `200 {"invoice"}`.
- `PATCH /invoices/:id`: `200 {"invoice"}`.
- `DELETE /invoices/:id`: drafts only (`409 invalid_state`). `204`.
- `POST /invoices/:id/send`: draft → sent. `200 {"invoice"}`. `422 empty_invoice` without line items or with
  a total of 0; `409 invalid_state` when not a draft.
- `POST /invoices/:id/void`: `200 {"invoice"}`; `409 invalid_state` when it cannot be voided.
- `POST /invoices/:id/duplicate`: `201 {"invoice"}`: a new draft with a new number and the same customer,
  project, dates, tax rate, notes and line items, and no payments.

### Line items
`{"description" (1 to 200 characters), "quantity" (integer 1 to 100000), "unitPrice" (integer 0 to
100000000)}`; `400 validation_failed` otherwise, on every endpoint that takes a line item.

- `POST /invoices/:id/items`: `201 {"invoice"}`.
- `PATCH /invoices/:id/items/:itemId` (any of the three fields): `200 {"invoice"}`.
- `DELETE /invoices/:id/items/:itemId`: `200 {"invoice"}`.

### Payments
A payment is `{"id", "invoiceId", "amount", "method", "reference", "createdBy", "createdAt"}`.

- `GET /invoices/:id/payments`: `200 {"items": [...]}`.
- `POST /invoices/:id/payments`: body `{"amount", "method", "reference"}`. `amount` is a JSON integer of at
  least 1 (`400 invalid_amount` otherwise). `method` is `bank_transfer`, `card`, `cash` or `other`;
  `reference` is optional, at most 100 characters. The invoice must be `sent` (`409 invalid_state`). The
  amount cannot be more than the invoice's `balanceDue` (`422 exceeds_balance`). `201 {"payment", "invoice"}`.
  When `balanceDue` reaches 0 the invoice becomes `paid`. **The payments of an invoice never add up to more
  than its total**, whatever the order or timing of the requests.

### HTML preview
`GET /invoices/:id/preview`: `200`, `text/html; charset=utf-8`: a printable page with the organisation name,
the number and status, the customer name and email, the project name, the dates, the line items, the amounts
(as `123.45`) and the notes. Every value that comes from stored data is shown as text: `&`, `<`, `>`, `"` and
`'` are HTML-escaped wherever the value appears, so no stored value can add markup, attributes or script to the
page. Line breaks in `notes` are shown as `<br>`.

### CSV export
`GET /invoices/export.csv` (admin, owner): `200`, `text/csv; charset=utf-8`, sent as a download. Query
parameters `status`, `customer`, `from`, `to`, with the same meaning as in the search. Lines end with CRLF. The
first line is

```
number,status,customerName,customerEmail,project,issueDate,dueDate,subtotal,tax,total,amountPaid,notes
```

then one line per invoice, ordered by number (`project` is the project's name). Cells follow RFC 4180: a cell
that contains a comma, a double quote, CR or LF is quoted, and quotes inside are doubled. The amounts are plain
integers. **Formula protection:** a text cell whose first character is `=`, `+`, `-`, `@`, tab or carriage
return gets an apostrophe (`'`) in front, in every text column.

## 11. Attachments

An attachment is `{"id", "invoiceId", "filename", "contentType", "size", "uploadedBy", "createdAt"}`.

- `POST /invoices/:id/attachments`: body `{"filename", "contentType", "data"}`; `data` is the file in base64
  (standard alphabet), 1 to 1,000,000 bytes once decoded (`413 too_large` above that). `contentType` is one of
  `application/pdf`, `image/png`, `image/jpeg`, `text/plain`, `text/csv` (`400 invalid_content_type`).
  `filename`: 1 to 100 characters from `A-Z a-z 0-9 . _ -` only, not starting with a dot
  (`400 invalid_filename`). A second file with the same name on the same invoice is `409 filename_taken`.
  `201 {"attachment"}`.
- `GET /invoices/:id/attachments`: `200 {"items": [...]}`.
- `GET /attachments/:id/download` and `GET /invoices/:id/attachments/:filename`: the file's bytes, with the
  stored content type, `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`. Both serve
  only attachments that were uploaded to an invoice of the caller's organisation (the second one: to that
  invoice); everything else is `404 not_found` (or `400`).
- `DELETE /attachments/:id`: `204`.

Uploads never write, and downloads never read, any file other than the attachment itself.

## 12. Audit log

`GET /audit` (admin, owner; paged, newest first): `{"id", "userId", "action", "target", "details",
"createdAt"}` entries of the caller's organisation. Optional filters `action` and `userId`. Every change is
recorded with the acting user; for example creating or duplicating an invoice records `invoice.created` with
target `invoice:<id>`. The action names and targets are those the code uses today.

## 13. Webhooks

A webhook is `{"id", "url", "events", "active", "createdAt"}`. Events: `invoice.created`, `invoice.sent`,
`invoice.paid`, `invoice.voided`, `payment.recorded`.

- `POST /webhooks`: body `{"url", "events"}` (`events`: a non-empty list of event names without repeats).
  `201 {"webhook": {..., "secret"}}`. The secret is shown only here.
- `GET /webhooks`: `200 {"items": [...]}`.
- `PATCH /webhooks/:id`: any of `url`, `events`, `active` (boolean). `200 {"webhook"}`.
- `DELETE /webhooks/:id`: `204`.
- `POST /webhooks/:id/ping`: sends a `ping` event now and waits for the answer. `200 {"delivered": bool,
  "status": <the receiver's HTTP status, or null>}`.
- `GET /webhooks/:id/deliveries` (paged, newest first): `{"id", "event", "delivered", "status", "error",
  "createdAt"}`.

**Delivery.** When an event happens in an organisation, the server sends one `POST` to each of that
organisation's active webhooks that lists the event. The body is `{"event", "orgId", "data", "sentAt"}`;
`data` is `{"invoice"}` (plus `"payment"` for `payment.recorded`). Headers: `Content-Type: application/json`,
`X-Ledgerly-Event: <event>`, `X-Ledgerly-Signature: sha256=<hex HMAC-SHA256 of the body with the webhook's
secret>`. A delivery is `delivered` when the receiver answers 2xx within 3 seconds. There are no retries.
**Redirects are never followed**: a 3xx answer is a failed delivery with that status, and no request is sent
to the address it names.

### Allowed webhook targets

The server must never be usable to reach machines on our own network. A webhook URL is accepted only if:

1. it is an absolute `http://` or `https://` URL (`400 invalid_url` otherwise);
2. it has no user name or password part (`400 webhook_url_not_allowed`);
3. its host is not a forbidden address. If the host is a name, it is resolved and **every** address it resolves
   to must be allowed; a name that does not resolve is not allowed. Forbidden (`400
   webhook_url_not_allowed`):

   | IPv4 | IPv6 |
   |---|---|
   | `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10`, `127.0.0.0/8`, `169.254.0.0/16`, `172.16.0.0/12`, `192.168.0.0/16` | `::`, `::1`, `fc00::/7`, `fe80::/10`, and IPv4-mapped addresses (`::ffff:a.b.c.d`) of a forbidden IPv4 address |

   Every other address is allowed.

**Exception.** A URL whose origin (scheme, host and port, as written in the URL) is listed in
`WEBHOOK_ALLOWED_ORIGINS` skips rule 3 (on-premise installations use it for receivers on their own network).
The exception is for that exact origin only: another port, scheme or host is checked as usual.

The rules apply when a webhook is created, when its URL is changed, and again each time the server is about to
send to it; a target that is not allowed is never contacted.
