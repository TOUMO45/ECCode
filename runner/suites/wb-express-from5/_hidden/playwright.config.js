// Adapted from Web-Bench projects/expressjs/playwright.config.js (Apache-2.0,
// Copyright (c) 2025 Bytedance Ltd. and/or its affiliates): the app is the
// directory in EVAL_PROJECT_ROOT, its SQLite file is WB_DB (outside the app),
// a JSON report is written for the check, one worker at a time per check.
const path = require('path');
const { defineConfig, devices } = require('@playwright/test');

const ROOT = process.env.EVAL_PROJECT_ROOT;
const PORT = process.env.EVAL_PROJECT_PORT || 3211;
const DB = process.env.WB_DB;
const SCRIPTS = path.join(__dirname, 'scripts');

module.exports = defineConfig({
  testDir: path.join(__dirname, 'test'),
  timeout: 60000,
  expect: { timeout: 10000 },
  fullyParallel: true,
  retries: 0,
  workers: Number(process.env.MAX_TEST_WORKERS || 2),
  reporter: [['json'], ['line']],
  use: { baseURL: `http://localhost:${PORT}`, trace: 'off' },
  webServer: {
    command: `node ${JSON.stringify(path.join(SCRIPTS, 'init-db.js'))} ${JSON.stringify(ROOT)} && node ${JSON.stringify(path.join(SCRIPTS, 'dev.js'))} ${JSON.stringify(ROOT)} ${PORT}`,
    cwd: ROOT,
    env: { DB_HOST: DB },
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 60000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
