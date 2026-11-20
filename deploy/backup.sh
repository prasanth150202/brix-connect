#!/bin/sh
# Daily compressed pg_dump into ./backups, keeping KEEP_DAYS days.
# Restore: pg_restore --clean --if-exists -h <host> -U brix -d brix backups/<file>.dump
set -eu
while true; do
  file="/backups/brix-$(date -u +%Y%m%d-%H%M%S).dump"
  if pg_dump -h postgres -U brix -d brix -Fc -f "$file.partial"; then
    mv "$file.partial" "$file"
    echo "[backup] wrote $file"
  else
    echo "[backup] FAILED" >&2
    rm -f "$file.partial"
  fi
  find /backups -name 'brix-*.dump' -mtime +"${KEEP_DAYS:-14}" -delete
  sleep 86400
done
