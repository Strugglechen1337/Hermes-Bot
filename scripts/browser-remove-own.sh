#!/usr/bin/env bash
# Removes the own browser of one bot: stops and deletes its containers, its compose file, its browser data
# (logins, cookies, history) and its entry in own-browsers.json. Shared browsers are never touched.
#
#   scripts/browser-remove-own.sh <profile>
set -euo pipefail

PROFILE="${1:-}"
BROWSER_DIR="${HERMES_BROWSER_DIR:-$HOME/hermes-browser}"

if [[ ! "$PROFILE" =~ ^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$ ]]; then
  echo "Usage: $0 <profile-name>" >&2
  exit 2
fi
command -v docker >/dev/null || { echo "docker is required" >&2; exit 1; }
command -v python3 >/dev/null || { echo "python3 is required" >&2; exit 1; }

cd "$BROWSER_DIR"
# Only a bot that really has an own browser in the registry is handled.
PROFILE="$PROFILE" python3 - <<'PY' || { echo "No own browser registered for '$PROFILE'." >&2; exit 3; }
import json, os, sys
reg = json.load(open("own-browsers.json"))
sys.exit(0 if os.environ["PROFILE"] in reg else 1)
PY

SLUG="$(printf '%s' "$PROFILE" | tr 'A-Z' 'a-z')"
SERVICE="own-${SLUG}"
COMPOSE_FILE="compose.own-${SLUG}.yaml"

if [[ -f "$COMPOSE_FILE" ]]; then
  docker compose -p "hermes-browser-${SERVICE}" -f "$COMPOSE_FILE" down --remove-orphans || true
fi
# in case the compose file is already gone
docker rm -f "hermes-browser-${SERVICE}" "hermes-browser-${SERVICE}-cdp" >/dev/null 2>&1 || true
rm -f "$COMPOSE_FILE"
rm -rf "./config-${SERVICE}"

PROFILE="$PROFILE" python3 - <<'PY'
import json, os
reg = json.load(open("own-browsers.json"))
reg.pop(os.environ["PROFILE"], None)
json.dump(reg, open("own-browsers.json", "w"), indent=2)
PY
echo "Own browser of '${PROFILE}' removed."
