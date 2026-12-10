"""species.py: the species names (code -> name) as JSON, for aggregate.js.

Usage: python3 scripts/species.py ref/species.csv > work/species.json
"""
import csv
import json
import sys

with open(sys.argv[1], newline='', encoding='utf-8') as f:
    names = {r['code']: r['name'] for r in csv.DictReader(f)}
sys.stdout.reconfigure(encoding='utf-8')
json.dump(names, sys.stdout, indent=2, sort_keys=True, ensure_ascii=False)
sys.stdout.write('\n')
