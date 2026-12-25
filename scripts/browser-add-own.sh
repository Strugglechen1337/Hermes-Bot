#!/usr/bin/env bash
# Gives one bot its very own browser (an extra Chromium container next to the shared ones).
#
#   scripts/browser-add-own.sh <profile> [label]
#
# - Reuses the image, .env (desktop login) and folder of the shared browsers (default ~/hermes-browser).
# - Picks the next free ports: CDP 9225.., desktop 3020.. (both bound to 127.0.0.1 only).
# - Writes ~/hermes-browser/compose.own-<profile>.yaml, starts it as its own compose project, records the
#   browser in own-browsers.json (the app reads that file) and points the bot's browser.cdp_url at it.
# Safe to run again: an existing own browser for the profile is kept and only (re)started.
set -euo pipefail

PROFILE="${1:-}"
LABEL="${2:-}"
BROWSER_DIR="${HERMES_BROWSER_DIR:-$HOME/hermes-browser}"
HERMES_BIN="${HERMES_BIN:-$HOME/.local/bin/hermes}"

if [[ ! "$PROFILE" =~ ^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$ ]]; then
  echo "Usage: $0 <profile-name> [label]" >&2
  exit 2
fi
if [[ ! -f "$BROWSER_DIR/compose.yaml" || ! -f "$BROWSER_DIR/.env" ]]; then
  echo "No shared browsers found in $BROWSER_DIR (compose.yaml and .env expected). Install them first." >&2
  exit 1
fi
command -v docker >/dev/null || { echo "docker is required" >&2; exit 1; }
command -v python3 >/dev/null || { echo "python3 is required" >&2; exit 1; }

cd "$BROWSER_DIR"
REGISTRY="own-browsers.json"
[[ -f "$REGISTRY" ]] || echo '{}' > "$REGISTRY"

read -r CDP DESK <<<"$(PROFILE="$PROFILE" python3 - <<'PY'
import json, os, subprocess
profile = os.environ["PROFILE"]
reg = json.load(open("own-browsers.json"))
if profile in reg:
    print(reg[profile]["cdpPort"], reg[profile]["deskPort"])
    raise SystemExit
used_cdp = {v["cdpPort"] for v in reg.values()}
used_desk = {v["deskPort"] for v in reg.values()}
def listening(port):
    out = subprocess.run(["ss", "-ltnH"], capture_output=True, text=True).stdout
    return f":{port} " in out
cdp = 9225
while cdp in used_cdp or listening(cdp):
    cdp += 1
desk = 3020
while desk in used_desk or listening(desk):
    desk += 1
print(cdp, desk)
PY
)"

# The same tested images as the shared browsers (pinned by digest there), never an unchecked ":latest".
image_of() { sed -nE "s#^[[:space:]]*image:[[:space:]]*([^[:space:]]*$1[^[:space:]]*).*#\1#p" compose.yaml | head -1; }
CHROMIUM_IMAGE="$(image_of linuxserver/chromium)"
SOCAT_IMAGE="$(image_of alpine/socat)"

# Compose project and container names must be lowercase; the registry keeps the real profile name.
SLUG="$(printf '%s' "$PROFILE" | tr 'A-Z' 'a-z')"
COMPOSE_FILE="compose.own-${SLUG}.yaml"
SERVICE="own-${SLUG}"
cat > "$COMPOSE_FILE" <<YAML
# Own browser of the bot "${PROFILE}" (created by hermes-pocket scripts/browser-add-own.sh).
services:
  ${SERVICE}:
    image: ${CHROMIUM_IMAGE:-lscr.io/linuxserver/chromium:latest}
    container_name: hermes-browser-${SERVICE}
    restart: unless-stopped
    shm_size: "1gb"
    env_file: .env
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Europe/Berlin
      - LC_ALL=de_DE.UTF-8
      - CHROME_CLI=--remote-debugging-port=9222 --lang=de-DE
    volumes:
      - ./config-${SERVICE}:/config
    ports:
      - "127.0.0.1:${DESK}:3000"
      - "127.0.0.1:${CDP}:9223"
    deploy:
      resources:
        limits:
          memory: 2g
  ${SERVICE}-cdp:
    image: ${SOCAT_IMAGE:-alpine/socat:latest}
    container_name: hermes-browser-${SERVICE}-cdp
    restart: unless-stopped
    network_mode: "service:${SERVICE}"
    command: TCP-LISTEN:9223,fork,reuseaddr TCP:127.0.0.1:9222
YAML

# Chromium starts once by default; this makes it start again whenever it exits (closed window, crash).
mkdir -p "config-${SERVICE}/.config/labwc"
chmod 700 "config-${SERVICE}" # logins live here
cat > "config-${SERVICE}/.config/labwc/autostart" <<'AUTOSTART'
#!/bin/bash
# Own browser: start Chromium again whenever it exits (closed window, crash).
while true; do
  wrapped-chromium ${CHROME_CLI}
  sleep 2
done
AUTOSTART

docker compose -p "hermes-browser-${SERVICE}" -f "$COMPOSE_FILE" up -d

PROFILE="$PROFILE" LABEL="${LABEL:-Eigener Browser}" CDP="$CDP" DESK="$DESK" python3 - <<'PY'
import json, os
reg = json.load(open("own-browsers.json"))
profile = os.environ["PROFILE"]
reg.setdefault(profile, {"cdpPort": int(os.environ["CDP"]), "deskPort": int(os.environ["DESK"]), "label": os.environ["LABEL"]})
json.dump(reg, open("own-browsers.json", "w"), indent=2)
PY

for _ in $(seq 1 30); do
  if curl -fs "http://127.0.0.1:${CDP}/json/version" >/dev/null; then UP=1; break; fi
  sleep 2
done

if [[ -x "$HERMES_BIN" ]]; then
  "$HERMES_BIN" -p "$PROFILE" config set browser.cdp_url "http://127.0.0.1:${CDP}" >/dev/null
  echo "Bot '${PROFILE}' now uses its own browser (CDP ${CDP}, desktop ${DESK})."
else
  echo "Set browser.cdp_url: http://127.0.0.1:${CDP} in the bot's config.yaml (hermes binary not found)."
fi
# The bot's running browser helper keeps the address it started with, so it would stay in the old browser.
for pid in $(pgrep -u "$(id -u)" -f 'browser_harness\.daemon' || true); do
  env_of="$(tr '\0' '\n' < "/proc/$pid/environ" 2>/dev/null || true)"
  if grep -qE "^HERMES_HOME=.*/profiles/${PROFILE}/?$" <<<"$env_of" && ! grep -qE "^BU_CDP_(WS|URL)=.*:${CDP}(/|$)" <<<"$env_of"; then
    kill "$pid" 2>/dev/null && echo "Stopped the helper that was still connected to the old browser."
  fi
done

[[ "${UP:-0}" = 1 ]] || echo "Note: the browser did not answer on port ${CDP} yet; check: docker logs hermes-browser-${SERVICE}" >&2
