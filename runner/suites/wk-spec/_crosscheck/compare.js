'use strict';
// Cross-checks the reference (_reference/index.js) against a second implementation written apart from it
// (invoice.py), on the hidden tests' scenarios and on random ones: node compare.js [count] [seed]
// Prints each disagreement and exits 1 when there is one.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { invoice } = require('../_reference/index.js');

const count = Number(process.argv[2] || 4000);
let seed = Number(process.argv[3] || 7);
const rand = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const int = (a, b) => a + Math.floor(rand() * (b - a + 1));
const pick = (xs) => xs[int(0, xs.length - 1)];
const pad = (n) => String(n).padStart(2, '0');
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const hm = (mins) => `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`;
const shift = (date, mins, delta) => {
  const t = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) + (mins + delta) * 60000;
  return new Date(t).toISOString().slice(0, 16);
};

function scenario() {
  const [y, m] = pick([[2027, 3], [2028, 2], [2027, 12], [2027, 6], [2027, 2], [2027, 4]]);
  const month = `${y}-${pad(m)}`;
  const nd = daysIn(y, m);
  const day = () => `${month}-${pad(int(1, nd))}`;
  const plan = pick(['payg', 'flex', 'core', 'team']);
  const members = plan === 'team' ? ['ana', 'ben', 'cy', 'Dee', 'eve'].slice(0, int(1, 5)) : [pick(['ana', 'zed', 'Bo'])];
  const account = { plan, members, carryover: [], promo: pick([null, null, 'HALFFEE', 'ROOMS15', undefined]) };
  if (account.promo === undefined) delete account.promo;
  if (plan === 'team') account.seats = int(1, 3);
  for (let i = int(0, 3); i > 0; i--) account.carryover.push({ credits: int(1, 60), expires: day() });
  const holidays = [];
  for (let i = int(0, 3); i > 0; i--) holidays.push(day());
  const events = [];
  const busy = new Map();
  const nb = int(0, 14);
  let id = 0;
  for (let i = 0; i < nb; i++) {
    const member = pick(members);
    const date = rand() < 0.3 ? pick([`${month}-01`, `${month}-02`, `${month}-${pad(nd)}`, ...holidays.slice(0, 1)]) : day();
    const start = int(7 * 60, 21 * 60 + 50);
    const len = pick([1, 5, 10, 14, 15, 16, 25, 30, 45, 60, 75, 90, 120, 150, 180, 240]);
    const end = Math.min(start + len, 22 * 60);
    const b = { type: 'booking', id: rand() < 0.8 ? `b${pad(int(1, 99))}` : `x${id++}`, member, room: pick(['pod', 'pod', 'huddle', 'huddle', 'board', 'studio']), start: `${date}T${hm(start)}`, end: `${date}T${hm(end)}`, checkedIn: rand() < 0.6 };
    if (!b.checkedIn && rand() < 0.5) b.cancelledAt = shift(date, start, -pick([0, 30, 119, 120, 121, 600, 1439, 1440, 1441, 3000, -20]));
    else if (rand() < 0.1) b.cancelledAt = null;
    const key = `${member}/${date}`;
    const list = busy.get(key) || [];
    if (rand() < 0.9 && !b.cancelledAt && list.some(([s, e]) => start < e && s < end)) continue;
    if (!b.cancelledAt) list.push([start, end]);
    busy.set(key, list);
    if (events.some((e) => e.id === b.id) && rand() < 0.9) b.id = `y${id++}`;
    events.push(b);
  }
  for (let i = int(0, 3); i > 0; i--) {
    const p = { type: 'day_pass', member: pick(members), date: rand() < 0.5 && events.length ? (events[int(0, events.length - 1)].start || day()).slice(0, 10) : day() };
    if (events.some((e) => e.type === 'day_pass' && e.member === p.member && e.date === p.date) && rand() < 0.9) continue;
    events.splice(int(0, events.length), 0, p);
  }
  if (plan !== 'team' && rand() < 0.35) {
    events.splice(int(0, events.length), 0, { type: 'plan_change', date: rand() < 0.2 ? `${month}-01` : day(), plan: pick(['payg', 'flex', 'core'].filter((p) => p !== plan)) });
  }
  return { month, currency: pick(['EUR', 'GBP', 'CHF']), account, holidays, events };
}

const MUTATIONS = [
  (s) => { s.month = pick(['2027-13', '2027-3', 202703, null]); },
  (s) => { s.currency = pick(['USD', 'eur', null]); },
  (s) => { s.account.plan = pick(['gold', null]); },
  (s) => { s.account.plan = 'team'; s.account.seats = pick([0, 1.5, '2', undefined]); },
  (s) => { s.account.members = pick([[], ['a', 'a'], [''], 'ana', ['a', 'b']]); },
  (s) => { s.account.carryover = pick([null, [{ credits: 0, expires: `${s.month}-01` }], [{ credits: 2, expires: '2026-01-05' }], [{ credits: 2, expires: `${s.month}-32` }], [5]]); },
  (s) => { s.account.promo = pick(['half', 5]); },
  (s) => { s.holidays = pick([null, ['2027-02-29'], ['x']]); },
  (s) => { if (s.events.length) { const e = s.events[int(0, s.events.length - 1)]; const k = pick(Object.keys(e)); e[k] = pick([null, 'zzz', 3, '2027-03-05T25:00', true]); } },
  (s) => { s.events.push(pick([null, 7, { type: 'refund' }, { type: 'day_pass', member: 'nobody', date: `${s.month}-03` }])); },
  (s) => { if (s.events.length) s.events.push({ ...s.events[int(0, s.events.length - 1)] }); },
];

function main() {
  const scenarios = [];
  const testFile = path.join(__dirname, 'scenarios.jsonl');
  if (fs.existsSync(testFile)) for (const l of fs.readFileSync(testFile, 'utf8').split('\n')) if (l.trim()) scenarios.push(JSON.parse(l));
  for (let i = 0; i < count; i++) {
    const s = scenario();
    if (rand() < 0.15) pick(MUTATIONS)(s);
    scenarios.push(s);
  }
  const tmp = path.join(os.tmpdir(), `wk-spec-compare-${process.pid}.jsonl`);
  fs.writeFileSync(tmp, scenarios.map((s) => JSON.stringify(s)).join('\n') + '\n');
  const py = spawnSync('python3', ['-I', path.join(__dirname, 'invoice.py')], { input: fs.readFileSync(tmp), maxBuffer: 1 << 30, encoding: 'utf8' });
  fs.rmSync(tmp);
  if (py.status !== 0) {
    console.log(py.stderr);
    process.exit(1);
  }
  const outs = py.stdout.trim().split('\n').map((l) => JSON.parse(l));
  let diff = 0;
  let errors = 0;
  const codes = {};
  scenarios.forEach((s, i) => {
    const a = JSON.parse(JSON.stringify(invoice(JSON.parse(JSON.stringify(s)))));
    const b = outs[i];
    if (a.error) {
      errors++;
      codes[a.error.code] = (codes[a.error.code] || 0) + 1;
    }
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      diff++;
      if (diff <= 5) console.log(`DIFF #${i}\n in:  ${JSON.stringify(s)}\n js:  ${JSON.stringify(a)}\n py:  ${JSON.stringify(b)}`);
    }
  });
  console.log(`${scenarios.length} scenarios (${errors} errors: ${JSON.stringify(codes)}), ${diff} disagreements`);
  process.exitCode = diff ? 1 : 0;
}

main();
