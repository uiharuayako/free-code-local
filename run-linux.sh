#!/usr/bin/env bash
set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
CYAN='\033[0;36m'
RESET='\033[0m'

info() { printf "${CYAN}[*]${RESET} %s\n" "$*"; }
ok() { printf "${GREEN}[+]${RESET} %s\n" "$*"; }
fail() { printf "${RED}[x]${RESET} %s\n" "$*"; exit 1; }

SCRIPT_DIR="$(
  cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd
)"
ENV_FILE="${FREE_CODE_ENV_FILE:-$SCRIPT_DIR/.env}"

if [[ -n "${FREE_CODE_BINARY:-}" ]]; then
  BINARY_PATH="$FREE_CODE_BINARY"
elif [[ -x "$SCRIPT_DIR/dist/cli-linux-x64" ]]; then
  BINARY_PATH="$SCRIPT_DIR/dist/cli-linux-x64"
elif [[ -x "$SCRIPT_DIR/cli-linux-x64" ]]; then
  BINARY_PATH="$SCRIPT_DIR/cli-linux-x64"
else
  fail "Linux binary not found. Expected one of:
  - $SCRIPT_DIR/dist/cli-linux-x64
  - $SCRIPT_DIR/cli-linux-x64
You can also set FREE_CODE_BINARY=/absolute/path/to/cli-linux-x64"
fi

[[ -f "$ENV_FILE" ]] || fail "Missing env file: $ENV_FILE"

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

[[ -n "${ANTHROPIC_BASE_URL:-}" ]] || fail "ANTHROPIC_BASE_URL is required"
if [[ -z "${ANTHROPIC_API_KEY:-}" && -z "${ANTHROPIC_AUTH_TOKEN:-}" ]]; then
  fail "Set either ANTHROPIC_API_KEY or ANTHROPIC_AUTH_TOKEN in $ENV_FILE"
fi

export CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS="${CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS:-1}"

args=(--bare)
if (($# > 0)); then
  args+=("$@")
fi

info "Using env file: $ENV_FILE"
info "Using binary: $BINARY_PATH"
if [[ "${CLAUDE_CODE_FORCE_NONSTREAMING:-0}" == "1" ]]; then
  info "Streaming mode: forced non-streaming"
elif [[ "${CLAUDE_ENABLE_STREAM_WATCHDOG:-0}" == "1" ]]; then
  info "Streaming watchdog: ${CLAUDE_STREAM_IDLE_TIMEOUT_MS:-90000} ms"
fi
ok "Starting free-code..."

exec "$BINARY_PATH" "${args[@]}"
