#!/usr/bin/env bash
# Re-runnable HTTP checks for the login hardening items, against a release binary.
# Uses a throwaway HOME, a separate port, and a fake admin key. Removes its data on exit.
# Usage: scripts/security/login_hardening_http.sh [path/to/exoroute]
set -uo pipefail
BIN="${1:-$(dirname "$0")/../../target/release/exoroute}"
TMP="$(mktemp -d)"
PORT="${EXOROUTE_TEST_PORT:-18686}"
ADMIN_KEY="fake-bootstrap-key-for-local-checks-only"
PASS=0; FAIL=0
cleanup() { [[ -n "${PID:-}" ]] && kill "$PID" 2>/dev/null; wait "${PID:-}" 2>/dev/null; rm -rf "$TMP"; }
trap cleanup EXIT

check() { # name expected actual
  if [[ "$2" == "$3" ]]; then PASS=$((PASS+1)); echo "PASS $1 ($3)"; else FAIL=$((FAIL+1)); echo "FAIL $1 expected=$2 actual=$3"; fi
}
status() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

HOME="$TMP/home" EXOROUTE_DATA_DIR="$TMP/data" EXOROUTE_PORT="$PORT" EXOROUTE_ADMIN_KEY="$ADMIN_KEY" \
  "$BIN" >"$TMP/server.log" 2>&1 &
PID=$!
for _ in $(seq 1 60); do [[ "$(status "http://127.0.0.1:$PORT/health")" == "200" ]] && break; sleep 0.5; done
B="http://127.0.0.1:$PORT"
LOGIN="$B/api/v1/admin/auth/login"
JSON='{"password":"wrong-password-for-checks"}'

# Item 18: Host allowlist
check "18 loopback Host allowed" 200 "$(curl -s -o /dev/null -w '%{http_code}' -H 'Host: localhost:'"$PORT" "$B/health")"
check "18 foreign Host refused" 421 "$(curl -s -o /dev/null -w '%{http_code}' -H 'Host: rebind.example.net' "$B/health")"

# Valid login still works: the bootstrap key is accepted as the admin password.
valid_code="$(curl -s -o "$TMP/login.json" -w '%{http_code}' -H 'Content-Type: application/json' -H 'Origin: http://127.0.0.1:'"$PORT" -d '{"password":"'"$ADMIN_KEY"'"}' "$LOGIN")"
check "valid admin login accepted (200, or 403 password change required)" "yes" "$([[ "$valid_code" == 200 || "$valid_code" == 403 ]] && echo yes || echo "no:$valid_code")"

# Item 9: cross-site and non-JSON login
check "9 cross-site origin refused" 403 "$(curl -s -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' -H 'Origin: https://evil.example' -d "$JSON" "$LOGIN")"
check "9 text/plain login refused" 415 "$(curl -s -o /dev/null -w '%{http_code}' -H 'Content-Type: text/plain' -H 'Origin: http://127.0.0.1:'"$PORT" -d "$JSON" "$LOGIN")"

# Item 7: login rate limit, 5 wrong guesses then 429
codes=""
for _ in 1 2 3 4 5 6; do
  codes="$codes $(curl -s -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' -H 'Origin: http://127.0.0.1:'"$PORT" -d "$JSON" "$LOGIN")"
done
# The valid login above spends one attempt of the same window, so the burst
# ends in 429 earlier than six requests; no wrong guess may succeed.
last="${codes##* }"
check "7 wrong guesses end in 429 and none succeed" "429" "$last"
check "7 no wrong guess returned 200" 0 "$(grep -c ' 200' <<<"$codes")"

# Item 9: refusals are logged once per interval, and the guessed secret never appears in the log
check "9 one refusal log line for the burst" 1 "$(grep -c 'admin credential request refused' "$TMP/server.log")"
check "9 guessed password absent from log" 0 "$(grep -c 'wrong-password-for-checks' "$TMP/server.log")"

# Item 10: CSP on dashboard
check "10 dashboard CSP header" 1 "$(curl -sI "$B/" | grep -ci '^content-security-policy:')"

echo "RESULT pass=$PASS fail=$FAIL"
[[ "$FAIL" -eq 0 ]]
