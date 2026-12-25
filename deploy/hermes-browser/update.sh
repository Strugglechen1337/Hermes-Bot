#!/usr/bin/env bash
# Weekly update of all bot browsers: the shared ones (compose.yaml) and every own one (compose.own-*.yaml).
# Logins are backed up first. The new image is written into the compose file by digest. Every project must be
# healthy afterwards; otherwise its old file and image come back, the run stops and the user gets a push.
#
# Environment: HB_IMAGE, HB_WAIT (seconds between checks), HB_NOTIFY (send-push), HB_SKIP_PULL=1 (tests).
set -u
cd "$(dirname "$0")"
IMG="${HB_IMAGE:-lscr.io/linuxserver/chromium:latest}"
WAIT="${HB_WAIT:-5}"
LINE='^([[:space:]]*image:[[:space:]]*)[^[:space:]]*linuxserver/chromium[^[:space:]]*'
log() { echo "$(date -Is) $*"; }
image_id() { docker image inspect -f '{{.Id}}' "$1" 2>/dev/null; }

notify() {
  local tool
  for tool in "${HB_NOTIFY:-}" "$HOME/hermes-pocket/bin/send-push" "$HOME/hermes-bots/bin/send-push"; do
    [ -n "$tool" ] && [ -x "$tool" ] || continue
    "$tool" --title "Browser-Update" --body "$1" --tag browser-update >/dev/null 2>&1 || true
    return
  done
}

compose() { # $1 = compose file, rest = command
  local file="$1" project=()
  shift
  case "$file" in compose.own-*) file="${file%.yaml}"; project=(-p "hermes-browser-${file#compose.}"); file="$file.yaml" ;; esac
  docker compose ${project[@]+"${project[@]}"} -f "$file" "$@"
}

ports() { # published ports of one project: "9223 cdp" / "3000 desk"
  compose "$1" config --format json | python3 -c '
import json, sys
for s in json.load(sys.stdin)["services"].values():
    for p in s.get("ports") or []:
        kind = {9223: "cdp", 3000: "desk"}.get(int(p["target"]))
        if kind: print(p["published"], kind)'
}

healthy() { # every browser of the project answers and its desktop still asks for the password
  local list port kind ok
  list="$(ports "$1")"
  [ -n "$list" ] || return 1
  for _ in $(seq 1 18); do
    sleep "$WAIT"
    ok=1
    while read -r port kind; do
      if [ "$kind" = cdp ]; then curl -fs -m 5 "http://127.0.0.1:$port/json/version" >/dev/null 2>&1 || ok=0
      else [ "$(curl -s -m 5 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/")" = 401 ] || ok=0; fi
    done <<<"$list"
    [ "$ok" = 1 ] && return 0
  done
  return 1
}

exec 9>.update.lock
if command -v flock >/dev/null 2>&1; then flock -n 9 || { log "another update is running"; exit 0; }; fi

if [ "${HB_SKIP_PULL:-0}" != 1 ]; then
  docker pull -q "$IMG" >/dev/null || { log "pull failed, keeping current"; notify "Die neue Browser-Version ließ sich nicht laden. Die Browser laufen mit der alten weiter."; exit 1; }
fi
new="$(image_id "$IMG")"
[ -n "$new" ] || { log "image $IMG not found"; exit 1; }
ref="$(docker image inspect -f '{{range .RepoDigests}}{{println .}}{{end}}' "$IMG" | grep -m1 "^${IMG%:*}@" || true)"
ref="${ref:-$IMG}"
new_date="$(docker image inspect -f '{{.Created}}' "$IMG")"

todo=()
for file in compose.yaml compose.own-*.yaml; do
  [ -f "$file" ] || continue
  current="$(sed -nE "s#$LINE#&#p" "$file" | head -1 | awk '{print $2}')"
  [ -n "$current" ] || continue
  # What really runs counts: a ":latest" in the file already points to the new image after the pull.
  running="$(compose "$file" ps -q 2>/dev/null | while read -r c; do docker inspect -f '{{.Image}} {{.Config.Image}}' "$c"; done | awk '/linuxserver\/chromium/ {print $1; exit}')"
  [ "$running" = "$new" ] && continue
  if [ -n "$running" ]; then
    old_date="$(docker image inspect -f '{{.Created}}' "$running" 2>/dev/null || true)"
    [[ -n "$old_date" && "$old_date" > "$new_date" ]] && { log "$file already runs a newer image"; continue; }
  fi
  todo+=("$file|$running")
done
if [ ${#todo[@]} = 0 ]; then log "already up to date"; exit 0; fi

if [ -x ./backup.sh ]; then
  ./backup.sh || { log "backup failed, not updating"; notify "Die Anmeldungen ließen sich nicht sichern. Deshalb wurden die Browser nicht aktualisiert."; exit 1; }
fi

for entry in "${todo[@]}"; do
  file="${entry%%|*}" running="${entry#*|}"
  log "updating $file: ${running:-not running} -> $new"
  # The tag keeps the old image alive until the next update, even though nothing uses it any more.
  keep="hermes-browser-previous:$(basename "$file" .yaml)"
  [ -n "$running" ] && docker tag "$running" "$keep"
  cp -p "$file" ".$file.before-update"
  sed -i -E "s#$LINE#\\1$ref#" "$file"
  compose "$file" up -d
  if healthy "$file"; then log "update ok: $file"; continue; fi
  log "new image unhealthy, rolling back $file"
  cp -p ".$file.before-update" "$file"
  # ":latest" means the new image by now, so an unpinned file goes back to the kept one.
  [ -n "$running" ] && ! grep -qE 'linuxserver/chromium@' "$file" && docker tag "$running" "$IMG"
  compose "$file" up -d --force-recreate
  if healthy "$file"; then
    log "rollback ok"
    notify "Die neue Browser-Version lief nicht sauber. Die alte ist wieder aktiv, deine Anmeldungen sind da."
  else
    log "ROLLBACK FAILED"
    notify "Ein Bot-Browser startet nach dem Update nicht mehr. Bitte nachsehen."
  fi
  exit 1
done
# Only leftovers of this browser image; other projects' images are none of our business.
[ "${HB_SKIP_PULL:-0}" = 1 ] || docker image prune -f --filter label=org.opencontainers.image.title=Chromium >/dev/null
log "all browsers up to date"
