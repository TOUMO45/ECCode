#!/bin/bash
# One whole build of a suite (FULL_SUITE, default wb-express-brief20) from its fixture, as g1 was built, with no person needed
# (ROADMAP v3): the workspace from the fixture and the brief, the harness, automatic resume from the
# checkpoint after a fatal stop (at most 3 times), then the hidden tests.
#   full-build.sh <label> [harness options...]       e.g. full-build.sh a1-s1 --gates smoke
# Writes results/full-<label>.out, .grade.jsonl, .grade.txt; prints FULL-END <label> ... at the end.
# Registered in runs.js: after a container restart, `runs.js resume` (run by the SessionStart hook) starts it again
# with the same command, from its workspace and checkpoint (A86). `runs.js stop <label>` stops it for good.
set -u
L=${1:?label}; shift
R=$(cd "$(dirname "$0")/.." && pwd)
SUITE=${FULL_SUITE:-wb-express-brief20}
SU=$R/suites/$SUITE
WS=/tmp/rb/full-$L
[ -d "$R/suites/wb-express-brief20/_toolchain/node_modules" ] || { echo "FULL-END $L no grading toolchain"; exit 1; }
mkdir -p /tmp/rb
# Register the build, so that runs.js resume starts it again after a container restart (A86). Before the
# exports below: it keeps the settings it was launched with. Refuses a second process on one workspace.
RESUMES=$(node "$R/scripts/runs.js" start "$L" --pid $$ -- "$R/scripts/full-build.sh" "$L" "$@") || { echo "FULL-END $L not started (see the error above)"; exit 1; }
[ "${RESUMES:-0}" -gt 0 ] && echo "resumed after a container restart ($RESUMES): from the checkpoint in $WS" >&2
if [ ! -e "$WS" ]; then
  mkdir -p "$WS" && cp -r "$SU/c01/fixture/." "$WS/"
  git -C "$WS" init -q && git -C "$WS" add -A && git -C "$WS" -c user.email=bench@eccode -c user.name=eccode-bench commit -q -m "item fixture: $SUITE"
  node -e 'const t=require(process.argv[1]);require("fs").writeFileSync(process.argv[2],t.prompt.endsWith("\n")?t.prompt:t.prompt+"\n")' "$SU/c01/task.json" "$WS/PROMPT.md"
  git -C "$WS" add PROMPT.md && git -C "$WS" -c user.email=bench@eccode -c user.name=eccode-bench commit -q -m "item: $SUITE"
fi
export TMPDIR=/tmp/rb
export HARNESS_LEDGER=${HARNESS_LEDGER:-/home/user/harness/dahl-ledger-4.jsonl} HARNESS_CEILING_TOKENS=${HARNESS_CEILING_TOKENS:-100000000} HARNESS_STOP_FRACTION=${HARNESS_STOP_FRACTION:-0.85}
export HARNESS_TRANSCRIPT_DIR=${HARNESS_TRANSCRIPT_DIR:-/home/user/harness/transcripts-wbx}
# Hide every ECCode copy on the machine (each holds the hidden tests), not only this one (A80).
REPO_PARENT=$(cd "$R/../.." && pwd)
DEFAULT_EXCLUDE=$(ls -d "$REPO_PARENT"/ECCode* 2>/dev/null | tr '\n' ':')/home/user/harness:/root/.claude:/tmp/rb/xc
export HARNESS_EXCLUDE=${HARNESS_EXCLUDE:-$DEFAULT_EXCLUDE}
echo "isolation: $(echo "$HARNESS_EXCLUDE" | tr ':' '\n' | grep -c .) paths hidden from the model" >&2
export ECCODE_BENCH_PROMPT=$WS/PROMPT.md ECCODE_BENCH_VARIANT=without ECCODE_HEADLESS=1 ECCODE_SHARED_MEMORY=$WS/.eccode/shared-memory
unset CLAUDECODE
MODEL=${FULL_MODEL:-zai-org/GLM-5.3-Flash}
OUT=$R/results/full-$L.out
start=$(date +%s)
stop=none
for try in 0 1 2 3; do
  [ $try -gt 0 ] && echo "auto-resume $try of $L after stop $stop" >> "$OUT.err"
  ( cd "$WS" && setsid node "$R/bin/harness.js" --config pipeline --model "$MODEL" --provider openai-compat \
      --base-url https://inference.dahl.global/v1 --price-input 0 --price-output 0 --price-cache-read 0 \
      --max-tokens 32000 --max-minutes 1440 --max-calls 2000 --agent-network on --parallel 1 --verify none "$@" ) > "$OUT.try$try" 2>> "$OUT.err"
  cp "$OUT.try$try" "$OUT"
  stop=$(tail -1 "$OUT" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).harness.stop)}catch{console.log("none")}})')
  case $stop in api_error|fuse_time|none) continue ;; *) break ;; esac
done
secs=$(( $(date +%s) - start ))
git -C "$WS" add -A >/dev/null 2>&1
git -C "$WS" -c user.email=eccode@local -c user.name=eccode commit -q --allow-empty -m "harness final: $SUITE" >/dev/null 2>&1
node "$R/scripts/regrade.js" "$WS" "$SU" --out "$R/results/full-$L.grade.jsonl" > "$R/results/full-$L.grade.txt" 2>&1
raw=$(head -1 "$R/results/full-$L.grade.txt" | grep -o '([0-9]*/[0-9]* tests' | tr -d '(' | cut -d/ -f1)
total=$(head -1 "$R/results/full-$L.grade.txt" | grep -o '([0-9]*/[0-9]* tests' | cut -d/ -f2 | cut -d' ' -f1)
t6=$(grep -c "FAIL task-6: Check Product Detail Page" "$R/results/full-$L.grade.txt")   # only the known-defect test, not all of task-6 (A81)
if [ "$SUITE" = wb-express-brief20 ]; then [ -n "$raw" ] && fair="$(( raw - (1 - t6) ))/91" || fair="?"; else fair="${raw:-?}/${total:-?}"; fi   # the 91 fair tests: all but task-6, the known-defect test (A44)
END="FULL-END $L stop=$stop seconds=$secs resumes=${RESUMES:-0} raw=${raw:-?}/${total:-?} fair=$fair $(head -1 "$R/results/full-$L.grade.txt")"
echo "$END"
node "$R/scripts/runs.js" end "$L" done "$END"
