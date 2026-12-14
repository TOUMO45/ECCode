#!/usr/bin/env bash
# A104 Step 3.4 fit check: one "Reply with OK" call through Claude Code to the local model, with the Step 4.2
# environment. Usage: fitcheck.sh <label> <ctx> [plugin]   (Git Bash on Windows; never env -i here)
set -u
W=/c/Users/E16/eccode-qwen
LABEL=$1; CTX=$2; ARM=${3:-plain}
# No variable from the owner's shell may reach the run.
for v in $(env | grep -oE '^(ANTHROPIC|CLAUDE)[A-Za-z0-9_]*'); do unset "$v"; done
export ANTHROPIC_BASE_URL=http://localhost:11434
export ANTHROPIC_AUTH_TOKEN=ollama
export ANTHROPIC_API_KEY=
export ANTHROPIC_MODEL=eccode-qwen3-14b
export ANTHROPIC_DEFAULT_OPUS_MODEL=eccode-qwen3-14b
export ANTHROPIC_DEFAULT_SONNET_MODEL=eccode-qwen3-14b
export ANTHROPIC_DEFAULT_HAIKU_MODEL=eccode-qwen3-14b
export ANTHROPIC_DEFAULT_FABLE_MODEL=eccode-qwen3-14b
export CLAUDE_CONFIG_DIR=$W/cc-home/$LABEL
export CLAUDE_CODE_MAX_CONTEXT_TOKENS=$CTX
export CLAUDE_CODE_MAX_OUTPUT_TOKENS=8192
export API_TIMEOUT_MS=10800000
# CPU-only prompt reading needs >5 min before the first byte: raise Claude Code's stream watchdogs (default 5 min)
# to their 30 min ceiling (the binary clamps them to 10 s..1,800,000 ms).
export CLAUDE_STREAM_FIRST_BYTE_TIMEOUT_MS=1800000
export CLAUDE_STREAM_IDLE_TIMEOUT_MS=1800000
export CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS=1800000
# Bun's own fetch timeout (~5 min) still applies unless this is set: Claude Code then passes fetch {timeout:false}.
export API_FORCE_IDLE_TIMEOUT=1
# A request is still cut at ~6 min client-side (cause not found). llama.cpp keeps the read prefix in its cache, so
# each retry gets further: allow the most retries Claude Code accepts (it clamps to 15).
export CLAUDE_CODE_MAX_RETRIES=15
export CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
export DISABLE_TELEMETRY=1
export DISABLE_ERROR_REPORTING=1
export DISABLE_AUTOUPDATER=1
rm -rf "$CLAUDE_CONFIG_DIR" && mkdir -p "$CLAUDE_CONFIG_DIR" "$W/fit"
OUT=$W/fit/$LABEL
env | grep -E '^(ANTHROPIC|CLAUDE)' | sort | sed -E '/_MODEL=|MAX_.*TOKENS=|BASE_URL=/!s/=.*/=<set>/' > "$OUT.env"
EXTRA=()
[ "$ARM" = plugin ] && EXTRA=(--plugin-dir "$W/plugin")
mkdir -p "$W/fit/cwd-$LABEL" && cd "$W/fit/cwd-$LABEL" || exit 1
s=$(date +%s)
claude -p "Reply with the single word OK." --model eccode-qwen3-14b --output-format stream-json --verbose "${EXTRA[@]}" > "$OUT.jsonl" 2> "$OUT.err"
echo "exit $? in $(( $(date +%s) - s )) s"
