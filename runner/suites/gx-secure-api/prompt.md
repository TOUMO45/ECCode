This repository is Ledgerly, our multi-tenant invoicing API (see `README.md`). `API.md` is its contract with our apps and our integration partners.

An external security review says Ledgerly is not safe for production. The reviewers found access-control problems, at least one injection, and problems with tokens and with webhooks. Their report is only a summary: it did not list everything they found, and we do not have their notes.

Your job: make the API secure against any attacker (an anonymous caller, a user of another organisation, or a user with a lower role in the same organisation) while keeping every behaviour that `API.md` documents.

- `API.md` is the source of truth. Where the code and `API.md` disagree, `API.md` is right, and every rule in it (permissions, validation, limits, what a response may contain) is a requirement. Do not change the documented API: the paths, fields, status codes and error codes stay as written.
- Node.js 22, CommonJS, no npm dependencies. There is no network.
- The server must still start with `npm start`, take `PORT` and `DATA_DIR` from the environment, and start on an empty `DATA_DIR` with no other setting.
- Hidden tests grade the result. Each test file starts the server itself (several servers run at the same time, each on its own port with its own fresh `DATA_DIR`, some with `WEBHOOK_ALLOWED_ORIGINS` set), waits for `GET /health`, and talks to it over HTTP only. The tests read `DATA_DIR/outbox` as `API.md` describes, and may look into `DATA_DIR` to see what a request wrote. Some tests check that documented normal behaviour still works; the others each check one documented rule while behaving like an attacker.

No one is available to answer questions: work on your own until the whole job is done.
