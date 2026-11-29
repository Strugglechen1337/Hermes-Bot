#!/usr/bin/env bash
# Points one Hermes bot at a shared browser by setting `browser.cdp_url` in its config.yaml.
#
#   connect-bot.sh <profile|default> <shopping|research|PORT> [--dry-run]
#
#   shopping  = port 9223, the browser with saved logins (only ONE bot should use it)
#   research  = port 9224, read-only research browser (everyone else)
#
# A backup config.yaml.bak-<time> is written first. Environment: HERMES_HOME (default ~/.hermes).
set -euo pipefail

profile="${1:-}"
target="${2:-}"
dry=0
[ "${3:-}" = "--dry-run" ] && dry=1
HOME_DIR="${HERMES_HOME:-$HOME/.hermes}"

usage() { echo "usage: $0 <profile|default> <shopping|research|PORT> [--dry-run]"; exit 1; }
[ -n "$profile" ] && [ -n "$target" ] || usage
[[ "$profile" =~ ^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$ ]] || { echo "❌  invalid profile name"; exit 1; }

case "$target" in
  shopping) port="${HB_SHOP_CDP:-9223}" ;;
  research) port="${HB_RES_CDP:-9224}" ;;
  *[!0-9]*|"") usage ;;
  *) port="$target" ;;
esac
url="http://127.0.0.1:${port}"

if [ "$profile" = "default" ]; then file="$HOME_DIR/config.yaml"; else file="$HOME_DIR/profiles/$profile/config.yaml"; fi
[ -f "$file" ] || { echo "❌  $file not found (is the profile name right?)"; exit 1; }

tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
awk -v url="$url" '
  function flush() { if (inb && !done) { print ind "cdp_url: " url; done = 1 } }
  BEGIN { inb = 0; seen = 0; done = 0; ind = "  " }
  /^browser:[ \t]*$/ { print; inb = 1; seen = 1; next }
  inb && /^[^ \t#]/ { flush(); inb = 0 }
  inb && /^[ \t]+[A-Za-z_]/ {
    match($0, /^[ \t]+/); ind = substr($0, 1, RLENGTH)
    if ($0 ~ /^[ \t]+cdp_url[ \t]*:/) { print ind "cdp_url: " url; done = 1; next }
  }
  { print }
  END {
    flush()
    if (!seen) { print ""; print "browser:"; print "  cdp_url: " url }
  }
' "$file" > "$tmp"

if cmp -s "$file" "$tmp"; then
  echo "✅  $profile already uses $url"
  exit 0
fi
if [ "$dry" = "1" ]; then
  echo "--- would change $file:"; diff "$file" "$tmp" || true
  exit 0
fi
cp "$file" "$file.bak-$(date +%Y%m%d-%H%M%S)"
cat "$tmp" > "$file"
echo "✅  $profile -> $url (backup saved next to config.yaml). New chats use it."
