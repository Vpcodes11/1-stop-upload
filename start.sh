#!/usr/bin/env bash
# Mac / Linux launcher: double-click (Mac: start.command) or run ./start.sh
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Get the LTS version from https://nodejs.org, then run this again."
  read -r -p "Press Enter to close"; exit 1
fi
[ -d node_modules ] || npm install --omit=dev
node server.js
