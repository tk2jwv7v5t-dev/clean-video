#!/bin/bash
# Cloud sessions only: make EffectCraft (motion graphics engine + MCP server) available to Claude Code.
# Idempotent: when the engine and the built server already exist, it only prints their versions.
set -euo pipefail

if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

cd "${CLAUDE_PROJECT_DIR:-.}"
ROOT="$HOME/effectcraft-tools"
ENGINE_VER=0.26.0
ENGINE_DIR="$ROOT/effectcraft-$ENGINE_VER-linux-x86_64"
SERVER="$ROOT/effectcraft-mcp-server/dist/bundle.cjs"

# Re-run the installer only if a piece is missing (the engine is ~100 MB; the check keeps session start fast)
if [ ! -x "$ENGINE_DIR/bin/effectcraft-cli" ] || [ ! -f "$SERVER" ]; then
  EFFECTCRAFT_ROOT="$ROOT" bash tools/effectcraft-setup.sh >/dev/null
fi

# Paths for the MCP server entry in .mcp.json and for the skill
echo "export EFFECTCRAFT_DIR=\"$ENGINE_DIR\"" >> "${CLAUDE_ENV_FILE:-/dev/null}"
echo "effectcraft ready: $("$ENGINE_DIR/bin/effectcraft-cli" --version)"
