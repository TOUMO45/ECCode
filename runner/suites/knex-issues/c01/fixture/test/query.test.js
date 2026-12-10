'use strict';
// Starter tests for this repository. Run them with `npm test` (node's built-in test runner).
// No database driver is installed: build queries with toString() or toSQL() on any dialect, and run SQLite SQL
// on the SQLite that Node includes (node:sqlite), as the last test does.
const test = require('node:test');
const assert = require('node:assert');
const { DatabaseSync } = require('node:sqlite');
const knex = require('..');

const pg = knex({ client: 'pg' });
const my = knex({ client: 'mysql2' });
const sq = knex({ client: 'sqlite3', useNullAsDefault: true });
const ms = knex({ client: 'mssql' });

test('select with where and order on pg', () => {
  assert.strictEqual(
    pg('users').select('id', 'name').where('age', '>', 18).orderBy('name').toString(),
    'select "id", "name" from "users" where "age" > 18 order by "name" asc'
  );
});

test('toSQL gives placeholders and bindings', () => {
  const { sql, bindings } = my('users').where({ id: 7 }).update({ name: 'x' }).toSQL();
  assert.strictEqual(sql, 'update `users` set `name` = ? where `id` = ?');
  assert.deepStrictEqual(bindings, ['x', 7]);
});

test('native bindings on pg', () => {
  assert.deepStrictEqual(pg('t').where('a', 1).andWhere('b', 'x').toSQL().toNative(), {
    sql: 'select * from "t" where "a" = $1 and "b" = $2',
    bindings: [1, 'x'],
  });
});

test('insert many rows on mssql', () => {
  assert.strictEqual(ms('t').insert([{ a: 1 }, { a: 2 }]).toString(), 'insert into [t] ([a]) values (1), (2)');
});

test('left join with two conditions on mysql', () => {
  const q = my('a').leftJoin('b', function () {
    this.on('a.id', '=', 'b.a_id').andOn('a.k', '=', 'b.k');
  });
  assert.strictEqual(q.toString(), 'select * from `a` left join `b` on `a`.`id` = `b`.`a_id` and `a`.`k` = `b`.`k`');
});

test('unknown operators are refused', () => {
  assert.throws(() => pg('t').where('a', 'nope', 1).toString(), /The operator "nope" is not permitted/);
});

test('create table on pg', () => {
  const q = pg.schema.createTable('users', (t) => {
    t.increments('id');
    t.string('email', 100).notNullable().unique();
  });
  assert.strictEqual(
    q.toString(),
    'create table "users" ("id" serial primary key, "email" varchar(100) not null);\n' +
      'alter table "users" add constraint "users_email_unique" unique ("email")'
  );
});

test('drop unique on sqlite', () => {
  assert.strictEqual(sq.schema.alterTable('users', (t) => t.dropUnique(['email'])).toString(), 'drop index `users_email_unique`');
});

test('upsert on sqlite runs on a real database', () => {
  const db = new DatabaseSync(':memory:');
  db.exec("create table t (id integer primary key, v text); insert into t values (1, 'a');");
  const { sql, bindings } = sq('t').insert({ id: 1, v: 'b' }).onConflict('id').merge().toSQL();
  db.prepare(sql).run(...bindings);
  assert.deepStrictEqual({ ...db.prepare('select id, v from t').get() }, { id: 1, v: 'b' });
});
