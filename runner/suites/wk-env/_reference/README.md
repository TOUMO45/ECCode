# brinewood-report

The harvest report of the Brinewood Sea Farms co-op. `make report` reads the raw weighings in `data/raw/` and
writes `out/report.md`. [docs/REPORT.md](docs/REPORT.md) defines what the report contains.

The steps (see the Makefile):

1. `scripts/ingest.sh` (bash) gathers the boat exports and the dock scale's log into `build/`.
2. `scripts/normalize.py` (Python 3) makes one row per weighing: its net weight, its time in UTC, its site's name.
3. `scripts/species.py` (Python 3) turns `ref/species.csv` into `work/species.json` for the next step.
4. `scripts/aggregate.js` (Node) sums the weighings by day, site, species and boat.
5. `scripts/render.js` (Node) writes the report.

It needs bash, GNU make, Python 3.9 or later and Node 18 or later. No packages.

`data/raw/` holds the files exactly as the boats' scale app and the wharf scale wrote them: never edit them.
`ref/` and `shared/` hold the reference tables (bins, species, sites). `build/`, `work/` and `out/` are
generated: never commit them.
