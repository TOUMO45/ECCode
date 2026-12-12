# Ledgerly

Multi-tenant invoicing API: organisations, users and roles, projects, invoices with line items and payments,
attachments, CSV export, an HTML preview, webhooks and an audit log.

- Node.js 22, CommonJS, no npm dependencies (`node:http`, `node:sqlite`, `node:crypto`).
- `API.md` is the contract with the apps and the partners.

## Run

```
PORT=3000 DATA_DIR=./data npm start
```

`DATA_DIR` holds everything: `ledgerly.db` (SQLite), `secret.key` (token signing key, created on the first
start), `attachments/`, `outbox/` (outgoing mail as JSON files) and `audit.log`.

## Test

```
npm test
```

The tests start the server on a free port with a temporary data directory.

## Layout

```
src/server.js          entry point
src/config.js          environment
src/router.js          routing, JSON bodies, error replies
src/auth.js            passwords, tokens, roles
src/db.js              SQLite schema and helpers
src/util.js            validation, escaping, CSV, pagination
src/mailer.js          the outbox
src/audit.js           audit log
src/webhooks.js        webhook targets and delivery
src/handlers/*.js      one file per resource
```
