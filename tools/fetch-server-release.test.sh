#!/usr/bin/env bash
set -euo pipefail
SCRIPT="$(cd "$(dirname "$0")" && pwd)/fetch-server-release.sh"
TEST_ROOT="$(mktemp -d)"
trap 'rm -rf "$TEST_ROOT"' EXIT
# Load just the checks: never download releases, migrate a database or start services.
for function_name in env_value note check_google_service_account; do
  eval "$(sed -n "/^${function_name}() {/,/^}/p" "$SCRIPT")"
done
backend_dir="$TEST_ROOT/backend with spaces"
mkdir -p "$backend_dir"
dry_run=0

printf 'GUILDSYNC_GOOGLE_SERVICE_ACCOUNT_FILE=./guildsync-service-account.json\n' > "$backend_dir/.env"
check_google_service_account > "$TEST_ROOT/output"
[[ "$google_account_pending" == 1 ]]
grep -F "$backend_dir/guildsync-service-account.json" "$TEST_ROOT/output"
[[ ! -e "$backend_dir/guildsync-service-account.json" ]]

printf 'existing private credential fixture\n' > "$backend_dir/guildsync-service-account.json"
check_google_service_account > "$TEST_ROOT/output"
[[ "$google_account_pending" == 0 ]]
[[ "$(cat "$backend_dir/guildsync-service-account.json")" == 'existing private credential fixture' ]]
! grep -q 'existing private credential fixture' "$TEST_ROOT/output"

printf 'GUILDSYNC_GOOGLE_SERVICE_ACCOUNT_FILE="./custom key.json"\n' > "$backend_dir/.env"
check_google_service_account > "$TEST_ROOT/output"
[[ "$google_account_pending" == 1 ]]
grep -F "$backend_dir/custom key.json" "$TEST_ROOT/output"

printf 'GUILDSYNC_GOOGLE_SERVICE_ACCOUNT_JSON=private-inline-fixture\n' > "$backend_dir/.env"
check_google_service_account > "$TEST_ROOT/output"
[[ "$google_account_pending" == 0 ]]
! grep -q 'private-inline-fixture' "$TEST_ROOT/output"

printf 'GUILDSYNC_GOOGLE_SERVICE_ACCOUNT_FILE=%s\n' "$backend_dir/missing.json" > "$backend_dir/.env"
check_google_service_account > "$TEST_ROOT/output"
[[ "$google_account_pending" == 1 ]]
grep -F "$backend_dir/missing.json" "$TEST_ROOT/output"

# Installer-shell variables are not passed to the generated service units.
export GUILDSYNC_GOOGLE_SERVICE_ACCOUNT_JSON=installer-shell-only-secret
check_google_service_account > "$TEST_ROOT/output"
[[ "$google_account_pending" == 1 ]]
! grep -q 'installer-shell-only-secret' "$TEST_ROOT/output"
unset GUILDSYNC_GOOGLE_SERVICE_ACCOUNT_JSON

dry_run=1
check_google_service_account > "$TEST_ROOT/output"
[[ "$google_account_pending" == 0 ]]
grep -q 'dry-run' "$TEST_ROOT/output"
[[ ! -e "$backend_dir/missing.json" ]]
echo 'PASS: missing/custom/inline/existing service-account checks; existing keys unchanged; no credentials printed; dry run does not write.'
