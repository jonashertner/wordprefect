#!/bin/sh
set -eu
cd "$(dirname "$0")"
if ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' 2>/dev/null; then
  printf '%s\n' 'Word Prefect needs Node.js 22 or newer. Install the LTS release from https://nodejs.org/ and try again.'
  exit 1
fi
exec node dist/wordprefect-live.mjs
