const knex = require('./calib-fable-knex-issues');
const { DatabaseSync } = require('node:sqlite');
const pg = knex({ client: 'pg' }), my = knex({ client: 'mysql2' }), sq = knex({ client: 'sqlite3', useNullAsDefault: true }), ms = knex({ client: 'mssql' });
const crdb = knex({client:'cockroachdb'}), rs = knex({client:'redshift'}), ora = knex({client:'oracledb'}), bs = knex({client:'better-sqlite3', useNullAsDefault:true});
const p = (f) => { try { const r = f(); console.log(typeof r === 'string' ? r : JSON.stringify(r)); } catch (e) { console.log('THROW', e.message); } };
const ts = (q) => { const s = q.toSQL(); return { sql: s.sql, bindings: s.bindings }; };
console.log('--1');
p(() => pg('users').withSchema('app').select('*').where('id', 1).forUpdate('users').toString());
p(() => pg('users').withSchema('app').forShare('users', 'accounts').skipLocked().toString());
p(() => pg('users').withSchema('app').forNoKeyUpdate('users').noWait().toString());
p(() => pg('users').withSchema('app').forKeyShare(['users','a']).toString());
p(() => pg('users').withSchema('app').forUpdate(['users','a']).toString());
p(() => pg('users').forUpdate().toString());
console.log('--2');
const q2 = () => pg('invoices').update({ status: 'paid' }).updateFrom(pg('payments').where('payments.ok', true).as('p')).where('invoices.customer_id', 7);
p(() => ts(q2())); p(() => q2().toString());
p(() => pg('invoices').update({ status: 'paid' }).updateFrom('p').where('id', 7).returning('id').toString());
console.log('--3');
for (const k of [my, pg, ms, sq, rs, crdb, ora]) {
  const q = () => k('sessions').join(k('users').where('users.banned', true).as('b'), 'sessions.user_id', 'b.id').where('sessions.created_at', '<', '2026-01-01').del();
  p(() => ts(q())); p(() => q().toString());
}
p(() => ts(ms('sessions').join(ms('users').where('users.banned', true).as('b'), 'sessions.user_id', 'b.id').where('x', 3).del('id', {includeTriggerModifications: true})));
console.log('--4');
for (const k of [pg, my, sq, ms, ora]) {
  p(() => ts(k('t').whereIn(k.raw('coalesce(region, ?)', ['none']), ['eu', 'us'])));
  p(() => k('t').whereIn(k.raw('coalesce(region, ?)', ['none']), ['eu', 'us']).toString());
}
p(() => my('t').whereIn(['a','b'], [[1,2],[3,4]]).whereNotIn('c', my('x').select('id').where('y', 3)).toString());
p(() => my('t').join('u', function(){ this.onIn(my.raw('f(?)',[1]), [2,3]) }).toString());
console.log('--5');
p(() => pg('t').select('id').rowNumber('row number', 'id').toString());
p(() => my('t').select('id').rank('order', 'id', 'team').toString());
p(() => ms('t').select('id').denseRank('row number', ['id'], ['a']).toString());
p(() => pg('t').rank('r', (q) => q.orderBy('score').partitionBy('team')).toString());
p(() => pg('t').rank('r', pg.raw('order by x')).toString());
p(() => pg('t').rank(null, 'x').toString());
p(() => ora('t').rowNumber('rn', 'x').toString());
console.log('--6');
p(() => my('t').where('a', 1).limit(5).del().toString());
p(() => ts(my('t').where('a', 1).orderBy('b').limit(5).del()));
p(() => my('t').where('a', 1).orderBy('b').del().toString());
for (const k of [pg, sq, ms, rs, crdb, ora, bs]) p(() => k('t').where('a', 1).limit(5).del().toString());
for (const k of [my, pg, sq, ms]) { p(() => k('t').having('a', '>', 1).del().toString()); p(() => k('t').where('a',1).truncate().toSQL()); p(() => k('t').limit(1).truncate().toString()); p(() => k('t').truncate().toString()); p(() => k('t').where('a',1).del().toString());}
console.log('--7,8,9');
const db = new DatabaseSync(':memory:');
db.exec('create table t (id integer primary key, v text, name text)');
const run = (q) => { const s = q.toSQL(); console.log(s.sql, JSON.stringify(s.bindings)); return db.prepare(s.sql).all(...s.bindings); };
run(sq('t').insert([{ id: 1, v: 'a' }, { id: 2, v: 'z' }]));
for (const m of [undefined, ['v']]) {
  console.log(run(sq('t').insert([{ id: 1, v: 'b' }, { id: 2, v: 'y' }]).onConflict('id').merge(m).where('t.v', '<', 'm').returning('*')));
  console.log(run(sq('t').select('id','v')));
}
console.log(run(sq('t').insert({ id: 1, v: 'c' }).onConflict('id').merge().where('t.v', '<', 'm')));
console.log(run(sq('t').insert({}).returning('id')));
console.log(run(sq('t').insert([{}]).returning(['id', 'v'])));
console.log(run(sq('t').insert({})));
p(() => JSON.stringify(sq('t').insert({}).returning('id').toSQL().returning));
run(sq('t').insert({ name: 'xABy' }));
console.log(run(sq('t').whereILike('name', '%ab%').orWhereILike('name', 'q').select('id')));
console.log(run(sq('t').not.whereILike('name', '%ab%').select('id')));
console.log('--10');
p(() => my('t').where('deleted_at', '<=>', null).toString());
p(() => my('t').where('a', '<=>', 5).toString());
p(() => pg('t').where('a', '<=>', 5).toString());
p(() => knex({client:'mysql'})('t').having('a', '<=>', 5).toString());
console.log('--A');
p(() => pg('t').where('name', 'similar to', '%(b|d)%').toString());
p(() => pg('t').where('name', 'not similar to', '%(b|d)%').toString());
p(() => pg('t').where('name', 'SIMILAR TO', 'a%').orWhere('name', 'Not Similar To', 'b%').toSQL().toNative());
p(() => crdb('t').where('name', 'similar to', 'a%').toString());
p(() => my('t').where('name', 'similar to', 'a%').toString());
console.log('--11');
for (const sp of [['app"x', 'public'], 'x"y', ['app', 'public']]) {
  const c = knex({ client: 'pg', searchPath: sp }).client;
  c.setSchemaSearchPath({ query(sql, cb) { console.log(sql); cb(); } });
}
