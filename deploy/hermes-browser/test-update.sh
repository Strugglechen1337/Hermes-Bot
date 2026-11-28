#!/usr/bin/env bash
# Offline test of update.sh with fake docker/curl: a bad new image must be rolled back, a good one kept.
# Usage: ./test-update.sh   (no containers are touched)
set -u
here="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/state" "$tmp/work"
cp "$here/update.sh" "$tmp/work/update.sh"
chmod +x "$tmp/work/update.sh"

cat > "$tmp/bin/docker" <<'STUB'
#!/usr/bin/env bash
S="$STATE"
if [ "$1" = "image" ] && [ "$2" = "inspect" ]; then cat "$S/img"
elif [ "$1" = "compose" ] && [ "$2" = "pull" ]; then cp "$S/remote" "$S/img"   # :latest moves to the new image
elif [ "$1" = "tag" ]; then
  if [ "$2" = "hermes-browser-previous" ]; then cp "$S/prev" "$S/img"; else cp "$S/img" "$S/prev"; fi
fi
exit 0
STUB
cat > "$tmp/bin/curl" <<'STUB'
#!/usr/bin/env bash
if [ "$(cat "$STATE/img")" = "bad" ]; then
  [[ "$*" == *"-w"* ]] && echo 500
  exit 22
fi
[[ "$*" == *"-w"* ]] && echo 401
exit 0
STUB
cat > "$tmp/bin/sleep" <<'STUB'
#!/usr/bin/env bash
exit 0
STUB
chmod +x "$tmp/bin/"*

run() { # $1 = remote image content
  echo "old" > "$tmp/state/img"; echo "$1" > "$tmp/state/remote"; rm -f "$tmp/state/prev"
  STATE="$tmp/state" PATH="$tmp/bin:$PATH" HB_WAIT=0 bash "$tmp/work/update.sh" 2>&1
}

fail=0
out="$(run bad)"
echo "$out" | grep -q "rollback ok" && [ "$(cat "$tmp/state/img")" = "old" ] && echo "PASS bad image rolled back" || { echo "FAIL rollback"; echo "$out"; fail=1; }
out="$(run good)"
echo "$out" | grep -q "update ok" && [ "$(cat "$tmp/state/img")" = "good" ] && echo "PASS good image kept" || { echo "FAIL good update"; echo "$out"; fail=1; }
exit $fail
