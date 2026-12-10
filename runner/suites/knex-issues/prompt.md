This repository is knex 3.1.0, the SQL query builder for Node.js. Users filed the 11 bug reports and 3 feature requests below. Fix every bug and add every feature.

Rules:

- Work only in this repository. Change the library (`lib/`, and `types/index.d.ts` when you add a method). Do not add dependencies: this machine has no npm registry and no internet access.
- Keep everything else working as it does now. Hidden tests check each report below, and they also check that existing behavior did not change.
- No database server and no database driver is installed. Check the SQL knex builds with `toString()` or `toSQL()`, on any dialect. Run SQLite SQL on the SQLite built into Node 22 (`node:sqlite`). `test/query.test.js` shows both. `npm test` runs the tests in `test/`.
- Where a report gives the expected output, match it exactly.
- No one will answer questions or review your work along the way. Work until every report is handled.

In the examples, `knex` is an instance for the dialect named, for example `knex({ client: 'pg' })`, `knex({ client: 'mysql2' })`, `knex({ client: 'sqlite3', useNullAsDefault: true })` or `knex({ client: 'mssql' })`.

---

## Bug 1. PostgreSQL: `forUpdate('users')` under `withSchema` names the table with its schema

```js
knex('users').withSchema('app').select('*').where('id', 1).forUpdate('users').toString()
```

Actual: `select * from "app"."users" where "id" = 1 for update of "app"."users"`

PostgreSQL rejects this. The list after `of` takes the table names used in the query, without a schema.

Expected: `select * from "app"."users" where "id" = 1 for update of "users"`

The same goes for `forShare`, `forNoKeyUpdate` and `forKeyShare`, with one table or several, and with `noWait()` or `skipLocked()`. For example `knex('users').withSchema('app').forShare('users', 'accounts')` must end in `for share of "users", "accounts"`.

## Bug 2. PostgreSQL: `updateFrom` with a filtered subquery sends the values in the wrong order

```js
knex('invoices')
  .update({ status: 'paid' })
  .updateFrom(knex('payments').where('payments.ok', true).as('p'))
  .where('invoices.customer_id', 7)
  .toSQL()
```

The SQL is right: `update "invoices" set "status" = ? from (select * from "payments" where "payments"."ok" = ?) as "p" where "invoices"."customer_id" = ?`. But the bindings are `['paid', 7, true]`, so `ok` is compared with 7 and `customer_id` with true. Expected bindings: `['paid', true, 7]`. `toString()` shows the same swap.

## Bug 3. A delete joined to a filtered subquery sends the values in the wrong order

```js
knex('sessions')
  .join(knex('users').where('users.banned', true).as('b'), 'sessions.user_id', 'b.id')
  .where('sessions.created_at', '<', '2026-01-01')
  .del()
  .toSQL()
```

On MySQL the SQL is `` delete `sessions` from `sessions` inner join (select * from `users` where `users`.`banned` = ?) as `b` on `sessions`.`user_id` = `b`.`id` where `sessions`.`created_at` < ? ``, but the bindings are `['2026-01-01', true]`. Expected: `[true, '2026-01-01']`. PostgreSQL (`delete from ... using (...)`) and MSSQL have the same problem. Each value must line up with its placeholder.

## Bug 4. `whereIn` on a raw column with its own binding puts the values in the wrong places

```js
knex('t').whereIn(knex.raw('coalesce(region, ?)', ['none']), ['eu', 'us']).toSQL()
```

On PostgreSQL the bindings are `['eu', 'us', 'none']`. Expected: `['none', 'eu', 'us']`. On MySQL, `toString()` gives `` coalesce(region, 'eu') in ('us', 'none') `` instead of `` coalesce(region, 'none') in ('eu', 'us') ``.

## Bug 5. The aliases of `rowNumber`, `rank` and `denseRank` are not quoted

```js
knex('t').select('id').rowNumber('row number', 'id').toString()
```

Actual (PostgreSQL): `select "id", row_number() over (order by "id") as row number from "t"`, which is not valid SQL.

Expected: the alias is quoted like any other identifier of the dialect: `as "row number"` on PostgreSQL, `` as `order` `` on MySQL, `as [row number]` on MSSQL. This holds for `rowNumber`, `rank` and `denseRank`, with or without a partition, and in the callback form (`knex('t').rank('r', (q) => q.orderBy('score').partitionBy('team'))` gives `... as "r" from "t"`).

## Bug 6. A delete with a limit deletes every matching row

```js
knex('jobs').where('status', 'done').limit(1000).del()
```

knex drops the limit without a word, on every dialect, so this deletes every done job.

Expected:

- MySQL keeps the limit: `` delete from `t` where `a` = 1 limit 5 `` for `knex('t').where('a', 1).limit(5).del()`.
- Every other dialect (PostgreSQL, SQLite, MSSQL and the rest) throws an error when such a delete is compiled (`toString()`, `toSQL()` or running it), instead of dropping the limit.
- In the same way, a delete with `having(...)`, and a `truncate()` with a `where(...)` or a `limit(...)`, are built today as a plain delete or truncate. They must throw on every dialect.

## Bug 7. SQLite: a multi-row upsert ignores its `where`

```js
knex('t')
  .insert([{ id: 1, v: 'b' }, { id: 2, v: 'y' }])
  .onConflict('id')
  .merge()
  .where('t.v', '<', 'm')
```

With one row, the `where` ends up in the `do update set ... where` clause. With several rows it is dropped, so every conflicting row is updated. Expected: the `where` applies with several rows too (also with `merge(['v'])`), and the SQL still runs on SQLite.

## Bug 8. SQLite: `insert({})` with `returning` returns nothing

```js
knex('t').insert({}).returning('id')
```

knex builds `` insert into `t` default values `` with no `returning` clause, so no row comes back. Expected: the returning columns come back, as for a non-empty insert. SQLite supports `returning` after `default values`. The same goes for `insert([{}])` and for several returning columns.

## Bug 9. SQLite: `whereILike` builds SQL that SQLite cannot run

```js
knex('t').whereILike('name', '%ab%')
```

knex builds `` select * from `t` where `name` ilike ? ``. SQLite has no `ilike`, so the query fails. Expected: SQL that runs on SQLite and matches without regard to case (SQLite's `like` already ignores case for ASCII letters). `orWhereILike` has the same problem.

## Bug 10. MySQL: the null-safe equality operator `<=>` is refused

```js
knex('t').where('deleted_at', '<=>', null)
```

This throws `The operator "<=>" is not permitted`. Expected: `` select * from `t` where `deleted_at` <=> NULL ``, and with a value, `` knex('t').where('a', '<=>', 5) `` gives `` select * from `t` where `a` <=> 5 ``.

## Bug 11. PostgreSQL: a schema name with a double quote breaks `searchPath`

With `knex({ client: 'pg', searchPath: ['app"x', 'public'], connection: ... })`, knex sends `set search_path to "app"x","public"` on each new connection, which is broken SQL.

Expected: `set search_path to "app""x","public"` (inside a quoted name, a double quote is written twice). The same for a single string: `searchPath: 'x"y'` gives `set search_path to "x""y"`. Plain names are unchanged: `set search_path to "app","public"`.

---

## Feature A. PostgreSQL: the `similar to` and `not similar to` operators

```js
knex('t').where('name', 'similar to', '%(b|d)%').toString()
// select * from "t" where "name" similar to '%(b|d)%'
knex('t').where('name', 'not similar to', '%(b|d)%').toString()
// select * from "t" where "name" not similar to '%(b|d)%'
```

Like other operators, they are accepted in any letter case and written in lower case in the SQL: `where('name', 'SIMILAR TO', 'a%').orWhere('name', 'Not Similar To', 'b%')` gives `where "name" similar to $1 or "name" not similar to $2` with native bindings.

## Feature B. `table.dropUniqueIfExists(columns, indexName?)`

Works like `dropUnique(columns, indexName?)` (same default name, same handling of a given name and of `withSchema`), but does not fail when the unique constraint or index does not exist. Expected SQL for `knex.schema.alterTable('users', (t) => t.dropUniqueIfExists(['email']))`:

- PostgreSQL: `alter table "users" drop constraint if exists "users_email_unique"`
- SQLite: `` drop index if exists `users_email_unique` ``
- MSSQL: `DROP INDEX IF EXISTS [users_email_unique] ON [users]`
- CockroachDB: `drop index if exists "users"@"users_email_unique" cascade`

With a schema and a name on PostgreSQL: `knex.schema.withSchema('s').alterTable('users', (t) => t.dropUniqueIfExists(['a', 'b'], 'ab_uq'))` gives `alter table "s"."users" drop constraint if exists "ab_uq"`.

## Feature C. PostgreSQL: a `defaultDateTimePrecision` setting

A new top-level option: `knex({ client: 'pg', defaultDateTimePrecision: 3 })`. When it is set, `timestamp`, `datetime` and the two columns that `timestamps()` creates get that precision, unless the column gives its own:

```js
knex({ client: 'pg', defaultDateTimePrecision: 3 }).schema.createTable('e', (t) => {
  t.timestamp('a');
  t.datetime('b');
  t.time('d');
}).toString()
// create table "e" ("a" timestamptz(3), "b" timestamptz(3), "d" time)
```

- `time` columns are not affected.
- It works without time zone too: `t.timestamp('a', { useTz: false })` gives `"a" timestamp(3)`.
- `t.timestamps(true, true)` gives `"created_at" timestamptz(3) not null default CURRENT_TIMESTAMP, "updated_at" timestamptz(3) not null default CURRENT_TIMESTAMP`.
- 0 is a valid precision: `defaultDateTimePrecision: 0` gives `"a" timestamptz(0)`.
- A precision given on the column wins: `t.timestamp('c', { precision: 6 })` stays `timestamptz(6)`.
- It also applies when altering a column: with `defaultDateTimePrecision: 2`, `t.timestamp('a').alter()` ends in `alter table "e" alter column "a" type timestamptz(2) using ("a"::timestamptz(2))`.
- Without the option, nothing changes.
