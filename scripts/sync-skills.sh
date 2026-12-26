#!/usr/bin/env bash
set -euo pipefail

# Ensures Hermes Bots helper scripts in bin/ are executable and syncs the
# bundled pocket-page skill into ~/.hermes/skills/pocket-page (and existing
# bot profiles that already have a skills/pocket-page folder).

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="${HERMES_BOTS_DIR:-$(cd "$SCRIPT_DIR/.." && pwd)}"
HERMES_HOME="${HERMES_HOME:-$HOME/.hermes}"

# 1. Ensure bot CLI helpers are executable
for tool in publish-page publish-feed send-push ask-approval find-login stt-worker.py; do
  if [ -f "$APP_DIR/bin/$tool" ]; then
    chmod 750 "$APP_DIR/bin/$tool" 2>/dev/null || chmod +x "$APP_DIR/bin/$tool" 2>/dev/null || true
  fi
done

# 2. Sync pocket-page skill into Hermes (if ~/.hermes exists)
TEMPLATE="$APP_DIR/skills/pocket-page/SKILL.md"
if [ -f "$TEMPLATE" ] && [ -d "$HERMES_HOME" ]; then
  rendered="$(sed "s|__INSTALL_DIR__|${APP_DIR}|g" "$TEMPLATE")"

  install_one() {
    local dst="$1"
    mkdir -p "$(dirname "$dst")"
    if [ -f "$dst" ] && [ ! -f "${dst}.bak-prev" ]; then
      cp -p "$dst" "${dst}.bak-prev" 2>/dev/null || true
    fi
    printf '%s\n' "$rendered" > "$dst"
  }

  install_one "$HERMES_HOME/skills/pocket-page/SKILL.md"
  if [ -d "$HERMES_HOME/profiles" ]; then
    for prof_dir in "$HERMES_HOME/profiles"/*; do
      [ -d "$prof_dir" ] || continue
      install_one "$prof_dir/skills/pocket-page/SKILL.md"
    done
  fi
  echo "✅  Synced pocket-page skill and bot helpers (${APP_DIR}/bin/*)"
fi
