"""A second implementation of SPEC.md, written apart from _reference/index.js, in another language and style.

Used only to cross-check the reference and the hidden tests' expected values (compare.js). Reads one JSON input
per line on stdin, prints one JSON result per line.
"""
import datetime as dt
import json
import re
import sys
from fractions import Fraction as F

PLAN = {
    #        fee   credits cap  discount%  minimum
    'payg': (0, 0, 0, 0, 1000),
    'flex': (9900, 40, 20, 0, None),
    'core': (24900, 160, 80, 10, None),
    'team': (19900, 120, 60, 15, None),
}
ROOM = {
    #          min  (credits off, peak)  (cash off, peak)
    'pod': (1, (1, 2), (245, 395)),
    'huddle': (2, (2, 3), (610, 915)),
    'board': (4, (5, 8), (1490, 2235)),
    'studio': (8, None, (1975, 1975)),
}
RATE = {'EUR': F(21, 100), 'GBP': F(20, 100), 'CHF': F(81, 1000)}


def rnd(x):
    x = F(x)
    assert x >= 0
    fl = x.numerator // x.denominator
    return fl + 1 if x - fl >= F(1, 2) else fl


def fl(x):
    x = F(x)
    return x.numerator // x.denominator


class Err(Exception):
    def __init__(self, code, path):
        self.code, self.path = code, path


def date_of(s):
    if not isinstance(s, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', s):
        return None
    try:
        return dt.date(int(s[:4]), int(s[5:7]), int(s[8:10]))
    except ValueError:
        return None


def time_of(s):
    if not isinstance(s, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}', s):
        return None
    d = date_of(s[:10])
    h, m = int(s[11:13]), int(s[14:16])
    if d is None or h > 23 or m > 59:
        return None
    return dt.datetime(d.year, d.month, d.day, h, m)


def is_bool(v):
    return isinstance(v, bool)


def is_int(v):
    return isinstance(v, int) and not isinstance(v, bool) or (isinstance(v, float) and v.is_integer())


def check(inp):
    if not isinstance(inp, dict):
        raise Err('INVALID_INPUT', '')
    month = inp.get('month')
    if not isinstance(month, str) or not re.fullmatch(r'\d{4}-(0[1-9]|1[0-2])', month):
        raise Err('INVALID_INPUT', 'month')
    if inp.get('currency') not in ('EUR', 'GBP', 'CHF'):
        raise Err('INVALID_INPUT', 'currency')
    acc = inp.get('account')
    if not isinstance(acc, dict):
        raise Err('INVALID_INPUT', 'account')
    plan = acc.get('plan')
    if plan not in PLAN:
        raise Err('INVALID_INPUT', 'account.plan')
    if plan == 'team':
        s = acc.get('seats')
        if not is_int(s) or s < 1:
            raise Err('INVALID_INPUT', 'account.seats')
    mem = acc.get('members')
    ok = isinstance(mem, list) and len(mem) > 0 and all(isinstance(x, str) and x != '' for x in mem)
    ok = ok and len(set(mem)) == len(mem) and (plan == 'team' or len(mem) == 1)
    if not ok:
        raise Err('INVALID_INPUT', 'account.members')
    co = acc.get('carryover')
    if not isinstance(co, list):
        raise Err('INVALID_INPUT', 'account.carryover')
    for i, b in enumerate(co):
        p = f'account.carryover[{i}]'
        if not isinstance(b, dict):
            raise Err('INVALID_INPUT', p)
        c = b.get('credits')
        if not is_int(c) or c < 1:
            raise Err('INVALID_INPUT', p + '.credits')
        d = date_of(b.get('expires'))
        if d is None:
            raise Err('INVALID_INPUT', p + '.expires')
        if b['expires'][:7] != month:
            raise Err('OUT_OF_MONTH', p + '.expires')
    if acc.get('promo') not in (None, 'HALFFEE', 'ROOMS15'):
        raise Err('INVALID_INPUT', 'account.promo')
    hol = inp.get('holidays')
    if not isinstance(hol, list):
        raise Err('INVALID_INPUT', 'holidays')
    for i, h in enumerate(hol):
        if date_of(h) is None:
            raise Err('INVALID_INPUT', f'holidays[{i}]')
    ev = inp.get('events')
    if not isinstance(ev, list):
        raise Err('INVALID_INPUT', 'events')
    for i, e in enumerate(ev):
        p = f'events[{i}]'
        if not isinstance(e, dict):
            raise Err('INVALID_INPUT', p)
        t = e.get('type')
        if t not in ('booking', 'day_pass', 'plan_change'):
            raise Err('INVALID_INPUT', p + '.type')
        earlier = ev[:i]
        if t == 'booking':
            if not isinstance(e.get('id'), str) or e['id'] == '':
                raise Err('INVALID_INPUT', p + '.id')
            if not isinstance(e.get('member'), str):
                raise Err('INVALID_INPUT', p + '.member')
            if e.get('room') not in ROOM:
                raise Err('INVALID_INPUT', p + '.room')
            st = time_of(e.get('start'))
            if st is None:
                raise Err('INVALID_INPUT', p + '.start')
            en = time_of(e.get('end'))
            if en is None:
                raise Err('INVALID_INPUT', p + '.end')
            if not is_bool(e.get('checkedIn')):
                raise Err('INVALID_INPUT', p + '.checkedIn')
            ca = e.get('cancelledAt')
            if ca is not None and time_of(ca) is None:
                raise Err('INVALID_INPUT', p + '.cancelledAt')
            if e['member'] not in mem:
                raise Err('UNKNOWN_MEMBER', p + '.member')
            if e['start'][:7] != month:
                raise Err('OUT_OF_MONTH', p + '.start')
            if st.date() != en.date() or (st.hour, st.minute) < (7, 0) or (en.hour, en.minute) > (22, 0) or en <= st:
                raise Err('BAD_TIME', p)
            if ca is not None and e['checkedIn'] is True:
                raise Err('CONFLICT', p)
            if any(o.get('type') == 'booking' and o['id'] == e['id'] for o in earlier):
                raise Err('DUPLICATE_ID', p + '.id')
            for o in earlier:
                if o.get('type') != 'booking' or o['member'] != e['member']:
                    continue
                if o.get('cancelledAt') is not None or ca is not None:
                    continue
                if st < time_of(o['end']) and time_of(o['start']) < en:
                    raise Err('OVERLAP', p)
        elif t == 'day_pass':
            if not isinstance(e.get('member'), str):
                raise Err('INVALID_INPUT', p + '.member')
            if date_of(e.get('date')) is None:
                raise Err('INVALID_INPUT', p + '.date')
            if e['member'] not in mem:
                raise Err('UNKNOWN_MEMBER', p + '.member')
            if e['date'][:7] != month:
                raise Err('OUT_OF_MONTH', p + '.date')
            if any(o.get('type') == 'day_pass' and o['member'] == e['member'] and o['date'] == e['date'] for o in earlier):
                raise Err('CONFLICT', p)
        else:
            if date_of(e.get('date')) is None:
                raise Err('INVALID_INPUT', p + '.date')
            if e.get('plan') not in PLAN:
                raise Err('INVALID_INPUT', p + '.plan')
            if e['date'][:7] != month:
                raise Err('OUT_OF_MONTH', p + '.date')
            if any(o.get('type') == 'plan_change' for o in earlier) or e['plan'] == plan or 'team' in (plan, e['plan']):
                raise Err('CONFLICT', p)


def key_js(s):
    # JavaScript compares strings by UTF-16 code units.
    return s.encode('utf-16-be')


def bill(inp):
    acc = inp['account']
    y, m = int(inp['month'][:4]), int(inp['month'][5:])
    first = dt.date(y, m, 1)
    nxt = dt.date(y + (m == 12), m % 12 + 1, 1)
    last = nxt - dt.timedelta(days=1)
    ndays = last.day
    seats = acc['seats'] if acc['plan'] == 'team' else 1
    hol = set(inp['holidays'])

    def workday(d):
        return d.weekday() < 5 and d.isoformat() not in hol

    def pass_price(d):
        return 3500 if workday(d) else 2500

    # segments
    segs = [[acc['plan'], first, last]]
    for e in inp['events']:
        if e['type'] == 'plan_change':
            d = date_of(e['date'])
            segs = [[acc['plan'], first, d - dt.timedelta(days=1)], [e['plan'], d, last]]
            segs = [s for s in segs if s[2] >= s[1]]

    def plan_on(d):
        for p, a, b in segs:
            if a <= d <= b:
                return p

    fees, grants = [], []
    for p, a, b in segs:
        days = (b - a).days + 1
        fees.append(rnd(F(PLAN[p][0] * seats * days, ndays)))
        grants.append({'left': fl(F(PLAN[p][1] * seats * days, ndays)), 'from': a})
    carry = [{'left': b['credits'], 'until': date_of(b['expires']), 'i': i} for i, b in enumerate(acc['carryover'])]
    carry.sort(key=lambda b: (b['until'], b['i']))
    carried_in = sum(b['left'] for b in carry)
    granted = sum(g['left'] for g in grants)
    limit = fl(F(2, 5) * (carried_in + granted)) if acc['plan'] == 'team' else None
    used_by = {}

    passes = {(e['member'], e['date']) for e in inp['events'] if e['type'] == 'day_pass'}

    bks = []
    for e in inp['events']:
        if e['type'] != 'booking':
            continue
        st, en = time_of(e['start']), time_of(e['end'])
        if e['checkedIn']:
            status = 'used'
        elif e.get('cancelledAt') is not None:
            mins = (st - time_of(e['cancelledAt'])).total_seconds() / 60
            status = 'free' if mins >= 1440 else 'late' if mins >= 120 else 'noshow'
        else:
            status = 'noshow'
        sm = st.hour * 60 + st.minute
        em = en.hour * 60 + en.minute
        blocks = list(range(sm // 15 * 15, (em - 1) // 15 * 15 + 1, 15))
        mn, cr, cash = ROOM[e['room']]
        while len(blocks) < mn:
            blocks.append(blocks[-1] + 15)
        wd = workday(st.date())
        billed = []
        for b in blocks:
            pk = 1 if (wd and 540 <= b < 1020) else 0
            billed.append((cr[pk] if cr else None, cash[pk]))
        bks.append({'e': e, 'status': status, 'date': st.date(), 'st': st, 'billed': billed})
    bks.sort(key=lambda b: (b['st'], key_js(b['e']['id'])))

    blines = []
    seen_ns = set()
    amounts = {}
    for b in bks:
        e = b['e']
        if b['status'] == 'free':
            continue
        if b['status'] == 'late':
            fee = min(rnd(F(sum(c for _, c in b['billed']), 2)), 4000)
            blines.append({'kind': 'late_cancel', 'ref': e['id'], 'credits': 0, 'amount': fee})
            continue
        covered = e['room'] in ('pod', 'huddle') and (e['member'], b['date'].isoformat()) in passes
        used = 0
        gross = 0
        for cost, cash in b['billed']:
            if covered:
                continue
            if cost is not None:
                usable = [k for k in carry if b['date'] <= k['until']] + [g for g in grants if g['from'] <= b['date']]
                ok = sum(k['left'] for k in usable) >= cost
                if limit is not None and used_by.get(e['member'], 0) + cost > limit:
                    ok = False
                if ok:
                    need = cost
                    for k in usable:
                        t = min(need, k['left'])
                        k['left'] -= t
                        need -= t
                    used += cost
                    used_by[e['member']] = used_by.get(e['member'], 0) + cost
                    continue
            gross += cash
        disc = 0 if e['room'] == 'studio' else PLAN[plan_on(b['date'])][3]
        amt = gross - rnd(F(gross * disc, 100))
        amounts[e['id']] = amt
        blines.append({'kind': 'booking', 'ref': e['id'], 'credits': used, 'amount': amt})
        if b['status'] == 'noshow':
            if e['member'] in seen_ns:
                blines.append({'kind': 'no_show_fee', 'ref': e['id'], 'credits': 0, 'amount': 1500})
            seen_ns.add(e['member'])

    plines = sorted(
        [e for e in inp['events'] if e['type'] == 'day_pass'], key=lambda e: (e['date'], key_js(e['member'])))
    plines = [{'kind': 'day_pass', 'ref': f"{e['member']}/{e['date']}", 'credits': 0,
               'amount': pass_price(date_of(e['date']))} for e in plines]

    sums = {}
    for b in bks:
        e = b['e']
        if b['status'] in ('used', 'noshow') and e['room'] in ('pod', 'huddle'):
            k = (e['member'], b['date'].isoformat())
            if k in passes:
                continue
            sums[k] = sums.get(k, 0) + amounts[e['id']]
    clines = []
    for (mem, d) in sorted(sums, key=lambda k: (k[1], key_js(k[0]))):
        over = sums[(mem, d)] - pass_price(date_of(d))
        if over > 0:
            clines.append({'kind': 'daily_cap', 'ref': f'{mem}/{d}', 'credits': 0, 'amount': -over})

    lines = [{'kind': 'plan_fee', 'ref': s[0], 'credits': 0, 'amount': f} for s, f in zip(segs, fees)]
    if acc['plan'] == 'team':
        active = {e['member'] for e in inp['events'] if e['type'] in ('booking', 'day_pass')}
        if len(active) > seats:
            lines.append({'kind': 'extra_seats', 'ref': None, 'credits': 0, 'amount': 9950 * (len(active) - seats)})
    lines += plines + blines + clines

    promo = acc.get('promo')
    if promo == 'HALFFEE':
        off = rnd(F(sum(fees), 2))
    elif promo == 'ROOMS15':
        off = rnd(F(15, 100) * (sum(l['amount'] for l in blines if l['kind'] == 'booking') + sum(l['amount'] for l in clines)))
    else:
        off = 0
    if off:
        lines.append({'kind': 'promo', 'ref': promo, 'credits': 0, 'amount': -off})

    minimum = PLAN[plan_on(last)][4]
    so_far = sum(l['amount'] for l in lines)
    if minimum and 0 < so_far < minimum:
        lines.append({'kind': 'minimum', 'ref': None, 'credits': 0, 'amount': minimum - so_far})

    sub = sum(l['amount'] for l in lines)
    tax = rnd(RATE[inp['currency']] * sub)
    rounding = 0
    if inp['currency'] == 'CHF':
        r = (sub + tax) % 5
        rounding = -r if r <= 2 else 5 - r

    expired = sum(k['left'] for k in carry)
    left = sum(g['left'] for g in grants)
    cap = PLAN[plan_on(last)][2] * seats
    out = min(left, cap)
    nlast = dt.date(nxt.year + (nxt.month == 12), nxt.month % 12 + 1, 1) - dt.timedelta(days=1)
    return {
        'month': inp['month'], 'currency': inp['currency'], 'lines': lines,
        'subtotal': sub, 'tax': tax, 'rounding': rounding, 'total': sub + tax + rounding,
        'credits': {'carriedIn': carried_in, 'granted': granted, 'used': sum(l['credits'] for l in blines),
                    'expired': expired, 'forfeited': left - out, 'carriedOut': out,
                    'carriedOutExpires': nlast.isoformat() if out else None},
    }


def invoice(inp):
    try:
        check(inp)
    except Err as e:
        return {'error': {'code': e.code, 'path': e.path}}
    return bill(inp)


if __name__ == '__main__':
    for line in sys.stdin:
        if line.strip():
            print(json.dumps(invoice(json.loads(line))))
