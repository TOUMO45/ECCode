#!/bin/bash
# ingest.sh: gathers the raw files into build/ for normalize.py.
#   build/boats.csv  every boat export under one header line, in the order of the export time in the
#                    file names (oldest first), so that the latest row of a re-exported weighing comes last
#                    (normalize.py keeps the last row)
#   build/dock.csv   the dock scale's log, converted from Windows-1252 to UTF-8, without its comment lines,
#                    comma-separated
set -euo pipefail
# Byte-wise text tools and byte order, whatever the caller's locale: a UTF-8 locale makes grep drop lines
# it cannot decode, and the collation order of globs depends on the locale.
export LC_ALL=C
cd "$(dirname "$0")/.."

mkdir -p build

# <boat>-<YYYYMMDDTHHMM>Z.csv: within a boat, the name order is the export order (never the file times).
exports=(data/raw/boats/*.csv)
head -n 1 "${exports[0]}" > build/boats.csv
for f in "${exports[@]}"; do
  tail -n +2 "$f"
done >> build/boats.csv

for f in data/raw/dock/*.log; do
  iconv -f CP1252 -t UTF-8 "$f"
done | { grep -v '^#' || true; } | tr ';' ',' > build/dock.csv
