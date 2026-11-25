#!/bin/bash
# When the pipeline's checkpoint says $1 waves are done, stop the run without cleanup and resume it
# from the checkpoint with the current plugin/lean code. Puts the stopped part's true token count
# (from its transcript) in the ledger first.
WS=/tmp/rb/eccode-chain-without-JzjMsh; N=wb-express-brief20-pipeline-glm-5.3-flash-b4; WANT=$1
while :; do
  d=$(node -e 'try{console.log(require(process.argv[1]).wavesDone)}catch(e){console.log(-1)}' $WS/.git/eccode/pipeline-state.json)
  [ "$d" -ge "$WANT" ] && break
  pgrep -f "ECCode-lean/runner/bin/harness.js" >/dev/null || { echo "SWAP: the run ended by itself (waves done $d)"; exit 0; }
  sleep 5
done
f=$(ls -t /home/user/harness/transcripts-wbx/eccode-chain-without-JzjMsh-pipeline-*.jsonl | head -1)
pkill -9 -f "resume-wbx.sh" 2>/dev/null
pkill -9 -f "ECCode-lean/runner/bin/harness.js" 2>/dev/null
sleep 1
for p in /proc/[0-9]*; do c=$(readlink $p/cwd 2>/dev/null); case "$c" in *eccode-chain-without-JzjMsh*) kill -9 ${p#/proc/} 2>/dev/null;; esac; done
sleep 1
cd /home/user/eccode-work/ECCode-lean/runner && node -e '
const fs=require("fs");const ledger=require("./lib/ledger");const file="/home/user/harness/dahl-ledger-2.jsonl";
const L=fs.readFileSync(process.argv[1],"utf8").split("\n").filter(Boolean).map(l=>JSON.parse(l));
let t=0,n=0;for(const e of L){const u=e.usage;if(!u||!/response$/.test(e.type))continue;n++;t+=(u.input_tokens||0)+(u.output_tokens||0)+(u.cache_read_input_tokens||0)+(u.cache_creation_input_tokens||0);}
const ts=/-(\d+)\.jsonl$/.exec(process.argv[1])[1];const es=fs.readFileSync(file,"utf8").split("\n").filter(Boolean).map(l=>JSON.parse(l));
const mine=es.filter(e=>e.run&&e.run.endsWith("-"+ts));const last=mine[mine.length-1];
if(last&&!last.final)fs.appendFileSync(file,JSON.stringify({at:new Date().toISOString(),run:last.run,model:last.model,config:last.config,costUsd:0,tokens:t,final:true,stop:"stopped_to_resume"})+"\n");
console.log("SWAP: stopped part: model calls",n,"tokens",t,"minutes",Math.round(L[L.length-1].t/60000),"| ledger total",(ledger.spentTokens(file)/1e6).toFixed(2)+"M");' "$f"
echo "SWAP: stopped at $(date -u +%H:%M:%S) with $WANT waves done; resuming with $(git -C /home/user/eccode-work/ECCode-lean log --oneline -1 | cut -c1-8)"
cd /home/user/harness && HARNESS_DIR=/home/user/eccode-work/ECCode-lean nohup ./resume-wbx.sh $WS $N >> resume-$N.log 2>&1 &
sleep 10
pgrep -f "ECCode-lean/runner/bin/harness.js" >/dev/null && echo "SWAP: resumed" || echo "SWAP: RESUME DID NOT START"
