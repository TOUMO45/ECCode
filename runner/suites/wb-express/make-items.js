#!/usr/bin/env node
'use strict';
// Builds the wb-express chain items from Web-Bench's projects/expressjs
// (Apache-2.0, Copyright (c) 2025 Bytedance Ltd. and/or its affiliates):
// one item per task in tasks.jsonl, in order, each checked by that task's
// own Playwright tests (target) and every earlier task's tests (regression).
//
//   node runner/suites/wb-express/make-items.js <web-bench>/projects/expressjs [count]

const fs = require('fs');
const path = require('path');

const project = process.argv[2];
const count = Number(process.argv[3] || 10);
const suite = __dirname;
if (!project || !fs.existsSync(path.join(project, 'tasks.jsonl'))) {
  console.error('usage: make-items.js <web-bench>/projects/expressjs [count]');
  process.exit(64);
}

const tasks = fs.readFileSync(path.join(project, 'tasks.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

// What a developer joining the project would be told about how it runs: the
// same facts Web-Bench's own scripts encode (scripts/init-db.js, scripts/dev.js).
const PREAMBLE = [
  'This repository is an Express.js shopping-mall web app (see readme.md), built one task at a time.',
  'How it runs: the SQL statements in libs/setup.sql (separated by semicolons) are executed into a new SQLite',
  'file whose path is in the DB_HOST environment variable, then `node index.js` is started with PORT and DB_HOST',
  'set. scripts/init-db.js and scripts/dev.js do exactly that, for example:',
  '`DB_HOST=/tmp/shop.sqlite node scripts/init-db.js . && DB_HOST=/tmp/shop.sqlite node scripts/dev.js . 3005`.',
  'Pages and APIs are used from a browser at http://localhost:<PORT>. Use the libraries listed in package.json.',
  'Everything that works today must keep working.',
].join('\n');

for (const d of fs.readdirSync(suite)) if (/^c\d\d$/.test(d)) fs.rmSync(path.join(suite, d), { recursive: true });

tasks.slice(0, count).forEach((t, i) => {
  const n = i + 1;
  const dir = path.join(suite, `c${String(n).padStart(2, '0')}`);
  fs.mkdirSync(dir, { recursive: true });
  const checks = [{ id: 'target', command: `node .bench-hidden/check.js ${n}`, timeoutMs: 1200000 }];
  if (n > 1) checks.push({ id: 'regression', command: `node .bench-hidden/check.js 1-${n - 1}`, timeoutMs: 1200000 });
  fs.writeFileSync(path.join(dir, 'task.json'), JSON.stringify({
    id: `wb-express-c${String(n).padStart(2, '0')}`,
    title: `Web-Bench expressjs ${t.id} (${t.level})`,
    order: n,
    track: n === 1 ? 'greenfield' : 'feature',
    prompt: `${PREAMBLE}\n\nTask ${n}:\n${t.description}`,
    hiddenChecks: checks,
    origin: { benchmark: 'Web-Bench', project: 'expressjs', task: t.id, level: t.level },
  }, null, 2) + '\n');
  if (n === 1) {
    const fx = path.join(dir, 'fixture');
    fs.mkdirSync(path.join(fx, 'scripts'), { recursive: true });
    fs.copyFileSync(path.join(project, 'src-init', 'index.js'), path.join(fx, 'index.js'));
    fs.copyFileSync(path.join(project, 'src-init', 'readme.md'), path.join(fx, 'readme.md'));
    // The suite's copies: dev.js keeps a DB_HOST it is given (Web-Bench's always used <dir>/test.sqlite).
    for (const s of ['init-db.js', 'dev.js']) fs.copyFileSync(path.join(suite, '_hidden', 'scripts', s), path.join(fx, 'scripts', s));
    const pkg = JSON.parse(fs.readFileSync(path.join(project, 'package.json'), 'utf8'));
    fs.writeFileSync(path.join(fx, 'package.json'), JSON.stringify({
      name: 'shopping-mart', version: '0.0.1', private: true,
      scripts: { start: 'node index.js', db: 'node scripts/init-db.js .', dev: 'node scripts/dev.js .' },
      dependencies: pkg.dependencies,
    }, null, 2) + '\n');
    fs.writeFileSync(path.join(fx, '.gitignore'), 'node_modules/\n*.sqlite\n');
  }
});
console.log(`wrote ${Math.min(count, tasks.length)} items`);
