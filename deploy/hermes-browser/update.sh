#!/usr/bin/env bash
# Weekly update of the shared bot browsers. Keeps the previous image and rolls back if the new one fails.
# Both containers (shopping + research) must be healthy; a backup of the logins is taken first.
set -u
cd "$(dirname "$0")"
IMG=lscr.io/linuxserver/chromium:latest
WAIT="${HB_WAIT:-5}"
log() { echo "$(date -Is) $*"; }
healthy() {
  for _ in $(seq 1 12); do
    sleep "$WAIT"
    if curl -fs http://127.0.0.1:9223/json/version >/dev/null 2>&1 \
      && curl -fs http://127.0.0.1:9224/json/version >/dev/null 2>&1 \
      && [ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/)" = "401" ]; then
      return 0
    fi
  done
  return 1
}
[ -x ./backup.sh ] && ./backup.sh || true
old=$(docker image inspect -f "{{.Id}}" "$IMG" 2>/dev/null || true)
[ -n "$old" ] && docker tag "$IMG" hermes-browser-previous
docker compose pull -q || { log "pull failed, keeping current"; exit 0; }
new=$(docker image inspect -f "{{.Id}}" "$IMG")
if [ "$old" = "$new" ]; then log "already up to date"; docker image prune -f >/dev/null; exit 0; fi
log "updating $old -> $new"
docker compose up -d
if healthy; then
  log "update ok"
  docker image prune -f >/dev/null
else
  log "new image unhealthy, rolling back"
  docker tag hermes-browser-previous "$IMG"
  docker compose up -d --force-recreate
  if healthy; then log "rollback ok"; else log "ROLLBACK FAILED"; exit 1; fi
fi
