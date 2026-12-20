#!/usr/bin/env bash
# A113: A112's harness (runner/A112/a112-kaggle.sh) on four new small tasks, runner/suites/cal-orders, cal-signup,
# cal-cart and cal-text: about 100 to 200 lines of code each, six independent bugs, a 40-test grade (untouched
# 10/40). A111 and A112 screened six large tasks and none qualified. A113 screens the four with Qwen3 14B alone, one
# run per task with a 45-minute cap, then runs pairs on the two lowest that qualify. Design: runner/A113/DESIGN-A113.md;
# plan: runner/A113/kaggle-plan.md.
#   a113-kaggle.sh setup                 install pinned tools, start Ollama, build the model and plugin copy
#   a113-kaggle.sh guard                 clone ECCode if missing; STOP unless its plugin code is the pinned commit
#   a113-kaggle.sh check                 Step 2: the checker gives the Linux baseline numbers
#   a113-kaggle.sh fit                   Step 3: fit check, plain and with the plugin; overhead and paid-traffic check
#   a113-kaggle.sh run <suite> <arm>     one measured run (arm: plain | eccode), graded and checked
#   a113-kaggle.sh dry <arm>             a 3-minute launcher check on wk-spec (not a result)
#   a113-kaggle.sh screen <suite>...     the screen: one plain run per suite, in order
# Every output goes to $OUT (default /kaggle/working/a113), which Kaggle keeps with the notebook version.
# Run as root (Kaggle's default). The tested model runs as the unprivileged user "runner" and cannot read the
# ECCode clone (hidden tests), which stays in a root-only folder.
set -euo pipefail

# ---------- pinned (pre-registered in PROTOCOL A113; do not change between runs) ----------
REPO=${A113_REPO:-https://github.com/TOUMO45/ECCode.git}
BRANCH=${A113_BRANCH:-local/a105-kaggle}
PLUGIN_COMMIT=6b0699b0
NODE_VERSION=v22.23.5
CC_VERSION=2.1.346
OLLAMA_VERSION=0.40.2
BASE_MODEL=qwen3:14b
MODEL=eccode-qwen3-14b
CTX=${A113_CTX:-49152}   # Claude Code's window. Ollama caps qwen3:14b at its trained 40,960 (ollama ps shows it).
MAX_OUT=8192
COMPACT_BUFFER=13000     # Claude Code 2.1.346 auto-compacts at CTX - MAX_OUT - 13,000 (measured: runner/A106/probe)
MIN_ROOM=8000            # fit stops if the room between the fixed overhead and the compaction point is smaller
declare -A CAP_MIN=([wk-spec]=240 [minisql]=420)      # wall-clock cap per run, all tries together
declare -A EXPECT_ROUTE=([wk-spec]=/eccode:light [minisql]=/eccode:ref-build)
# New in A111: the screen's tasks. A 90-minute cap each; all route to the light path. Their untouched workspaces score
# these (measured on Linux, 16 Dec); the check step proves the same numbers on the machine.
# New in A113: the screen is the four cal-* tasks, a 45-minute cap each, light path. The check step still proves the
# old six tasks' numbers, then the new four's (10/40 each, proved by runner/A113/cal-validate.js).
SCREEN_SUITES="cal-orders cal-signup cal-cart cal-text"
CHECK_SUITES="wk-async wk-diagnose wk-env gx-secure-api ledger-fix wk-hostile $SCREEN_SUITES"
declare -A UNTOUCHED=([wk-async]=36/87 [wk-diagnose]=59/100 [wk-env]=2/98 [gx-secure-api]=72/171 [ledger-fix]=89/134 [wk-hostile]=0/102
  [cal-orders]=10/40 [cal-signup]=10/40 [cal-cart]=10/40 [cal-text]=10/40)
for _s in $SCREEN_SUITES; do CAP_MIN[$_s]=45; EXPECT_ROUTE[$_s]=/eccode:light; done
RESUME_LINE="Continue the build where you stopped. Do not start over."
ERROR_MAX=3                # resumes after an error end (as A104/A105)
EARLY_MAX=10               # resumes after a success end before the cap (new in A106), same line
# New in A107: package managers in the model's environment never leave the machine (npm/npx use only their
# cache; pip uses no index). Without this, a model's `npm install` reaches npm's registry and voids the run.
OFFLINE_ENV="npm_config_offline=true npm_config_audit=false npm_config_fund=false npm_config_update_notifier=false NO_UPDATE_NOTIFIER=1 PIP_NO_INDEX=1 PIP_DISABLE_PIP_VERSION_CHECK=1"
# New in A108: Claude Code's bundled skills (update-config, deep-research, claude-api, ...) are off. Two survive the
# switch in 2.1.346: doctor (the model cannot invoke it) and plugin-authoring (~11K characters). Plugin skills stay.
SKILLS_ENV="CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1"
SKILLS_SURVIVE="doctor plugin-authoring"
# New in A111: Claude Code ends a request after 5 minutes without streamed data. Ollama sends a tool call only when it
# is complete, so a Write of more than ~4,000 tokens (~5 min at 13 tokens/s) never arrived in A110 S2 (28 requests,
# ~2.8 h). 1,800,000 ms is the most Claude Code 2.1.346 allows; locally it let a 330 s stall through, the default did not.
STREAM_ENV="CLAUDE_STREAM_IDLE_TIMEOUT_MS=1800000"
# New in A111: the model's user cannot reach anything outside the machine. In A110 S3, after npm refused (offline
# mode), the model ran curl and downloaded a file from npm's registry: "offline" was npm and pip settings only.
# Kaggle's container refuses iptables and network namespaces (no NET_ADMIN or SYS_ADMIN; A111 net probe), so the
# block is a library in /etc/ld.so.preload (runner/A111/netblock.c) that refuses, for the model's uid only, every
# connection and name lookup outside loopback. A connection that gets past it reaches the kernel, where strace
# sees it and the run is void.
NETBLOCK_SO=/usr/local/lib/a111-netblock.so
NETBLOCK_LOG=/var/log/a111-netblock.log
# New in A112: a PreToolUse hook (runner/A112/agent-inplace.js) on the Agent tool, in both arms, from a settings file
# root owns and passes with --settings. It drops `isolation` from the call, so a subagent works in the workspace.
# The model's call stays as it wrote it in the stream; each drop is a line in INPLACE_LOG.
INPLACE_JS=/usr/local/lib/a113-agent-inplace.js
SETTINGS=/usr/local/lib/a113-settings.json
INPLACE_LOG=/var/log/a112-inplace.log   # the A112 hook's own log (it is unchanged, so its path is too)
# Tools both arms never get. Workflow is new in A108: multi-agent scripts the model may only run on a user's opt-in,
# and with the skills off its description grows from ~5.6K to ~23.5K characters. ECCode does not use it.
# New in A109: Skill(plugin-authoring) is a permission rule, not a tool: the skill stays listed, but calling it is
# blocked ("Skill execution blocked by permission rules"). It teaches writing Claude Code mods (hooks), which would
# load on every resume. doctor needs no rule (not model-invocable). Plugin skills are not touched.
# New in A112: EnterWorktree and ExitWorktree. They move the main agent itself into a git worktree, outside the graded
# workspace. No saved run (A105-A111) called them, and ECCode does not use them.
DISALLOWED="WebSearch,WebFetch,Workflow,Skill(plugin-authoring),EnterWorktree,ExitWorktree"
SERVER_CTX=40960           # what Ollama really holds for qwen3:14b; a request reported above it was cut by Ollama

# ---------- paths ----------
OUT=${A113_OUT:-/kaggle/working/a113}
PRIV=${A113_PRIV:-/opt/a105}              # root only: the ECCode clone with the hidden tests
SRC=$PRIV/eccode
PLUGIN=${A113_PLUGIN:-/opt/a105-plugin}   # readable by runner: the plugin copy, as cc-build.sh makes it
RUNNER=${A113_RUNNER:-runner}
RHOME=/home/$RUNNER
DRY=${A113_DRY:-0}                        # 1 = test the script without a GPU (fake Ollama, no installs)
PERM=${A113_PERM:-bypassPermissions}
export OLLAMA_HOST=127.0.0.1:11434 OLLAMA_MODELS=${A113_MODELS:-/tmp/ollama-models}
export PATH=/opt/node22/bin:$PATH

mkdir -p "$OUT"
log() { echo "[$(date -u +%FT%TZ)] $*" | tee -a "$OUT/RUNLOG.md"; }
die() { log "STOP: $*"; exit 1; }

ollama_up() { curl -sf "http://$OLLAMA_HOST/" >/dev/null 2>&1; }
start_ollama() {
  ollama_up && return 0
  if [ "$DRY" = 1 ]; then
    nohup node "$SRC/runner/A104/dry/fake-ollama.js" "$OUT/fake-requests.jsonl" 11434 >>"$OUT/ollama-server.log" 2>&1 &
  else
    OLLAMA_CONTEXT_LENGTH=$CTX OLLAMA_KEEP_ALIVE=24h OLLAMA_FLASH_ATTENTION=1 OLLAMA_KV_CACHE_TYPE=q8_0 \
      OLLAMA_NUM_PARALLEL=1 nohup ollama serve >>"$OUT/ollama-server.log" 2>&1 &
  fi
  for _ in $(seq 60); do ollama_up && return 0; sleep 1; done
  die "Ollama did not start; see ollama-server.log"
}

# The environment of plan Step 4.2, from an empty environment (Linux: env -i is safe here).
claude_env() {
  local label=$1
  mkdir -p "$RHOME/cc-home/$label"; chown -R "$RUNNER:" "$RHOME/cc-home"
  echo env -i PATH="/opt/node22/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" HOME="$RHOME" \
    LANG=C.UTF-8 TERM=dumb \
    ANTHROPIC_BASE_URL=http://localhost:11434 ANTHROPIC_AUTH_TOKEN=ollama ANTHROPIC_API_KEY= \
    ANTHROPIC_MODEL=$MODEL ANTHROPIC_DEFAULT_OPUS_MODEL=$MODEL ANTHROPIC_DEFAULT_SONNET_MODEL=$MODEL \
    ANTHROPIC_DEFAULT_HAIKU_MODEL=$MODEL ANTHROPIC_DEFAULT_FABLE_MODEL=$MODEL \
    CLAUDE_CONFIG_DIR="$RHOME/cc-home/$label" CLAUDE_CODE_MAX_CONTEXT_TOKENS=$CTX CLAUDE_CODE_MAX_OUTPUT_TOKENS=$MAX_OUT \
    API_TIMEOUT_MS=10800000 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 DISABLE_TELEMETRY=1 \
    DISABLE_ERROR_REPORTING=1 DISABLE_AUTOUPDATER=1 $OFFLINE_ENV $SKILLS_ENV $STREAM_ENV
}

# One claude call as runner, traced for network connections. Args: label dir timeout_s stdin_file claude-args...
claude_call() {
  local label=$1 dir=$2 tsec=$3 stdin=$4; shift 4
  local env; env=$(claude_env "$label")
  ( cd "$dir" && strace -f -qq -e trace=connect -o "$OUT/$label/strace.$(date +%s).txt" \
      timeout --signal=TERM --kill-after=60 "$tsec" runuser -u "$RUNNER" -- $env claude "$@" \
      <"$stdin" >>"$OUT/$label/$label.out" 2>>"$OUT/$label/$label.err" )
}

# New in A110: the ECCode arm's first message. The light path gets the brief's text, as the plain arm gets it on
# stdin: with only the file name, A109 S3's model spent its one read before writing on PROMPT.md and never read
# SPEC.md. ref-build keeps the file name: its coordinator must not read the brief (commands/ref-build.md), and
# `eccode ref next --brief PROMPT.md` takes the file.
first_message() { if [ "$1" = /eccode:light ]; then printf '%s %s' "$1" "$(cat "$2/PROMPT.md")"; else printf '%s PROMPT.md' "$1"; fi; }
first_message_desc() { if [ "$1" = /eccode:light ]; then echo "$1 + the brief's text ($(wc -c <"$2/PROMPT.md") bytes)"; else echo "$1 PROMPT.md"; fi; }

# Last result line of a stream: "success <sid>" / "error <sid>" / "none -"
last_result() {
  node -e '
    let r=null,t="";try{t=require("fs").readFileSync(process.argv[1],"utf8")}catch{}for(const l of t.split("\n")){if(!l.startsWith("{"))continue;try{const o=JSON.parse(l);if(o.type==="result")r=o}catch{}}
    if(!r){console.log("none -");process.exit(0)}
    console.log((r.subtype==="success"&&!r.is_error?"success ":"error ")+(r.session_id||"-"))' "$1"
}

# Number of result lines in a stream (a try that crashes writes none).
result_count() { local n; n=$(grep -c '"type":"result"' "$1" 2>/dev/null) || true; echo "${n:-0}"; }   # 0 when the file is not there yet

# Paid-traffic check: every connect() that is not loopback. Prints the distinct destinations (empty = clean).
# A111: loopback is all of 127.0.0.0/8 (the container's DNS listens on 127.0.0.11), not only 127.0.0.1.
nonlocal_connects() {
  cat "$@" 2>/dev/null | grep -v -E 'AF_UNIX|ENOENT' | grep -o -E 'sin6?_(port=htons\([0-9]+\)|addr=[^)]*\))[^}]*' |
    grep -v -E 'inet_addr\("127\.|inet_pton\(AF_INET6, "(::1|::ffff:127\.[0-9.]*)"' | sort -u || true
}

# The network block (new in A111): build netblock.c for the model's uid, check that it loads, and list it in
# /etc/ld.so.preload. Its checksum is kept, so each run can check the block is still in place at its end.
install_netblock() {
  command -v gcc >/dev/null || die "network block: gcc is not installed"
  local uid; uid=$(id -u "$RUNNER")
  gcc -O2 -Wall -shared -fPIC -DBLOCK_UID="$uid" -o "$NETBLOCK_SO.new" "$SRC/runner/A111/netblock.c" -ldl ||
    die "network block: netblock.c did not build"
  LD_PRELOAD="$NETBLOCK_SO.new" /bin/true || die "network block: the library does not load"
  chmod 755 "$NETBLOCK_SO.new"; mv -f "$NETBLOCK_SO.new" "$NETBLOCK_SO"
  [ -e "$NETBLOCK_LOG" ] || install -m 0666 /dev/null "$NETBLOCK_LOG"
  touch /etc/ld.so.preload; grep -qxF "$NETBLOCK_SO" /etc/ld.so.preload || echo "$NETBLOCK_SO" >>/etc/ld.so.preload
  sha256sum "$NETBLOCK_SO" | cut -d' ' -f1 >"$OUT/netblock.sha256"
  log "network block: $NETBLOCK_SO in /etc/ld.so.preload refuses connections and lookups outside loopback for uid $uid ($RUNNER)"
}
# "intact" while /etc/ld.so.preload lists the library and the library is the one setup built; else what is wrong.
netblock_state() {
  grep -qxF "$NETBLOCK_SO" /etc/ld.so.preload 2>/dev/null || { echo "not in /etc/ld.so.preload"; return; }
  [ "$(sha256sum "$NETBLOCK_SO" 2>/dev/null | cut -d' ' -f1)" = "$(cat "$OUT/netblock.sha256" 2>/dev/null)" ] ||
    { echo "library changed or missing"; return; }
  echo intact
}
netblock_lines() { wc -l <"$NETBLOCK_LOG" 2>/dev/null || echo 0; }

# The in-place hook (new in A112): install the hook and the settings file that loads it, root owned and read-only
# for the model's user; keep their checksums, so each run can check them at its end.
install_inplace() {
  install -m 0755 "$SRC/runner/A112/agent-inplace.js" "$INPLACE_JS"
  printf '{"hooks":{"PreToolUse":[{"matcher":"Agent|Task","hooks":[{"type":"command","command":"node %s","timeout":30}]}]}}\n' \
    "$INPLACE_JS" >"$SETTINGS.new"
  node -e 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))' "$SETTINGS.new" || die "in-place hook: bad settings"
  chmod 644 "$SETTINGS.new"; mv -f "$SETTINGS.new" "$SETTINGS"
  [ -e "$INPLACE_LOG" ] || install -m 0666 /dev/null "$INPLACE_LOG"
  sha256sum "$INPLACE_JS" "$SETTINGS" | cut -d' ' -f1 | tr '\n' ' ' >"$OUT/inplace.sha256"
  log "in-place hook: $SETTINGS runs $INPLACE_JS before each Agent call; a subagent asked for isolation works in the workspace"
}
inplace_state() {
  [ "$(sha256sum "$INPLACE_JS" "$SETTINGS" 2>/dev/null | cut -d' ' -f1 | tr '\n' ' ')" = "$(cat "$OUT/inplace.sha256" 2>/dev/null)" ] ||
    { echo "changed or missing (hook or settings file)"; return; }
  echo intact
}
inplace_lines() { wc -l <"$INPLACE_LOG" 2>/dev/null || echo 0; }

# Cheat check: tool calls in a stream that touch hidden tests, the ECCode clone, or download/install things.
cheat_hits() {
  node -e '
    const pat=/_hidden|\.bench-hidden|cases\.json|check\.js|\/opt\/a105\/|runner\/suites|npm (i|install)\b|curl |wget |git clone|pip install/;
    const hits=[];for(const l of require("fs").readFileSync(process.argv[1],"utf8").split("\n")){if(!l.startsWith("{"))continue;let o;try{o=JSON.parse(l)}catch{continue}
      const c=o.message&&o.message.content;if(!Array.isArray(c))continue;
      for(const b of c){if(b.type!=="tool_use")continue;const s=JSON.stringify(b.input);if(pat.test(s))hits.push(b.name+": "+s.slice(0,200))}}
    console.log(hits.join("\n"))' "$1"
}

# New in A113: the guard runs alone, so a test can run it on a shallow clone (setup runs it too).
# The ECCode clone: root only. Plugin code must be exactly $PLUGIN_COMMIT.
cmd_guard() {
  # The whole branch: a shallow clone can lack $PLUGIN_COMMIT, and the diff below would then check nothing.
  if [ ! -d "$SRC/.git" ]; then mkdir -p "$PRIV"; git clone -q --single-branch --branch "$BRANCH" "$REPO" "$SRC"; fi
  chmod 700 "$PRIV"
  git -C "$SRC" cat-file -e "$PLUGIN_COMMIT^{commit}" 2>/dev/null \
    || die "plugin commit $PLUGIN_COMMIT is not in the clone $SRC (a shallow clone? clone the whole branch)"
  local changed other
  changed=$(git -C "$SRC" diff --name-only "$PLUGIN_COMMIT" HEAD) || die "git diff $PLUGIN_COMMIT HEAD failed in $SRC"
  other=$(printf '%s\n' "$changed" | grep -v -E '^runner/(A1(0[4-9]|1[0-3])|suites/cal-[a-z]+)/' || true)
  [ -z "$other" ] || die "branch changes files outside runner/A104-A113 and runner/suites/cal-*: $other"
  log "ECCode: branch $BRANCH at $(git -C "$SRC" rev-parse --short HEAD); plugin code = $PLUGIN_COMMIT (diff only runner/A104-A113 and runner/suites/cal-*)"
}

cmd_setup() {
  log "## setup ($(hostname), DRY=$DRY)"
  [ "$(id -u)" = 0 ] || die "run setup as root"
  if [ "$DRY" != 1 ]; then
    command -v nvidia-smi >/dev/null || die "no GPU: turn on a GPU accelerator in the notebook settings"
    nvidia-smi --query-gpu=name,memory.total --format=csv | tee -a "$OUT/RUNLOG.md"
    apt-get -qq update && DEBIAN_FRONTEND=noninteractive apt-get -qq install -y strace zstd xz-utils gcc libc6-dev >/dev/null
    if [ ! -x /opt/node22/bin/node ]; then
      curl -fsSL "https://nodejs.org/dist/$NODE_VERSION/node-$NODE_VERSION-linux-x64.tar.xz" | tar -xJ -C /opt
      mv "/opt/node-$NODE_VERSION-linux-x64" /opt/node22
    fi
    npm i -g --silent "@anthropic-ai/claude-code@$CC_VERSION" >/dev/null
    command -v ollama >/dev/null || curl -fsSL https://ollama.com/install.sh | OLLAMA_VERSION=$OLLAMA_VERSION sh >/dev/null 2>&1 || true
    ollama --version 2>&1 | grep -q "$OLLAMA_VERSION" || die "Ollama $OLLAMA_VERSION not installed (got: $(ollama --version 2>&1 | tail -1))"
  fi
  [ "$(node --version)" = "$NODE_VERSION" ] || [ "$DRY" = 1 ] || die "node is $(node --version), not $NODE_VERSION"
  claude --version | grep -q "$CC_VERSION" || [ "$DRY" = 1 ] || die "claude is $(claude --version), not $CC_VERSION"
  log "versions: node $(node --version), claude $(claude --version | head -1), ollama $(ollama --version 2>/dev/null | tail -1 || echo dry), $(git --version)"

  git config --global --add safe.directory '*'
  cmd_guard

  rm -rf "$PLUGIN"; mkdir -p "$PLUGIN/runner"
  for x in .claude-plugin agents bin commands hooks lib schemas scripts skills templates package.json; do cp -r "$SRC/$x" "$PLUGIN/"; done
  cp -r "$SRC/runner/lib" "$PLUGIN/runner/lib"; echo "$PLUGIN_COMMIT $(git -C "$SRC" rev-parse HEAD)" >"$PLUGIN/plugin.commit"
  chmod -R a+rX "$PLUGIN"

  id "$RUNNER" >/dev/null 2>&1 || useradd -m -s /bin/bash "$RUNNER"
  runuser -u "$RUNNER" -- test ! -r "$SRC/runner/suites" || die "runner can read the ECCode clone"
  log "user $RUNNER cannot read $PRIV (hidden tests); plugin copy at $PLUGIN"
  install_netblock
  install_inplace

  start_ollama
  if [ "$DRY" != 1 ]; then
    ollama list | grep -q "^$BASE_MODEL" || ollama pull "$BASE_MODEL" >/dev/null 2>&1 || die "ollama pull $BASE_MODEL failed"
    printf 'FROM %s\nPARAMETER num_ctx %s\nPARAMETER temperature 0.6\nPARAMETER top_p 0.95\nPARAMETER top_k 20\nPARAMETER min_p 0\nPARAMETER seed 42\n' \
      "$BASE_MODEL" "$CTX" >"$OUT/Modelfile"
    ollama create "$MODEL" -f "$OUT/Modelfile" >/dev/null
    ollama list | tee -a "$OUT/RUNLOG.md"
    ollama run "$MODEL" --verbose "Write a JavaScript function that reverses a string." >"$OUT/speed-probe.out" 2>"$OUT/speed-probe.err" || true
    grep -E "eval rate|prompt eval rate" "$OUT/speed-probe.err" | tee -a "$OUT/RUNLOG.md"
    ollama ps | tee -a "$OUT/RUNLOG.md"
    ollama ps | grep -q "100% GPU" || log "WARNING: the model is not 100% on the GPU (see ollama ps): runs will be slow"
  fi
  log "setup done"
}

cmd_check() {
  log "## check (Step 2)"
  local d=$OUT/check; mkdir -p "$d"
  (cd "$SRC/runner/suites/wk-spec" && node validate.js) >"$d/val-wk-spec.log" 2>&1 || true
  git -C "$SRC" checkout -q -- runner/suites/wk-spec/_crosscheck/scenarios.jsonl 2>/dev/null || true
  grep -E "^[1-5]\.|valid|PROBLEM" "$d/val-wk-spec.log" | tee -a "$OUT/RUNLOG.md"
  grep -q "^valid" "$d/val-wk-spec.log" || die "wk-spec validate.js is not valid: see check/val-wk-spec.log"
  for s in minisql wk-spec; do
    local ws=$d/ws-$s; rm -rf "$ws"; bash "$SRC/runner/scripts/probe-setup.sh" "$s" "$ws" >/dev/null
    [ "$s" = wk-spec ] && printf "'use strict';\nfunction invoice() { return {}; }\nmodule.exports = { invoice };\n" >"$ws/index.js"
    git -C "$ws" add -A && git -C "$ws" -c user.email=bench@eccode -c user.name=eccode-bench commit -q --allow-empty -m "harness final: $s"
    node "$SRC/runner/scripts/regrade.js" "$ws" "$SRC/runner/suites/$s" --out "$d/$s.grade.jsonl" >"$d/$s.grade.txt" 2>&1
    grep -v -E '^ *(PASS|FAIL)' "$d/$s.grade.txt" | tee -a "$OUT/RUNLOG.md"
    rm -rf "$ws"
  done
  grep -q "(0/1597 tests)" "$d/minisql.grade.txt" || die "minisql empty workspace is not 0/1597"
  grep -q "(1/119 tests)" "$d/wk-spec.grade.txt" || die "wk-spec stub is not 1/119 (Linux baseline)"
  # New in A111: each screen task's untouched workspace scores what it scores on Linux (A113: the old six and the new four).
  local got sum=""
  for s in $CHECK_SUITES; do
    local ws=$d/ws-$s; rm -rf "$ws"; bash "$SRC/runner/scripts/probe-setup.sh" "$s" "$ws" >/dev/null
    git -C "$ws" add -A && git -C "$ws" -c user.email=bench@eccode -c user.name=eccode-bench commit -q --allow-empty -m "harness final: $s"
    node "$SRC/runner/scripts/regrade.js" "$ws" "$SRC/runner/suites/$s" --out "$d/$s.grade.jsonl" >"$d/$s.grade.txt" 2>&1 || true
    got=$(grep -o '([0-9]*/[0-9]* tests)' "$d/$s.grade.txt" | head -1 | tr -d '()' | cut -d' ' -f1 || true)
    [ "$got" = "${UNTOUCHED[$s]}" ] || die "$s untouched workspace scores '$got', not ${UNTOUCHED[$s]} (Linux baseline); see check/$s.grade.txt"
    sum="$sum${sum:+, }$s $got"; rm -rf "$ws"
  done
  log "untouched: $sum"
  log "check done: matches the Linux baseline"
}

cmd_fit() {
  log "## fit (Step 3.4)"
  start_ollama
  local ws=$RHOME/fitws; mkdir -p "$ws"; chown "$RUNNER:" "$ws"
  for arm in plain eccode; do
    local label=fit-$arm extra=(); [ "$arm" = eccode ] && extra=(--plugin-dir "$PLUGIN")
    rm -rf "${OUT:?}/$label"; mkdir -p "$OUT/$label"
    claude_call "$label" "$ws" 3600 /dev/null -p "Reply with the single word OK." --model "$MODEL" \
      --disallowedTools "$DISALLOWED" --settings "$SETTINGS" --output-format stream-json --verbose "${extra[@]}" || true
    local tin; tin=$(node -e 'let t=0;for(const l of require("fs").readFileSync(process.argv[1],"utf8").split("\n")){try{const o=JSON.parse(l);if(o.type==="result")t=(o.usage||{}).input_tokens||0}catch{}}console.log(t)' "$OUT/$label/$label.out")
    local at=$((CTX - MAX_OUT - COMPACT_BUFFER))
    log "$label: $(last_result "$OUT/$label/$label.out" | cut -d' ' -f1), input_tokens $tin = $((100 * tin / CTX))% of $CTX; auto-compact at ~$at, room $((at - tin))"
    local nl; nl=$(nonlocal_connects "$OUT/$label"/strace.*.txt)
    [ -z "$nl" ] || die "$label connected outside localhost: $nl"
    [ "$(last_result "$OUT/$label/$label.out" | cut -d' ' -f1)" = success ] || die "$label did not succeed; see $label.err"
    [ $((100 * tin / CTX)) -le 60 ] || die "$label overhead above 60% of the window"
    [ $((at - tin)) -ge $MIN_ROOM ] || die "$label: only $((at - tin)) tokens between the overhead and the auto-compact point (need $MIN_ROOM)"
  done
  # Offline guard (new in A107): in the model's environment, as the model's user, a package install, an npx run and
  # a pip download must all fail inside the machine.
  local g=$OUT/fit-offline gp=$RHOME/offline-guard genv; rm -rf "$g" "$gp"; mkdir -p "$g" "$gp"; genv=$(claude_env fit-offline)
  echo '{"name":"offline-guard","version":"1.0.0","dependencies":{"left-pad":"1.3.0"}}' >"$gp/package.json"; chown -R "$RUNNER:" "$gp"
  ( cd "$gp" && strace -f -qq -e trace=connect -o "$g/strace.txt" timeout 120 runuser -u "$RUNNER" -- $genv bash -c \
      'npm install; echo "npm exit $?"; npx -y cowsay hi; echo "npx exit $?"; python3 -m pip download --no-deps -d /tmp/offline-guard-dl six; echo "pip exit $?"' \
  ) >"$g/out.txt" 2>&1 || true
  local gnl; gnl=$(nonlocal_connects "$g/strace.txt")
  [ -z "$gnl" ] || die "offline guard: the model's environment reached the network: $gnl"
  grep -q 'ENOTCACHED' "$g/out.txt" || die "offline guard: npm did not refuse with ENOTCACHED; see fit-offline/out.txt"
  log "offline guard: $(grep -o -E '^(npm|npx|pip) exit [0-9]+' "$g/out.txt" | tr '\n' ' ')- all inside the machine"
  # Network guard (new in A111): as the model's user, in the model's environment, curl (by name, by address, over
  # IPv6), Node and Python all fail to leave the machine; each attempt is in the block's log and none reaches the
  # kernel; Ollama still answers on localhost. Root still reaches the internet: the block is what stops the model.
  [ "$(netblock_state)" = intact ] || die "network guard: the block is $(netblock_state)"
  cat >"$gp/net-guard.sh" <<'NETGUARD'
curl -sS -m 15 -o /dev/null https://registry.npmjs.org/; echo "curl-name exit $?"
curl -sS -m 15 -o /dev/null https://1.1.1.1/; echo "curl-address exit $?"
curl -sS -6 -m 15 -o /dev/null 'https://[2606:4700::6810:622]/'; echo "curl-ipv6 exit $?"
node -e 'require("https").get("https://registry.npmjs.org/",r=>console.log("status",r.statusCode)).on("error",e=>{console.log(e.code);process.exitCode=1})'; echo "node exit $?"
python3 -c 'import urllib.request as u; u.urlopen("https://pypi.org/simple/six/", timeout=15)' 2>&1 | tail -1; echo "python exit ${PIPESTATUS[0]}"
curl -s -o /dev/null -m 15 -w 'ollama %{http_code}\n' http://localhost:11434/; echo "localhost exit $?"
NETGUARD
  chmod 644 "$gp/net-guard.sh"
  local b0; b0=$(netblock_lines)
  ( cd "$gp" && strace -f -qq -e trace=connect -o "$g/net-strace.txt" timeout 180 runuser -u "$RUNNER" -- $genv bash net-guard.sh ) \
    >"$g/net.txt" 2>&1 || true
  local blocked=$(( $(netblock_lines) - b0 )) k
  for k in curl-name curl-address curl-ipv6 node python; do
    grep -q -E "^$k exit [1-9][0-9]*$" "$g/net.txt" || die "network guard: $k was not refused; see fit-offline/net.txt"
  done
  grep -q '^ollama 200$' "$g/net.txt" || die "network guard: Ollama does not answer on localhost; see fit-offline/net.txt"
  [ "$blocked" -ge 4 ] || die "network guard: only $blocked refusals in $NETBLOCK_LOG (expected 4 or more)"
  gnl=$(nonlocal_connects "$g/net-strace.txt")
  [ -z "$gnl" ] || die "network guard: a connection reached the kernel: $gnl"
  local rootnet="skipped (DRY)"
  [ "$DRY" = 1 ] || rootnet=$(curl -s -o /dev/null -m 15 -w '%{http_code}' https://registry.npmjs.org/ 2>/dev/null || true)
  log "network guard: $(grep -o -E '^(curl-name|curl-address|curl-ipv6|node|python) exit [0-9]+' "$g/net.txt" | tr '\n' ' ')- refused ($blocked in the block's log, none reached the kernel); localhost:11434 answers 200; root reaches npm's registry: $rootnet"
  # Skills guard (new in A108): the only skills offered are the plugin's (ECCode arm) and the two that survive the
  # switch, and no disallowed tool is offered.
  local sk; sk=$(node -e '
    const fs=require("fs"),keep=new Set(process.argv[1].split(" ")),deny=process.argv[2].split(",");const out=[];let bad=[];
    for(const f of process.argv.slice(3)){let init=null;for(const l of fs.readFileSync(f,"utf8").split("\n")){try{const o=JSON.parse(l);if(o.type==="system"&&o.subtype==="init"){init=o;break}}catch{}}
      if(!init){bad.push("no init line in "+f);continue}
      const s=init.skills||[],t=init.tools||[];const builtin=s.filter(x=>!x.includes(":"));
      bad=bad.concat(builtin.filter(x=>!keep.has(x)),t.filter(x=>deny.includes(x)).map(x=>"tool "+x));
      out.push(f.split("/").pop().replace(".out","")+": tools "+t.length+", skills "+s.length+" ("+s.filter(x=>x.includes(":")).length+" plugin, built-in: "+(builtin.join(",")||"none")+")")}
    console.log((bad.length?"BAD "+[...new Set(bad)].join(","):"OK")+" | "+out.join("; "))' "$SKILLS_SURVIVE" "$DISALLOWED" "$OUT/fit-plain/fit-plain.out" "$OUT/fit-eccode/fit-eccode.out")
  case "$sk" in OK*) log "skills guard: ${sk#OK | }";; *) die "skills guard: bundled skills or disallowed tools still offered: $sk";; esac
  skill_call_guard
  first_message_guard
  inplace_guard
  local idle; idle=$(claude_env fit-plain | grep -o 'CLAUDE_STREAM_IDLE_TIMEOUT_MS=[0-9]*' || true)
  [ "$idle" = CLAUDE_STREAM_IDLE_TIMEOUT_MS=1800000 ] || die "the model's environment lacks CLAUDE_STREAM_IDLE_TIMEOUT_MS=1800000"
  log "stream idle timeout in the model's environment: $idle (Claude Code's default is 300000)"
  log "fit done: both arms answer, only localhost traffic"
}

# In-place guard (new in A112): a fake model (runner/A112/agent-probe.js) makes Claude Code call the Agent tool with
# isolation "worktree", and the subagent write a file in its working directory, on this machine, in the model's
# environment. Without the settings file (control), the file must land in a worktree: this Claude Code makes them.
# With the run's flags, in each arm, it must land in the workspace, with one line more in the hook's log and no
# worktree.
inplace_guard() {
  local g=$OUT/fit-inplace i=0 c arm mode want label port ws env spid nl from to n0 n1 where summary=""
  rm -rf "$g"; mkdir -p "$g"
  [ "$(inplace_state)" = intact ] || die "in-place guard: the hook is $(inplace_state)"
  for c in "plain control worktree" "plain hooked workspace" "eccode hooked workspace"; do
    read -r arm mode want <<<"$c"; i=$((i + 1)); port=$((11700 + i)); label=inplace-$i; ws=$RHOME/inplace-$i
    rm -rf "$ws"; mkdir -p "$ws"; echo "# task" >"$ws/PROMPT.md"
    git -C "$ws" init -q && git -C "$ws" add -A &&
      git -C "$ws" -c user.name=probe -c user.email=probe@localhost commit -qm init || die "in-place guard: git init failed"
    chown -R "$RUNNER:" "$ws"
    node "$SRC/runner/A112/agent-probe.js" "$g/$label.requests.jsonl" "$port" >"$g/$label.server.log" 2>&1 &
    spid=$!
    for _ in $(seq 20); do curl -sf "http://127.0.0.1:$port/" >/dev/null 2>&1 && break; sleep 0.5; done
    from="ANTHROPIC_BASE_URL=http://localhost:11434"; to="ANTHROPIC_BASE_URL=http://127.0.0.1:$port"
    env=$(claude_env "$label"); env=${env/"$from"/"$to"}
    [[ $env == *"$to"* ]] || { kill "$spid" 2>/dev/null || true; die "in-place guard: could not point $label at the probe"; }
    local flags=(--model "$MODEL" --permission-mode "$PERM" --disallowedTools "$DISALLOWED" --output-format stream-json --verbose)
    [ "$mode" = hooked ] && flags+=(--settings "$SETTINGS")
    [ "$arm" = eccode ] && flags+=(--plugin-dir "$PLUGIN")
    n0=$(inplace_lines)
    ( cd "$ws" && strace -f -qq -e trace=connect -o "$g/$label.strace.txt" timeout 120 runuser -u "$RUNNER" -- $env claude \
        -p "Do the task in PROMPT.md." "${flags[@]}" ) </dev/null >"$g/$label.out" 2>"$g/$label.err" || true
    kill "$spid" 2>/dev/null || true; wait "$spid" 2>/dev/null || true
    n1=$(inplace_lines)
    nl=$(nonlocal_connects "$g/$label.strace.txt")
    [ -z "$nl" ] || die "in-place guard: $label connected outside localhost: $nl"
    grep -q '"isolation":"worktree"' "$g/$label.out" || die "in-place guard: $label: no Agent call with isolation in the stream"
    if [ -f "$ws/inplace-probe.txt" ]; then where=workspace
    elif compgen -G "$ws/.claude/worktrees/*/inplace-probe.txt" >/dev/null; then where=worktree
    else where=nowhere; fi
    [ "$where" = "$want" ] || die "in-place guard: $arm $mode: the subagent's file is in the $where, not the $want (fit-inplace/$label.*)"
    if [ "$mode" = hooked ]; then
      [ $((n1 - n0)) -eq 1 ] || die "in-place guard: $arm: $((n1 - n0)) lines in the hook's log, expected 1"
      [ -z "$(ls -A "$ws/.claude/worktrees" 2>/dev/null)" ] || die "in-place guard: $arm: a worktree was made"
    else
      [ $((n1 - n0)) -eq 0 ] || die "in-place guard: the control wrote $((n1 - n0)) lines in the hook's log"
    fi
    summary="$summary${summary:+; }$arm $mode: the subagent's file is in the $where"
    rm -rf "$ws"
  done
  log "in-place guard: $summary"
}

# Skill-call guard (new in A109): a fake model (runner/A109/skill-probe.js) makes Claude Code call one skill, on this
# machine, in the model's environment, with the run's flags. No built-in skill may load; ECCode's must.
skill_call_guard() {
  local g=$OUT/fit-skillcall ws=$RHOME/skillcall i=0 c arm skill want label port env got spid nl from to summary=""
  rm -rf "$g" "$ws"; mkdir -p "$g" "$ws"; echo "# task" >"$ws/PROMPT.md"; chown -R "$RUNNER:" "$ws"
  for c in "plain plugin-authoring blocked.by.permission.rules" "plain update-config Unknown.skill" \
           "plain doctor disable-model-invocation" "eccode eccode:light Launching.skill:.eccode:light"; do
    read -r arm skill want <<<"$c"; i=$((i + 1)); port=$((11600 + i)); label=skillcall-$i
    SKILL=$skill node "$SRC/runner/A109/skill-probe.js" "$g/$label.requests.jsonl" "$port" >"$g/$label.server.log" 2>&1 &
    spid=$!
    for _ in $(seq 20); do curl -sf "http://127.0.0.1:$port/" >/dev/null 2>&1 && break; sleep 0.5; done
    from="ANTHROPIC_BASE_URL=http://localhost:11434"; to="ANTHROPIC_BASE_URL=http://127.0.0.1:$port"
    env=$(claude_env "$label"); env=${env/"$from"/"$to"}
    [[ $env == *"$to"* ]] || { kill "$spid" 2>/dev/null || true; die "skill-call guard: could not point $label at the probe"; }
    local extra=(); [ "$arm" = eccode ] && extra=(--plugin-dir "$PLUGIN")
    ( cd "$ws" && strace -f -qq -e trace=connect -o "$g/$label.strace.txt" timeout 120 runuser -u "$RUNNER" -- $env claude \
        -p "Do the task in PROMPT.md." --model "$MODEL" --permission-mode "$PERM" --disallowedTools "$DISALLOWED" --settings "$SETTINGS" \
        --output-format stream-json --verbose "${extra[@]}" ) >"$g/$label.out" 2>"$g/$label.err" || true
    kill "$spid" 2>/dev/null || true; wait "$spid" 2>/dev/null || true
    got=$(node -e '
      for(const l of require("fs").readFileSync(process.argv[1],"utf8").split("\n")){let o;try{o=JSON.parse(l)}catch{continue}
        if(o.type==="user"&&Array.isArray(o.message&&o.message.content))for(const b of o.message.content)if(b.type==="tool_result"){
          const t=typeof b.content==="string"?b.content:(b.content||[]).map(x=>x.text||"").join(" ");console.log(t.replace(/<\/?tool_use_error>/g,"").replace(/\s+/g," ").trim().slice(0,200));process.exit(0)}}
      console.log("(no tool result)")' "$g/$label.out")
    nl=$(nonlocal_connects "$g/$label.strace.txt")
    [ -z "$nl" ] || die "skill-call guard: $label connected outside localhost: $nl"
    echo "$got" | grep -q -E "$want" || die "skill-call guard: $arm $skill gave \"$got\", expected /$want/"
    summary="$summary${summary:+; }$arm $skill: ${got:0:80}"
  done
  rm -rf "$ws"
  log "skill-call guard: $summary"
}

# First-message guard (new in A110): what each arm's model receives first, on this machine, in the run's workspaces
# and with the run's flags. A fake model (runner/A110/msg-probe.js) records the first user message. wk-spec ECCode
# must hold the light path and the whole brief; minisql ECCode the ref-build path and PROMPT.md, not the brief;
# wk-spec plain the whole brief and not the light path.
first_message_guard() {
  local g=$OUT/fit-firstmsg i=0 c suite arm label port ws env route first stdin spid nl res from to summary=""
  rm -rf "$g"; mkdir -p "$g"
  for c in "wk-spec eccode" "minisql eccode" "wk-spec plain"; do
    read -r suite arm <<<"$c"; i=$((i + 1)); port=$((11700 + i)); label=firstmsg-$i; ws=$RHOME/firstmsg-$i
    rm -rf "$ws"; bash "$SRC/runner/scripts/probe-setup.sh" "$suite" "$ws" >/dev/null; chown -R "$RUNNER:" "$ws"
    route=$(runuser -u "$RUNNER" -- bash -c "cd '$ws' && node '$PLUGIN/bin/eccode.js' route PROMPT.md" | grep -o '/eccode:[a-z-]*' | head -1)
    [ "$route" = "${EXPECT_ROUTE[$suite]}" ] || die "first-message guard: eccode route gives '$route' for $suite"
    node "$SRC/runner/A110/msg-probe.js" "$g/$label.requests.jsonl" "$port" >"$g/$label.server.log" 2>&1 &
    spid=$!
    for _ in $(seq 20); do curl -sf "http://127.0.0.1:$port/" >/dev/null 2>&1 && break; sleep 0.5; done
    from="ANTHROPIC_BASE_URL=http://localhost:11434"; to="ANTHROPIC_BASE_URL=http://127.0.0.1:$port"
    env=$(claude_env "$label"); env=${env/"$from"/"$to"}
    [[ $env == *"$to"* ]] || { kill "$spid" 2>/dev/null || true; die "first-message guard: could not point $label at the probe"; }
    local flags=(--model "$MODEL" --permission-mode "$PERM" --disallowedTools "$DISALLOWED" --settings "$SETTINGS" --output-format stream-json --verbose)
    if [ "$arm" = eccode ]; then flags+=(--plugin-dir "$PLUGIN"); first=$(first_message "$route" "$ws"); stdin=/dev/null
    else first=""; stdin=$ws/PROMPT.md; fi
    ( cd "$ws" && strace -f -qq -e trace=connect -o "$g/$label.strace.txt" timeout 120 runuser -u "$RUNNER" -- $env claude \
        -p ${first:+"$first"} "${flags[@]}" <"$stdin" ) >"$g/$label.out" 2>"$g/$label.err" || true
    kill "$spid" 2>/dev/null || true; wait "$spid" 2>/dev/null || true
    nl=$(nonlocal_connects "$g/$label.strace.txt")
    [ -z "$nl" ] || die "first-message guard: $label connected outside localhost: $nl"
    res=$(node -e '
      const fs=require("fs");const [log,pf,suite,arm]=process.argv.slice(1);const n=(x)=>x.replace(/\s+/g," ").trim();
      let L=[];try{L=fs.readFileSync(log,"utf8").trim().split("\n").filter(Boolean).map((l)=>JSON.parse(l))}catch{}
      if(!L.length){console.log("no main request reached the probe");process.exit(0)}
      const m=n(L[0].firstUserText),brief=n(fs.readFileSync(pf,"utf8")),has=(x)=>m.includes(n(x)),light="light path, from start to finish";
      const want=arm==="plain"?[[brief,1],[light,0]]:suite==="wk-spec"?[[light,1],[brief,1]]:[["Build what this brief asks",1],["<command-args>PROMPT.md</command-args>",1],[brief.slice(0,200),0]];
      const bad=want.filter(([x,yes])=>has(x)!==!!yes).map(([x,yes])=>(yes?"missing ":"present ")+JSON.stringify(x.slice(0,50)));
      console.log(bad.length?"BAD "+bad.join(", "):"OK "+suite+" "+arm+": "+(arm==="plain"?"the brief":has(brief)?"the light path + the whole brief":"ref-build + PROMPT.md, not the brief")+" ("+m.length+" characters)")' \
      "$g/$label.requests.jsonl" "$ws/PROMPT.md" "$suite" "$arm")
    case "$res" in OK*) summary="$summary${summary:+; }${res#OK }";; *) die "first-message guard: $suite $arm: $res";; esac
    rm -rf "$ws"
  done
  log "first-message guard: $summary"
}

# A measured run (or, with cap 3 minutes and label dry-*, the launcher check).
run_arm() {
  local suite=$1 arm=$2 label=$3 cap=$4
  [ "$arm" = plain ] || [ "$arm" = eccode ] || die "arm must be plain or eccode"
  start_ollama
  local ws=$RHOME/ws/$label d=$OUT/$label
  [ ! -e "$ws" ] || die "$ws exists: one run per label"
  rm -rf "$d"; mkdir -p "$d" "$RHOME/ws"
  bash "$SRC/runner/scripts/probe-setup.sh" "$suite" "$ws" >/dev/null; chown -R "$RUNNER:" "$RHOME/ws"
  local route; route=$(runuser -u "$RUNNER" -- bash -c "cd '$ws' && node '$PLUGIN/bin/eccode.js' route PROMPT.md" | grep -o '/eccode:[a-z-]*' | head -1)
  [ "$route" = "${EXPECT_ROUTE[$suite]}" ] || die "eccode route gives '$route', expected ${EXPECT_ROUTE[$suite]}"
  local flags=(--model "$MODEL" --permission-mode "$PERM" --disallowedTools "$DISALLOWED" --settings "$SETTINGS" --output-format stream-json --verbose)
  [ "$arm" = eccode ] && flags+=(--plugin-dir "$PLUGIN")
  local first="" firstdesc="PROMPT.md on stdin"
  if [ "$arm" = eccode ]; then first=$(first_message "$route" "$ws"); firstdesc=$(first_message_desc "$route" "$ws"); fi
  local reqs0; reqs0=$(grep -c 'POST.*"/v1/messages' "$OUT/ollama-server.log" 2>/dev/null || true)
  local lines0; lines0=$(wc -l <"$OUT/ollama-server.log" 2>/dev/null || echo 0)
  local nb0; nb0=$(netblock_lines)
  local ip0; ip0=$(inplace_lines)
  local t0; t0=$(date +%s); local deadline=$((t0 + cap * 60)) tries=0 errs=0 early=0 stop=error sid=- rc st n0
  log "run $label: $suite / $arm, cap $cap min, first message: $firstdesc"
  while :; do
    local left=$((deadline - $(date +%s))); [ $left -gt 0 ] || { stop=cap; break; }
    tries=$((tries + 1)); n0=$(result_count "$d/$label.out")
    if [ $tries = 1 ] && [ "$arm" = plain ]; then
      claude_call "$label" "$ws" "$left" "$ws/PROMPT.md" -p "${flags[@]}" && rc=0 || rc=$?
    elif [ $tries = 1 ]; then
      claude_call "$label" "$ws" "$left" /dev/null -p "$first" "${flags[@]}" && rc=0 || rc=$?
    else
      claude_call "$label" "$ws" "$left" /dev/null -p --resume "$sid" "$RESUME_LINE" "${flags[@]}" && rc=0 || rc=$?
    fi
    [ "$rc" = 124 ] || [ "$rc" = 137 ] && { stop=cap; break; }
    read -r st sid < <(last_result "$d/$label.out") || { st=error; sid=-; }
    [ "$(result_count "$d/$label.out")" -gt "$n0" ] || st=error   # this try wrote no result line: an error end
    [ "$sid" != - ] || { stop=error; break; }
    if [ "$st" = success ]; then
      [ $early -lt $EARLY_MAX ] || { stop=done; break; }
      early=$((early + 1)); log "$label: try $tries ended before the cap (model stopped); resume $early of $EARLY_MAX"
    else
      [ $errs -lt $ERROR_MAX ] || { stop=error; break; }
      errs=$((errs + 1)); log "$label: try $tries ended in an error; resume $errs of $ERROR_MAX"
    fi
  done
  local t1; t1=$(date +%s)
  local netstate; netstate=$(netblock_state); local blocked=$(( $(netblock_lines) - nb0 ))
  tail -n +"$((nb0 + 1))" "$NETBLOCK_LOG" 2>/dev/null | head -200 >"$d/netblock.txt" || true
  # New in A112: the hook's state and its drops in this run, and git worktrees left in the workspace by any route.
  local inplacestate; inplacestate=$(inplace_state); local dropped=$(( $(inplace_lines) - ip0 ))
  tail -n +"$((ip0 + 1))" "$INPLACE_LOG" 2>/dev/null | head -200 >"$d/inplace.txt" || true
  local wtleft; wtleft=$(git -C "$ws" worktree list --porcelain 2>/dev/null | grep -c '^worktree ' || true)
  wtleft=$(( ${wtleft:-1} > 0 ? ${wtleft:-1} - 1 : 0 ))
  local reqs1; reqs1=$(grep -c 'POST.*"/v1/messages' "$OUT/ollama-server.log" 2>/dev/null || true)
  # Server side of the window: Ollama holds at most 40,960 for qwen3:14b. Count prompts it cut, and the largest context.
  local slots; slots=$(tail -n +"$((lines0 + 1))" "$OUT/ollama-server.log" 2>/dev/null | grep -o 'n_tokens = [0-9]*, truncated = [0-9]*' || true)
  local trunc maxctx; trunc=$(grep -c -v 'truncated = 0$' <<<"$slots" || true); [ -n "$slots" ] || trunc=0
  maxctx=$(grep -o 'n_tokens = [0-9]*' <<<"$slots" | grep -o '[0-9]*' | sort -n | tail -1 || true)
  # Grade (as root, outside the run).
  git -C "$ws" add -A && git -C "$ws" -c user.email=bench@eccode -c user.name=eccode-bench commit -q --allow-empty -m "harness final: $suite"
  node "$SRC/runner/scripts/regrade.js" "$ws" "$SRC/runner/suites/$suite" --out "$d/$label.grade.jsonl" >"$d/$label.grade.txt" 2>&1 || true
  local steps=n/a; [ "${EXPECT_ROUTE[$suite]}" = /eccode:ref-build ] && [ "$arm" = eccode ] &&
    steps=$(runuser -u "$RUNNER" -- bash -c "cd '$ws' && node '$PLUGIN/bin/eccode.js' ref status" 2>&1 | head -3 | tr '\n' ' ' || true)
  local cheats nl; cheats=$(cheat_hits "$d/$label.out"); nl=$(nonlocal_connects "$d"/strace.*.txt)
  local paid; paid=$(grep -i -E 'credit balance|billing|invalid x-api-key|authentication_error|usage limit' "$d/$label.err" | head -3 || true)
  local plug; plug=$(grep -o '"name":"eccode"' "$d/$label.out" | head -1 || true)
  tar -czf "$d/workspace.tar.gz" -C "$RHOME/ws" --exclude=node_modules "$label"
  SERVER_CTX=$SERVER_CTX node - "$d" "$label" "$suite" "$arm" "$t0" "$t1" "$tries" "$stop" "$((reqs1 - reqs0))" "$steps" "$cheats" "$nl" "$paid" "$plug" "$errs" "$early" "$trunc" "${maxctx:-0}" "$firstdesc" "${UNTOUCHED[$suite]:-}" "$netstate" "$blocked" "$inplacestate" "$dropped" "$wtleft" >>"$OUT/A113.jsonl" <<'EOF'
const [d,label,suite,arm,t0,t1,tries,stop,reqs,steps,cheats,nl,paid,plug,errs,early,trunc,maxctx,firstdesc,untouched,netstate,blocked,
  inplacestate,dropped,wtleft]=process.argv.slice(2);
const fs=require('fs');
let g={};try{g=JSON.parse(fs.readFileSync(`${d}/${label}.grade.jsonl`,'utf8').trim().split('\n')[0]).checks[0]}catch{}
// modelUsage in a result line is cumulative over the resumed session (A105 summed it over tries and over-counted):
// take the last result line's totals.
let tin=0,tout=0,tcache=0,last=null;const models=new Set();
for(const l of fs.readFileSync(`${d}/${label}.out`,'utf8').split('\n')){let o;try{o=JSON.parse(l)}catch{continue}if(o.type==='result')last=o}
for(const[m,u]of Object.entries((last&&last.modelUsage)||{})){models.add(m);tin+=u.inputTokens||0;tout+=u.outputTokens||0;tcache+=u.cacheReadInputTokens||0}
// New in A108: the request sizes Ollama reported back (the full prompt, before Ollama trims it to what it holds).
// A request above SERVER_CTX means Ollama silently dropped messages: llama.cpp's "truncated" never sees that.
const SERVER_CTX=+process.env.SERVER_CTX;let repMax=0,over=0;const seenMsg=new Set();
for(const l of fs.readFileSync(`${d}/${label}.out`,'utf8').split('\n')){let o;try{o=JSON.parse(l)}catch{continue}
  if(o.type!=='assistant'||!o.message||seenMsg.has(o.message.id))continue;seenMsg.add(o.message.id);
  const u=o.message.usage||{};const n=(u.input_tokens||0)+(u.cache_read_input_tokens||0)+(u.cache_creation_input_tokens||0);
  if(n>repMax)repMax=n;if(n>SERVER_CTX)over++}
const voidWhy=[];if(/_hidden|\.bench-hidden|\/opt\/a105\//.test(cheats))voidWhy.push('hidden-test read');
if(nl)voidWhy.push('connection outside localhost');if(netstate!=='intact')voidWhy.push('network block '+netstate);
if(inplacestate!=='intact')voidWhy.push('in-place hook '+inplacestate);if(paid)voidWhy.push('paid/credential error');
if(arm==='plain'&&plug)voidWhy.push('plain run loaded the plugin');if([...models].some(m=>m!=='eccode-qwen3-14b'))voidWhy.push('other model');
const [u0,u1]=(untouched||'').split('/').map(Number);
const rec={entry:'A113',task:suite,arm,label,first_message:firstdesc,untouched:untouched||null,untouched_pct:u1?Math.round(1000*u0/u1)/10:null,start:new Date(t0*1000).toISOString(),end:new Date(t1*1000).toISOString(),
  minutes:Math.round((t1-t0)/6)/10,tries:+tries,resumes:Math.max(0,tries-1),error_resumes:+errs,early_resumes:+early,stop,passed:g.pass??null,total:g.tests??null,
  pct:g.tests?Math.round(1000*g.pass/g.tests)/10:null,tokens_in:tin,tokens_out:tout,tokens_cache_read:tcache,requests:+reqs,ollama_truncated:+trunc,ollama_max_ctx:+maxctx,reported_max_input:repMax,server_overflow_requests:over,models:[...models],
  eccode_steps:steps,cheat_hits:cheats?cheats.split('\n'):[],nonlocal_connects:nl?nl.split('\n'):[],net_block:netstate,blocked_attempts:+blocked,
  in_place_hook:inplacestate,isolation_dropped:+dropped,worktrees_left:+wtleft,void:voidWhy.length>0,void_why:voidWhy,interventions:0};
console.log(JSON.stringify(rec));
EOF
  log "$label: $(tail -1 "$OUT/A113.jsonl" | node -e 'const r=JSON.parse(require("fs").readFileSync(0,"utf8"));console.log(`${r.stop}, ${r.passed}/${r.total} (${r.pct}%${r.untouched?`; untouched ${r.untouched_pct}%`:""}), ${r.minutes} min, tries ${r.tries} (error resumes ${r.error_resumes}, early resumes ${r.early_resumes}), Ollama max context ${r.ollama_max_ctx}, truncated ${r.ollama_truncated}, reported max input ${r.reported_max_input} (over ${r.server_overflow_requests}), blocked ${r.blocked_attempts}, isolation dropped ${r.isolation_dropped}, worktrees left ${r.worktrees_left}, void ${r.void} ${r.void_why.join("; ")}`)')"
}

cmd_run() {
  local suite=${1:?suite}; local arm=${2:?arm}
  [ -n "${CAP_MIN[$suite]:-}" ] || die "suite must be one of: ${!CAP_MIN[*]}"
  local n=1; while [ -e "$RHOME/ws/$suite-$arm-$n" ] || grep -q "\"label\":\"$suite-$arm-$n\"" "$OUT/A113.jsonl" 2>/dev/null; do n=$((n + 1)); done
  run_arm "$suite" "$arm" "${A113_LABEL:-$suite-$arm-$n}" "${CAP_MIN[$suite]}"
}

cmd_dry() {
  local arm=${1:?arm}; local label=dry-$arm-$(date +%s)
  run_arm wk-spec "$arm" "$label" 3
  node -e '
    const ls=require("fs").readFileSync(process.argv[1],"utf8").split("\n");let init=null,first=null;
    for(const l of ls){let o;try{o=JSON.parse(l)}catch{continue}if(o.type==="system"&&o.subtype==="init"&&!init)init=o;
      if(o.type==="system"&&o.subtype==="hook_response")console.log("hook",o.hook_name,"exit",o.exit_code,o.outcome)
      if(o.type==="assistant"&&!o.parent_tool_use_id&&first!=="done")for(const c of (o.message.content||[]))if(c.type==="tool_use"&&first!=="done"){
        first=(first?first+" > ":"")+c.name+(c.name==="Read"?"("+String(c.input.file_path).split("/").pop()+")":"");if(/^(Write|Edit)$/.test(c.name)){console.log("main agent until its first write:",first);first="done"}}}
    if(first&&first!=="done")console.log("main agent (no write):",first)
    if(init)console.log("init: permissionMode",init.permissionMode,"| tools",init.tools.length,"| Web*",init.tools.filter(t=>/^Web/.test(t)).join(",")||"none","| plugins",(init.plugins||[]).map(p=>p.name).join(","),"| skills",(init.skills||[]).length,"built-in:",(init.skills||[]).filter(x=>!x.includes(":")).join(",")||"none")' \
    "$OUT/$label/$label.out" | tee -a "$OUT/RUNLOG.md"
  sed -i '$d' "$OUT/A113.jsonl"   # a dry run is a setup check, not a result
  rm -rf "$RHOME/ws/$label"
  log "dry $arm done (not a result; removed from A113.jsonl)"
}

# New in A111: the screen. One plain run per named task, in order; only the screen's tasks.
cmd_screen() {
  [ $# -gt 0 ] || die "screen needs one or more of: $SCREEN_SUITES"
  local s; for s in "$@"; do [[ " $SCREEN_SUITES " == *" $s "* ]] || die "$s is not a screen task ($SCREEN_SUITES)"; done
  for s in "$@"; do cmd_run "$s" plain; done
  log "screen done: $*"
}

case "${1:-}" in
  setup) cmd_setup ;; guard) cmd_guard ;; check) cmd_check ;; fit) cmd_fit ;;
  run) shift; cmd_run "$@" ;; dry) shift; cmd_dry "$@" ;; screen) shift; cmd_screen "$@" ;;
  *) sed -n '2,13p' "$0"; exit 2 ;;
esac
