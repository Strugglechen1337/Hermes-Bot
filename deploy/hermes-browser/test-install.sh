#!/usr/bin/env bash
# Offline test of install.sh (dry run) and connect-bot.sh. Touches nothing outside a temp folder.
# Usage: ./test-install.sh
set -u
here="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
fail=0
check() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; fail=1; fi; }

# ---- install.sh (dry run)
HB_DRY_RUN=1 HERMES_BROWSER_DIR="$tmp/hb" HB_SYSTEMD_DIR="$tmp/systemd" bash "$here/install.sh" >"$tmp/out1.txt" 2>&1
check "install: compose and scripts copied" '[ -f "$tmp/hb/compose.yaml" ] && [ -x "$tmp/hb/update.sh" ] && [ -x "$tmp/hb/connect-bot.sh" ]'
check "install: .env has user and a 24 char password" 'grep -q "^CUSTOM_USER=bots" "$tmp/hb/.env" && [ "$(grep "^PASSWORD=" "$tmp/hb/.env" | cut -d= -f2 | wc -c)" -ge 25 ]'
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) echo "SKIP install: .env mode (Windows file system has no Unix modes)" ;;
  *) check "install: .env is private (600)" '[ "$(stat -c %a "$tmp/hb/.env" 2>/dev/null || stat -f %Lp "$tmp/hb/.env")" = "600" ]' ;;
esac
check "install: four systemd units copied" '[ "$(ls "$tmp/systemd" | wc -l)" -eq 4 ]'
pw1="$(grep "^PASSWORD=" "$tmp/hb/.env")"
HB_DRY_RUN=1 HERMES_BROWSER_DIR="$tmp/hb" HB_SYSTEMD_DIR="$tmp/systemd" bash "$here/install.sh" >"$tmp/out2.txt" 2>&1
check "install: second run keeps the password" '[ "$pw1" = "$(grep "^PASSWORD=" "$tmp/hb/.env")" ]'

# ---- connect-bot.sh
home="$tmp/hermes"
mkdir -p "$home/profiles/a" "$home/profiles/b" "$home/profiles/c"
printf 'model: x\n' > "$home/profiles/a/config.yaml"
printf 'model: x\nbrowser:\n  cdp_url: http://127.0.0.1:9999\n  other: 1\nagent:\n  y: 2\n' > "$home/profiles/b/config.yaml"
printf 'browser:\n  headless: true\nagent:\n  y: 2\n' > "$home/profiles/c/config.yaml"
export HERMES_HOME="$home"
bash "$here/connect-bot.sh" a shopping >/dev/null 2>&1
bash "$here/connect-bot.sh" b research >/dev/null 2>&1
bash "$here/connect-bot.sh" c research >/dev/null 2>&1
check "connect: adds a browser block when missing" 'grep -q "cdp_url: http://127.0.0.1:9223" "$home/profiles/a/config.yaml" && grep -q "^browser:" "$home/profiles/a/config.yaml"'
check "connect: replaces an existing cdp_url, keeps other keys" 'grep -q "cdp_url: http://127.0.0.1:9224" "$home/profiles/b/config.yaml" && ! grep -q 9999 "$home/profiles/b/config.yaml" && grep -q "other: 1" "$home/profiles/b/config.yaml" && grep -q "y: 2" "$home/profiles/b/config.yaml"'
check "connect: adds cdp_url into an existing browser block" 'grep -q "headless: true" "$home/profiles/c/config.yaml" && grep -q "cdp_url: http://127.0.0.1:9224" "$home/profiles/c/config.yaml" && grep -q "y: 2" "$home/profiles/c/config.yaml"'
check "connect: backups are written" '[ "$(ls "$home/profiles/b" | grep -c "config.yaml.bak-")" -ge 1 ]'
bash "$here/connect-bot.sh" b research 2>&1 | grep -q "already uses"
check "connect: running twice changes nothing" '[ $? -eq 0 ] && [ "$(ls "$home/profiles/b" | grep -c "config.yaml.bak-")" -eq 1 ]'
bash "$here/connect-bot.sh" "../etc" research >/dev/null 2>&1
check "connect: refuses unsafe profile names" '[ $? -ne 0 ]'
exit $fail
