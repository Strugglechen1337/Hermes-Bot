#!/usr/bin/env bash
# Daily backup of all browser profiles (logins live in ./config*). Keeps the last 7 archives.
# Caches are skipped. The archive contains login cookies: it stays on this machine, mode 0600.
set -eu
cd "$(dirname "$0")"
DEST="${HERMES_BROWSER_BACKUP_DIR:-$PWD/backups}"
KEEP="${HERMES_BROWSER_BACKUP_KEEP:-7}"
umask 077
mkdir -p "$DEST"
chmod 700 "$DEST"
stamp=$(date +%Y%m%d-%H%M)
out="$DEST/browser-config-$stamp.tgz"
profiles=()
for d in config config-research config-own-*; do [ -d "$d" ] && profiles+=("$d"); done
# tar may warn about files that change while Chromium runs (exit 1) - the archive is still usable.
tar czf "$out" \
  --exclude='*/Cache' --exclude='*/Code Cache' --exclude='*/GPUCache' --exclude='*/GrShaderCache' \
  --exclude='*/ShaderCache' --exclude='*/Service Worker/CacheStorage' --exclude='*/Crashpad' \
  "${profiles[@]}" 2>/dev/null || [ $? -eq 1 ]
chmod 600 "$out"
# rotate
ls -1t "$DEST"/browser-config-*.tgz 2>/dev/null | tail -n +"$((KEEP + 1))" | while read -r old; do rm -f -- "$old"; done
echo "$(date -Is) backup ok: $out ($(du -h "$out" | cut -f1))"
