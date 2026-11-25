#!/bin/bash
# Resume a stopped pipeline item in its own workspace (the pipeline continues from its checkpoint).
# $1 workspace dir, $2 results name (as run-wbx.sh made it: <suite>-<config>-<model key>-<label>).
# The agent command is the one run-wbx.sh recorded; the environment is the benchmark's.
V=${HARNESS_DIR:-/home/user/eccode-work/ECCode-plugin}
WS=$1; N=$2
[ -d "$WS/.git" ] || { echo "RESUME-END $N no workspace $WS"; exit 1; }
export TMPDIR=/tmp/rb
export HARNESS_LEDGER=/home/user/harness/dahl-ledger-3.jsonl HARNESS_CEILING_TOKENS=100000000 HARNESS_STOP_FRACTION=0.85 HARNESS_TRANSCRIPT_DIR=/home/user/harness/transcripts-wbx
export HARNESS_EXCLUDE=/home/user/eccode-work/ECCode:/home/user/harness:/home/user/ext
export ECCODE_BENCH_PROMPT=$WS/PROMPT.md ECCODE_BENCH_VARIANT=without ECCODE_HEADLESS=1 ECCODE_SHARED_MEMORY=$WS/.eccode/shared-memory
unset CLAUDECODE
AG=$(cat $V/runner/results/agent-cmd-wbx-$N.txt)
OUT=$V/runner/results/wbx-$N.resume-$(date +%s).jsonl
start=$(date +%s)
cd "$WS" && setsid bash -c "$AG" > "$OUT" 2> "$OUT.err"
code=$?
echo "RESUME-END $N exit=$code seconds=$(( $(date +%s) - start )) out=$OUT"
