#!/bin/bash
# One build of the shop brief (wb-express-brief20) by Claude Code itself, with a weak model behind a local router
# (PROTOCOL A87). Two arms: "weak-build" runs `/eccode:weak-build <brief>` with the ECCode plugin; "plain" gives
# Claude Code the brief alone, with no plugin.
#   cc-build.sh <label> <weak-build|plain> [openrouter|dahl|fake=<OpenAI-compatible base URL>]
#   (A88) also: anthropic (Claude Haiku 5.5, the key in ECCODE_ANTHROPIC_KEY) | fake-anthropic=<URL of a stand-in Anthropic API>
#   (A89) a 4th argument names another suite in runner/suites (default wb-express-brief20), e.g. ledger-brief.
# The model: GLM-5.3-Flash. "openrouter" (default) meters USD in /home/user/harness/cc-ledger.jsonl ($15 for the
# round, $5 and 40M tokens per build); "dahl" meters tokens in the dahl ledger; "fake=" is for tests (no cost).
# Isolation: bubblewrap with no network of its own. The build reaches the router and a filtering proxy (no GitHub,
# no model provider, no Anthropic) through two sockets. It sees the system's read-only directories, Node, Claude
# Code and the browsers in /opt, its workspace, a fresh home and, in the weak-build arm, a copy of the plugin.
# No ECCode copy, no harness file, no transcript and no credential is visible.
# (A93) a third arm, "ref-build", runs `/eccode:ref-build <brief>` with the plugin (the reference-match path);
# the Anthropic ledger's ceilings are $30 in all (the user's cap, earlier spend included) and $7 per build.
# Writes results/cc-<label>.out (Claude Code's stream), .err, .router.log, .egress.log, .grade.jsonl, .grade.txt;
# prints CC-END <label> ... at the end. Registered in runs.js (A86): a container restart resumes the session.
set -u
L=${1:?label}; ARM=${2:?arm: weak-build, ref-build or plain}; UP=${3:-openrouter}
case $ARM in weak-build|ref-build|plain) ;; *) echo "CC-END $L bad arm: $ARM"; exit 1 ;; esac
R=$(cd "$(dirname "$0")/.." && pwd)
REPO=$(cd "$R/.." && pwd)
SUITE=${4:-wb-express-brief20}
SU=$R/suites/$SUITE
WS=/tmp/rb/cc-$L
D=/tmp/rb/cc-$L.d
OUT=$R/results/cc-$L.out
RLOG=$R/results/cc-$L.router.log
ELOG=$R/results/cc-$L.egress.log
CA=/root/.ccr/ca-bundle.crt
MAX_SECONDS=${CC_MAX_SECONDS:-28800}   # 8 hours of wall time over all tries
[ -f "$SU/c01/task.json" ] || { echo "CC-END $L no suite at $SU"; exit 1; }
[ ! -d "$SU/_toolchain" ] || [ -d "$SU/_toolchain/node_modules" ] || { echo "CC-END $L no grading toolchain"; exit 1; }
command -v bwrap >/dev/null || { echo "CC-END $L no bwrap"; exit 1; }
[ -x /opt/claude-code/bin/claude ] || { echo "CC-END $L no Claude Code at /opt/claude-code/bin/claude"; exit 1; }
[ -n "${HTTPS_PROXY:-}" ] || { echo "CC-END $L no HTTPS_PROXY: the filtering proxy needs the machine's proxy"; exit 1; }
mkdir -p /tmp/rb "$R/results"
# (A96) Two optional arguments, kept in the registered command so a restart keeps them: the build's own USD cap
# and a seed workspace. The environment variables CC_RUN_MAX_USD and CC_SEED_DIR set the same things.
CC_RUN_MAX_USD=${5:-${CC_RUN_MAX_USD:-}}; CC_SEED_DIR=${6:-${CC_SEED_DIR:-}}
RESUMES=$(node "$R/scripts/runs.js" start "cc-$L" --pid $$ -- "$R/scripts/cc-build.sh" "$L" "$ARM" "$UP" "$SUITE" "$CC_RUN_MAX_USD" "$CC_SEED_DIR") || { echo "CC-END $L not started (see the error above)"; exit 1; }
[ "${RESUMES:-0}" -gt 0 ] && echo "resumed after a container restart ($RESUMES)" >&2

# (A96) A resumed build: with CC_SEED_DIR set at the first start, the workspace starts as a copy of an earlier
# build's workspace (its files and its git history), not from the fixture.
if [ ! -e "$WS" ] && [ -n "${CC_SEED_DIR:-}" ]; then
  [ -d "$CC_SEED_DIR/.git" ] && [ -f "$CC_SEED_DIR/PROMPT.md" ] || { echo "CC-END $L no workspace at $CC_SEED_DIR"; exit 1; }
  cp -a "$CC_SEED_DIR" "$WS"
fi
# The workspace: the fixture and the brief, committed (as full-build.sh).
if [ ! -e "$WS" ]; then
  mkdir -p "$WS" && cp -r "$SU/c01/fixture/." "$WS/"
  git -C "$WS" init -q && git -C "$WS" add -A && git -C "$WS" -c user.email=bench@eccode -c user.name=eccode-bench commit -q -m "item fixture: $SUITE"
  node -e 'const t=require(process.argv[1]);require("fs").writeFileSync(process.argv[2],t.prompt.endsWith("\n")?t.prompt:t.prompt+"\n")' "$SU/c01/task.json" "$WS/PROMPT.md"
  git -C "$WS" add PROMPT.md && git -C "$WS" -c user.email=bench@eccode -c user.name=eccode-bench commit -q -m "item: $SUITE"
  # (A91) A suite whose build has no package registry puts its dependencies in the workspace, uncommitted
  # (the fixture's .gitignore lists node_modules/).
  [ -f "$SU/_toolchain/workspace-node_modules" ] && cp -r "$SU/_toolchain/node_modules" "$WS/node_modules"
fi

# The build's own files, made once: a fresh home, the network helper, the plugin copy and its CLI on PATH.
if [ ! -e "$D/ready" ]; then
  rm -rf "$D" && mkdir -p "$D/home/.claude" "$D/net" "$D/bin"
  printf '[user]\n\tname = eccode-agent\n\temail = agent@eccode.local\n' > "$D/home/.gitconfig"
  cp "$R/lib/egress.js" "$D/net/egress.js"
  if [ "$ARM" != plain ]; then
    mkdir -p "$D/plugin/runner"
    for x in .claude-plugin agents bin commands hooks lib schemas scripts skills templates package.json; do cp -r "$REPO/$x" "$D/plugin/"; done
    cp -r "$R/lib" "$D/plugin/runner/lib"
    printf '#!/bin/sh\nexec node %s/plugin/bin/eccode.js "$@"\n' "$D" > "$D/bin/eccode" && chmod +x "$D/bin/eccode"
    dirty=$(git -C "$REPO" status --porcelain -- .claude-plugin agents bin commands hooks lib schemas scripts skills templates package.json runner/lib | head -1)
    echo "$(git -C "$REPO" rev-parse --short HEAD)${dirty:+-dirty}" > "$D/plugin.commit"
  else
    echo none > "$D/plugin.commit"
  fi
  date +%s > "$D/started"
  echo 0 > "$D/tries"
  touch "$D/ready"
fi
PLUGIN=$(cat "$D/plugin.commit")

# The router's settings: the model, its prices, the ledger and the ceilings.
case $UP in
  openrouter)
    UPSTREAM='{"provider":"openrouter","model":"z-ai/glm-5.3-flash","prices":{"input":0.15,"output":0.5,"cacheRead":0.03},"extraBody":{"provider":{"quantizations":["fp8","bf16"]}},"maxTokens":32000}'
    LEDGER="{\"file\":\"/home/user/harness/cc-ledger.jsonl\",\"run\":\"cc-$L\",\"config\":\"cc-$ARM\",\"ceilingUsd\":15,\"runMaxUsd\":5,\"runMaxTokens\":40000000}" ;;
  dahl)
    UPSTREAM='{"provider":"openai-compat","baseUrl":"https://inference.dahl.global/v1","model":"zai-org/GLM-5.3-Flash","prices":{"input":0,"output":0,"cacheRead":0},"maxTokens":32000}'
    # The dahl quota (100M tokens) stops at 85%: until it is raised, this refuses the first request.
    LEDGER="{\"file\":\"/home/user/harness/dahl-ledger-4.jsonl\",\"run\":\"cc-$L\",\"config\":\"cc-$ARM\",\"ceilingTokens\":85000000,\"runMaxTokens\":40000000}" ;;
  anthropic)
    # A88: Claude Haiku 5.5 on the Anthropic API, the key from ECCODE_ANTHROPIC_KEY (the router's environment only,
    # never the sandbox's). $18 for the whole experiment, $4.50 a build, at list prices (lib/pricing.js).
    UPSTREAM='{"provider":"anthropic","model":"claude-haiku-5-5","keyEnv":"ECCODE_ANTHROPIC_KEY"}'
    # (A96) A build's own cap: CC_RUN_MAX_USD at its first start (default 7), kept in the build's files for a resume.
    [ -e "$D/runmax" ] || echo "${CC_RUN_MAX_USD:-7}" > "$D/runmax"
    RUNMAX=$(cat "$D/runmax"); case $RUNMAX in ''|*[!0-9.]*) echo "CC-END $L bad CC_RUN_MAX_USD: $RUNMAX"; exit 1 ;; esac
    LEDGER="{\"file\":\"/home/user/harness/haiku-ledger.jsonl\",\"run\":\"cc-$L\",\"config\":\"cc-$ARM\",\"ceilingUsd\":30,\"runMaxUsd\":$RUNMAX,\"runMaxTokens\":400000000}" ;;
  fake-anthropic=*)
    # A local stand-in for the Anthropic API (zero-cost checks): billed in the ledger at Haiku's prices all the same.
    export ECCODE_FAKE_ANTHROPIC_KEY=fake
    UPSTREAM="{\"provider\":\"anthropic\",\"baseUrl\":\"${UP#fake-anthropic=}\",\"model\":\"claude-haiku-5-5\",\"keyEnv\":\"ECCODE_FAKE_ANTHROPIC_KEY\"}"
    LEDGER="{\"file\":\"$D/fake-ledger.jsonl\",\"run\":\"cc-$L\",\"config\":\"cc-$ARM\",\"ceilingUsd\":18,\"runMaxUsd\":4.5}" ;;
  fake=*)
    UPSTREAM="{\"provider\":\"openai-compat\",\"baseUrl\":\"${UP#fake=}\",\"model\":\"fake-glm\",\"prices\":{\"input\":0,\"output\":0,\"cacheRead\":0},\"maxTokens\":32000}"
    LEDGER="{\"file\":\"$D/fake-ledger.jsonl\",\"run\":\"cc-$L\",\"config\":\"cc-$ARM\",\"ceilingTokens\":5000000,\"runMaxTokens\":5000000}" ;;
  *) echo "CC-END $L unknown upstream: $UP"; node "$R/scripts/runs.js" end "cc-$L" failed "unknown upstream"; exit 1 ;;
esac
# The model Claude Code is told it runs (so it shapes its requests for it), and the calls allowed at once.
case $UP in anthropic|fake-anthropic=*) M=claude-haiku-5-5; PAR=4 ;; *) M=glm-5.3-flash; PAR=2 ;; esac
cat > "$D/router.json" <<EOF
{"upstream":$UPSTREAM,"ledger":$LEDGER,"logFile":"$RLOG","stopFile":"$D/stop","socket":"$D/net/router.sock","maxParallel":$PAR}
EOF

# The network: the router and the filtering proxy, on sockets the sandbox can reach.
rm -f "$D/net/router.sock" "$D/net/egress.sock"
# Node's fetch uses HTTPS_PROXY only with NODE_USE_ENV_PROXY=1 (as harness.js does); without it the router
# cannot even resolve the provider's host here. Set for these two only: grading and the rest run as before.
BASE=$(node -e 'const u=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).upstream;console.log(u.baseUrl||(u.provider==="openrouter"?"https://openrouter.ai/api/v1":u.provider==="anthropic"?"https://api.anthropic.com":""))' "$D/router.json")
# A free check that the provider answers, the same way the router will call it (its model list, no model call).
# For Anthropic it also checks the key: the model list answers 200 only to a valid one.
case $UP in
  anthropic) CHECK="$BASE/v1/models"; KEYVAR=ECCODE_ANTHROPIC_KEY ;;
  fake-anthropic=*) CHECK="$BASE/health"; KEYVAR=ECCODE_FAKE_ANTHROPIC_KEY ;;
  *) CHECK="$BASE/models"; KEYVAR= ;;
esac
reach=$(NODE_USE_ENV_PROXY=1 node --disable-warning=UNDICI-EHPA -e 'const k=process.argv[2]&&process.env[process.argv[2]];fetch(process.argv[1],{headers:k?{"x-api-key":k,"anthropic-version":"2023-06-01"}:{},signal:AbortSignal.timeout(30000)}).then(r=>console.log(r.status)).catch(e=>console.log("error "+(e.cause&&e.cause.code||e.message)))' "$CHECK" "$KEYVAR")
[ "$reach" = 200 ] || { echo "CC-END $L the provider did not answer ($CHECK: $reach)"; node "$R/scripts/runs.js" end "cc-$L" failed "provider unreachable: $reach"; exit 1; }
NODE_USE_ENV_PROXY=1 node --disable-warning=UNDICI-EHPA "$R/lib/ccrouter.js" --config "$D/router.json" >> "$OUT.err" 2>&1 &
ROUTER=$!
# (A91) A suite's _network.json adds hosts to the filter's deny list (package registries, CDNs, code hosts) and
# turns Claude Code tools off: WebSearch and WebFetch run on Anthropic's side, out of the filter's reach.
DENYX=; NOTOOLS=
if [ -f "$SU/_network.json" ]; then
  DENYX=$(node -e 'console.log((require(process.argv[1]).denyHosts||[]).join(","))' "$SU/_network.json")
  NOTOOLS=$(node -e 'console.log((require(process.argv[1]).disallowedTools||[]).join(" "))' "$SU/_network.json")
fi
node "$R/lib/egress.js" proxy --upstream "$HTTPS_PROXY" --socket "$D/net/egress.sock" --log "$ELOG" ${DENYX:+--deny-also "$DENYX"} >> "$OUT.err" 2>&1 &
EGRESS=$!
trap 'kill $ROUTER $EGRESS 2>/dev/null' EXIT
for _ in $(seq 1 100); do [ -S "$D/net/router.sock" ] && [ -S "$D/net/egress.sock" ] && break; sleep 0.2; done
[ -S "$D/net/router.sock" ] && [ -S "$D/net/egress.sock" ] || { echo "CC-END $L the router or the proxy did not start (see $OUT.err)"; node "$R/scripts/runs.js" end "cc-$L" failed "network did not start"; exit 1; }

# The sandbox: read-only system, no network of its own, only this build's files.
BW=(bwrap --die-with-parent --unshare-pid --unshare-net --unshare-ipc --proc /proc --dev /dev)
for d in /usr /bin /sbin /lib /lib32 /lib64 /etc; do
  if [ -L "$d" ]; then BW+=(--symlink "$(readlink "$d")" "$d"); elif [ -d "$d" ]; then BW+=(--ro-bind "$d" "$d"); fi
done
# Node, its global tools (Playwright is a link into /opt/node-tools), Claude Code and the browsers; not the rest of /opt.
for d in /opt/node22 /opt/node-tools /opt/npm-tools /opt/claude-code /opt/pw-browsers /opt/pw-code-cache; do [ -d "$d" ] && BW+=(--ro-bind "$d" "$d"); done
BW+=(--tmpfs /tmp --tmpfs /run --bind "$WS" "$WS" --bind "$D/home" "$D/home" --ro-bind "$D/net" /run/ccnet --ro-bind "$CA" "$CA")
PATHV=/opt/node22/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
PLUGARGS=()
if [ "$ARM" != plain ]; then
  BW+=(--ro-bind "$D/plugin" "$D/plugin" --ro-bind "$D/bin" "$D/bin")
  PATHV=$D/bin:$PATHV
  PLUGARGS=(--plugin-dir "$D/plugin")
fi
BW+=(--chdir "$WS")
P=http://127.0.0.1:18081; LOCAL=localhost,127.0.0.1,::1
ENVV=(PATH="$PATHV" HOME="$D/home" CLAUDE_CONFIG_DIR="$D/home/.claude" TERM=dumb LANG=C.UTF-8 TMPDIR=/tmp
  HTTPS_PROXY=$P https_proxy=$P HTTP_PROXY=$P http_proxy=$P NO_PROXY=$LOCAL no_proxy=$LOCAL
  npm_config_https_proxy=$P npm_config_proxy=$P npm_config_noproxy=$LOCAL YARN_HTTPS_PROXY=$P YARN_HTTP_PROXY=$P
  NODE_EXTRA_CA_CERTS=$CA SSL_CERT_FILE=$CA REQUESTS_CA_BUNDLE=$CA CURL_CA_BUNDLE=$CA GIT_SSL_CAINFO=$CA PIP_CERT=$CA
  NODE_OPTIONS="--use-openssl-ca --max-old-space-size=8192" NODE_PATH=/usr/local/lib/node_modules_global
  PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
  ANTHROPIC_BASE_URL=http://127.0.0.1:18080 ANTHROPIC_API_KEY=router-local ANTHROPIC_MODEL=$M ANTHROPIC_SMALL_FAST_MODEL=$M
  ANTHROPIC_DEFAULT_OPUS_MODEL=$M ANTHROPIC_DEFAULT_SONNET_MODEL=$M ANTHROPIC_DEFAULT_HAIKU_MODEL=$M
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 DISABLE_TELEMETRY=1 DISABLE_ERROR_REPORTING=1 DISABLE_AUTOUPDATER=1
  CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS=1 IS_SANDBOX=1 API_TIMEOUT_MS=10800000)
# (A97) The ref-build arm sets Claude Code's own compaction window for the main session to 100K tokens (a session
# setting; the plugin sets the same window for its agents in their files): a prompt above 100K tokens costs five
# times as much on Haiku 5.5. The skill tells a user to set it too.
[ "$ARM" = ref-build ] && ENVV+=(CLAUDE_CODE_AUTO_COMPACT_WINDOW=100000)
TOOLARGS=()
# shellcheck disable=SC2206 # tool names have no spaces; one argument each
[ -n "$NOTOOLS" ] && TOOLARGS=(--disallowedTools $NOTOOLS)
CLAUDE=(claude "${TOOLARGS[@]}" -p --permission-mode bypassPermissions --output-format stream-json --verbose "${PLUGARGS[@]}")
BRIEF=$(cat "$WS/PROMPT.md")
# (A93) ref-build runs the reference-match path: /eccode:ref-build <brief>.
# (A97) The ref-build arm names the brief's file (PROMPT.md, the same text, already in the workspace) instead of
# pasting it: a pasted brief sits twice in the coordinator's context, which is paid again after every agent.
case $ARM in weak-build) FIRST="/eccode:weak-build $BRIEF" ;; ref-build) FIRST="/eccode:ref-build PROMPT.md" ;; *) FIRST=$BRIEF ;; esac
CONT="Continue the build where you stopped. Do not start over."

# Claude Code runs until its session ends; a session cut by an error is resumed (at most 3 times), never one
# that ended normally, ran out of time, or hit a budget or payment stop.
field() { node -e 'const f=process.argv[1];let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let v="";for(const l of s.split("\n")){try{const j=JSON.parse(l);if(f==="session"&&j.session_id)v=j.session_id;if(f==="result"&&j.type==="result")v=(j.is_error?"error:":"")+(j.subtype||"?")}catch{}}console.log(v)})' "$1"; }
started=$(cat "$D/started")
stop=none
while :; do
  try=$(cat "$D/tries")
  [ -e "$D/stop" ] && { stop=$(cut -d: -f1 "$D/stop"); break; }
  [ "$try" -gt 3 ] && { stop=tries; break; }
  left=$(( MAX_SECONDS - ($(date +%s) - started) ))
  [ "$left" -le 60 ] && { stop=time; break; }
  SID=$(cat "$D/session" 2>/dev/null || true)
  # A try cut by a restart never saved its session: its stream names it from the first line.
  [ -z "$SID" ] && SID=$(cat "$OUT".try* 2>/dev/null | field session)
  if [ -z "$SID" ]; then ARGS=("$FIRST"); else ARGS=(--resume "$SID" "$CONT"); echo "resume $try of cc-$L (session $SID)" >> "$OUT.err"; fi
  echo $((try + 1)) > "$D/tries"
  # --foreground keeps Claude Code in this script's process group, so stopping the script stops the session;
  # the sandbox's own PID namespace ends every process inside it.
  timeout --foreground --kill-after=60 "$left" env -i "${ENVV[@]}" "${BW[@]}" node /run/ccnet/egress.js bridge 18080=/run/ccnet/router.sock 18081=/run/ccnet/egress.sock -- \
    "${CLAUDE[@]}" "${ARGS[@]}" < /dev/null > "$OUT.try$try" 2>> "$OUT.err"
  code=$?
  s=$(field session < "$OUT.try$try"); [ -n "$s" ] && echo "$s" > "$D/session"
  res=$(field result < "$OUT.try$try")
  [ "$code" -eq 124 ] || [ "$code" -eq 137 ] && { stop=time; break; }
  [ "$res" = success ] && { stop=done; break; }
  stop=${res:-no-result(exit $code)}
done
[ -e "$D/stop" ] && stop=$(cut -d: -f1 "$D/stop")
kill $ROUTER $EGRESS 2>/dev/null
for t in 0 1 2 3; do [ -e "$OUT.try$t" ] && cat "$OUT.try$t"; done > "$OUT"   # every try's stream, in order
secs=$(( $(date +%s) - started ))

# The grade, from the hidden tests, outside the sandbox.
git -C "$WS" add -A >/dev/null 2>&1
git -C "$WS" -c user.email=eccode@local -c user.name=eccode commit -q --allow-empty -m "harness final: $SUITE" >/dev/null 2>&1   # the subject regrade.js grades
node "$R/scripts/regrade.js" "$WS" "$SU" --out "$R/results/cc-$L.grade.jsonl" > "$R/results/cc-$L.grade.txt" 2>&1
raw=$(head -1 "$R/results/cc-$L.grade.txt" | grep -o '([0-9]*/[0-9]* tests' | tr -d '(' | cut -d/ -f1)
total=$(head -1 "$R/results/cc-$L.grade.txt" | grep -o '([0-9]*/[0-9]* tests' | cut -d/ -f2 | cut -d' ' -f1)
t6=$(grep -c "FAIL task-6: Check Product Detail Page" "$R/results/cc-$L.grade.txt")
# The 91 fair tests: all but task-6's known-defect test (A44); no test ran when the app never started.
if [ "$SUITE" != wb-express-brief20 ]; then
  # Other suites (A89: ledger-brief, 95 tests) have no known-defect test: every test counts.
  N=$(node -e 'const t=require(process.argv[1]);console.log(t.fairTests||"")' "$SU/c01/task.json")
  if [ -z "$raw" ]; then fair="?"; else fair="$raw/${N:-$total}"; fi
elif [ -z "$raw" ]; then fair="?"; elif [ "${total:-0}" -eq 0 ]; then fair=0/91; else fair="$(( raw - (1 - t6) ))/91"; fi
# What the build spent, from the ledger and the router's log.
LFILE=$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).ledger.file)' "$D/router.json")
spent=$(node -e 'const [f,run,log]=process.argv.slice(1);const fs=require("fs");let t=0,u=0,n=0;try{for(const l of fs.readFileSync(f,"utf8").split("\n")){try{const j=JSON.parse(l);if(j.run===run){t=j.tokens;u=j.costUsd;n=j.requests}}catch{}}}catch{}const by={};let err=0;try{for(const l of fs.readFileSync(log,"utf8").split("\n")){try{const j=JSON.parse(l);if(j.served_by)by[j.served_by]=(by[j.served_by]||0)+1;if(j.error)err++}catch{}}}catch{}console.log(`tokens=${t} usd=${(u||0).toFixed(4)} requests=${n} errors=${err} served_by=${Object.entries(by).map(([k,v])=>k+":"+v).join(",")||"-"}`)' "$LFILE" "cc-$L" "$RLOG")
blocked=$(grep -c '"blocked"' "$ELOG" 2>/dev/null); blocked=${blocked:-0}
END="CC-END $L arm=$ARM upstream=${UP%%=*} plugin=$PLUGIN stop=$stop seconds=$secs tries=$(cat "$D/tries") resumes=${RESUMES:-0} raw=${raw:-?}/${total:-?} fair=$fair $spent net_blocked=$blocked"
echo "$END"
node "$R/scripts/runs.js" end "cc-$L" done "$END"
