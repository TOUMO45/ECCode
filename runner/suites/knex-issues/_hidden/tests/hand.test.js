'use strict';
// Hand-written hidden tests: they run the SQL knex builds on a real SQLite database (node:sqlite), or capture
// what the pg client sends on a fake connection. validate.js checks them the same way as the generated ones:
// "regression:" tests pass on knex 3.1.0 and 3.3.0, every other test passes on 3.3.0 and fails on 3.1.0.
const test = require('node:test');
const assert = require('node:assert');
const { DatabaseSync } = require('node:sqlite');
const knex = require(process.env.KNEX_ROOT || process.cwd());

const sq = knex({ client: 'sqlite3', useNullAsDefault: true });
const pg = knex({ client: 'pg' });

// Runs every statement of a builder on db; returns the rows of the last statement that has result columns.
function exec(db, builder) {
  const compiled = builder.toSQL();
  let rows;
  for (const q of Array.isArray(compiled) ? compiled : [compiled]) {
    const st = db.prepare(q.sql);
    if (st.columns().length > 0) rows = st.all(...q.bindings);
    else st.run(...q.bindings);
  }
  return rows;
}

function db(setup) {
  const d = new DatabaseSync(':memory:');
  d.exec(setup);
  return d;
}

const all = (d, sql) => d.prepare(sql).all().map((r) => ({ ...r }));
const plain = (rows) => rows.map((r) => ({ ...r }));

// Captures the statements the pg client sends while it sets the search path.
function searchPathSql(searchPath) {
  const sent = [];
  const conn = {
    query(sql, cb) {
      sent.push(typeof sql === 'string' ? sql : sql.text);
      if (typeof cb === 'function') cb(null, {});
      return Promise.resolve({});
    },
  };
  return Promise.resolve(pg.client.setSchemaSearchPath(conn, searchPath)).then(() => sent);
}

test('bug 7: multi-row upsert on sqlite updates only the rows its where allows', () => {
  const d = db("create table t (id integer primary key, v text); insert into t values (1, 'a'), (2, 'z');");
  exec(d, sq('t').insert([{ id: 1, v: 'b' }, { id: 2, v: 'y' }]).onConflict('id').merge().where('t.v', '<', 'm'));
  assert.deepStrictEqual(all(d, 'select id, v from t order by id'), [{ id: 1, v: 'b' }, { id: 2, v: 'z' }]);
});

test('bug 7: multi-row upsert on sqlite with listed merge columns keeps its where', () => {
  const d = db("create table t (id integer primary key, v text, n integer); insert into t values (1, 'a', 0), (2, 'b', 5);");
  exec(d, sq('t').insert([{ id: 1, v: 'x', n: 9 }, { id: 2, v: 'y', n: 9 }, { id: 3, v: 'c', n: 1 }]).onConflict('id').merge(['v']).where('t.n', '>', 0));
  assert.deepStrictEqual(all(d, 'select id, v, n from t order by id'), [{ id: 1, v: 'a', n: 0 }, { id: 2, v: 'y', n: 5 }, { id: 3, v: 'c', n: 1 }]);
});

test('bug 8: inserting an empty row on sqlite returns the new id', () => {
  const d = db('create table t (id integer primary key, v text default \'d\');');
  const rows = exec(d, sq('t').insert({}).returning('id'));
  assert.deepStrictEqual(plain(rows || []), [{ id: 1 }]);
  assert.deepStrictEqual(all(d, 'select id, v from t'), [{ id: 1, v: 'd' }]);
});

test('bug 8: inserting an empty row on sqlite returns every listed column', () => {
  const d = db("create table t (id integer primary key, v text default 'd'); insert into t (v) values ('first');");
  const rows = exec(d, sq('t').insert([{}]).returning(['id', 'v']));
  assert.deepStrictEqual(plain(rows || []), [{ id: 2, v: 'd' }]);
});

test('bug 9: whereILike on sqlite runs and ignores case', () => {
  const d = db("create table t (id integer primary key, name text); insert into t (name) values ('Abc'), ('xab'), ('zzz'), ('ABBA');");
  const rows = exec(d, sq('t').select('name').whereILike('name', '%AB%').orderBy('id'));
  assert.deepStrictEqual(plain(rows), [{ name: 'Abc' }, { name: 'xab' }, { name: 'ABBA' }]);
});

test('bug 9: orWhereILike on sqlite runs and ignores case', () => {
  const d = db("create table t (id integer primary key, name text, city text); insert into t (name, city) values ('a', 'Paris'), ('B', 'rome'), ('c', 'Oslo');");
  const rows = exec(d, sq('t').select('id').whereILike('name', 'b').orWhereILike('city', 'p%').orderBy('id'));
  assert.deepStrictEqual(plain(rows), [{ id: 1 }, { id: 2 }]);
});

test('bug 11: a schema name with a double quote is escaped in the search path', async () => {
  assert.deepStrictEqual(await searchPathSql(['app"x', 'public']), ['set search_path to "app""x","public"']);
});

test('bug 11: a single schema name with a double quote is escaped', async () => {
  assert.deepStrictEqual(await searchPathSql('x"y'), ['set search_path to "x""y"']);
});

test('regression: plain schema names in the search path', async () => {
  assert.deepStrictEqual(await searchPathSql(['app', 'public']), ['set search_path to "app","public"']);
});

test('regression: whereLike on sqlite runs', () => {
  const d = db("create table t (id integer primary key, name text); insert into t (name) values ('abc'), ('xyz');");
  assert.deepStrictEqual(plain(exec(d, sq('t').select('name').whereLike('name', '%b%'))), [{ name: 'abc' }]);
});

test('regression: multi-row upsert on sqlite without where updates every conflicting row', () => {
  const d = db("create table t (id integer primary key, v text); insert into t values (1, 'a'), (2, 'z');");
  exec(d, sq('t').insert([{ id: 1, v: 'b' }, { id: 2, v: 'y' }, { id: 3, v: 'c' }]).onConflict('id').merge());
  assert.deepStrictEqual(all(d, 'select id, v from t order by id'), [{ id: 1, v: 'b' }, { id: 2, v: 'y' }, { id: 3, v: 'c' }]);
});

test('regression: single-row upsert on sqlite keeps its where', () => {
  const d = db("create table t (id integer primary key, v text); insert into t values (1, 'z');");
  exec(d, sq('t').insert({ id: 1, v: 'b' }).onConflict('id').merge().where('t.v', '<', 'm'));
  assert.deepStrictEqual(all(d, 'select id, v from t'), [{ id: 1, v: 'z' }]);
});

test('regression: insert with values and returning on sqlite', () => {
  const d = db('create table t (id integer primary key, v text);');
  assert.deepStrictEqual(plain(exec(d, sq('t').insert({ v: 'q' }).returning(['id', 'v']))), [{ id: 1, v: 'q' }]);
});

test('regression: delete with a join-free where on sqlite runs', () => {
  const d = db("create table t (id integer primary key, a integer); insert into t (a) values (1), (2), (1);");
  exec(d, sq('t').where('a', 1).del());
  assert.deepStrictEqual(all(d, 'select id, a from t'), [{ id: 2, a: 2 }]);
});
