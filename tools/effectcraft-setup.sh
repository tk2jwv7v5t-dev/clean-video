#!/usr/bin/env bash
# Installs EffectCraft (open-source motion graphics engine) and its MCP server for Claude Code, on Linux x86_64.
# Idempotent. Everything goes under ~/effectcraft-tools; nothing in this repo is touched.
#   engine : https://github.com/storytold/effectcraft          (release v0.26.0)
#   server : https://github.com/jhonsu01/effectcraft-mcp-server (pinned commit; read its source before trusting it)
set -euo pipefail
ROOT="${EFFECTCRAFT_ROOT:-$HOME/effectcraft-tools}"
ENGINE_VER=0.26.0
SERVER_COMMIT=ed652c1
ENGINE_DIR="$ROOT/effectcraft-$ENGINE_VER-linux-x86_64"
SERVER_DIR="$ROOT/effectcraft-mcp-server"
mkdir -p "$ROOT"

if [ ! -x "$ENGINE_DIR/bin/effectcraft-cli" ]; then
  tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
  curl -fsSL -o "$tmp/e.tar.gz" "https://github.com/storytold/effectcraft/releases/download/v$ENGINE_VER/effectcraft-$ENGINE_VER-linux-x86_64.tar.gz"
  tar -xzf "$tmp/e.tar.gz" -C "$ROOT"
fi
if [ ! -f "$SERVER_DIR/dist/bundle.cjs" ]; then
  [ -d "$SERVER_DIR/.git" ] || GIT_LFS_SKIP_SMUDGE=1 git clone -q https://github.com/jhonsu01/effectcraft-mcp-server "$SERVER_DIR"
  git -C "$SERVER_DIR" checkout -q "$SERVER_COMMIT"
  (cd "$SERVER_DIR" && npm ci --silent && npm run build --silent)
fi
echo "engine: $("$ENGINE_DIR/bin/effectcraft-cli" --version)"
echo "server: $SERVER_DIR/dist/bundle.cjs"
echo
echo "Register with Claude Code (once):"
echo "  claude mcp add effectcraft -s user -e EFFECTCRAFT_DIR=$ENGINE_DIR -- node $SERVER_DIR/dist/bundle.cjs"
