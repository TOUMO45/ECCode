'use strict';
// Ticket 4 (accounting): AV-3310, delivered on Saturday 31 October, is on no invoice.
// Rules: docs/invoicing.md (one invoice per customer and delivery month, first to last day included, every
// record on exactly one invoice, period), docs/calendar.md (month lengths), docs/cli.md (calendar, invoice).
const test = require('node:test');
const assert = require('node:assert');
const { live, cli, T } = require('./harness');

/** An ATLANTICO pallet load Porto -> Madrid, on time unless said otherwise. */
function av(id, depart, promised, delivered) {
  return { id, customer: 'ATLANTICO', from: 'OPO', to: 'MAD', ready: `${depart}T09:00`, pieces: [{ count: 8, dims: '120x80x140', weight: 610 }], legs: [{ lane: 'OPO-MAD', depart }], promised, delivered };
}
const AV_3302 = av('AV-3302', '2026-10-19', '2026-10-21', '2026-10-21');
const AV_3310 = av('AV-3310', '2026-10-28', '2026-10-30', '2026-10-31');

const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
/** A Lisbon -> Porto record delivered (on time) on `day`, which left 3 days before. */
function lisOpo(day) {
  const [y, m, d] = day.split('-').map(Number);
  const depart = iso(y, m, d - 3);
  return { id: `Y-${day}`, customer: 'MERCEARIA', from: 'LIS', to: 'OPO', ready: `${depart}T09:00`, pieces: [{ count: 1, dims: '120x80x100', weight: 300 }], legs: [{ lane: 'LIS-OPO', depart }], promised: day, delivered: day };
}
/** The ids of the shipments on an invoice, once each, in line order. */
const ids = (inv) => [...new Set(inv.lines.map((l) => l.shipment))];
const invoiceSteps = (customer, months, shipments) => months.map((month) => ({ call: 'invoice', args: [{ customer, month, shipments }] }));

test('ticket 4: the reported October invoice holds AV-3310 (delivered Saturday 31 October)', T, () => {
  const inv = live.call('invoice', { customer: 'ATLANTICO', month: '2026-10', shipments: [AV_3302, AV_3310], number: 'TL-2026-0231' });
  assert.deepStrictEqual(inv.period, { from: '2026-10-01', to: '2026-10-31' });
  assert.deepStrictEqual(inv.lines.map((l) => [l.shipment, l.kind, l.amount]), [
    ['AV-3302', 'freight', 108092],
    ['AV-3302', 'fuel', 14592],
    ['AV-3310', 'freight', 108092],
    ['AV-3310', 'fuel', 14592],
  ]);
  assert.deepStrictEqual([inv.net, inv.vat, inv.total], [245368, 0, 245368]);
});

test('ticket 4: the November invoice does not hold AV-3310, and covers 1 to 30 November', T, () => {
  const inv = live.call('invoice', { customer: 'ATLANTICO', month: '2026-11', shipments: [AV_3302, AV_3310] });
  assert.deepStrictEqual(inv.period, { from: '2026-11-01', to: '2026-11-30' });
  assert.deepStrictEqual(inv.lines, []);
});

test('ticket 4: the invoice period of every month of 2026 runs from its first to its last day', T, () => {
  const months = Array.from({ length: 12 }, (_, i) => `2026-${pad(i + 1)}`);
  const r = live.run(invoiceSteps('ATLANTICO', months, []));
  const last = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  assert.deepStrictEqual(r.map((x) => x.ok && x.ok.period), months.map((m, i) => ({ from: `${m}-01`, to: `${m}-${last[i]}` })));
});

test('ticket 4: February in leap and common years, and the 30-day months', T, () => {
  const months = ['2028-02', '2026-02', '2100-02', '2000-02', '2026-04', '2027-06', '2027-09', '2027-11'];
  const r = live.run(invoiceSteps('ATLANTICO', months, []));
  assert.deepStrictEqual(r.map((x) => x.ok && x.ok.period.to), ['2028-02-29', '2026-02-28', '2100-02-28', '2000-02-29', '2026-04-30', '2027-06-30', '2027-09-30', '2027-11-30']);
});

test('ticket 4: a year of deliveries on the first and last day of each month: each on exactly one invoice', T, () => {
  const months = [];
  for (let i = 0; i < 12; i++) months.push(`${i < 11 ? 2026 : 2027}-${pad(((i + 1) % 12) + 1)}`); // 2026-02 ... 2027-01
  const records = [];
  for (const m of months) {
    const [y, mm] = m.split('-').map(Number);
    records.push(lisOpo(`${m}-01`), lisOpo(iso(y, mm + 1, 0)));
  }
  const r = live.run(invoiceSteps('MERCEARIA', months, records));
  const seen = {};
  r.forEach((x, i) => {
    if (x.error) throw new Error(`${months[i]}: ${x.error.code} ${x.error.message}`);
    for (const id of ids(x.ok)) (seen[id] = seen[id] || []).push(months[i]);
  });
  const expected = {};
  for (const rec of records) expected[rec.id] = [rec.delivered.slice(0, 7)];
  assert.deepStrictEqual(seen, expected);
});

test('ticket 4: deliveries on 31 July, 31 August and 31 December are invoiced in their month', T, () => {
  const recs = ['2026-07-31', '2026-08-31', '2026-12-31'].map(lisOpo);
  const r = live.run(invoiceSteps('MERCEARIA', ['2026-07', '2026-08', '2026-12'], recs));
  assert.deepStrictEqual(r.map((x) => x.ok && ids(x.ok)), [['Y-2026-07-31'], ['Y-2026-08-31'], ['Y-2026-12-31']]);
});

test('ticket 4: a delivery on the 1st is not on the previous month\'s invoice', T, () => {
  const cases = [['2026-09', '2026-10-01'], ['2026-11', '2026-12-01'], ['2026-06', '2026-07-01'], ['2026-12', '2027-01-01']];
  const r = live.run(cases.map(([month, day]) => ({ call: 'invoice', args: [{ customer: 'MERCEARIA', month, shipments: [lisOpo(day)] }] })));
  assert.deepStrictEqual(r.map((x) => x.ok && ids(x.ok)), [[], [], [], []]);
});

test('ticket 4: weekend deliveries are invoiced in their delivery month', T, () => {
  const sat = av('AV-W1', '2026-06-10', '2026-06-12', '2026-06-13');
  const sun = av('AV-W2', '2026-10-28', '2026-10-30', '2026-11-01');
  const r = live.run(invoiceSteps('ATLANTICO', ['2026-06', '2026-10', '2026-11'], [sat, sun, AV_3310]));
  assert.deepStrictEqual(r.map((x) => x.ok && ids(x.ok)), [['AV-W1'], ['AV-3310'], ['AV-W2']]);
  // Delivered on a weekend after a Friday promise: 0 working days late, so no credit line.
  assert.deepStrictEqual(r[1].ok.lines.map((l) => l.kind), ['freight', 'fuel']);
});

test('ticket 4: the command line calendar lists a month up to its last day', T, () => {
  const last = (depot, month) => {
    const r = cli(['calendar', depot, month]);
    assert.strictEqual(r.status, 0, r.stderr);
    const days = r.stdout.trim().split('\n');
    return [days[0], days[days.length - 1], days.length];
  };
  assert.deepStrictEqual(last('MAD', '2026-08'), ['2026-08-03', '2026-08-31', 21]);
  assert.deepStrictEqual(last('LIS', '2026-09'), ['2026-09-01', '2026-09-30', 22]);
  assert.deepStrictEqual(last('LIS', '2026-12'), ['2026-12-02', '2026-12-31', 20]);
});

test('ticket 4: the command line invoice for October holds AV-3310', T, () => {
  const r = cli(['invoice', 'records.json', '--customer', 'ATLANTICO', '--month', '2026-10', '--format', 'json'], { 'records.json': [AV_3302, AV_3310] });
  assert.strictEqual(r.status, 0, r.stderr);
  const inv = JSON.parse(r.stdout);
  assert.deepStrictEqual(ids(inv), ['AV-3302', 'AV-3310']);
  assert.strictEqual(inv.total, 245368);
});
