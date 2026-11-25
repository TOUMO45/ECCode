#!/bin/bash
# Watch a resumed pipeline run: $1 workspace name (eccode-chain-without-XXXX), $2 resume log.
# Emits each new step, gate result, merge, stop, and a heartbeat every 8 minutes; ends with the run.
# Remembers the transcript and the line it reported up to, across restarts of this watcher and of the run.
T=/home/user/harness/transcripts-wbx; L=/home/user/harness/dahl-ledger-2.jsonl
ST=/home/user/harness/.watch-resume3.$1.state
read sf seen < <(cat $ST 2>/dev/null || echo "none 0")
last=$(date +%s)
while :; do
  f=$(ls -t $T/$1-pipeline-*.jsonl 2>/dev/null | head -1)
  if [ -n "$f" ]; then
    [ "$f" != "$sf" ] && { sf=$f; seen=0; }
    n=$(wc -l < "$f")
    if [ "$n" -gt "$seen" ]; then
      tail -n +$((seen+1)) "$f" | head -n $((n-seen)) | grep -o '"type":"\(step\|gate\|merged\|merge_failed\|resume\|soft_budget\|api_error\|plan_fallback\)"[^}]\{0,220\}' | cut -c1-260
      seen=$n; echo "$sf $seen" > $ST
    fi
  fi
  if grep -q "RESUME-END" "$2" 2>/dev/null && ! pgrep -f "resume-wbx.sh" >/dev/null; then tail -n 1 "$2"; exit 0; fi
  if ! pgrep -f "resume-wbx.sh" >/dev/null && ! pgrep -f "swap-after" >/dev/null; then echo "NO RESUME DRIVER RUNNING"; exit 0; fi
  now=$(date +%s)
  if [ $((now-last)) -ge 480 ]; then
    tok=$(node -e 'const fs=require("fs");const m=new Map();for(const l of fs.readFileSync(process.argv[1],"utf8").split("\n").filter(Boolean)){const e=JSON.parse(l);if(e.run)m.set(e.run,e.tokens||0)}console.log(([...m.values()].reduce((a,b)=>a+b,0)/1e6).toFixed(1))' $L)
    echo "HEARTBEAT $(date -u +%H:%M) tokens ${tok}M"; last=$now
  fi
  sleep 20
done
