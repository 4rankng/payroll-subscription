#!/usr/bin/env bash
# Exercise an empty MySQL instance; never connect to an existing local or
# production database. Requires Docker and uses no published ports.
set -euo pipefail
backend_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
container="payroll-bootstrap-test-$$"
cleanup() { docker rm -fv "$container" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run -d --name "$container" --platform linux/amd64 \
  -e MYSQL_ROOT_PASSWORD=bootstrap-test-only \
  -e MYSQL_DATABASE=payroll_bootstrap_test \
  -e PAYROLL_LOCAL_BOOTSTRAP=1 \
  -v "$backend_dir/scripts/init-local-db.sh:/docker-entrypoint-initdb.d/00-init-local-db.sh:ro" \
  -v "$backend_dir/migrations:/payroll-migrations:ro" \
  mysql:8.0 >/dev/null

ready=false
for ((attempt=0; attempt<120; attempt++)); do
  if docker logs "$container" 2>&1 | grep -q 'MySQL init process done'; then
    ready=true
    break
  fi
  if [[ $(docker inspect --format '{{.State.Running}}' "$container") != true ]]; then
    docker logs "$container"
    exit 1
  fi
  sleep 1
done
if [[ "$ready" != true ]]; then
  docker logs "$container"
  echo 'Timed out bootstrapping the isolated MySQL instance.' >&2
  exit 1
fi

query() {
  docker exec -e MYSQL_PWD=bootstrap-test-only "$container" \
    mysql -uroot -N payroll_bootstrap_test -e "$1"
}
# Wait for the final server after MySQL's temporary initialization server exits.
for ((attempt=0; attempt<30; attempt++)); do
  if query 'SELECT 1' >/dev/null 2>&1; then break; fi
  sleep 1
done

# Fresh bootstrap applies the single schema DDL exactly as committed.
expected_tables=$(grep -c 'CREATE TABLE' "$backend_dir/migrations/schema.sql")
[[ "$expected_tables" -gt 0 ]]
[[ $(query 'SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()') == "$expected_tables" ]]
[[ $(query "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'users'") == 1 ]]

# A restart/re-run must not reset populated schemas.
if docker exec "$container" /docker-entrypoint-initdb.d/00-init-local-db.sh 2>/dev/null; then
  echo 'Bootstrap unexpectedly accepted a non-empty database.' >&2
  exit 1
fi
if docker exec -e PAYROLL_LOCAL_BOOTSTRAP=0 "$container" /docker-entrypoint-initdb.d/00-init-local-db.sh 2>/dev/null; then
  echo 'Bootstrap unexpectedly accepted a missing local-only guard.' >&2
  exit 1
fi
echo "PASS: fresh schema applied ($expected_tables tables) and existing-database guards hold."
