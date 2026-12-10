const knex = require('./calib-fable-knex-issues');
const p = (f) => { try { const r = f(); console.log(typeof r === 'string' ? r : JSON.stringify(r)); } catch (e) { console.log('THROW', e.message); } };
for (const c of ['pg','sqlite3','mssql','cockroachdb','mysql2','oracledb','redshift','better-sqlite3']) {
  const k = knex({client:c, useNullAsDefault:true});
  p(() => c+': '+k.schema.alterTable('users', (t) => t.dropUniqueIfExists(['email'])).toString());
  p(() => c+': '+k.schema.withSchema('s').alterTable('users', (t) => t.dropUniqueIfExists(['a', 'b'], 'ab_uq')).toString());
  p(() => c+': '+k.schema.withSchema('s').alterTable('users', (t) => t.dropUnique(['a', 'b'], 'ab_uq')).toString());
}
p(() => knex({client:'mysql2'}).schema.alterTable('users', (t) => t.dropUniqueIfExists(['email'])).toSQL());
