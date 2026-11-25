#!/bin/bash
# One chain: $1 suite (wb-express-from5|wb-express-from10), $2 model key, $3 config, $4 model id, $5 run label (r1, r2...).
# Harness and suites from the v2 checkout; the new key's ledger.
V2=${HARNESS_DIR:-/home/user/eccode-work/ECCode-v2}
cd $V2 || exit 1
export TMPDIR=/tmp/rb
export HARNESS_LEDGER=/home/user/harness/dahl-ledger-3.jsonl HARNESS_CEILING_TOKENS=100000000 HARNESS_STOP_FRACTION=0.85 HARNESS_TRANSCRIPT_DIR=/home/user/harness/transcripts-wbx
export HARNESS_EXCLUDE=/home/user/eccode-work/ECCode:/home/user/harness:/home/user/ext
mkdir -p /tmp/rb "$HARNESS_TRANSCRIPT_DIR"
AG="node $V2/runner/bin/harness.js --config ${CONFIG:-$3} --model $4 --provider openai-compat --base-url https://inference.dahl.global/v1 --price-input 0 --price-output 0 --price-cache-read 0 --max-tokens 32000 --max-minutes 240 --max-calls 400 --agent-network on ${EXTRA_ARGS:-}"
N=$1-$3-$2-$5
echo "$AG" > runner/results/agent-cmd-wbx-$N.txt
F=runner/results/wbx-$N.jsonl
[ -f "$F.done" ] && { echo "WB-END $N already done"; exit 0; }
[ -f "$F" ] && mv "$F" "$F.cut-$(date +%s)"
start=$(date +%s)
node bin/eccode.js bench --chain --suite runner/suites/$1 --variant without --runs 1 --force --timeout 86400 --save "$F" --agent "$AG"
code=$?
grep -q '"type":"chain-summary"' "$F" 2>/dev/null && touch "$F.done"
echo "WB-END $N exit=$code seconds=$(( $(date +%s) - start ))"
