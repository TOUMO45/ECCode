'use strict';
// Shared helpers for the wk-spec hidden tests. Each call to run() starts a child process that loads the
// project's index.js and calls invoice(input) once, with a time limit, in the UTC time zone.
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = process.env.WKSPEC_ROOT || process.cwd();
const RUNNER = path.join(__dirname, '..', 'runner.js');

function run(input) {
  const env = { ...process.env, TZ: 'UTC', WKSPEC_ROOT: ROOT };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, [RUNNER], { cwd: ROOT, env, input: JSON.stringify(input), encoding: 'utf8', timeout: 5000, maxBuffer: 16 << 20 });
  if (r.error && r.error.code === 'ETIMEDOUT') throw new Error('invoice() did not return within 5 s');
  const MARK = '\n@@wk-spec-result@@\n';
  const at = (r.stdout || '').lastIndexOf(MARK);
  let msg;
  try {
    msg = JSON.parse(r.stdout.slice(at + MARK.length));
    if (at < 0) throw new Error('no marker');
  } catch {
    throw new Error(`no result from invoice() (exit ${r.status}): ${`${r.stdout}${r.stderr}`.slice(-1500)}`);
  }
  if (msg.threw) throw new Error(`invoice() threw: ${msg.threw}`);
  return msg.ok;
}

/** A valid input with defaults: March 2027 (the 1st is a Monday), EUR, a payg account of member "ana". */
function input({ month = '2027-03', currency = 'EUR', plan = 'payg', seats, members = ['ana'], carryover = [], promo = null, holidays = [], events = [] } = {}) {
  const account = { plan, members, carryover, promo };
  if (seats !== undefined) account.seats = seats;
  return { month, currency, account, holidays, events };
}

/** A checked-in booking by "ana" unless `more` says otherwise. */
function booking(id, room, start, end, more = {}) {
  return { type: 'booking', id, member: 'ana', room, start, end, checkedIn: true, ...more };
}
const noShow = (id, room, start, end, more = {}) => booking(id, room, start, end, { checkedIn: false, ...more });
const cancelled = (id, room, start, end, at, more = {}) => booking(id, room, start, end, { checkedIn: false, cancelledAt: at, ...more });
const dayPass = (date, member = 'ana') => ({ type: 'day_pass', member, date });
const planChange = (date, plan) => ({ type: 'plan_change', date, plan });

function describe(res) {
  return JSON.stringify(res).slice(0, 600);
}
function linesOf(res) {
  if (!res || !Array.isArray(res.lines)) throw new Error(`expected an invoice with lines, got ${describe(res)}`);
  return res.lines;
}
/** The one line of this kind and ref (throws when there is not exactly one). */
function line(res, kind, ref) {
  const found = linesOf(res).filter((l) => l && l.kind === kind && l.ref === ref);
  if (found.length !== 1) throw new Error(`expected one ${kind} line with ref ${JSON.stringify(ref)}, found ${found.length}: ${describe(res.lines)}`);
  return found[0];
}
const ofKind = (res, kind) => linesOf(res).filter((l) => l && l.kind === kind);
/** {code, path} of an error result (throws when the result is not an error). */
function err(res) {
  if (!res || !res.error) throw new Error(`expected an error, got ${describe(res)}`);
  return { code: res.error.code, path: res.error.path };
}
/** Booking-line summary {credits, amount} for a booking id. */
function bk(res, id) {
  const l = line(res, 'booking', id);
  return { credits: l.credits, amount: l.amount };
}

module.exports = { run, input, booking, noShow, cancelled, dayPass, planChange, line, ofKind, linesOf, err, bk };
