#!/bin/bash
# One command, no person needed (ROADMAP Phase 0): a bench pair on wb-express-tail3.
#   bench-pair.sh <label> [harness options...]      e.g. bench-pair.sh r5-plan --gates frozen --check-format json --check-time plan
# 1. preflight (stops here if a run could not finish);
# 2. a frozen copy of the committed code (refuses a dirty tree: what runs is what is committed);
# 3. two seeds in parallel, each resumed from its checkpoint after a fatal server stop (at most 3 times);
# 4. grade, side report and summary in results/bench-<label>.md; a bundle of all branches.
set -u
L=${1:?label}; shift
R=$(cd "$(dirname "$0")/.." && pwd); REPO=$(cd "$R/.." && pwd)
H=${BENCH_HOME:-/home/user/harness}
mkdir -p "$H/transcripts-wbx" /tmp/rb
export HARNESS_LEDGER=${HARNESS_LEDGER:-$H/dahl-ledger-4.jsonl} HARNESS_CEILING_TOKENS=${HARNESS_CEILING_TOKENS:-100000000}
export HARNESS_TRANSCRIPT_DIR=$H/transcripts-wbx
bash "$R/scripts/preflight.sh" || exit 1
[ -z "$(git -C "$REPO" status --porcelain)" ] || { echo "BENCH-END $L refused: uncommitted changes in $REPO"; exit 1; }
# BENCH_CODE: another frozen copy (a resume with fixed code, as A54 and A59); BENCH_START=resume: resume
# both seeds from their checkpoints instead of starting them.
F=${BENCH_CODE:-$(dirname "$REPO")/ECCode-$L}
if [ ! -d "$F" ]; then
  git -C "$REPO" worktree add -q --detach "$F" HEAD || exit 1
  ln -s "$R/suites/wb-express-brief20/_toolchain/node_modules" "$F/runner/suites/wb-express-brief20/_toolchain/node_modules"
  (cd "$F/runner" && npm ci --silent --no-audit --no-fund) || exit 1
fi
export HARNESS_EXCLUDE=$REPO:$F:$H:/root/.claude:/home/user/ECCode
COMMIT=$(git -C "$F" rev-parse --short HEAD)
stop_of() { tail -1 "$1" 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).harness.stop)}catch{console.log("none")}})'; }
seed() {
  local s=$1; shift; local lab=$L-s$s
  local out
  if [ "${BENCH_START:-}" = resume ]; then
    bash "${BENCH_RESUME:-$F/runner/scripts/resume-tail.sh}" "$lab" "$F/runner" "$@" >> "$H/bench-$lab.log" 2>&1
    out="$F/runner/results/replay-tail-$lab.resume.out"
  else
    bash "${BENCH_REPLAY:-$F/runner/scripts/replay-tail.sh}" "$lab" "$@" > "$H/bench-$lab.log" 2>&1
    out="$F/runner/results/replay-tail-$lab.out"
  fi
  for i in 1 2 3; do
    case $(stop_of "$out") in
      api_error|fuse_time|none) echo "auto-resume $i of $lab after stop $(stop_of "$out")" >> "$H/bench-$lab.log"
        bash "${BENCH_RESUME:-$F/runner/scripts/resume-tail.sh}" "$lab" "$F/runner" "$@" >> "$H/bench-$lab.log" 2>&1
        out="$F/runner/results/replay-tail-$lab.resume.out" ;;
      *) break ;;
    esac
  done
}
start=$(date +%s)
seed 1 "$@" & seed 2 "$@" & wait
hours=$(node -e "console.log(((Date.now()/1000-$start)/3600).toFixed(1))")
S="$R/results/bench-$L.md"
{
  echo "# Bench pair $L (code $COMMIT, options: $*)"
  echo
  for s in 1 2; do
    lab=$L-s$s; g="$F/runner/results/replay-tail-$lab.grade.txt"
    if [ -f "$g" ]; then fails=$(grep -cE "FAIL task-(17|18|19|20):" "$g"); else fails=13; fi
    echo "## Seed $s: target $((13 - fails)) of 13; $(head -1 "$g" 2>/dev/null)"
    grep -E "REPLAY-END|auto-resume" "$H/bench-$lab.log"
    echo '```'
    node "$R/scripts/tail-report.js" "$lab" --transcripts "$H/transcripts-wbx" --workspace "/tmp/rb/replay-tail-$lab"
    echo '```'
  done
  echo "Wall time of the pair: $hours h"
} > "$S"
cp "$F/runner/results/replay-tail-$L-s"* "$R/results/" 2>/dev/null
git -C "$REPO" bundle create "$H/eccode-$L-all.bundle" --all >/dev/null 2>&1
echo "BENCH-END $L summary=$S bundle=$H/eccode-$L-all.bundle"
