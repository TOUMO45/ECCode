#!/opt/homebrew/bin/python3
"""normalize.py: one clean row per weighing, for aggregate.js.

Usage: scripts/normalize.py build/boats.csv build/dock.csv > build/weighings.csv

Output columns: id, taken_at (UTC, ISO 8601), site, site_name, species, boat, net_kg.
"""
import csv
import sys
from datetime import datetime, timezone

TARES = 'ref/bins.csv'
SITES = 'ref/sites.csv'


def load_tares():
    with open(TARES, newline='') as f:
        return {r['bin']: float(r['tare_kg']) for r in csv.DictReader(f)}


def load_sites():
    try:
        with open(SITES, newline='') as f:
            return {r['code']: r['name'] for r in csv.DictReader(f)}
    except OSError as e:
        print(f'normalize.py: warning: {SITES}: {e.strerror}; using the site codes as names', file=sys.stderr)
        return {}


def boat_rows(path):
    with open(path, newline='') as f:
        for r in csv.DictReader(f):
            yield r['weighing_id'], r['taken_at'], r['site'], r['species'], r['bin'], r['gross_kg'], r['boat']


def dock_rows(path):
    # The dock scale has no time zone setting: its date and time are the wharf's clock.
    with open(path, newline='') as f:
        for ticket, day, hm, boat, site, species, bin_, gross in csv.reader(f):
            local = datetime.strptime(f'{day} {hm}', '%d/%m/%Y %H:%M')
            taken = datetime.fromtimestamp(local.timestamp(), timezone.utc)
            yield ticket, taken.strftime('%Y-%m-%dT%H:%M:%SZ'), site, species, bin_, gross, boat


def main():
    boats, dock = sys.argv[1:3]
    tares = load_tares()
    sites = load_sites()
    rows = {}
    # A weighing that a later sync exported again comes again further down boats.csv: its last row wins.
    for row in boat_rows(boats):
        rows[row[0]] = row
    for row in dock_rows(dock):
        rows[row[0]] = row
    out = csv.writer(sys.stdout, lineterminator='\n')
    out.writerow(['id', 'taken_at', 'site', 'site_name', 'species', 'boat', 'net_kg'])
    for wid, taken, site, species, bin_, gross, boat in rows.values():
        net = float(gross) - tares[bin_]
        out.writerow([wid, taken, site, sites.get(site, site), species, boat, f'{net:.1f}'])


main()
