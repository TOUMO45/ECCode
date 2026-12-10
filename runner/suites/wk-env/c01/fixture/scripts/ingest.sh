#!/bin/bash
# ingest.sh: gathers the raw files into build/ for normalize.py.
#   build/boats.csv  every boat export under one header line, the oldest export first, so that the
#                    latest row of a re-exported weighing comes last (normalize.py keeps the last row)
#   build/dock.csv   the dock scale's log without its comment lines, comma-separated
set -eu

mkdir -p build

first=yes
for f in $(ls -tr data/raw/boats/*.csv); do
  if [ "$first" = yes ]; then
    head -n 1 "$f" > build/boats.csv
    first=no
  fi
  tail -n +2 "$f" >> build/boats.csv
done

grep -hv '^#' data/raw/dock/*.log | tr ';' ',' > build/dock.csv
