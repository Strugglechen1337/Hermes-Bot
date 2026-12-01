#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Hermes Bots - one-script installer (Linux / macOS)
# Repo: https://github.com/Strugglechen1337/Hermes-Bot
#
# Installs the app, the two live bot browsers (Docker), a private HTTPS link (Tailscale)
# and checks everything at the end. Afterwards you only need to create your bots and add
# your AI API key in the app.
#
#   curl -fsSL https://raw.githubusercontent.com/Strugglechen1337/Hermes-Bot/main/scripts/install.sh | bash
#
# Options (or environment variables):
#   --yes, -y           never ask questions (also: HB_YES=1)
#   --install-deps      install missing Node.js (via nvm) and Docker (via get.docker.com, needs sudo)
#   --no-browsers       skip the Docker bot browsers
#   --with-browsers     fail instead of skipping when Docker is missing (HERMES_BOTS_WITH_BROWSERS=1)
#   --no-tailscale      do not touch Tailscale Serve (HERMES_BOTS_NO_TAILSCALE=1)
#   HERMES_BASE_URL     where Hermes listens (default: auto-detected, else http://127.0.0.1:9130)
#   HB_SHOPPING_BOT     name of the bot that shops and keeps shop logins (asked if omitted)
#   HERMES_BOTS_DIR     install folder (default ~/hermes-bots)     PORT  app port (default 9135)
#   HB_NO_SYSTEMD=1     do not create/enable systemd services (tests)
# ==============================================================================

REPO_URL="${HERMES_BOTS_REPO_URL:-https://github.com/Strugglechen1337/Hermes-Bot.git}"
INSTALL_DIR="${HERMES_BOTS_DIR:-$HOME/hermes-bots}"
PORT="${PORT:-9135}"
SERVICE_NAME="${HERMES_BOTS_SERVICE:-hermes-bots.service}"
TS_PORT="${TS_HTTPS_PORT:-8444}"
BROWSERS=auto
[ "${HERMES_BOTS_WITH_BROWSERS:-0}" = "1" ] && BROWSERS=on
TAILSCALE=auto
[ "${HERMES_BOTS_NO_TAILSCALE:-0}" = "1" ] && TAILSCALE=off
YES="${HB_YES:-0}"
INSTALL_DEPS=0

for arg in "$@"; do
  case "$arg" in
    --yes|-y) YES=1 ;;
    --install-deps) INSTALL_DEPS=1 ;;
    --no-browsers) BROWSERS=off ;;
    --with-browsers) BROWSERS=on ;;
    --no-tailscale) TAILSCALE=off ;;
    --help|-h) sed -n '4,24p' "$0" 2>/dev/null || true; exit 0 ;;
    *) echo "Unknown option: $arg (try --help)"; exit 1 ;;
  esac
done

say() { printf '%s\n' "$*"; }
fail() { say "❌  $*"; exit 1; }
can_ask() { [ "$YES" != "1" ] && [ -r /dev/tty ] && [ -w /dev/tty ]; }
ask() { # ask "question" -> answer on stdout (empty if not interactive)
  if can_ask; then printf '%s ' "$1" >/dev/tty; local a=""; read -r a </dev/tty || true; printf '%s' "$a"; fi
}
as_root() { if [ "$(id -u)" = "0" ]; then "$@"; else sudo "$@"; fi; }

say ""
say "🤖  Hermes Bots installer"
say "    Private mobile app for your self-hosted Hermes Agent"
say ""

# ------------------------------------------------------------------ 1. prerequisites
pkg_install() {
  if command -v apt-get >/dev/null 2>&1; then as_root apt-get update -qq && as_root apt-get install -y "$@"
  elif command -v dnf >/dev/null 2>&1; then as_root dnf install -y "$@"
  elif command -v pacman >/dev/null 2>&1; then as_root pacman -S --noconfirm "$@"
  elif command -v brew >/dev/null 2>&1; then brew install "$@"
  else fail "No supported package manager found. Please install: $*"; fi
}

if ! command -v git >/dev/null 2>&1; then
  [ "$INSTALL_DEPS" = "1" ] && pkg_install git || fail "git is required (install it, or re-run with --install-deps)."
fi
if ! command -v curl >/dev/null 2>&1; then
  [ "$INSTALL_DEPS" = "1" ] && pkg_install curl || fail "curl is required."
fi

node_ok() { command -v node >/dev/null 2>&1 && [ "$(node -p "process.versions.node.split('.')[0]")" -ge 20 ]; }
if ! node_ok; then
  if [ "$INSTALL_DEPS" = "1" ]; then
    say "📦  Installing Node.js 22 with nvm (in your home folder) ..."
    export NVM_DIR="$HOME/.nvm"
    curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
    # shellcheck disable=SC1091
    . "$NVM_DIR/nvm.sh"
    nvm install 22 >/dev/null
    nvm use 22 >/dev/null
  fi
  node_ok || fail "Node.js 20+ is required (https://nodejs.org). Re-run with --install-deps to let this script install it."
fi
say "✅  Node.js $(node -v), git $(git --version | cut -d' ' -f3)"

docker_ok() { command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1 && docker info >/dev/null 2>&1; }
WANT_BROWSERS=0
if [ "$BROWSERS" != "off" ]; then
  if docker_ok; then
    WANT_BROWSERS=1
  elif [ "$INSTALL_DEPS" = "1" ] && [ "$(uname -s)" = "Linux" ]; then
    say "📦  Installing Docker (get.docker.com) ..."
    curl -fsSL https://get.docker.com | as_root sh
    as_root usermod -aG docker "$USER" 2>/dev/null || true
    if docker_ok; then WANT_BROWSERS=1; else
      say "ℹ️   Docker is installed, but this session cannot use it yet. Log out and in again, then run:"
      say "    bash $INSTALL_DIR/deploy/hermes-browser/install.sh"
    fi
  elif [ "$BROWSERS" = "on" ]; then
    fail "Docker with Compose v2 is required for the browsers (re-run with --install-deps, or use --no-browsers)."
  else
    say "ℹ️   Docker not found: the live bot browsers are skipped. Install Docker, then run:"
    say "    bash $INSTALL_DIR/deploy/hermes-browser/install.sh"
  fi
fi

# ------------------------------------------------------------------ 2. find Hermes
hermes_answers() { local c; c="$(curl -s -o /dev/null -m 2 -w '%{http_code}' "$1/api/auth/me" 2>/dev/null || true)"; [ "$c" = "200" ] || [ "$c" = "401" ] || [ "$c" = "403" ]; }
if [ -z "${HERMES_BASE_URL:-}" ]; then
  HERMES_BASE_URL="http://127.0.0.1:9130"
  if ! hermes_answers "$HERMES_BASE_URL" && command -v ss >/dev/null 2>&1; then
    for p in $(ss -ltn 2>/dev/null | awk 'NR>1{print $4}' | sed -n 's/^127\.0\.0\.1:\([0-9]*\)$/\1/p' | sort -un); do
      if [ "$p" != "$PORT" ] && hermes_answers "http://127.0.0.1:$p"; then HERMES_BASE_URL="http://127.0.0.1:$p"; break; fi
    done
  fi
fi
if hermes_answers "$HERMES_BASE_URL"; then
  say "✅  Hermes found at $HERMES_BASE_URL"
else
  say "⚠️   Hermes did not answer at $HERMES_BASE_URL. Installing anyway; set HERMES_BASE_URL in $INSTALL_DIR/.env later."
fi

# ------------------------------------------------------------------ 3. app
if [ -d "$INSTALL_DIR/.git" ]; then
  say "🔄  Existing installation in $INSTALL_DIR: updating (your .env and .data stay untouched)"
  git -C "$INSTALL_DIR" fetch --tags origin
  git -C "$INSTALL_DIR" pull --ff-only origin main
else
  say "📦  Cloning Hermes Bots into $INSTALL_DIR ..."
  git clone "$REPO_URL" "$INSTALL_DIR"
fi
cd "$INSTALL_DIR"
say "📦  Installing dependencies ..."
npm ci --no-audit --no-fund >/dev/null
say "🔨  Building the app ..."
npm run build >/dev/null
bash "$INSTALL_DIR/scripts/sync-skills.sh" || true

if [ ! -f "$INSTALL_DIR/.env" ]; then
  {
    echo "HOST=127.0.0.1"
    echo "PORT=${PORT}"
    echo "HERMES_BASE_URL=${HERMES_BASE_URL}"
    echo "COOKIE_SECURE=auto"
    # every bot without a browser gets the research browser (private bots never)
    [ "$WANT_BROWSERS" = "1" ] && echo "HERMES_POCKET_AUTO_BROWSER=research"
  } > "$INSTALL_DIR/.env"
  chmod 600 "$INSTALL_DIR/.env"
  say "✅  Created $INSTALL_DIR/.env (listens on 127.0.0.1:${PORT} only)"
else
  say "ℹ️   Keeping your existing $INSTALL_DIR/.env"
  if [ "$WANT_BROWSERS" = "1" ] && ! grep -q '^HERMES_POCKET_AUTO_BROWSER=' "$INSTALL_DIR/.env"; then
    echo "HERMES_POCKET_AUTO_BROWSER=research" >> "$INSTALL_DIR/.env"
  fi
fi

# ------------------------------------------------------------------ 4. service
if [ "${HB_NO_SYSTEMD:-0}" != "1" ] && command -v systemctl >/dev/null 2>&1 && [ "$(uname -s)" = "Linux" ]; then
  UNIT_DIR="$HOME/.config/systemd/user"
  mkdir -p "$UNIT_DIR"
  NODE_BIN="$(command -v node)"
  cat > "$UNIT_DIR/$SERVICE_NAME" <<EOF
[Unit]
Description=Hermes Bots Private Mobile PWA
After=network-online.target

[Service]
Type=simple
WorkingDirectory=${INSTALL_DIR}
EnvironmentFile=${INSTALL_DIR}/.env
ExecStart=${NODE_BIN} ${INSTALL_DIR}/dist-server/server/index.js
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
EOF
  systemctl --user daemon-reload
  systemctl --user enable --now "$SERVICE_NAME"
  systemctl --user restart "$SERVICE_NAME"
  command -v loginctl >/dev/null 2>&1 && loginctl enable-linger "$USER" 2>/dev/null || true
  say "✅  Service '$SERVICE_NAME' is running and starts after every reboot"
fi

# ------------------------------------------------------------------ 5. browsers
if [ "$WANT_BROWSERS" = "1" ]; then
  say ""
  bash "$INSTALL_DIR/deploy/hermes-browser/install.sh"
  SHOP="${HB_SHOPPING_BOT:-}"
  if [ -z "$SHOP" ] && can_ask; then
    profiles="$(ls "$HOME/.hermes/profiles" 2>/dev/null | tr '\n' ' ' || true)"
    [ -n "$profiles" ] && say "    Your bots: $profiles"
    SHOP="$(ask "Which bot should do the shopping and keep shop logins? (name, empty = decide later in the app):")"
  fi
  if [ -n "$SHOP" ]; then
    bash "${HERMES_BROWSER_DIR:-$HOME/hermes-browser}/connect-bot.sh" "$SHOP" shopping || say "⚠️   Could not connect '$SHOP' (set it later: bot menu -> Browser -> Einkauf)."
  fi
fi

# ------------------------------------------------------------------ 6. private link
LINK=""
if [ "$TAILSCALE" != "off" ] && command -v tailscale >/dev/null 2>&1 && tailscale status >/dev/null 2>&1; then
  if tailscale serve status 2>/dev/null | grep -q ":${TS_PORT} "; then
    say "ℹ️   Tailscale Serve already uses port ${TS_PORT}: left untouched."
  else
    tailscale serve --bg --https="${TS_PORT}" "http://127.0.0.1:${PORT}" >/dev/null 2>&1 && say "✅  Tailscale Serve: https port ${TS_PORT} -> app"
  fi
  dns="$(tailscale status --json 2>/dev/null | grep -o '"DNSName": *"[^"]*"' | head -1 | sed 's/.*: *"//; s/\.\?"$//' || true)"
  [ -n "$dns" ] && LINK="https://${dns}:${TS_PORT}"
fi

# ------------------------------------------------------------------ 7. check + next steps
say ""
bash "$INSTALL_DIR/scripts/doctor.sh" || true

say ""
say "=============================================================================="
say "🎉  Hermes Bots is installed."
if [ -n "$LINK" ]; then
  say "    Open on your iPhone (Tailscale on):  $LINK"
  say "    Safari -> Share -> Add to Home Screen."
else
  say "    Local link: http://127.0.0.1:${PORT}"
  say "    For HTTPS on your iPhone install Tailscale (https://tailscale.com/download), then:"
  say "      tailscale serve --bg --https=${TS_PORT} http://127.0.0.1:${PORT}"
fi
say ""
say "    Now in the app:"
say "      1. Sign in with your Hermes login"
say "      2. Account -> KI-Anbieter & API-Keys: add your AI key"
say "      3. Create your bots (+). They get the research browser & pocket-page skill automatically;"
say "         pick the shopping bot in its menu -> Browser -> Einkauf"
say "      4. Optional voices: bash ${INSTALL_DIR}/scripts/install-voices.sh (local Piper)"
say "         or add an OpenAI TTS key in any bot's Voice menu for ChatGPT voices"
say ""
say "    Update later:  cd ${INSTALL_DIR} && bash scripts/update.sh"
say "    Check anytime: bash ${INSTALL_DIR}/scripts/doctor.sh"
say "=============================================================================="
