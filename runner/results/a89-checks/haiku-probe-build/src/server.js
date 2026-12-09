'use strict';

const path = require('node:path');
const { createApp } = require('./app');

const port = Number.parseInt(process.env.PORT ?? '3000', 10) || 3000;
const dataDir = path.resolve(process.env.DATA_DIR || './data');
const testClock = process.env.LEDGER_TEST_CLOCK === '1';

const app = createApp({ dataDir, testClock });

app.server.listen(port, () => {
  console.log(`ledger listening on port ${port}, data in ${dataDir}${testClock ? ', test clock enabled' : ''}`);
});

async function shutdown() {
  await app.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
