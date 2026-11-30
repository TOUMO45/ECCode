#!/bin/bash
# Resume a replay-tail workspace from its checkpoint with the runner in $CODE (PROTOCOL A54).
set -u
L=$1; CODE=$2; shift 2
R=$(cd "$(dirname "$0")/.." && pwd)      # runner/: grading and results
WS=/tmp/rb/replay-tail-$L
export TMPDIR=/tmp/rb HARNESS_LEDGER=${HARNESS_LEDGER:-/home/user/harness/dahl-ledger-4.jsonl} HARNESS_CEILING_TOKENS=${HARNESS_CEILING_TOKENS:-100000000} HARNESS_STOP_FRACTION=0.85
export HARNESS_TRANSCRIPT_DIR=${HARNESS_TRANSCRIPT_DIR:-/home/user/harness/transcripts-wbx} HARNESS_EXCLUDE=${HARNESS_EXCLUDE:-/home/user/eccode-work/ECCode:/home/user/harness:/home/user/ext}
export ECCODE_BENCH_PROMPT=$WS/PROMPT.md ECCODE_BENCH_VARIANT=without ECCODE_HEADLESS=1 ECCODE_SHARED_MEMORY=$WS/.eccode/shared-memory
unset CLAUDECODE
OUT=$R/results/replay-tail-$L.resume.out
start=$(date +%s)
( cd "$WS" && setsid node "$CODE/bin/harness.js" --config pipeline --model ${REPLAY_MODEL:-zai-org/GLM-5.3-Flash} --provider openai-compat \
    --base-url https://inference.dahl.global/v1 --price-input 0 --price-output 0 --price-cache-read 0 \
    --max-tokens 32000 --max-minutes 600 --max-calls 1200 --agent-network on --parallel 1 --verify none "$@" ) > "$OUT" 2> "$OUT.err"
code=$?
secs=$(( $(date +%s) - start ))
git -C "$WS" add -A >/dev/null 2>&1
git -C "$WS" -c user.email=eccode@local -c user.name=eccode commit -q --allow-empty -m "harness final: wb-express-brief20" >/dev/null 2>&1
node "$R/scripts/regrade.js" "$WS" "$R/suites/wb-express-brief20" --out "$R/results/replay-tail-$L.grade.jsonl" > "$R/results/replay-tail-$L.grade.txt" 2>&1
echo "REPLAY-END $L exit=$code seconds=$secs $(head -1 "$R/results/replay-tail-$L.grade.txt")"
