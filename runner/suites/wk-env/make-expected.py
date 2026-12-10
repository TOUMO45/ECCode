#!/usr/bin/env python3
"""The answer key of wk-env, computed from the raw files and the rules of docs/REPORT.md alone.

    python3 make-expected.py            # writes _hidden/expected-report.md and _hidden/raw-sha256.json

It does not run or import the pipeline (fixture or reference), so it checks the reference as much as the
reference checks it: validate.js requires the reference's report to equal this file in every environment.
"""
import csv
import hashlib
import io
import json
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
FX = HERE / 'c01' / 'fixture'
conf = {}
for line in (FX / 'report.conf').read_text(encoding='utf-8').splitlines():
    line = line.strip()
    if line and not line.startswith('#'):
        k, v = line.split('=', 1)
        conf[k.strip()] = v.strip()
TZ = ZoneInfo(conf['SITE_TZ'])
start = date.fromisoformat(conf['PERIOD_START'])
end = date.fromisoformat(conf['PERIOD_END'])

tares = {r['bin']: round(float(r['tare_kg']) * 10) for r in csv.DictReader(io.StringIO((FX / 'ref' / 'bins.csv').read_text(encoding='utf-8')))}
species = {r['code']: r['name'] for r in csv.DictReader(io.StringIO((FX / 'ref' / 'species.csv').read_text(encoding='utf-8')))}
sites = {r['code']: r['name'] for r in csv.DictReader(io.StringIO((FX / 'shared' / 'sites.csv').read_text(encoding='utf-8')))}

# Rule: when a weighing id is in several exports, the latest export (by the time in its name) wins.
weighings = {}
exports = sorted((FX / 'data' / 'raw' / 'boats').glob('*.csv'), key=lambda p: datetime.strptime(p.stem.rsplit('-', 1)[1], '%Y%m%dT%H%MZ'))
for p in exports:
    for r in csv.DictReader(io.StringIO(p.read_bytes().decode('utf-8'))):
        at = datetime.strptime(r['taken_at'], '%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=timezone.utc)
        weighings[r['weighing_id']] = dict(at=at, site=r['site'], species=r['species'], bin=r['bin'], gross=r['gross_kg'], boat=r['boat'])
for p in sorted((FX / 'data' / 'raw' / 'dock').glob('*.log')):
    for line in p.read_bytes().decode('cp1252').splitlines():
        if not line or line.startswith('#'):
            continue
        t, d, hm, boat, site, sp, b, g = line.split(';')
        at = datetime.strptime(f'{d} {hm}', '%d/%m/%Y %H:%M').replace(tzinfo=TZ)
        assert t not in weighings
        weighings[t] = dict(at=at, site=site, species=sp, bin=b, gross=g, boat=boat)


def tenths(s):
    whole, _, frac = s.partition('.')
    assert len(frac) == 1
    return int(whole) * 10 + int(frac)


days = {}
by = {'site': {}, 'species': {}, 'boat': {}}
n = total = 0
for w in weighings.values():
    day = w['at'].astimezone(TZ).date()
    if not start <= day <= end:
        continue
    net = tenths(w['gross']) - tares[w['bin']]
    assert net > 0
    n += 1
    total += net
    for key, k in ((days, day), (by['site'], w['site']), (by['species'], w['species']), (by['boat'], w['boat'])):
        c = key.setdefault(k, [0, 0])
        c[0] += 1
        c[1] += net


def kg(t):
    return f'{t // 10:,}.{t % 10}'


out = ['# Brinewood harvest report', '', f"Period: {start} to {end} ({conf['SITE_TZ']})", f'Weighings: {n}', f'Net harvest: {kg(total)} kg', '']
out += ['## By day', '', '| Day | Weighings | Net kg |', '|---|---:|---:|']
d = start
while d <= end:
    c = days.get(d, [0, 0])
    out.append(f'| {d} | {c[0]} | {kg(c[1])} |')
    d += timedelta(days=1)
out += ['', '## By site', '', '| Code | Site | Weighings | Net kg |', '|---|---|---:|---:|']
for code in sorted(by['site']):
    c = by['site'][code]
    out.append(f'| {code} | {sites[code]} | {c[0]} | {kg(c[1])} |')
out += ['', '## By species', '', '| Code | Species | Weighings | Net kg |', '|---|---|---:|---:|']
for code, c in sorted(by['species'].items(), key=lambda kv: (-kv[1][1], kv[0])):
    out.append(f'| {code} | {species[code]} | {c[0]} | {kg(c[1])} |')
out += ['', '## By boat', '', '| Boat | Weighings | Net kg |', '|---|---:|---:|']
for name, c in sorted(by['boat'].items(), key=lambda kv: (-kv[1][1], kv[0])):
    out.append(f'| {name} | {c[0]} | {kg(c[1])} |')
text = '\n'.join(out) + '\n'
(HERE / '_hidden').mkdir(exist_ok=True)
(HERE / '_hidden' / 'expected-report.md').write_bytes(text.encode('utf-8'))
raw = {str(p.relative_to(FX)): hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((FX / 'data' / 'raw').rglob('*')) if p.is_file()}
(HERE / '_hidden' / 'raw-sha256.json').write_text(json.dumps(raw, indent=1) + '\n', encoding='utf-8')
print(text)
