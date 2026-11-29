#!/usr/bin/env bash
# Fresh local databases only. backend/migrations/schema.sql is the single
# consolidated schema DDL, regenerated from the live DB (see AGENTS.md for the
# workflow). There are no per-change delta scripts and none may be added back.
# Existing data is never reset.
set -euo pipefail

if [[ "${PAYROLL_LOCAL_BOOTSTRAP:-}" != "1" ]]; then
  echo 'Refusing bootstrap: PAYROLL_LOCAL_BOOTSTRAP=1 is required.' >&2
  exit 1
fi
database=${MYSQL_DATABASE:-payroll_db}
migrations=${PAYROLL_MIGRATIONS_DIR:-/payroll-migrations}
export MYSQL_PWD=${MYSQL_ROOT_PASSWORD:?MYSQL_ROOT_PASSWORD is required}
mysql_cmd=(mysql --protocol=socket -uroot --database="$database")
table_count=$("${mysql_cmd[@]}" -N -e 'SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()')
if [[ "$table_count" != "0" ]]; then
  echo "Refusing bootstrap: $database already has tables; existing data is never reset." >&2
  exit 1
fi

schema="$migrations/schema.sql"
if [[ ! -f "$schema" ]]; then
  echo "Refusing bootstrap: $schema not found." >&2
  exit 1
fi
echo 'Local bootstrap: applying schema.sql'
"${mysql_cmd[@]}" < "$schema"
