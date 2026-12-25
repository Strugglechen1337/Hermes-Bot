#!/usr/bin/env bash
# Offline test of update.sh with fake docker/curl: pinned and own browsers are updated, a bad image is rolled back.
# Usage: ./test-update.sh   (no containers are touched)
set -u
here="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/work"
cp "$here/update.sh" "$tmp/work/update.sh"
export STATE="$tmp/state" PATH="$tmp/bin:$PATH" HB_WAIT=0 HB_NOTIFY="$tmp/bin/push" HOME="$tmp"

# The fake keeps "what runs" per project; images are named old/new/bad, their date is in $STATE/date-<id>.
cat > "$tmp/bin/docker" <<'STUB'
#!/usr/bin/env bash
S="$STATE"; echo "$*" >> "$S/calls"
resolve() { case "$1" in *@sha256:*) echo "${1##*:}" ;; old|new|bad) echo "$1" ;; *) cat "$S/latest" ;; esac; }
case "$1" in
  pull) [ -f "$S/offline" ] && exit 1; cp "$S/remote" "$S/latest" ;;
  tag) case "$3" in *:latest) echo "$2" > "$S/latest" ;; esac ;;
  inspect) echo "${@: -1} ghcr.io/linuxserver/chromium" ;;
  image)
    [ "$2" = inspect ] || exit 0
    id="$(resolve "${@: -1}")"
    case "$4" in *RepoDigests*) echo "lscr.io/linuxserver/chromium@sha256:$id" ;; *Created*) cat "$S/date-$id" ;; *) echo "$id" ;; esac ;;
  compose)
    shift; project=shared; [ "$1" = -p ] && { project="$2"; shift 2; }
    file="$2"; shift 2
    case "$1" in
      ps) cat "$S/run-$project" ;;
      up) resolve "$(grep -m1 image: "$file" | awk '{print $2}')" > "$S/run-$project" ;;
      config) port=9223; desk=3000; [ "$project" = shared ] || { port=9225; desk=3020; }
        echo "{\"services\":{\"b\":{\"ports\":[{\"target\":9223,\"published\":\"$port\"},{\"target\":3000,\"published\":\"$desk\"}]},\"c\":{}}}" ;;
    esac ;;
esac
exit 0
STUB
cat > "$tmp/bin/curl" <<'STUB'
#!/usr/bin/env bash
project=shared; [[ "$*" =~ (9225|3020) ]] && project=hermes-browser-own-emma
if [ "$(cat "$STATE/run-$project")" = bad ] || [ "$(cat "$STATE/broken" 2>/dev/null)" = "$project-$(cat "$STATE/run-$project")" ]; then
  [[ "$*" == *"-w"* ]] && echo 500
  exit 22
fi
[[ "$*" == *"-w"* ]] && echo 401
exit 0
STUB
printf '#!/usr/bin/env bash\nexit 0\n' > "$tmp/bin/sleep"
printf '#!/usr/bin/env bash\necho "$*" >> "$STATE/push"\n' > "$tmp/bin/push"
chmod +x "$tmp/bin/"*

fail=0
run() { # $1 = new image, $2 = image line of the shared file
  rm -rf "$STATE"; mkdir "$STATE"
  echo old > "$STATE/latest"; echo "$1" > "$STATE/remote"
  echo 2026-01-01 > "$STATE/date-old"; echo 2026-02-01 > "$STATE/date-new"; echo 2026-02-01 > "$STATE/date-bad"
  echo old > "$STATE/run-shared"; echo old > "$STATE/run-hermes-browser-own-emma"
  printf 'services:\n  b:\n    image: %s\n  c:\n    image: alpine/socat:latest\n' "$2" > "$tmp/work/compose.yaml"
  printf 'services:\n  b:\n    image: ghcr.io/linuxserver/chromium@sha256:old\n' > "$tmp/work/compose.own-emma.yaml"
  [ -n "${3:-}" ] && eval "$3"
  out="$(bash "$tmp/work/update.sh" 2>&1)"; code=$?
}
check() { # $1 = name, rest = condition
  local name="$1"; shift
  if eval "$*"; then echo "PASS $name"; else echo "FAIL $name (exit $code)"; echo "$out"; fail=1; fi
}
shared() { cat "$STATE/run-shared"; }
emma() { cat "$STATE/run-hermes-browser-own-emma"; }
pin='ghcr.io/linuxserver/chromium@sha256:old'

run new "$pin"
check "pinned and own browser updated" '[ $code = 0 ] && [ "$(shared) $(emma)" = "new new" ] && grep -q "chromium@sha256:new" "$tmp/work/compose.yaml" && grep -q "alpine/socat:latest" "$tmp/work/compose.yaml" && [ ! -f "$STATE/push" ]'
run new lscr.io/linuxserver/chromium:latest
check "unpinned file updated" '[ $code = 0 ] && [ "$(shared)" = new ]'
run bad "$pin"
check "bad image rolled back, own browser untouched, user told" '[ $code = 1 ] && [ "$(shared) $(emma)" = "old old" ] && grep -q "sha256:old" "$tmp/work/compose.yaml" && grep -q "alte ist wieder aktiv" "$STATE/push"'
run bad lscr.io/linuxserver/chromium:latest
check "unpinned file rolled back" '[ $code = 1 ] && [ "$(shared)" = old ]'
run new "$pin" 'echo hermes-browser-own-emma-new > "$STATE/broken"'
check "only the failing browser goes back" '[ $code = 1 ] && [ "$(shared) $(emma)" = "new old" ]'
run old "$pin"
check "nothing to do, nothing restarted" '[ $code = 0 ] && ! grep -q " up " "$STATE/calls"'
run new "$pin" 'echo 2025-12-01 > "$STATE/date-new"'
check "never goes back to an older image" '[ $code = 0 ] && [ "$(shared)" = old ]'
run new "$pin" 'touch "$STATE/offline"'
check "no download, no change" '[ $code = 1 ] && [ "$(shared)" = old ] && [ -s "$STATE/push" ]'
exit $fail
