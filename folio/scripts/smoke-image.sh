#!/bin/sh
# Image smoke test (PLAN 16.4, 18.3 acceptance). Runs the image as docker-compose.yml does (read-only, a tmpfs
# /tmp, no capabilities) on a new volume, and checks:
#   /healthz answers and / sends a new site to /install;
#   the setup code in the log is the one `folio setup-code` prints;
#   the wizard completes with curl (form posts with their tokens) and signs the administrator in;
#   logout, login with the right password, a wrong password refused, logout again;
#   SIGTERM stops the container cleanly within 20 s;
#   after a restart the site is still installed, the setup code is gone and the administrator logs in.
# Pages, uploads and the bundled plugins join this check with the phases that build them.
#
#   scripts/smoke-image.sh <image>        for example scripts/smoke-image.sh folio:ci
#
# Needs docker and curl. Exits 0 when every check passes.
set -eu

image=${1:?usage: smoke-image.sh <image>}
run_id="folio-smoke-$$"
name=$run_id
volume=$run_id
tmp=$(mktemp -d)
jar="$tmp/cookies.txt"
base=""

admin_login=smoke
admin_email=smoke@example.com
admin_password=birch-brook-smoke-2026

say() {
  echo "smoke-image: $*"
}

fail() {
  echo "smoke-image: FAILED: $*" >&2
  exit 1
}

cleanup() {
  status=$?
  if [ "$status" -ne 0 ] && docker container inspect "$name" >/dev/null 2>&1; then
    echo "smoke-image: last lines of the container log:" >&2
    docker logs --tail 40 "$name" >&2 2>&1 || true
  fi
  docker rm -f "$name" >/dev/null 2>&1 || true
  docker volume rm "$volume" >/dev/null 2>&1 || true
  rm -rf "$tmp"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# curl for the container only: never through a proxy, never longer than 15 s.
http() {
  curl --silent --show-error --noproxy '*' --max-time 15 "$@"
}

# The status code of a request; the body goes to $tmp/body.
status_of() {
  http -o "$tmp/body" -w '%{http_code}' "$@"
}

# expect_redirect <status> <absolute target> <curl arguments...>: fails unless the request redirects there.
expect_redirect() {
  want="$1 $2"
  shift 2
  got=$(http -o "$tmp/body" -w '%{http_code} %{redirect_url}' "$@") || true
  [ "$got" = "$want" ] || fail "$* answered '$got', expected '$want'"
}

# The value of the hidden _token field in $tmp/body.
form_token() {
  sed -n 's/.*name="_token" value="\([^"]*\)".*/\1/p' "$tmp/body" | head -n 1
}

# The host port docker gave the container's 8070; it changes when the container restarts.
find_base() {
  hostport=$(docker port "$name" 8070/tcp | head -n 1)
  [ -n "$hostport" ] || fail "port 8070 is not published"
  base="http://$hostport"
}

wait_healthy() {
  i=0
  while [ "$i" -lt 60 ]; do
    if http -o /dev/null --fail "$base/healthz" 2>/dev/null; then
      return 0
    fi
    [ "$(docker container inspect -f '{{.State.Running}}' "$name")" = true ] || fail "the container stopped while starting"
    sleep 1
    i=$((i + 1))
  done
  fail "$base/healthz did not answer within 60 s"
}

# POST /api/v1/auth/login with JSON; prints the status code.
api_login() {
  status_of -c "$jar" -b "$jar" -H "Origin: $base" -H 'Content-Type: application/json' \
    --data "{\"login\":\"$1\",\"password\":\"$2\"}" "$base/api/v1/auth/login"
}

# The CSRF token of the session in the cookie jar (GET /api/v1/session).
csrf_token() {
  http -b "$jar" "$base/api/v1/session" | sed -n 's/.*"csrf":"\([^"]*\)".*/\1/p'
}

api_logout() {
  csrf=$(csrf_token)
  [ -n "$csrf" ] || fail "no session to log out of"
  code=$(status_of -c "$jar" -b "$jar" -X POST -H "Origin: $base" -H "X-Folio-CSRF: $csrf" "$base/api/v1/auth/logout")
  [ "$code" = 204 ] || fail "logout answered $code"
  http -b "$jar" "$base/api/v1/session" | grep -q '"user":null' || fail "the session still has a user after logout"
}

# docker stop sends SIGTERM; the server must exit 0 within the 20 s compose gives it.
stop_cleanly() {
  started=$(date +%s)
  docker stop -t 20 "$name" >/dev/null
  took=$(($(date +%s) - started))
  code=$(docker container inspect -f '{{.State.ExitCode}}' "$name")
  [ "$code" = 0 ] || fail "the container exited with $code after SIGTERM"
  [ "$took" -lt 20 ] || fail "the container took $took s to stop"
  say "SIGTERM: clean exit in $took s"
}

# --- First start -------------------------------------------------------------------------------------------------

say "starting $image"
docker volume create "$volume" >/dev/null
docker run -d --name "$name" --init --read-only --tmpfs /tmp --cap-drop ALL \
  --security-opt no-new-privileges:true -v "$volume:/data" -p 127.0.0.1::8070 "$image" >/dev/null
find_base
wait_healthy
say "/healthz answers at $base"

expect_redirect 302 "$base/install" "$base/"

code=$(docker logs "$name" 2>&1 | sed -n 's/.*enter the setup code: \([0-9A-Z]\{4\}-[0-9A-Z]\{4\}-[0-9A-Z]\{2\}\).*/\1/p' | tail -n 1)
[ -n "$code" ] || fail "no setup code in the log"
cli_code=$(docker exec "$name" folio setup-code)
[ "$cli_code" = "$code" ] || fail "folio setup-code printed '$cli_code', the log says '$code'"
say "setup code read from the log and the CLI"

# --- The wizard --------------------------------------------------------------------------------------------------

[ "$(status_of -c "$jar" -b "$jar" "$base/install")" = 200 ] || fail "/install did not answer 200"
token=$(form_token)
[ -n "$token" ] || fail "no form token on /install"
expect_redirect 303 "$base/install/site?lang=en" -c "$jar" -b "$jar" -H "Origin: $base" \
  --data-urlencode "_token=$token" --data-urlencode "lang=en" --data-urlencode "code=$code" "$base/install"

[ "$(status_of -c "$jar" -b "$jar" "$base/install/site?lang=en")" = 200 ] || fail "/install/site did not answer 200"
token=$(form_token)
[ -n "$token" ] || fail "no form token on /install/site"
expect_redirect 303 "$base/admin/" -c "$jar" -b "$jar" -H "Origin: $base" \
  --data-urlencode "_token=$token" --data-urlencode "lang=en" \
  --data-urlencode "siteTitle=Birch & Brook" --data-urlencode "tagline=" --data-urlencode "language=en" \
  --data-urlencode "timezone=UTC" --data-urlencode "login=$admin_login" --data-urlencode "email=$admin_email" \
  --data-urlencode "displayName=Sam" --data-urlencode "password=$admin_password" --data-urlencode "start=blank" \
  "$base/install/site"
http -b "$jar" "$base/api/v1/session" | grep -q "\"login\":\"$admin_login\"" || fail "the wizard did not sign the administrator in"
say "wizard done, administrator signed in"

[ "$(status_of "$base/install")" = 404 ] || fail "/install still answers after install"

# --- Logout and login --------------------------------------------------------------------------------------------

api_logout
[ "$(api_login "$admin_login" not-the-password-2026)" = 401 ] || fail "a wrong password was not refused with 401"
[ "$(api_login "$admin_login" "$admin_password")" = 200 ] || fail "login answered $(cat "$tmp/body")"
grep -q "\"login\":\"$admin_login\"" "$tmp/body" || fail "login did not return the administrator"
api_logout
say "logout, wrong password refused, login, logout"

# --- Restart -----------------------------------------------------------------------------------------------------

stop_cleanly
docker start "$name" >/dev/null
find_base
wait_healthy
http "$base/api/v1/install/status" | grep -q '"installed":true' || fail "the site is not installed after a restart"
[ "$(status_of "$base/install")" = 404 ] || fail "/install answers after a restart"
if docker exec "$name" folio setup-code >/dev/null 2>&1; then
  fail "folio setup-code still prints a code after install"
fi
docker exec "$name" sh -c 'test ! -e /data/setup-code.txt' || fail "/data/setup-code.txt is still there"
rm -f "$jar"
[ "$(api_login "$admin_email" "$admin_password")" = 200 ] || fail "the administrator cannot log in after a restart: $(cat "$tmp/body")"
api_logout
say "restarted: still installed, the administrator logs in"

stop_cleanly
say "passed"
