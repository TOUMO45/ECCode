#!/usr/bin/env bash
# Auto-compact threshold probe for Claude Code (the evidence for A106's window; see runner/A105/RESULTS-A105.md).
# Usage: CLAUDE_BIN=/path/to/claude-2.1.346 bash run-probe.sh <name> <window> <max_output> [EXTRA_ENV=VAL ...]
# Runs Claude Code with a105/a106-kaggle.sh's environment against compact-probe.js (a fake model API that reports
# a context that grows 500 tokens a turn) and prints the reported size just before the first compaction request.
# No model, no network: everything is on 127.0.0.1. Output: $PROBE_OUT/<name> (default /tmp/compact-probe).
set -uo pipefail
P=$(cd "$(dirname "$0")" && pwd)
CLAUDE=${CLAUDE_BIN:-claude}
OUTROOT=${PROBE_OUT:-${TMPDIR:-/tmp}/compact-probe}
NODEDIR=$(dirname "$(command -v node)")
name=$1 ctx=$2 maxout=$3; shift 3
port=$((12000 + RANDOM % 2000)); d=$OUTROOT/$name; rm -rf "$d"; mkdir -p "$d/home" "$d/cfg" "$d/ws"
echo "hello" > "$d/ws/a.txt"
node "$P/compact-probe.js" "$d/requests.jsonl" "$port" > "$d/server.log" 2>&1 & spid=$!
sleep 1
( cd "$d/ws" && timeout 240 env -i PATH="$NODEDIR:/usr/local/bin:/usr/bin:/bin" HOME="$d/home" LANG=C.UTF-8 TERM=dumb \
  ANTHROPIC_BASE_URL=http://127.0.0.1:$port ANTHROPIC_AUTH_TOKEN=ollama ANTHROPIC_API_KEY= \
  ANTHROPIC_MODEL=eccode-qwen3-14b ANTHROPIC_DEFAULT_OPUS_MODEL=eccode-qwen3-14b ANTHROPIC_DEFAULT_SONNET_MODEL=eccode-qwen3-14b \
  ANTHROPIC_DEFAULT_HAIKU_MODEL=eccode-qwen3-14b ANTHROPIC_DEFAULT_FABLE_MODEL=eccode-qwen3-14b \
  CLAUDE_CONFIG_DIR="$d/cfg" CLAUDE_CODE_MAX_CONTEXT_TOKENS=$ctx CLAUDE_CODE_MAX_OUTPUT_TOKENS=$maxout \
  API_TIMEOUT_MS=600000 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 DISABLE_TELEMETRY=1 DISABLE_ERROR_REPORTING=1 \
  DISABLE_AUTOUPDATER=1 "$@" \
  "$CLAUDE" -p "List the .txt files with Glob, again and again, until told to stop." --model eccode-qwen3-14b \
  --output-format stream-json --verbose > "$d/out.jsonl" 2> "$d/err.txt" )
echo "exit $?" > "$d/exit.txt"
kill $spid 2>/dev/null
node -e '
const fs=require("fs");const L=fs.readFileSync(process.argv[1],"utf8").trim().split("\n").map(JSON.parse);
let lastMain=null,first=null;for(const r of L){if(r.isCompact){first={afterReported:lastMain&&lastMain.reported,maxTok:r.max_tokens};break}if(r.nTools)lastMain=r}
const mains=L.filter(r=>r.nTools&&!r.isCompact);const comp=L.filter(r=>r.isCompact).length;
const maxSeen=Math.max(...mains.map(r=>r.reported||0));
console.log(JSON.stringify({name:process.argv[2],mainRequests:mains.length,compactRequests:comp,
 firstCompactAfterReported:first?first.afterReported:null,maxReportedWithoutCompact:first?null:maxSeen}));
' "$d/requests.jsonl" "$name"
grep -o '"terminal_reason":"[a-z_]*"' "$d/out.jsonl" | sort | uniq -c | head -3
