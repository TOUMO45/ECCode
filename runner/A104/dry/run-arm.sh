#!/usr/bin/env bash
# Step 4.2 environment, applied from an EMPTY environment (env -i) so nothing from the calling shell leaks in.
#   run-arm.sh <label> <claude args...>      (run inside the workspace)
# LINUX DRY-RUN ONLY (A104 Step 3 dry checks, 13 Dec). Do not use on Windows: env -i drops SYSTEMROOT and
# other variables Windows programs need; the plan's Step 4.2 says how the PC launcher clears ANTHROPIC_*/CLAUDE_*.
# Used with fake-ollama.js on 127.0.0.1:11434 (no model, no API) and `strace -f -e trace=connect`.
set -euo pipefail
LABEL=${1:?label}; shift
W=${W:-/home/user/eccode-qwen}
CTX=${CTX:-32768}
mkdir -p "$W/cc-home/$LABEL" "$W/dry/home"
exec env -i \
  PATH="$PATH" HOME="$W/dry/home" TERM=dumb LANG=C.UTF-8 \
  ANTHROPIC_BASE_URL=http://localhost:11434 \
  ANTHROPIC_AUTH_TOKEN=ollama \
  ANTHROPIC_API_KEY= \
  ANTHROPIC_MODEL=eccode-qwen3-14b \
  ANTHROPIC_DEFAULT_OPUS_MODEL=eccode-qwen3-14b \
  ANTHROPIC_DEFAULT_SONNET_MODEL=eccode-qwen3-14b \
  ANTHROPIC_DEFAULT_HAIKU_MODEL=eccode-qwen3-14b \
  ANTHROPIC_DEFAULT_FABLE_MODEL=eccode-qwen3-14b \
  CLAUDE_CONFIG_DIR="$W/cc-home/$LABEL" \
  CLAUDE_CODE_MAX_CONTEXT_TOKENS="$CTX" \
  CLAUDE_CODE_MAX_OUTPUT_TOKENS=8192 \
  API_TIMEOUT_MS=10800000 \
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 \
  DISABLE_TELEMETRY=1 \
  DISABLE_ERROR_REPORTING=1 \
  DISABLE_AUTOUPDATER=1 \
  claude "$@"
