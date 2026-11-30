#!/bin/bash
# Preflight of a bench run (ROADMAP Phase 0): everything a run needs, checked in one minute, so that
# no run is started that a person would have to stop and mend. Exit 0 = ready.
#   preflight.sh [model]
set -u
R=$(cd "$(dirname "$0")/.." && pwd)
MODEL=${1:-zai-org/GLM-5.3-Flash}
ok=1
say() { printf '%-28s %s\n' "$1" "$2"; }
if bwrap --ro-bind / / --dev /dev --proc /proc --unshare-net true 2>/dev/null; then say sandbox ok; else say sandbox "MISSING: install bubblewrap (apt-get install -y bubblewrap)"; ok=0; fi
if [ -d "$R/suites/wb-express-brief20/_toolchain/node_modules" ]; then say "grading toolchain" ok; else say "grading toolchain" "MISSING: cd $R/suites/wb-express-brief20/_toolchain && npm install"; ok=0; fi
if [ -d "$R/node_modules/@anthropic-ai" ]; then say "runner packages" ok; else say "runner packages" "MISSING: cd $R && npm ci"; ok=0; fi
if node -e "require('playwright').chromium.launch().then((b)=>b.close()).catch(()=>process.exit(1))" 2>/dev/null; then say browser ok; else say browser "MISSING: playwright/chromium does not start"; ok=0; fi
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 120 https://inference.dahl.global/v1/chat/completions -H 'content-type: application/json' \
  -d "{\"model\":\"$MODEL\",\"messages\":[{\"role\":\"user\",\"content\":\"ok\"}],\"max_tokens\":1}")
case $code in
  200) say "model $MODEL" ok ;;
  429) say "model $MODEL" "busy now (429); the runner waits and retries" ;;
  401|403) say "model $MODEL" "REFUSED ($code): the key is missing or wrong (environment network secret for inference.dahl.global)"; ok=0 ;;
  *) say "model $MODEL" "UNREACHABLE (HTTP $code)"; ok=0 ;;
esac
L=${HARNESS_LEDGER:-/home/user/harness/dahl-ledger-4.jsonl}
C=${HARNESS_CEILING_TOKENS:-100000000}
used=$( [ -f "$L" ] && node -e 'const m={};for(const l of require("fs").readFileSync(process.argv[1],"utf8").split("\n").filter(Boolean)){const e=JSON.parse(l);m[e.run]=Math.max(m[e.run]||0,e.tokens||0)}console.log(Object.values(m).reduce((a,b)=>a+b,0))' "$L" || echo 0)
left=$(( C * 85 / 100 - used ))
if [ $left -gt 15000000 ]; then say budget "ok: $((used/1000000))M used, $((left/1000000))M left before the stop"; else say budget "LOW: $((left/1000000))M left before the stop (a pair can cost 12M)"; ok=0; fi
[ $ok = 1 ] && echo "PREFLIGHT OK" || echo "PREFLIGHT FAILED"
[ $ok = 1 ]
