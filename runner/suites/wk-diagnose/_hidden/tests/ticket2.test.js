'use strict';
// Ticket 2 (Porto operations): PF-5531 missed a same-day departure it had made.
// Rules: docs/calendar.md (cutoff times and their precedence, local time with no time zones, 08:00 at a hub),
// docs/data.md (depot cutoff field, INVALID_CATALOG), docs/routing.md, docs/consolidation.md, docs/cli.md.
const test = require('node:test');
const assert = require('node:assert');
const { live, tables, withTables, withEnv, cli, req, T } = require('./harness');

const PF_5531 = { id: 'PF-5531', customer: 'PORTOFIX', from: 'OPO', to: 'SEV', ready: '2026-05-20T16:20', pieces: [{ count: 4, dims: '120x80x130', weight: 350 }] };

const legs = (r) => r.legs.map((l) => [l.lane, l.depart, l.arrive]);
/** The first leg's departure day of several requests, or the error code. */
function departures(session, requests) {
  return session.run(requests.map((r) => ({ call: 'route', args: [r] }))).map((x) => (x.ok ? x.ok.legs[0].depart : `threw ${x.error.code}`));
}

test('ticket 2: the reported plan: PF-5531 leaves Porto the same day and arrives on 25 May', T, () => {
  const p = live.call('plan', [PF_5531]);
  assert.deepStrictEqual(p.unplanned, []);
  assert.deepStrictEqual(legs(p.shipments['PF-5531']), [
    ['OPO-LIS', '2026-05-20', '2026-05-21'],
    ['LIS-SEV', '2026-05-21', '2026-05-25'],
  ]);
  assert.strictEqual(p.shipments['PF-5531'].eta, '2026-05-25');
});

test('ticket 2: the route and the quote of PF-5531', T, () => {
  const [r, q] = live.run([{ call: 'route', args: [PF_5531] }, { call: 'quote', args: [PF_5531] }]);
  assert.deepStrictEqual(legs(r.ok), [
    ['OPO-LIS', '2026-05-20', '2026-05-21'],
    ['LIS-SEV', '2026-05-21', '2026-05-25'],
  ]);
  assert.strictEqual(q.ok.eta, '2026-05-25');
  assert.deepStrictEqual(q.ok.legs.map((l) => l.lane), ['OPO-LIS', 'LIS-SEV']);
});

test('ticket 2: Porto\'s 17:00 cutoff: ready at or before 17:00 leaves the same day', T, () => {
  const at = (time) => req({ from: 'OPO', to: 'LIS', ready: `2026-06-17T${time}` });
  assert.deepStrictEqual(departures(live, [at('15:00'), at('16:01'), at('16:59'), at('17:00'), at('17:01'), at('18:00')]), [
    '2026-06-17', '2026-06-17', '2026-06-17', '2026-06-17', '2026-06-18', '2026-06-18',
  ]);
});

test('ticket 2: Porto\'s cutoff in winter too (no summer-time effect)', T, () => {
  const r = live.run([
    { call: 'route', args: [req({ from: 'OPO', to: 'LIS', ready: '2026-01-14T16:30' })] },
    { call: 'route', args: [req({ from: 'OPO', to: 'MAD', ready: '2026-11-20T16:45' })] },
  ]);
  assert.deepStrictEqual(legs(r[0].ok), [['OPO-LIS', '2026-01-14', '2026-01-15']]);
  assert.deepStrictEqual(legs(r[1].ok), [['OPO-MAD', '2026-11-20', '2026-11-24']]);
});

test('ticket 2: Barcelona\'s 15:30 cutoff is earlier than the default', T, () => {
  const at = (to, time) => req({ from: 'BCN', to, customer: 'CASAMORA', ready: `2026-06-17T${time}` });
  assert.deepStrictEqual(departures(live, [at('MAD', '15:30'), at('MAD', '15:31'), at('MAD', '15:59'), at('VLC', '15:45')]), [
    '2026-06-17', '2026-06-18', '2026-06-18', '2026-06-19',
  ]);
});

test('ticket 2: Valencia\'s 16:30 cutoff', T, () => {
  const at = (time) => req({ from: 'VLC', to: 'MAD', customer: 'CASAMORA', ready: `2026-06-17T${time}` });
  assert.deepStrictEqual(departures(live, [at('16:00'), at('16:15'), at('16:30'), at('16:31')]), ['2026-06-17', '2026-06-17', '2026-06-17', '2026-06-18']);
});

test('ticket 2: depots without their own cutoff keep the 16:00 default', T, () => {
  const at = (from, to, time) => req({ from, to, ready: `2026-06-17T${time}` });
  assert.deepStrictEqual(departures(live, [
    at('LIS', 'MAD', '16:00'), at('LIS', 'MAD', '16:01'), at('LIS', 'MAD', '16:20'),
    at('MAD', 'SEV', '16:00'), at('MAD', 'SEV', '16:01'),
    at('SEV', 'MAD', '16:00'), at('SEV', 'MAD', '16:01'),
    at('ZAZ', 'MAD', '16:00'), at('ZAZ', 'MAD', '16:01'),
  ]), ['2026-06-17', '2026-06-18', '2026-06-18', '2026-06-17', '2026-06-18', '2026-06-17', '2026-06-18', '2026-06-17', '2026-06-19']);
});

test('ticket 2: a lane\'s own cutoff wins over its origin depot\'s', T, () => {
  assert.deepStrictEqual(departures(live, [
    req({ from: 'LIS', to: 'OPO', ready: '2026-06-17T18:30' }), req({ from: 'LIS', to: 'OPO', ready: '2026-06-17T18:31' }),
    req({ from: 'MAD', to: 'BCN', ready: '2026-06-17T19:00' }), req({ from: 'MAD', to: 'BCN', ready: '2026-06-17T19:01' }),
  ]), ['2026-06-17', '2026-06-18', '2026-06-17', '2026-06-18']);
  // A lane cutoff earlier than Porto's 17:00, and one later than Barcelona's 15:30.
  const s = withTables((t) => {
    t.lanes.lanes.find((l) => l.id === 'OPO-LIS').cutoff = '16:30';
    t.lanes.lanes.find((l) => l.id === 'BCN-MAD').cutoff = '18:00';
  });
  assert.deepStrictEqual(departures(s, [
    req({ from: 'OPO', to: 'LIS', ready: '2026-06-17T16:30' }), req({ from: 'OPO', to: 'LIS', ready: '2026-06-17T16:45' }),
    req({ from: 'BCN', to: 'MAD', ready: '2026-06-17T17:00' }), req({ from: 'BCN', to: 'MAD', ready: '2026-06-17T18:01' }),
  ]), ['2026-06-17', '2026-06-18', '2026-06-17', '2026-06-18']);
});

test('ticket 2: a depot\'s own cutoff wins over the network default, earlier or later', T, () => {
  const s = withTables((t) => {
    t.depots.defaults.cutoff = '18:00';
    t.depots.depots.find((d) => d.code === 'LIS').cutoff = '17:15';
  });
  assert.deepStrictEqual(departures(s, [
    req({ from: 'OPO', to: 'LIS', ready: '2026-06-17T17:30' }),
    req({ from: 'LIS', to: 'MAD', ready: '2026-06-17T17:15' }),
    req({ from: 'LIS', to: 'MAD', ready: '2026-06-17T17:16' }),
    req({ from: 'MAD', to: 'SEV', ready: '2026-06-17T17:59' }),
  ]), ['2026-06-18', '2026-06-17', '2026-06-18', '2026-06-17']);
});

test('ticket 2: the cutoff of a hub depot applies to goods arriving there at 08:00', T, () => {
  const s = withTables((t) => {
    t.depots.depots.find((d) => d.code === 'MAD').cutoff = '07:30';
  });
  const r = s.call('route', req({ from: 'OPO', to: 'VLC', ready: '2026-06-15T10:00' }));
  assert.deepStrictEqual(legs(r), [
    ['OPO-MAD', '2026-06-15', '2026-06-17'],
    ['MAD-VLC', '2026-06-18', '2026-06-19'],
  ]);
});

test('ticket 2: a depot cutoff that is not HH:MM is refused with INVALID_CATALOG', T, () => {
  const bad = (code, value) => {
    const t = tables();
    t.depots.depots.find((d) => d.code === code).cutoff = value;
    return { call: 'buildCatalog', args: [t] };
  };
  const r = live.run([bad('OPO', '5pm'), bad('BCN', '24:30'), bad('VLC', '16:45')]);
  assert.deepStrictEqual(r.map((x) => (x.error ? x.error.code : x.ok)), ['INVALID_CATALOG', 'INVALID_CATALOG', true]);
});

test('ticket 2: results do not depend on the server\'s time zone', T, () => {
  for (const TZ of ['UTC', 'Europe/Lisbon', 'Europe/Madrid', 'America/Sao_Paulo', 'Asia/Tokyo']) {
    const [r, b] = withEnv({ TZ }).run([
      { call: 'route', args: [PF_5531] },
      { call: 'route', args: [req({ from: 'BCN', to: 'MAD', ready: '2026-06-17T15:45' })] },
    ]);
    assert.strictEqual(r.ok && r.ok.eta, '2026-05-25', `PF-5531 with TZ=${TZ}`);
    assert.strictEqual(b.ok && b.ok.legs[0].depart, '2026-06-18', `Barcelona 15:45 with TZ=${TZ}`);
  }
});

test('ticket 2: the command line routes PF-5531 the same way', T, () => {
  const r = cli(['route', 'req.json', '--format', 'json'], { 'req.json': PF_5531 });
  assert.strictEqual(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.strictEqual(out.eta, '2026-05-25');
  assert.deepStrictEqual(out.legs.map((l) => l.depart), ['2026-05-20', '2026-05-21']);
});
