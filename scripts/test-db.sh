#!/usr/bin/env bash
# Builds a fresh database from every migration and runs every SQL test against it.
# Needs a plain Postgres 15+ you can throw away (not your Supabase project), for example:
#   DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npm run test:db
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to a disposable Postgres database}"
cd "$(dirname "$0")/.."

psql() { command psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 "$@"; }

psql -c 'drop database if exists laundry_test' -c 'create database laundry_test'
# The same server, database laundry_test (keeps any ?options at the end).
base="${DATABASE_URL%%\?*}"
options="${DATABASE_URL#"$base"}"
TEST_URL="${base%/*}/laundry_test${options}"
run() { PGOPTIONS="-c client_min_messages=warning" command psql "$TEST_URL" -X -q -v ON_ERROR_STOP=1 "$@" >/dev/null; }

run -f supabase/tests/setup/supabase_stub.sql 2>/dev/null || { echo "The Supabase stub failed"; exit 1; }
for file in supabase/migrations/*.sql; do
  run -f "$file"
done
echo "Migrations applied."

failed=0
for file in supabase/tests/*.sql; do
  if run -f "$file" 2>/tmp/laundry-test-error.txt; then
    echo "ok   $file"
  else
    echo "FAIL $file"; grep -v WARNING /tmp/laundry-test-error.txt | head -5
    failed=1
  fi
done
exit $failed
