# Brinewood harvest report: `make report` writes out/report.md, as docs/REPORT.md defines it.

BOAT_EXPORTS := $(wildcard data/raw/boats/*.csv)
DOCK_LOGS    := $(wildcard data/raw/dock/*.log)

.PHONY: report clean

report: out/report.md

build/.ingested: scripts/ingest.sh $(BOAT_EXPORTS) $(DOCK_LOGS)
	./scripts/ingest.sh
	touch $@

build/weighings.csv: build/.ingested scripts/normalize.py ref/bins.csv
	./scripts/normalize.py build/boats.csv build/dock.csv > $@

# The species names as JSON, for aggregate.js.
work/species.json: ref/species.csv scripts/species.py
	python3 scripts/species.py ref/species.csv > $@

build/totals.json: build/weighings.csv work/species.json report.conf scripts/aggregate.js scripts/conf.js
	node scripts/aggregate.js build/weighings.csv > $@

out/report.md: build/totals.json report.conf scripts/render.js scripts/conf.js
	./scripts/render.js

clean:
	rm -rf build out
