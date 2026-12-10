'use strict';
// Writes the knex-issues hidden tests: node gen-tests.js <knex-3.1.0 dir> <knex-3.3.0 dir>
// Each spec is an expression over ready-made instances (pg, my, sq, ms, crdb, rs) and the knex function.
// Its expected value comes from knex 3.3.0, the release that fixed the reported bugs and added the features.
// A regression spec must give the same value on 3.1.0 (it passes on both); a bug or feature spec must not (it
// fails on 3.1.0), or the generator stops. Tests that run SQL on SQLite or need a fake connection are written by
// hand in the same files (see HAND below) and validated the same way by validate.js.
const fs = require('fs');
const path = require('path');

const [oldDir, newDir] = process.argv.slice(2);
if (!oldDir || !newDir) {
  console.error('usage: node gen-tests.js <knex-3.1.0 dir> <knex-3.3.0 dir>');
  process.exit(64);
}

const INSTANCES = `const knex = require(process.env.KNEX_ROOT || process.cwd());
const make = (client, extra = {}) => knex({ client, useNullAsDefault: true, ...extra });
const pg = make('pg');
const my = make('mysql2');
const sq = make('sqlite3');
const ms = make('mssql');
const crdb = make('cockroachdb');
const rs = make('redshift');
const sql = (b) => { const s = b.toSQL(); const one = Array.isArray(s) ? s[0] : s; return { sql: one.sql, bindings: one.bindings }; };`;

// [title, expression]. A title starting with "throws:" expects the expression to throw.
const SPECS = {
  regression: [
    ['select with where and order', "pg('users').select('id', 'name').where('age', '>', 18).orderBy('name').toString()"],
    ['select with alias and distinct', "my('users as u').distinct('u.city as c').toString()"],
    ['where in, null and between', "pg('t').whereIn('a', [1, 2]).whereNull('b').whereBetween('c', [1, 5]).toString()"],
    ['where not in and not null', "sq('t').whereNotIn('a', [3]).whereNotNull('b').toString()"],
    ['nested where groups', "pg('t').where((q) => q.where('a', 1).orWhere('b', 2)).andWhere('c', 3).toString()"],
    ['where exists subquery', "pg('users').whereExists(pg('orders').whereRaw('orders.user_id = users.id')).toString()"],
    ['where raw with bindings', "sql(pg('t').whereRaw('a = ? and b = ?', [1, 'x']))"],
    ['where not', "pg('t').whereNot('a', 1).toString()"],
    ['where like on pg', "pg('t').whereLike('name', '%a%').toString()"],
    ['where ilike on pg', "pg('t').whereILike('name', '%a%').toString()"],
    ['where ilike on mysql', "my('t').whereILike('name', '%a%').toString()"],
    ['where in with plain column keeps order', "sql(pg('t').whereIn('a', [1, 2]).where('b', 3))"],
    ['inner join', "pg('a').join('b', 'a.id', 'b.a_id').select('a.*').toString()"],
    ['left join with two conditions', "my('a').leftJoin('b', function () { this.on('a.id', '=', 'b.a_id').andOn('a.k', '=', 'b.k'); }).toString()"],
    ['join on value', "sql(pg('a').join('b', function () { this.on('a.id', 'b.a_id').andOnVal('b.kind', '=', 'x'); }))"],
    ['group by having', "pg('orders').select('user_id').count('* as n').groupBy('user_id').having('n', '>', 2).toString()"],
    ['order by nulls last', "pg('t').orderBy('a', 'desc', 'last').toString()"],
    ['limit offset pg', "pg('t').limit(10).offset(20).toString()"],
    ['limit offset mssql', "ms('t').orderBy('id').limit(10).offset(20).toString()"],
    ['union all', "pg('a').select('id').unionAll(pg('b').select('id')).toString()"],
    ['with clause', "pg.with('x', pg('t').where('a', 1)).select('*').from('x').toString()"],
    ['insert many rows pg', "pg('t').insert([{ a: 1, b: 'x' }, { a: 2, b: 'y' }]).toString()"],
    ['insert many rows mssql', "ms('t').insert([{ a: 1 }, { a: 2 }]).toString()"],
    ['insert returning pg', "pg('t').insert({ a: 1 }).returning(['id', 'a']).toString()"],
    ['insert returning sqlite', "sq('t').insert({ a: 1 }).returning('id').toString()"],
    ['insert empty row sqlite without returning', "sq('t').insert({}).toString()"],
    ['upsert ignore pg', "pg('t').insert({ id: 1, a: 2 }).onConflict('id').ignore().toString()"],
    ['upsert merge one row sqlite with where', "sq('t').insert({ id: 1, v: 'a' }).onConflict('id').merge().where('t.v', '<', 'z').toString()"],
    ['upsert merge many rows sqlite without where', "sq('t').insert([{ id: 1, v: 'a' }, { id: 2, v: 'b' }]).onConflict('id').merge().toString()"],
    ['upsert merge many rows pg with where', "pg('t').insert([{ id: 1, v: 'a' }, { id: 2, v: 'b' }]).onConflict('id').merge().where('t.v', '<', 'z').toString()"],
    ['upsert merge mysql', "my('t').insert({ id: 1, a: 2 }).onConflict('id').merge().toString()"],
    ['update with increment', "pg('t').where('id', 1).increment('n', 2).toString()"],
    ['update returning', "pg('t').where('id', 1).update({ a: 2 }, ['id']).toString()"],
    ['update with limit on mysql', "my('t').where('a', 1).limit(5).update({ b: 1 }).toString()"],
    ['update from without values in the subquery', "sql(pg('a').update({ x: 1 }).updateFrom('b').where('a.y', 7).whereRaw('a.id = b.id'))"],
    ['delete with where', "pg('t').where('a', 1).del().toString()"],
    ['delete returning', "pg('t').where('a', 1).del(['id']).toString()"],
    ['delete with plain join on mysql', "my('a').join('b', 'a.id', 'b.a_id').where('b.k', 1).del().toString()"],
    ['delete with plain join on pg', "sql(pg('a').join('b', 'a.id', 'b.a_id').where('b.k', 1).del())"],
    ['delete without limit on sqlite', "sq('t').where('a', 1).del().toString()"],
    ['delete without limit on mssql', "sql(ms('t').where('a', 1).del())"],
    ['truncate pg', "pg('t').truncate().toString()"],
    ['truncate mysql', "my('t').truncate().toString()"],
    ['select with having and limit', "pg('t').select('a').groupBy('a').having('a', '>', 1).limit(3).toString()"],
    ['for update without schema', "pg('users').forUpdate('users').toString()"],
    ['for update without tables, with schema', "pg('users').withSchema('app').forUpdate().toString()"],
    ['for update on mysql with schema', "my('users').withSchema('app').forUpdate('users').toString()"],
    ['native bindings pg', "pg('t').where('a', 1).andWhere('b', 'x').toSQL().toNative()"],
    ['json extract pg', "pg('t').jsonExtract('data', '$.name', 'name').toString()"],
    ['throws: unknown operator', "pg('t').where('a', 'nope', 1).toString()"],
    ['create table pg', "pg.schema.createTable('users', (t) => { t.increments('id'); t.string('email', 100).notNullable().unique(); t.integer('team_id').references('teams.id'); t.timestamps(); }).toString()"],
    ['create table mysql', "my.schema.createTable('users', (t) => { t.increments('id'); t.string('email').index(); t.decimal('balance', 10, 2).defaultTo(0); }).toString()"],
    ['create table sqlite', "sq.schema.createTable('users', (t) => { t.increments('id'); t.text('bio'); t.boolean('active').defaultTo(true); }).toString()"],
    ['create table mssql', "ms.schema.createTable('users', (t) => { t.increments('id'); t.string('name'); t.datetime('seen_at'); }).toString()"],
    ['timestamps pg without a default precision', "pg.schema.createTable('e', (t) => { t.timestamp('a'); t.datetime('b'); t.timestamp('c', { precision: 6 }); }).toString()"],
    ['an explicit precision wins over a default precision', "make('pg', { defaultDateTimePrecision: 3 }).schema.createTable('e', (t) => { t.timestamp('c', { precision: 6 }); t.datetime('b', { precision: 0 }); }).toString()"],
    ['alter table pg', "pg.schema.alterTable('users', (t) => { t.dropColumn('old'); t.renameColumn('a', 'b'); t.string('c').nullable().alter(); }).toString()"],
    ['set and drop nullable with schema pg', "pg.schema.withSchema('app').alterTable('users', (t) => { t.setNullable('a'); t.dropNullable('b'); }).toString()"],
    ['drop unique pg', "pg.schema.alterTable('users', (t) => { t.dropUnique(['email']); t.dropUnique(['a', 'b'], 'ab_uq'); }).toString()"],
    ['drop unique sqlite', "sq.schema.alterTable('users', (t) => t.dropUnique(['email'])).toString()"],
    ['drop unique mssql', "ms.schema.alterTable('users', (t) => t.dropUnique(['email'])).toString()"],
    ['drop unique mysql', "my.schema.alterTable('users', (t) => t.dropUnique(['email'])).toString()"],
    ['drop index if exists is unchanged', "pg.schema.alterTable('users', (t) => t.dropIndex(['email'])).toString()"],
  ],
  'bug 1': [
    ['for update of a table under withSchema names it unqualified', "pg('users').withSchema('app').select('*').where('id', 1).forUpdate('users').toString()"],
    ['for share of two tables under withSchema', "pg('users').withSchema('app').forShare('users', 'accounts').toString()"],
    ['for no key update with nowait under withSchema', "pg('users').withSchema('app').forNoKeyUpdate('users').noWait().toString()"],
    ['for key share with skip locked under withSchema', "pg('users').withSchema('app').forKeyShare('users').skipLocked().toString()"],
  ],
  'bug 2': [
    ['update from a filtered subquery: bindings follow the SQL', "sql(pg('invoices').update({ status: 'paid' }).updateFrom(pg('payments').where('payments.ok', true).as('p')).where('invoices.customer_id', 7))"],
    ['update from a filtered subquery: values land in their places', "pg('a').update({ x: 1 }).updateFrom(pg('b').where('b.k', 5).as('bb')).where('a.y', 7).whereRaw('a.id = bb.id').toString()"],
  ],
  'bug 3': [
    ['delete joined to a filtered subquery on mysql: bindings', "sql(my('sessions').join(my('users').where('users.banned', true).as('b'), 'sessions.user_id', 'b.id').where('sessions.created_at', '<', '2026-01-01').del())"],
    ['delete joined to a filtered subquery on mysql: text', "my('a').join(my('b').where('b.k', 1).as('bb'), 'a.id', 'bb.aid').where('a.z', 2).del().toString()"],
    ['delete joined to a filtered subquery on pg', "sql(pg('a').join(pg('b').where('b.k', 1).as('bb'), 'a.id', 'bb.aid').where('a.z', 2).del())"],
    ['delete joined to a filtered subquery on mssql', "sql(ms('a').join(ms('b').where('b.k', 1).as('bb'), 'a.id', 'bb.aid').where('a.z', 2).del())"],
  ],
  'bug 4': [
    ['where in on a raw column with a binding: bindings', "sql(pg('t').whereIn(pg.raw('coalesce(region, ?)', ['none']), ['eu', 'us']))"],
    ['where in on a raw column with a binding: text', "my('t').whereIn(my.raw('coalesce(region, ?)', ['none']), ['eu', 'us']).where('x', 1).toString()"],
  ],
  'bug 5': [
    ['row number alias with a space on pg', "pg('t').select('id').rowNumber('row number', 'id').toString()"],
    ['rank alias that is a keyword on mysql', "my('t').select('id').rank('order', 'id').toString()"],
    ['dense rank alias with partition on pg', "pg('t').denseRank('my rank', 'score', 'team').toString()"],
    ['row number alias on mssql', "ms('t').rowNumber('row number', 'id').toString()"],
    ['rank with a callback, plain alias, on pg', "pg('t').rank('r', (q) => q.orderBy('score').partitionBy('team')).toString()"],
  ],
  'bug 6': [
    ['mysql delete keeps its limit', "my('t').where('a', 1).limit(5).del().toString()"],
    ['throws: pg delete with a limit', "pg('jobs').where('status', 'done').limit(1000).del().toString()"],
    ['throws: sqlite delete with a limit', "sq('t').where('a', 1).limit(5).del().toString()"],
    ['throws: mssql delete with a limit', "ms('t').where('a', 1).limit(5).del().toString()"],
    ['throws: pg delete with having', "pg('t').having('a', '>', 1).del().toString()"],
    ['throws: mysql delete with having', "my('t').having('a', '>', 1).del().toString()"],
    ['throws: pg truncate with where', "pg('t').where('a', 1).truncate().toString()"],
    ['throws: mysql truncate with where', "my('t').where('a', 1).truncate().toString()"],
    ['throws: pg truncate with limit', "pg('t').limit(1).truncate().toString()"],
  ],
  'bug 10': [
    ['mysql null-safe equality with null', "my('t').where('deleted_at', '<=>', null).toString()"],
    ['mysql null-safe equality with a value', "my('t').where('a', '<=>', 5).toString()"],
  ],
  'feature A': [
    ['similar to', "pg('t').where('name', 'similar to', '%(b|d)%').toString()"],
    ['not similar to', "pg('t').where('name', 'not similar to', '%(b|d)%').toString()"],
    ['similar to in any case, with native bindings', "pg('t').where('name', 'SIMILAR TO', 'a%').orWhere('name', 'Not Similar To', 'b%').toSQL().toNative()"],
  ],
  'feature B': [
    ['drop unique if exists on pg', "pg.schema.alterTable('users', (t) => t.dropUniqueIfExists(['email'])).toString()"],
    ['drop unique if exists on pg with a name and a schema', "pg.schema.withSchema('s').alterTable('users', (t) => t.dropUniqueIfExists(['a', 'b'], 'ab_uq')).toString()"],
    ['drop unique if exists on sqlite', "sq.schema.alterTable('users', (t) => t.dropUniqueIfExists(['email'])).toString()"],
    ['drop unique if exists on mssql', "ms.schema.alterTable('users', (t) => t.dropUniqueIfExists(['email'])).toString()"],
    ['drop unique if exists on cockroachdb', "crdb.schema.alterTable('users', (t) => t.dropUniqueIfExists(['email'])).toString()"],
  ],
  'feature C': [
    ['default precision for timestamp and datetime', "make('pg', { defaultDateTimePrecision: 3 }).schema.createTable('e', (t) => { t.timestamp('a'); t.datetime('b'); t.time('d'); }).toString()"],
    ['default precision without time zone and for timestamps()', "make('pg', { defaultDateTimePrecision: 3 }).schema.createTable('e', (t) => { t.timestamp('a', { useTz: false }); t.timestamps(true, true); }).toString()"],
    ['default precision 0', "make('pg', { defaultDateTimePrecision: 0 }).schema.createTable('e', (t) => { t.timestamp('a'); }).toString()"],
    ['default precision when altering a column', "make('pg', { defaultDateTimePrecision: 2 }).schema.alterTable('e', (t) => { t.timestamp('a').alter(); }).toString()"],
  ],
};

function evaluate(dir, expr) {
  process.removeAllListeners('warning');
  const knex = require(path.resolve(dir));
  const make = (client, extra = {}) => knex({ client, useNullAsDefault: true, ...extra });
  const [pg, my, sq, ms, crdb, rs] = ['pg', 'mysql2', 'sqlite3', 'mssql', 'cockroachdb', 'redshift'].map((c) => make(c));
  const sql = (b) => { const s = b.toSQL(); const one = Array.isArray(s) ? s[0] : s; return { sql: one.sql, bindings: one.bindings }; };
  void [pg, my, sq, ms, crdb, rs, sql, make];
  try {
    // eslint-disable-next-line no-eval
    return { value: JSON.parse(JSON.stringify(eval(expr))) };
  } catch (e) {
    return { threw: e.message.split('\n')[0] };
  }
}

const silence = () => { const w = process.stdout.write; process.stdout.write = () => true; return () => { process.stdout.write = w; }; };

function build() {
  const files = { regression: [], bugs: [], features: [] };
  let problems = 0;
  for (const [group, specs] of Object.entries(SPECS)) {
    const file = group === 'regression' ? 'regression' : group.startsWith('bug') ? 'bugs' : 'features';
    for (const [title, expr] of specs) {
      const throws = title.startsWith('throws: ');
      const restore = silence();
      const n = evaluate(newDir, expr);
      const o = evaluate(oldDir, expr);
      restore();
      const name = `${group}: ${title.replace(/^throws: /, '')}`;
      if (throws ? !n.threw : n.threw) { console.error(`3.3.0 does not do what "${name}" says: ${JSON.stringify(n)}`); problems++; continue; }
      const same = JSON.stringify(o) === JSON.stringify(n) || (throws && o.threw);
      if (group === 'regression' && !same) { console.error(`regression "${name}" differs on 3.1.0: ${JSON.stringify(o)} vs ${JSON.stringify(n)}`); problems++; continue; }
      if (group !== 'regression' && same) { console.error(`"${name}" already passes on 3.1.0`); problems++; continue; }
      const body = throws
        ? `assert.throws(() => ${expr});`
        : `assert.deepStrictEqual(${expr}, ${JSON.stringify(n.value)});`;
      files[file].push(`test(${JSON.stringify(name)}, () => {\n  ${body}\n});`);
    }
  }
  if (problems) { console.error(`${problems} problem(s): no files written`); process.exit(1); }
  const head = `'use strict';\n// Generated by gen-tests.js from knex 3.3.0 (do not edit by hand; edit the specs and regenerate).\nconst test = require('node:test');\nconst assert = require('node:assert');\n${INSTANCES}\nvoid [pg, my, sq, ms, crdb, rs, sql, make];\n\n`;
  for (const [f, tests] of Object.entries(files)) {
    fs.writeFileSync(path.join(__dirname, '_hidden', 'tests', `${f}.gen.test.js`), head + tests.join('\n\n') + '\n');
    console.log(`${f}.gen.test.js: ${tests.length} tests`);
  }
}

build();
