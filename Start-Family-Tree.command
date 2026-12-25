#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

# When launched via .command, read/save directly in iCloud Drive / Family Tree.
# Running server.py directly falls back to the local ./db folder for testing.
export FAMILY_TREE_DB="${FAMILY_TREE_DB:-$HOME/Library/Mobile Documents/com~apple~CloudDocs/Family Tree}"

if [[ -x ".venv/bin/python" ]]; then
    PYTHON_BIN=".venv/bin/python"
else
    PYTHON_BIN="$(command -v python3)"
fi

exec "$PYTHON_BIN" "$SCRIPT_DIR/server.py" --open "$@"
