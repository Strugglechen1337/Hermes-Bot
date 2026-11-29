#!/usr/bin/env bash
# Installs the shared bot browsers (shopping + research) next to a Hermes Agent.
#
#   bash deploy/hermes-browser/install.sh
#
# What it does (safe to run again, it never overwrites your logins, .env or Hermes profiles):
#   1. checks Docker + Docker Compose
#   2. copies compose.yaml, update/backup/connect scripts to ~/hermes-browser
#   3. creates ~/hermes-browser/.env with a random desktop password (only if missing, mode 600)
#   4. starts the containers and waits until both browsers answer
#   5. installs the weekly update + daily backup systemd timers
# Afterwards connect bots with connect-bot.sh (see the printed next steps).
#
# Environment: HERMES_BROWSER_DIR (default ~/hermes-browser), HB_SYSTEMD_DIR, HB_WAIT,
#              HB_DRY_RUN=1 (write files only: no Docker, no systemd; used by the tests),
#              HB_NO_SYSTEMD=1 (do not enable the timers), HB_SHOP_CDP/HB_SHOP_DESK/HB_RES_CDP/HB_RES_DESK/HB_PREFIX (ports, container names).
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
DIR="${HERMES_BROWSER_DIR:-$HOME/hermes-browser}"
SYSTEMD_DIR="${HB_SYSTEMD_DIR:-$HOME/.config/systemd/user}"
WAIT="${HB_WAIT:-5}"
DRY="${HB_DRY_RUN:-0}"
# Ports and container prefix can be changed (the defaults are what the app expects).
SHOP_CDP="${HB_SHOP_CDP:-9223}"
RES_CDP="${HB_RES_CDP:-9224}"

say() { printf '%s\n' "$*"; }
fail() { say "❌  $*"; exit 1; }

say ""
say "🌐  Hermes Bots - shared bot browsers"

# 1. prerequisites
if [ "$DRY" != "1" ]; then
  command -v docker >/dev/null 2>&1 || fail "Docker is required (https://docs.docker.com/engine/install/)."
  docker compose version >/dev/null 2>&1 || fail "Docker Compose v2 is required ('docker compose')."
  docker info >/dev/null 2>&1 || fail "Cannot talk to Docker. Is the daemon running and is your user in the 'docker' group?"
  say "✅  Docker + Compose found"
fi

# 2. files
mkdir -p "$DIR/config" "$DIR/config-research"
if [ -f "$DIR/compose.yaml" ] && ! cmp -s "$here/compose.yaml" "$DIR/compose.yaml"; then
  cp "$DIR/compose.yaml" "$DIR/compose.yaml.bak"
  say "ℹ️   Existing compose.yaml differed: saved as compose.yaml.bak"
fi
for f in compose.yaml update.sh backup.sh connect-bot.sh; do
  cp "$here/$f" "$DIR/$f"
done
chmod +x "$DIR/update.sh" "$DIR/backup.sh" "$DIR/connect-bot.sh"
say "✅  Files in $DIR"

# 3. .env (desktop login of the live view; the app adds it server-side, it never reaches your phone)
if [ ! -f "$DIR/.env" ]; then
  pw="$(head -c 48 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 24)"
  umask 077
  cat > "$DIR/.env" <<EOF
CUSTOM_USER=bots
PASSWORD=${pw}
PUID=$(id -u)
PGID=$(id -g)
EOF
  for v in HB_SHOP_CDP HB_SHOP_DESK HB_RES_CDP HB_RES_DESK HB_PREFIX; do
    [ -n "${!v:-}" ] && echo "$v=${!v}" >> "$DIR/.env"
  done
  chmod 600 "$DIR/.env"
  say "✅  Created $DIR/.env with a random password (mode 600)"
else
  say "ℹ️   Keeping existing $DIR/.env"
fi

# 4. containers
if [ "$DRY" != "1" ]; then
  (cd "$DIR" && docker compose pull -q && docker compose up -d)
  say "⏳  Waiting for both browsers ..."
  ok=0
  for _ in $(seq 1 24); do
    sleep "$WAIT"
    if curl -fs "http://127.0.0.1:${SHOP_CDP}/json/version" >/dev/null 2>&1 \
      && curl -fs "http://127.0.0.1:${RES_CDP}/json/version" >/dev/null 2>&1; then ok=1; break; fi
  done
  [ "$ok" = "1" ] || fail "The browsers did not answer on ${SHOP_CDP}/${RES_CDP}. Check: cd $DIR && docker compose logs --tail 50"
  say "✅  Shopping browser (${SHOP_CDP}) and research browser (${RES_CDP}) are up"
fi

# 5. timers
mkdir -p "$SYSTEMD_DIR"
for u in hermes-browser-update.service hermes-browser-update.timer hermes-browser-backup.service hermes-browser-backup.timer; do
  cp "$here/systemd/$u" "$SYSTEMD_DIR/$u"
done
if [ "$DRY" != "1" ] && [ "${HB_NO_SYSTEMD:-0}" != "1" ] && command -v systemctl >/dev/null 2>&1 && [ "$(uname -s)" = "Linux" ]; then
  systemctl --user daemon-reload
  systemctl --user enable --now hermes-browser-update.timer hermes-browser-backup.timer
  command -v loginctl >/dev/null 2>&1 && loginctl enable-linger "$USER" 2>/dev/null || true
  say "✅  Timers: weekly update (Sun 04:30, rolls back if unhealthy), daily login backup (03:30)"
else
  say "ℹ️   systemd timers copied to $SYSTEMD_DIR (not enabled here)"
fi

cat <<EOF

🎉  Done. Next steps:

  1. Give each bot its browser (shopping bot = 9223 with logins, everything else = 9224, read-only research):
       bash $DIR/connect-bot.sh <profile> shopping
       bash $DIR/connect-bot.sh <profile> research
     New chats pick it up; a running chat keeps its old setting.

  2. Hermes Bots finds the desktop login automatically in $DIR/.env.
     If the app runs as another user, set HERMES_POCKET_BROWSER_ENV=/path/to/.env for it.

  3. Open a bot's chat in the app -> options -> "Browser live" to watch, help and log in.
     The login stays saved in $DIR/config (back it up, it is in the daily backup).

  Private bots never get a browser desktop in the app. Do not connect them.
EOF
