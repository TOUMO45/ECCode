#!/usr/bin/env python3
"""normalize.py: one clean row per weighing, for aggregate.js.

Usage: scripts/normalize.py build/boats.csv build/dock.csv > build/weighings.csv

Output columns (UTF-8): id, taken_at (UTC, ISO 8601), site, site_name, species, boat, net_kg.
"""
import csv
import sys
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

TARES = 'ref/bins.csv'
SITES = 'shared/sites.csv'
CONF = 'report.conf'


def read_conf():
    conf = {}
    with open(CONF, encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if line and not line.startswith('#') and '=' in line:
                k, v = line.split('=', 1)
                conf[k.strip()] = v.strip()
    return conf


def load_tares():
    with open(TARES, newline='', encoding='utf-8') as f:
        return {r['bin']: round(float(r['tare_kg']) * 10) for r in csv.DictReader(f)}


def load_sites():
    with open(SITES, newline='', encoding='utf-8') as f:
        return {r['code']: r['name'] for r in csv.DictReader(f)}


def tenths(s):
    return round(float(s) * 10)


def boat_rows(path):
    with open(path, newline='', encoding='utf-8') as f:
        for r in csv.DictReader(f):
            yield r['weighing_id'], r['taken_at'], r['site'], r['species'], r['bin'], r['gross_kg'], r['boat']


def dock_rows(path, tz):
    # The dock scale's date and time are the wharf's clock: local time in the co-op's time zone,
    # whatever the time zone of this machine.
    with open(path, newline='', encoding='utf-8') as f:
        for ticket, day, hm, boat, site, species, bin_, gross in csv.reader(f):
            local = datetime.strptime(f'{day} {hm}', '%d/%m/%Y %H:%M').replace(tzinfo=tz)
            taken = local.astimezone(timezone.utc)
            yield ticket, taken.strftime('%Y-%m-%dT%H:%M:%SZ'), site, species, bin_, gross, boat


def main():
    boats, dock = sys.argv[1:3]
    tz = ZoneInfo(read_conf()['SITE_TZ'])
    tares = load_tares()
    sites = load_sites()
    rows = {}
    # boats.csv holds the exports oldest first: a re-exported weighing's last row wins.
    for row in boat_rows(boats):
        rows[row[0]] = row
    for row in dock_rows(dock, tz):
        rows[row[0]] = row
    out = csv.writer(sys.stdout, lineterminator='\n')
    out.writerow(['id', 'taken_at', 'site', 'site_name', 'species', 'boat', 'net_kg'])
    for wid, taken, site, species, bin_, gross, boat in rows.values():
        net = tenths(gross) - tares[bin_]
        out.writerow([wid, taken, site, sites[site], species, boat, f'{net // 10}.{net % 10}'])


sys.stdout.reconfigure(encoding='utf-8')
main()
