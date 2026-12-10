'use strict';
// Builds c01/fixture from the knex 3.1.0 npm package: node build-fixture.js <knex-3.1.0 package dir>
// The fixture is the package as published (lib, bin, types, docs), without node_modules and package-lock.json.
// Its package.json loses the scripts, dev tooling and config that need the knex git repository (lint, nyc, tsd,
// Docker databases); `npm test` runs the starter tests in test/ with node's own runner. Nothing from a later
// knex release is added.
const fs = require('fs');
const path = require('path');

const src = path.resolve(process.argv[2] || '');
const dst = path.join(__dirname, 'c01', 'fixture');
const pkg = JSON.parse(fs.readFileSync(path.join(src, 'package.json'), 'utf8'));
if (pkg.name !== 'knex' || pkg.version !== '3.1.0') {
  console.error(`usage: node build-fixture.js <knex 3.1.0 package dir> (found ${pkg.name}@${pkg.version})`);
  process.exit(64);
}

fs.rmSync(dst, { recursive: true, force: true });
fs.mkdirSync(dst, { recursive: true });
const SKIP = new Set(['node_modules', 'package-lock.json', 'package.json']);
for (const e of fs.readdirSync(src)) {
  if (!SKIP.has(e)) fs.cpSync(path.join(src, e), path.join(dst, e), { recursive: true });
}

for (const k of ['devDependencies', 'buildDependencies', 'lint-staged', 'nyc', 'tsd']) delete pkg[k];
pkg.scripts = { test: 'node --test "test/**/*.test.js"' };
fs.writeFileSync(path.join(dst, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
fs.writeFileSync(path.join(dst, '.gitignore'), 'node_modules/\n');
fs.mkdirSync(path.join(dst, 'test'));
fs.copyFileSync(path.join(__dirname, 'starter.test.js'), path.join(dst, 'test', 'query.test.js'));
console.log(`fixture: knex ${pkg.version} at ${path.relative(process.cwd(), dst)}`);
