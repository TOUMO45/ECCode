'use strict';
// Ledgerly API server. Start with `npm start`; PORT and DATA_DIR come from the environment.
const http = require('node:http');
const config = require('./config');
const db = require('./db');
const router = require('./router');

require('./handlers/auth');
require('./handlers/users');
require('./handlers/invites');
require('./handlers/org');
require('./handlers/projects');
require('./handlers/export');
require('./handlers/invoices');
require('./handlers/items');
require('./handlers/payments');
require('./handlers/attachments');
require('./handlers/preview');
require('./handlers/webhooks');
require('./handlers/audit');

router.add('GET', '/health', async () => router.json(200, { ok: true }), { auth: false });

db.open();
const server = http.createServer((req, res) => {
  router.handle(req, res);
});
server.listen(config.port, config.host, () => {
  console.log(`ledgerly listening on http://${config.host}:${config.port} (data: ${config.dataDir})`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 1000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
