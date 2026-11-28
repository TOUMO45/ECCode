#!/bin/bash
# Replay the last three slices of the brief20 product from one frozen state (PROTOCOL A47).
# The start (suites/wb-express-tail3/start.bundle) is run d1's code after slices S1-S9, with its
# plan; the checkpoint (state.json) says S1-S9 are done, so the pipeline builds S10, S11, S12 (orders,
# payment, refunds, admin orders, comments, ratings, referrals: Web-Bench tasks 16-20) and stops.
# Every configuration starts from the same code and the same plan, so a difference is the loop's.
#
#   replay-tail.sh <label> [harness options...]     e.g. replay-tail.sh e1-s1 --gates none
#
# Writes results/replay-tail-<label>.out (the harness's result line) and
# results/replay-tail-<label>.grade.jsonl (all 92 hidden tests). Needs the same environment as a run.
set -u
L=${1:?label}; shift
R=$(cd "$(dirname "$0")/.." && pwd)            # runner/
SU=$R/suites/wb-express-tail3
WS=/tmp/rb/replay-tail-$L
[ -e "$WS" ] && { echo "REPLAY-END $L exists: $WS"; exit 1; }
[ -d "$R/suites/wb-express-brief20/_toolchain/node_modules" ] || { echo "REPLAY-END $L no grading toolchain in $R/suites/wb-express-brief20/_toolchain (link or npm install it)"; exit 1; }
mkdir -p /tmp/rb
git clone -q "$SU/start.bundle" "$WS" && git -C "$WS" checkout -q -B replay replay-start || exit 1
mkdir -p "$WS/.git/eccode" && cp "$SU/state.json" "$WS/.git/eccode/pipeline-state.json"
export TMPDIR=/tmp/rb
export HARNESS_LEDGER=${HARNESS_LEDGER:-/home/user/harness/dahl-ledger-3.jsonl} HARNESS_CEILING_TOKENS=${HARNESS_CEILING_TOKENS:-100000000} HARNESS_STOP_FRACTION=${HARNESS_STOP_FRACTION:-0.85}
export HARNESS_TRANSCRIPT_DIR=${HARNESS_TRANSCRIPT_DIR:-/home/user/harness/transcripts-wbx}
export HARNESS_EXCLUDE=${HARNESS_EXCLUDE:-/home/user/eccode-work/ECCode:/home/user/harness:/home/user/ext}
export ECCODE_BENCH_PROMPT=$WS/PROMPT.md ECCODE_BENCH_VARIANT=without ECCODE_HEADLESS=1 ECCODE_SHARED_MEMORY=$WS/.eccode/shared-memory
unset CLAUDECODE
MODEL=${REPLAY_MODEL:-zai-org/GLM-5.3-Flash}
OUT=$R/results/replay-tail-$L.out
start=$(date +%s)
( cd "$WS" && setsid node "$R/bin/harness.js" --config pipeline --model "$MODEL" --provider openai-compat \
    --base-url https://inference.dahl.global/v1 --price-input 0 --price-output 0 --price-cache-read 0 \
    --max-tokens 32000 --max-minutes 600 --max-calls 1200 --agent-network on --parallel 1 --verify none "$@" ) > "$OUT" 2> "$OUT.err"
code=$?
secs=$(( $(date +%s) - start ))
git -C "$WS" add -A >/dev/null 2>&1
git -C "$WS" -c user.email=eccode@local -c user.name=eccode commit -q --allow-empty -m "harness final: wb-express-brief20" >/dev/null 2>&1
node "$R/scripts/regrade.js" "$WS" "$R/suites/wb-express-brief20" --out "$R/results/replay-tail-$L.grade.jsonl" > "$R/results/replay-tail-$L.grade.txt" 2>&1
echo "REPLAY-END $L exit=$code seconds=$secs $(head -1 "$R/results/replay-tail-$L.grade.txt")"
