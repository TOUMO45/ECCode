#!/usr/bin/env bash
# A probe's workspace, made exactly as cc-build.sh makes a build's (A92):
#   probe-setup.sh <suite> <dir>
# It copies the suite's fixture, commits it ("item fixture: <suite>"), writes PROMPT.md from task.json and
# commits it ("item: <suite>"), then copies the toolchain's node_modules in, uncommitted, when the suite asks
# for that (_toolchain/workspace-node_modules). regrade.js grades the commit "harness final: <suite>".
set -euo pipefail
SUITE=${1:?usage: probe-setup.sh <suite> <dir>}
WS=${2:?usage: probe-setup.sh <suite> <dir>}
R=$(cd "$(dirname "$0")/.." && pwd)
SU=$R/suites/$SUITE
[ -f "$SU/c01/task.json" ] || { echo "no suite at $SU" >&2; exit 1; }
[ ! -e "$WS" ] || { echo "$WS exists already" >&2; exit 1; }
mkdir -p "$WS" && cp -r "$SU/c01/fixture/." "$WS/"
git -C "$WS" init -q && git -C "$WS" add -A && git -C "$WS" -c user.email=bench@eccode -c user.name=eccode-bench commit -q -m "item fixture: $SUITE"
node -e 'const t=require(process.argv[1]);require("fs").writeFileSync(process.argv[2],t.prompt.endsWith("\n")?t.prompt:t.prompt+"\n")' "$SU/c01/task.json" "$WS/PROMPT.md"
git -C "$WS" add PROMPT.md && git -C "$WS" -c user.email=bench@eccode -c user.name=eccode-bench commit -q -m "item: $SUITE"
[ -f "$SU/_toolchain/workspace-node_modules" ] && cp -r "$SU/_toolchain/node_modules" "$WS/node_modules"
echo "probe workspace ready: $WS ($(git -C "$WS" log --oneline | wc -l) commits)"
