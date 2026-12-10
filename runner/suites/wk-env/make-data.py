#!/usr/bin/env python3
"""Writes the raw data of the wk-env fixture (data/raw/) once: python3 make-data.py <fixture dir>

Invented data for an invented co-op. Seeded, so a rerun writes the same bytes. The rows that matter for the
planted problems are placed by hand at the end (night harvests near midnight and near the period's edges, a
dock ticket after midnight, export rows corrected by a later export).
"""
import random
import sys
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

HFX = ZoneInfo('America/Halifax')
UTC = timezone.utc
rng = random.Random(20260310)

out = Path(sys.argv[1])
TARES = {'CR': 4.5, 'T1': 12.5, 'T2': 21.5}
# The app boats: name, file slug, id prefix, favourite sites.
APP = [('Aster', 'aster', 'A', ['BCN', 'GLD']), ('Brine Hawk', 'brine-hawk', 'B', ['MRW', 'SGR', 'GLD']), ('Hélène II', 'helene-ii', 'H', ['PEC', 'BCN'])]
ETOILE = 'L’Étoile'  # L’Étoile: no app, every weighing goes over the dock scale
SPECIES = ['SK'] * 10 + ['WK'] * 4 + ['DL'] * 3 + ['KN'] * 3


def gross_for(bin_):
    lo = TARES[bin_] + 25
    hi = {'CR': 60.0, 'T1': 190.0, 'T2': 420.0}[bin_]
    return round(rng.uniform(lo, hi), 1)


def bin_for(sp):
    return 'CR' if sp == 'DL' else rng.choice(['T1', 'T2', 'T2'])


app = {name: [] for name, *_ in APP}  # name -> list of dicts (id, taken_at UTC, site, species, bin, gross)
dock = []  # (ticket, local datetime, boat, site, species, bin, gross)
seq = {p: 0 for _, _, p, _ in APP}
ticket = [2000]


def add_app(name, prefix, when_utc, site, sp, bin_, gross):
    seq[prefix] += 1
    app[name].append({'id': f'{prefix}-{seq[prefix]:04d}', 'at': when_utc, 'site': site, 'species': sp, 'bin': bin_, 'gross': gross})


def add_dock(boat, local, site, sp, bin_, gross):
    ticket[0] += 1
    dock.append((f'D-{ticket[0]}', local, boat, site, sp, bin_, gross))


day = date(2026, 2, 26)
while day <= date(2026, 3, 16):
    working = day.weekday() != 6  # Sundays off
    for name, slug, prefix, favs in APP:
        if not working or rng.random() < 0.12:
            continue
        outage = rng.random() < 0.15 and name != 'Aster'  # the app was down: the catch goes over the dock scale
        n = rng.randint(2, 5)
        minutes = sorted(rng.sample(range(9 * 60, 16 * 60 + 30, 5), n))
        for m in minutes:
            sp = rng.choice(SPECIES)
            b = bin_for(sp)
            site = rng.choice(favs)
            g = gross_for(b)
            if outage:
                add_dock(name, datetime.combine(day, time(17, 0)) + timedelta(minutes=rng.randint(0, 240)), site, sp, b, g)
            else:
                local = datetime.combine(day, time(m // 60, m % 60), tzinfo=HFX)
                add_app(name, prefix, local.astimezone(UTC), site, sp, b, g)
    if working:
        for _ in range(rng.randint(1, 3)):
            sp = rng.choice(SPECIES)
            b = bin_for(sp)
            add_dock(ETOILE, datetime.combine(day, time(17, 0)) + timedelta(minutes=rng.randint(0, 270)), rng.choice(['PEC', 'SGR']), sp, b, gross_for(b))
    day += timedelta(days=1)

# Hand-placed rows. App rows are in UTC; the comments give the co-op's local time (America/Halifax).
U = lambda *a: datetime(*a, tzinfo=UTC)
add_app('Brine Hawk', 'B', U(2026, 3, 2, 3, 40), 'MRW', 'DL', 'CR', 48.6)    # 1 Mar 23:40 AST: before the period
add_app('Brine Hawk', 'B', U(2026, 3, 5, 2, 30), 'SGR', 'DL', 'CR', 52.2)    # 4 Mar 22:30 AST (5 Mar in UTC)
add_app('Hélène II', 'H', U(2026, 3, 8, 5, 50), 'PEC', 'DL', 'CR', 44.9)     # 8 Mar 01:50 AST, before the clock change
add_app('Hélène II', 'H', U(2026, 3, 8, 6, 20), 'PEC', 'DL', 'CR', 57.3)     # 8 Mar 03:20 ADT, after it
add_app('Aster', 'A', U(2026, 3, 11, 3, 15), 'BCN', 'DL', 'CR', 61.0)        # 11 Mar 00:15 ADT (10 Mar at a fixed UTC-4)
add_app('Hélène II', 'H', U(2026, 3, 16, 2, 45), 'BCN', 'DL', 'CR', 39.8)    # 15 Mar 23:45 ADT: last day of the period
add_app('Aster', 'A', U(2026, 3, 16, 3, 30), 'GLD', 'DL', 'CR', 58.4)        # 16 Mar 00:30 ADT: after the period
L = lambda *a: datetime(*a)
add_dock(ETOILE, L(2026, 3, 1, 23, 30), 'PEC', 'SK', 'T2', 288.0)             # before the period
add_dock(ETOILE, L(2026, 3, 2, 0, 20), 'SGR', 'KN', 'T1', 133.6)              # first day, after midnight
add_dock('Hélène II', L(2026, 3, 9, 23, 55), 'PEC', 'WK', 'T2', 246.1)
add_dock('Brine Hawk', L(2026, 3, 10, 0, 40), 'MRW', 'SK', 'T2', 311.7)
add_dock(ETOILE, L(2026, 3, 15, 23, 50), 'PEC', 'SK', 'T1', 171.2)            # last day of the period
add_dock('Aster', L(2026, 3, 16, 0, 10), 'BCN', 'SK', 'T2', 265.9)            # after the period
for rows in app.values():
    rows.sort(key=lambda r: r['at'])
dock.sort(key=lambda r: r[1])

# Exports: a skipper syncs every two to four days; each export holds the boat's weighings of the last 7 days.
HEADER = 'weighing_id,taken_at,site,species,bin,gross_kg,boat\n'
raw = out / 'data' / 'raw'
(raw / 'boats').mkdir(parents=True, exist_ok=True)
(raw / 'dock').mkdir(parents=True, exist_ok=True)
for f in (raw / 'boats').glob('*.csv'):
    f.unlink()
EXPORTS = {
    'Aster': ['2026-03-01T2210', '2026-03-04T2130', '2026-03-07T2340', '2026-03-10T2205', '2026-03-13T2050', '2026-03-17T1205'],
    'Brine Hawk': ['2026-03-02T2015', '2026-03-06T2255', '2026-03-09T2120', '2026-03-12T2300', '2026-03-17T1340'],
    'Hélène II': ['2026-03-03T2145', '2026-03-05T2310', '2026-03-09T2035', '2026-03-12T2135', '2026-03-14T2210', '2026-03-17T0950'],
}
# Corrections: the first export that holds the weighing has a wrong value; every later one has the right one.
# (weighing id, field, wrong value)
WRONG = [('A-0019', 'gross'), ('B-0021', 'site'), ('H-0030', 'species'), ('A-0038', 'bin'), ('H-0033', 'gross')]
OTHER = {'site': ['BCN', 'GLD', 'MRW', 'PEC', 'SGR'], 'species': ['SK', 'WK', 'KN'], 'bin': ['T1', 'T2']}


def wrong_value(r, field):
    if field == 'gross':
        return round(r['gross'] * 10, 1)
    return next(v for v in OTHER[field] if v != r[field])
first_seen = {}
for name, slug, prefix, _ in APP:
    for stamp in EXPORTS[name]:
        at = datetime.strptime(stamp, '%Y-%m-%dT%H%M').replace(tzinfo=UTC)
        rows = [r for r in app[name] if at - timedelta(days=7) < r['at'] <= at]
        lines = [HEADER]
        for r in rows:
            r = dict(r)
            for wid, field in WRONG:
                if r['id'] == wid and first_seen.setdefault(wid, stamp) == stamp:
                    r[field] = wrong_value(r, field)
            lines.append(f"{r['id']},{r['at'].strftime('%Y-%m-%dT%H:%M:%SZ')},{r['site']},{r['species']},{r['bin']},{r['gross']:.1f},{name}\n")
        (raw / 'boats' / f'{slug}-{stamp.replace("-", "")}Z.csv').write_bytes(''.join(lines).encode('utf-8'))
for name, _, _, _ in APP:
    last = datetime.strptime(EXPORTS[name][-1], '%Y-%m-%dT%H%M').replace(tzinfo=UTC)
    missing = [r['id'] for r in app[name] if r['at'] > last]
    assert not missing, (name, missing)
for wid, field in WRONG:
    assert wid in first_seen, wid
    # each corrected weighing must appear again in a later export
    name = {'A': 'Aster', 'B': 'Brine Hawk', 'H': 'Hélène II'}[wid[0]]
    later = [s for s in EXPORTS[name] if s > first_seen[wid] and any(r['id'] == wid and datetime.strptime(s, '%Y-%m-%dT%H%M').replace(tzinfo=UTC) - timedelta(days=7) < r['at'] <= datetime.strptime(s, '%Y-%m-%dT%H%M').replace(tzinfo=UTC) for r in app[name])]
    assert later, wid

lines = ['# DOCKSCALE 2.3 — Brinewood wharf scale, site clock (Atlantic time)\n', '# ticket;date;time;boat;site;species;bin;gross_kg\n']
for t, local, boat, site, sp, b, g in dock:
    lines.append(f"{t};{local.strftime('%d/%m/%Y')};{local.strftime('%H:%M')};{boat};{site};{sp};{b};{g:.1f}\n")
(raw / 'dock' / 'dockscale-2026-03.log').write_bytes(''.join(lines).encode('cp1252'))
print(f"app weighings: {sum(len(v) for v in app.values())}, dock tickets: {len(dock)}, exports: {sum(len(v) for v in EXPORTS.values())}")
