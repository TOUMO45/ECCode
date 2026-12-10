'use strict';
// Larkspur Works monthly billing: the reference implementation of SPEC.md (version 3).

const PLANS = {
  payg: { fee: 0, credits: 0, cap: 0, discount: 0, minimum: 1000 },
  flex: { fee: 9900, credits: 40, cap: 20, discount: 0, minimum: 0 },
  core: { fee: 24900, credits: 160, cap: 80, discount: 10, minimum: 0 },
  team: { fee: 19900, credits: 120, cap: 60, discount: 15, minimum: 0 },
};
const ROOMS = {
  pod: { min: 1, credits: [1, 2], cash: [245, 395] },
  huddle: { min: 2, credits: [2, 3], cash: [610, 915] },
  board: { min: 4, credits: [5, 8], cash: [1490, 2235] },
  studio: { min: 8, credits: null, cash: [1975, 1975] },
};
const TAX = { EUR: [21, 100], GBP: [20, 100], CHF: [81, 1000] };
const PROMOS = ['HALFFEE', 'ROOMS15'];
const DAY_PASS = { workday: 3500, other: 2500 };
const NO_SHOW_FEE = 1500;
const LATE_CAP = 4000;
const EXTRA_SEAT = 9950;

// round(num / den) for integers num >= 0, den > 0: nearest, halves up, exact.
function roundDiv(num, den) {
  const t = 2 * num + den;
  const d = 2 * den;
  return (t - (t % d)) / d;
}
function floorDiv(num, den) {
  return (num - (num % den)) / den;
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const daysIn = (y, m) => [31, leap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];

function parseDate(s) {
  if (typeof s !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const y = +m[1];
  const mo = +m[2];
  const d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > daysIn(y, mo)) return null;
  return { y, m: mo, d, day: Date.UTC(y, mo - 1, d) / 86400000 };
}
function parseTime(s) {
  if (typeof s !== 'string') return null;
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(s);
  if (!m) return null;
  const date = parseDate(m[1]);
  const hh = +m[2];
  const mm = +m[3];
  if (!date || hh > 23 || mm > 59) return null;
  return { date: m[1], day: date.day, mins: hh * 60 + mm, abs: date.day * 1440 + hh * 60 + mm };
}
const pad = (n, w = 2) => String(n).padStart(w, '0');
function dateOfDay(day) {
  const d = new Date(day * 86400000);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
const weekday = (day) => new Date(day * 86400000).getUTCDay();
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

class Invalid {
  constructor(code, path) {
    this.code = code;
    this.path = path;
  }
}
const bad = (path, code = 'INVALID_INPUT') => {
  throw new Invalid(code, path);
};

function validate(input) {
  if (!isObj(input)) bad('');
  if (typeof input.month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month)) bad('month');
  if (!Object.prototype.hasOwnProperty.call(TAX, input.currency) || typeof input.currency !== 'string') bad('currency');
  const acc = input.account;
  if (!isObj(acc)) bad('account');
  if (typeof acc.plan !== 'string' || !Object.prototype.hasOwnProperty.call(PLANS, acc.plan)) bad('account.plan');
  if (acc.plan === 'team' && !(Number.isInteger(acc.seats) && acc.seats >= 1)) bad('account.seats');
  const ms = acc.members;
  if (!Array.isArray(ms) || ms.length === 0 || ms.some((x) => typeof x !== 'string' || x === '') || new Set(ms).size !== ms.length || (acc.plan !== 'team' && ms.length !== 1)) bad('account.members');
  const month = input.month;
  const inMonth = (dateStr) => dateStr.slice(0, 7) === month;
  if (!Array.isArray(acc.carryover)) bad('account.carryover');
  acc.carryover.forEach((b, i) => {
    const p = `account.carryover[${i}]`;
    if (!isObj(b)) bad(p);
    if (!(Number.isInteger(b.credits) && b.credits >= 1)) bad(`${p}.credits`);
    if (!parseDate(b.expires)) bad(`${p}.expires`);
    if (!inMonth(b.expires)) bad(`${p}.expires`, 'OUT_OF_MONTH');
  });
  if (acc.promo !== undefined && acc.promo !== null && !PROMOS.includes(acc.promo)) bad('account.promo');
  if (!Array.isArray(input.holidays)) bad('holidays');
  input.holidays.forEach((h, i) => {
    if (!parseDate(h)) bad(`holidays[${i}]`);
  });
  if (!Array.isArray(input.events)) bad('events');
  const members = new Set(ms);
  const seenBookings = [];
  const seenPasses = new Set();
  let planChanges = 0;
  input.events.forEach((e, i) => {
    const p = `events[${i}]`;
    if (!isObj(e)) bad(p);
    if (!['booking', 'day_pass', 'plan_change'].includes(e.type)) bad(`${p}.type`);
    if (e.type === 'booking') {
      if (typeof e.id !== 'string' || e.id === '') bad(`${p}.id`);
      if (typeof e.member !== 'string') bad(`${p}.member`);
      if (typeof e.room !== 'string' || !Object.prototype.hasOwnProperty.call(ROOMS, e.room)) bad(`${p}.room`);
      const s = parseTime(e.start);
      if (!s) bad(`${p}.start`);
      const en = parseTime(e.end);
      if (!en) bad(`${p}.end`);
      if (typeof e.checkedIn !== 'boolean') bad(`${p}.checkedIn`);
      const cancelled = e.cancelledAt !== undefined && e.cancelledAt !== null;
      if (cancelled && !parseTime(e.cancelledAt)) bad(`${p}.cancelledAt`);
      if (!members.has(e.member)) bad(`${p}.member`, 'UNKNOWN_MEMBER');
      if (!inMonth(s.date)) bad(`${p}.start`, 'OUT_OF_MONTH');
      if (s.date !== en.date || s.mins < 7 * 60 || en.mins > 22 * 60 || en.abs <= s.abs) bad(p, 'BAD_TIME');
      if (cancelled && e.checkedIn === true) bad(p, 'CONFLICT');
      if (seenBookings.some((o) => o.id === e.id)) bad(`${p}.id`, 'DUPLICATE_ID');
      if (!cancelled && seenBookings.some((o) => !o.cancelled && o.member === e.member && s.abs < o.end && o.start < en.abs)) bad(p, 'OVERLAP');
      seenBookings.push({ id: e.id, member: e.member, cancelled, start: s.abs, end: en.abs });
    } else if (e.type === 'day_pass') {
      if (typeof e.member !== 'string') bad(`${p}.member`);
      if (!parseDate(e.date)) bad(`${p}.date`);
      if (!members.has(e.member)) bad(`${p}.member`, 'UNKNOWN_MEMBER');
      if (!inMonth(e.date)) bad(`${p}.date`, 'OUT_OF_MONTH');
      const key = `${e.member}/${e.date}`;
      if (seenPasses.has(key)) bad(p, 'CONFLICT');
      seenPasses.add(key);
    } else {
      if (!parseDate(e.date)) bad(`${p}.date`);
      if (typeof e.plan !== 'string' || !Object.prototype.hasOwnProperty.call(PLANS, e.plan)) bad(`${p}.plan`);
      if (!inMonth(e.date)) bad(`${p}.date`, 'OUT_OF_MONTH');
      if (planChanges > 0 || e.plan === acc.plan || e.plan === 'team' || acc.plan === 'team') bad(p, 'CONFLICT');
      planChanges++;
    }
  });
}

function compute(input) {
  const acc = input.account;
  const [year, mon] = input.month.split('-').map(Number);
  const nDays = daysIn(year, mon);
  const firstDay = Date.UTC(year, mon - 1, 1) / 86400000;
  const lastDay = firstDay + nDays - 1;
  const seats = acc.plan === 'team' ? acc.seats : 1;
  const holidays = new Set(input.holidays);
  const isWorkday = (day) => {
    const w = weekday(day);
    return w !== 0 && w !== 6 && !holidays.has(dateOfDay(day));
  };
  const dayPassPrice = (day) => (isWorkday(day) ? DAY_PASS.workday : DAY_PASS.other);

  // Plan segments, fees and grants.
  const change = input.events.find((e) => e.type === 'plan_change');
  let segs = [{ plan: acc.plan, from: firstDay, to: lastDay }];
  if (change) {
    const d = parseDate(change.date).day;
    segs = [
      { plan: acc.plan, from: firstDay, to: d - 1 },
      { plan: change.plan, from: d, to: lastDay },
    ].filter((s) => s.to >= s.from);
  }
  for (const s of segs) {
    const pl = PLANS[s.plan];
    const days = s.to - s.from + 1;
    s.fee = roundDiv(pl.fee * seats * days, nDays);
    s.grant = floorDiv(pl.credits * seats * days, nDays);
  }
  const planOn = (day) => segs.find((s) => s.from <= day && day <= s.to).plan;
  const lastPlan = PLANS[planOn(lastDay)];

  // Buckets in the order credits are taken (R39).
  const carry = acc.carryover.map((b, i) => ({ left: b.credits, until: parseDate(b.expires).day, i, from: -Infinity }));
  carry.sort((a, b) => a.until - b.until || a.i - b.i);
  const grants = segs.map((s) => ({ left: s.grant, from: s.from, until: Infinity }));
  const buckets = [...carry, ...grants];
  const carriedIn = carry.reduce((a, b) => a + b.left, 0);
  const granted = grants.reduce((a, b) => a + b.left, 0);
  const memberLimit = acc.plan === 'team' ? floorDiv((carriedIn + granted) * 40, 100) : Infinity;
  const usedBy = new Map();

  const passes = new Set(input.events.filter((e) => e.type === 'day_pass').map((e) => `${e.member}/${e.date}`));

  // Bookings: status, then booking order.
  const bookings = input.events
    .filter((e) => e.type === 'booking')
    .map((e) => {
      const s = parseTime(e.start);
      const en = parseTime(e.end);
      let status;
      if (e.checkedIn) status = 'used';
      else if (e.cancelledAt !== undefined && e.cancelledAt !== null) {
        const before = s.abs - parseTime(e.cancelledAt).abs;
        status = before >= 1440 ? 'free' : before >= 120 ? 'late' : 'noshow';
      } else status = 'noshow';
      // Billed blocks: start minutes within the day.
      const first = s.mins - (s.mins % 15);
      const lastMinute = en.mins - 1;
      const last = lastMinute - (lastMinute % 15);
      const blocks = [];
      for (let b = first; b <= last; b += 15) blocks.push(b);
      const room = ROOMS[e.room];
      while (blocks.length < room.min) blocks.push(blocks[blocks.length - 1] + 15);
      const workday = isWorkday(s.day);
      const billed = blocks.map((b) => {
        const peak = workday && b >= 9 * 60 && b < 17 * 60 ? 1 : 0;
        return { credits: room.credits ? room.credits[peak] : null, cash: room.cash[peak] };
      });
      return { e, status, day: s.day, date: s.date, start: s.abs, billed };
    })
    .sort((a, b) => a.start - b.start || cmp(a.e.id, b.e.id));

  const lines = [];
  const bookingLines = [];
  const noShowsSeen = new Set();
  for (const b of bookings) {
    if (b.status === 'free') continue;
    if (b.status === 'late') {
      const half = roundDiv(b.billed.reduce((a, x) => a + x.cash, 0), 2);
      bookingLines.push({ kind: 'late_cancel', ref: b.e.id, credits: 0, amount: Math.min(half, LATE_CAP) });
      continue;
    }
    const room = b.e.room;
    const covered = (room === 'pod' || room === 'huddle') && passes.has(`${b.e.member}/${b.date}`);
    let credits = 0;
    let gross = 0;
    for (const blk of b.billed) {
      if (covered) continue;
      if (blk.credits !== null) {
        const usable = buckets.filter((k) => k.from <= b.day && b.day <= k.until);
        const avail = usable.reduce((a, k) => a + k.left, 0);
        const mine = usedBy.get(b.e.member) || 0;
        if (avail >= blk.credits && mine + blk.credits <= memberLimit) {
          let need = blk.credits;
          for (const k of usable) {
            const take = Math.min(k.left, need);
            k.left -= take;
            need -= take;
            if (!need) break;
          }
          credits += blk.credits;
          usedBy.set(b.e.member, mine + blk.credits);
          continue;
        }
      }
      gross += blk.cash;
    }
    const rate = room === 'studio' ? 0 : PLANS[planOn(b.day)].discount;
    const amount = gross - roundDiv(gross * rate, 100);
    b.amount = amount;
    bookingLines.push({ kind: 'booking', ref: b.e.id, credits, amount });
    if (b.status === 'noshow') {
      if (noShowsSeen.has(b.e.member)) bookingLines.push({ kind: 'no_show_fee', ref: b.e.id, credits: 0, amount: NO_SHOW_FEE });
      noShowsSeen.add(b.e.member);
    }
  }

  // Day passes and daily caps.
  const passLines = input.events
    .filter((e) => e.type === 'day_pass')
    .map((e) => ({ date: e.date, member: e.member, line: { kind: 'day_pass', ref: `${e.member}/${e.date}`, credits: 0, amount: dayPassPrice(parseDate(e.date).day) } }))
    .sort((a, b) => cmp(a.date, b.date) || cmp(a.member, b.member))
    .map((x) => x.line);
  const sums = new Map();
  for (const b of bookings) {
    if ((b.status !== 'used' && b.status !== 'noshow') || (b.e.room !== 'pod' && b.e.room !== 'huddle')) continue;
    const key = `${b.e.member}/${b.date}`;
    if (passes.has(key)) continue;
    const cur = sums.get(key) || { member: b.e.member, date: b.date, day: b.day, sum: 0 };
    cur.sum += b.amount;
    sums.set(key, cur);
  }
  const capLines = [...sums.values()]
    .filter((c) => c.sum > dayPassPrice(c.day))
    .sort((a, b) => cmp(a.date, b.date) || cmp(a.member, b.member))
    .map((c) => ({ kind: 'daily_cap', ref: `${c.member}/${c.date}`, credits: 0, amount: -(c.sum - dayPassPrice(c.day)) }));

  // Extra seats.
  const extraLines = [];
  if (acc.plan === 'team') {
    const active = new Set(input.events.filter((e) => e.type === 'booking' || e.type === 'day_pass').map((e) => e.member));
    if (active.size > seats) extraLines.push({ kind: 'extra_seats', ref: null, credits: 0, amount: EXTRA_SEAT * (active.size - seats) });
  }

  lines.push(...segs.map((s) => ({ kind: 'plan_fee', ref: s.plan, credits: 0, amount: s.fee })));
  lines.push(...extraLines, ...passLines, ...bookingLines, ...capLines);

  // Promo.
  const promo = acc.promo || null;
  if (promo) {
    let off = 0;
    if (promo === 'HALFFEE') off = roundDiv(segs.reduce((a, s) => a + s.fee, 0) * 50, 100);
    else {
      const base = bookingLines.filter((l) => l.kind === 'booking').reduce((a, l) => a + l.amount, 0) + capLines.reduce((a, l) => a + l.amount, 0);
      off = roundDiv(base * 15, 100);
    }
    if (off !== 0) lines.push({ kind: 'promo', ref: promo, credits: 0, amount: -off });
  }

  // Minimum.
  const before = lines.reduce((a, l) => a + l.amount, 0);
  if (lastPlan.minimum && before > 0 && before < lastPlan.minimum) lines.push({ kind: 'minimum', ref: null, credits: 0, amount: lastPlan.minimum - before });

  const subtotal = lines.reduce((a, l) => a + l.amount, 0);
  const [tn, td] = TAX[input.currency];
  const tax = roundDiv(subtotal * tn, td);
  let rounding = 0;
  if (input.currency === 'CHF') {
    const r = (subtotal + tax) % 5;
    rounding = r <= 2 ? -r : 5 - r;
  }

  // Month-end credits.
  const used = bookingLines.reduce((a, l) => a + l.credits, 0);
  const expired = carry.reduce((a, k) => a + k.left, 0);
  const grantLeft = grants.reduce((a, k) => a + k.left, 0);
  const carriedOut = Math.min(grantLeft, lastPlan.cap * seats);
  const forfeited = grantLeft - carriedOut;
  const nextLast = Date.UTC(mon === 12 ? year + 1 : year, mon === 12 ? 1 : mon + 1, 0) / 86400000;

  return {
    month: input.month,
    currency: input.currency,
    lines,
    subtotal,
    tax,
    rounding,
    total: subtotal + tax + rounding,
    credits: { carriedIn, granted, used, expired, forfeited, carriedOut, carriedOutExpires: carriedOut ? dateOfDay(nextLast) : null },
  };
}

function invoice(input) {
  try {
    validate(input);
  } catch (e) {
    if (e instanceof Invalid) return { error: { code: e.code, path: e.path } };
    return { error: { code: 'INVALID_INPUT', path: '' } };
  }
  return compute(input);
}

module.exports = { invoice };
