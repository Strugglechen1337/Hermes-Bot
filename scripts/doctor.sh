#!/usr/bin/env bash
# Checks a Hermes Bots installation and prints one line per check. Exit code 1 if something is broken.
#   bash scripts/doctor.sh          (run it from the install folder or anywhere)
# Environment: HERMES_BOTS_DIR (default ~/hermes-bots), HERMES_BROWSER_DIR (default ~/hermes-browser),
#              HERMES_BOTS_SERVICE, TS_HTTPS_PORT, HB_SHOP_CDP / HB_RES_CDP (ports).
set -u

APP_DIR="${HERMES_BOTS_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
BROWSER_DIR="${HERMES_BROWSER_DIR:-$HOME/hermes-browser}"
SERVICE="${HERMES_BOTS_SERVICE:-hermes-bots.service}"
TS_PORT="${TS_HTTPS_PORT:-8444}"
SHOP="${HB_SHOP_CDP:-9223}"
RES="${HB_RES_CDP:-9224}"
bad=0

ok()   { printf '  ✅  %s\n' "$*"; }
warn() { printf '  ⚠️   %s\n' "$*"; }
err()  { printf '  ❌  %s\n' "$*"; bad=1; }
env_value() { grep -E "^$1=" "$2" 2>/dev/null | head -1 | cut -d= -f2-; }

echo "Hermes Bots check"

# app
PORT="$(env_value PORT "$APP_DIR/.env")"; PORT="${PORT:-9135}"
BASE="$(env_value HERMES_BASE_URL "$APP_DIR/.env")"; BASE="${BASE:-http://127.0.0.1:9130}"
code="$(curl -s -o /dev/null -m 3 -w '%{http_code}' "http://127.0.0.1:${PORT}/" 2>/dev/null || true)"
if [ "$code" = "200" ]; then ok "App answers on 127.0.0.1:${PORT}"; else err "App does not answer on 127.0.0.1:${PORT} (code ${code:-none}). Check: journalctl --user -u ${SERVICE} -n 30"; fi
if command -v systemctl >/dev/null 2>&1; then
  for svc in "$SERVICE" hermes-pocket.service; do
    if systemctl --user is-active "$svc" >/dev/null 2>&1; then ok "Service $svc is active"; break; fi
  done
fi
if [ -f "$APP_DIR/server/version.ts" ]; then ok "Version $(sed -n 's/.*APP_VERSION = "\(.*\)".*/\1/p' "$APP_DIR/server/version.ts")"; fi

# hermes
hc="$(curl -s -o /dev/null -m 3 -w '%{http_code}' "$BASE/api/auth/me" 2>/dev/null || true)"
case "$hc" in 200|401|403) ok "Hermes answers at $BASE" ;; *) err "Hermes does not answer at $BASE (set HERMES_BASE_URL in $APP_DIR/.env)" ;; esac
[ -d "$HOME/.hermes" ] && ok "Hermes folder found ($(ls "$HOME/.hermes/profiles" 2>/dev/null | wc -l | tr -d ' ') bots)" || warn "No ~/.hermes folder (set HERMES_HOME in the app's environment if it lives elsewhere)"
if [ -x "$APP_DIR/bin/publish-page" ] && [ -x "$APP_DIR/bin/publish-feed" ] && [ -x "$APP_DIR/bin/send-push" ] \
  && [ -x "$APP_DIR/bin/ask-approval" ] && [ -x "$APP_DIR/bin/find-login" ]; then
  ok "Bot helper tools ready (publish-page, publish-feed, send-push, ask-approval, find-login)"
else
  warn "Bot helper tools not executable yet: bash $APP_DIR/scripts/sync-skills.sh"
fi
[ -f "$HOME/.hermes/skills/pocket-page/SKILL.md" ] && ok "pocket-page briefing skill installed" || warn "pocket-page skill missing: bash $APP_DIR/scripts/sync-skills.sh"

# browsers
if [ -d "$BROWSER_DIR" ]; then
  for pair in "shopping:$SHOP" "research:$RES"; do
    name="${pair%%:*}"; p="${pair##*:}"
    if curl -fs -m 3 "http://127.0.0.1:${p}/json/version" >/dev/null 2>&1; then ok "Browser '$name' answers on ${p}"; else err "Browser '$name' does not answer on ${p} (cd $BROWSER_DIR && docker compose ps)"; fi
  done
  [ "$(stat -c %a "$BROWSER_DIR/.env" 2>/dev/null || stat -f %Lp "$BROWSER_DIR/.env" 2>/dev/null)" = "600" ] && ok "Browser login file is private (600)" || warn "$BROWSER_DIR/.env should have mode 600"
  if command -v systemctl >/dev/null 2>&1; then
    n="$(systemctl --user list-timers --no-pager 2>/dev/null | grep -c 'hermes-browser' || true)"
    [ "${n:-0}" -ge 2 ] && ok "Browser update + backup timers active" || warn "Browser timers not active (re-run deploy/hermes-browser/install.sh)"
  fi
else
  warn "Bot browsers not installed (optional): bash $APP_DIR/deploy/hermes-browser/install.sh"
fi

# tailscale
if command -v tailscale >/dev/null 2>&1 && tailscale status >/dev/null 2>&1; then
  if tailscale serve status 2>/dev/null | grep -q ":${TS_PORT} "; then ok "Tailscale Serve publishes the app on port ${TS_PORT}"; else warn "Tailscale Serve is not set up: tailscale serve --bg --https=${TS_PORT} http://127.0.0.1:${PORT}"; fi
else
  warn "Tailscale not running: install it for private HTTPS (needed for the iPhone home-screen app)"
fi

[ "$bad" = "0" ] && echo "All good." || echo "Some checks failed (see above)."
exit "$bad"
