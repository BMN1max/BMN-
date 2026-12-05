#!/usr/bin/env bash
# Runs one front-page test file with the static site (port 8124) and the fixture backend (port 8130),
# then stops both servers. TEST ONLY.   Usage: MEDIA_DIR=/path/to/test/media tests/front/run.sh t_front.js
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
LOGDIR="${LOGDIR:-$HERE/logs}"; mkdir -p "$LOGDIR"
python3 -m http.server 8124 --directory "$ROOT" >"$LOGDIR/http.log" 2>&1 & HTTP=$!
node "$HERE/frontdb.js" >"$LOGDIR/db.log" 2>&1 & DB=$!
trap 'kill $HTTP $DB 2>/dev/null; wait $HTTP $DB 2>/dev/null' EXIT
for i in $(seq 1 30); do curl -s -o /dev/null localhost:8124/index.html && curl -s -o /dev/null -X POST localhost:8130/reset && break; sleep 0.3; done
cd "$HERE" && node "$@"
