#!/bin/sh
# Drop root at start (Unraid convention: PUID/PGID, default 99/100).
# Only the config folder is chowned. /media is the media library and is never touched.
set -e
PUID="${PUID:-99}"
PGID="${PGID:-100}"

if [ "$(id -u)" = "0" ]; then
  for d in ${DATA_DIR:-/config}; do
    mkdir -p "$d"
    if [ "$(stat -c %u:%g "$d")" != "$PUID:$PGID" ]; then
      chown -R "$PUID:$PGID" "$d"
    fi
  done
  exec gosu "$PUID:$PGID" "$@"
fi
exec "$@"
