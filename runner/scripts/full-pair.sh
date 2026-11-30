#!/bin/bash
# Two whole builds at the same time, no person needed (ROADMAP v3, Track A or B):
#   full-pair.sh <label> [harness options...]       e.g. full-pair.sh a1 --gates smoke --senior-defaults on
# preflight; a frozen copy of the committed code (refuses a dirty tree); seeds <label>-s1 and -s2 by
# full-build.sh (auto-resume inside); a summary in results/full-<label>.md; a bundle of all branches.
set -u
L=${1:?label}; shift
R=$(cd "$(dirname "$0")/.." && pwd); REPO=$(cd "$R/.." && pwd)
H=${BENCH_HOME:-/home/user/harness}
mkdir -p "$H/transcripts-wbx" /tmp/rb
export HARNESS_LEDGER=${HARNESS_LEDGER:-$H/dahl-ledger-4.jsonl} HARNESS_CEILING_TOKENS=${HARNESS_CEILING_TOKENS:-100000000}
export HARNESS_TRANSCRIPT_DIR=$H/transcripts-wbx
bash "$R/scripts/preflight.sh" || exit 1
[ -z "$(git -C "$REPO" status --porcelain)" ] || { echo "FULL-PAIR-END $L refused: uncommitted changes in $REPO"; exit 1; }
F=${BENCH_CODE:-$(dirname "$REPO")/ECCode-$L}
if [ ! -d "$F" ]; then
  git -C "$REPO" worktree add -q --detach "$F" HEAD || exit 1
  ln -s "$R/suites/wb-express-brief20/_toolchain/node_modules" "$F/runner/suites/wb-express-brief20/_toolchain/node_modules"
  (cd "$F/runner" && npm ci --silent --no-audit --no-fund) || exit 1
fi
export HARNESS_EXCLUDE=$REPO:$F:$H:/root/.claude:/home/user/ECCode
COMMIT=$(git -C "$F" rev-parse --short HEAD)
start=$(date +%s)
for s in 1 2; do bash "$F/runner/scripts/full-build.sh" "$L-s$s" "$@" > "$H/full-$L-s$s.log" 2>&1 & done
wait
hours=$(node -e "console.log(((Date.now()/1000-$start)/3600).toFixed(1))")
S="$R/results/full-$L.md"
{
  echo "# Whole builds $L (code $COMMIT, options: $*)"
  echo
  for s in 1 2; do
    echo "## Seed $s"; grep -h "FULL-END\|auto-resume" "$H/full-$L-s$s.log" "$F/runner/results/full-$L-s$s.out.err" 2>/dev/null
    sed -n '2,20p' "$F/runner/results/full-$L-s$s.grade.txt" 2>/dev/null
    echo '```'; node "$R/scripts/tail-report.js" "$L-s$s" --prefix full- --transcripts "$H/transcripts-wbx" | sed -n '/## Per kind/,/## Plan-time/p;/## Done gates/,$p'; echo '```'
  done
  echo "Wall time of the pair: $hours h"
} > "$S"
cp "$F/runner/results/full-$L-s"* "$R/results/" 2>/dev/null
git -C "$REPO" bundle create "$H/eccode-$L-all.bundle" --all >/dev/null 2>&1
echo "FULL-PAIR-END $L summary=$S"
