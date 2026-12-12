#!/bin/bash
# Zero-cost end-to-end check of /eccode:ref-build (PROTOCOL A97): real Claude Code -> the harness's router ->
# a stand-in Anthropic API (a second ccrouter, translating) -> the scripted model in model.js. No real model,
# no money: the harness bills the stand-in in its own ledger, never in the Anthropic one.
# Usage: run.sh <label> [lead usage step]
#   e.g. run.sh check1        the loop from the map to "Done"
#        run.sh check2 5000   the same, with the lead's reported prompt growing by 5,000 tokens a request,
#                             so Claude Code summarises the main session a few times on the way
# A label cannot be used twice. Afterwards: <work dir>/<label>.log has one line per request; delete
# runner/results/cc-<label>.* and /tmp/rb/cc-<label>* when done.
set -u
L=${1:?a label}
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../../.." && pwd)
W=${E2E_DIR:-/tmp/eccode-e2e}
mkdir -p "$W"
rm -f "$W/$L.port" "$W/$L.inner.port" "$W/$L.log"
E2E_WS=/tmp/rb/cc-$L E2E_LEAD_STEP=${2:-0} node "$HERE/model.js" "$W/$L.log" "$W/$L.port" > "$W/$L.model.out" 2>&1 &
FAKE=$!
for _ in $(seq 1 50); do [ -s "$W/$L.port" ] && break; sleep 0.2; done
[ -s "$W/$L.port" ] || { echo MODEL-DID-NOT-START; cat "$W/$L.model.out"; kill $FAKE 2>/dev/null; exit 1; }
cat > "$W/$L.inner.json" <<J
{"upstream":{"provider":"openai-compat","baseUrl":"http://127.0.0.1:$(cat "$W/$L.port")/v1","model":"fake-glm","prices":{"input":0,"output":0,"cacheRead":0},"maxTokens":32000},"ledger":{"file":"$W/inner-ledger.jsonl","run":"inner"},"logFile":"$W/$L.inner.log","port":0,"maxParallel":4}
J
node "$ROOT/runner/lib/ccrouter.js" --config "$W/$L.inner.json" --port-file "$W/$L.inner.port" > "$W/$L.inner.out" 2>&1 &
INNER=$!
for _ in $(seq 1 50); do [ -s "$W/$L.inner.port" ] && break; sleep 0.2; done
trap 'kill $FAKE $INNER 2>/dev/null' EXIT
bash "$ROOT/runner/scripts/cc-build.sh" "$L" ref-build "fake-anthropic=http://127.0.0.1:$(cat "$W/$L.inner.port")" minisql-xl
echo "--- the scripted model's requests (n, lead or sub, reported prompt tokens, note, reply):"
node -e "for(const l of require('fs').readFileSync(process.argv[1],'utf8').trim().split('\n')){const r=JSON.parse(l);console.log(r.n,r.sub?'sub ':'LEAD',r.usage,r.note.split('\n')[0],'=>',r.reply)}" "$W/$L.log"
