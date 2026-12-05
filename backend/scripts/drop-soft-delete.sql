-- drop-soft-delete.sql — one-off production migration (NOT idempotent, run once).
--
-- Decision: hard delete replaces soft delete (D16, purge-first). This script
-- permanently removes every soft-deleted row (and rows orphaned by those
-- removals along identity foreign keys), then drops the deleted_at columns
-- and rebuilds the indexes that embedded them.
--
-- Apply route (repo's one-off SQL mechanism, same as
-- scripts/backfill_wallet_bulk_receivable.sql):
--   1. `make backup` — OneDrive snapshot before touching prod.
--   2. Apply over SSH to the prod mysql container:
--      ssh root@pay.tingtingsoft.vn \
--        'docker exec -i <prod-mysql> sh -c "mysql -u<user> -p<pass> <db>"' \
--        < scripts/drop-soft-delete.sql
--   3. `make deploy` restarts containers on the new schema-aware code.
--
-- Data gate (local restore of backup payroll_mysql_backup_2026-12-01_100643,
-- checked before this script was written):
--   timesheets 1740, project_employees 158, employees 51, users 48,
--   ledger_entries 13, projects 9, payrates 5, transactions 4,
--   project_users 3, timesheet_edit_requests 3, settings 2, loans 1,
--   accounts/ad_banners/employee_users/lenders/settlements 0,
--   employee_view_hidden: table does not exist in prod (excluded below;
--   migrations/schema.sql still drops its column for fresh boots).
--
-- Semantics:
--   * Identity edges are cleaned (rows that exist only through their parent):
--     employee_users, project_employees, project_users, payrates(project),
--     timesheet_edit_requests(timesheet), timesheets(employee/project/payrate/
--     request), settlements(transaction), ledger_entries(settlement/
--     transaction), transactions(loan/reversal), loans(lender),
--     employees(user link), accounts(parent).
--   * Creator/actor references (created_by, granted_by, approved_by,
--     requested_by, rejected_by, reversed creator refs) are intentionally NOT
--     cascaded — history keeps pointing at a purged actor id, same as it
--     already does for hard-deleted rows elsewhere.
--   * Preflight duplicate checks must return zero rows, or STOP: the unique
--     rebuilds in phase 3 would fail (the old (col, deleted_at) uniques
--     tolerated duplicates that plain uniques do not).

-- ─── Phase 0: preflight (each must return no rows; inspect before phase 1) ──
SELECT 'PREFLIGHT duplicate live employee emails' AS check_name, fullname, email, COUNT(*) AS c
  FROM employees WHERE deleted_at IS NULL AND email IS NOT NULL AND email <> ''
  GROUP BY fullname, email HAVING c > 1;
SELECT 'PREFLIGHT duplicate live employee cccd' AS check_name, fullname, cccd, COUNT(*) AS c
  FROM employees WHERE deleted_at IS NULL AND cccd IS NOT NULL AND cccd <> ''
  GROUP BY fullname, cccd HAVING c > 1;
SELECT 'PREFLIGHT duplicate live user cccd' AS check_name, username, cccd, COUNT(*) AS c
  FROM users WHERE deleted_at IS NULL AND cccd IS NOT NULL AND cccd <> ''
  GROUP BY username, cccd HAVING c > 1;
SELECT 'PREFLIGHT duplicate live user mobile' AS check_name, username, mobile, COUNT(*) AS c
  FROM users WHERE deleted_at IS NULL AND mobile IS NOT NULL AND mobile <> ''
  GROUP BY username, mobile HAVING c > 1;
SELECT 'PREFLIGHT duplicate live payrate from_date' AS check_name, project_id, from_date, COUNT(*) AS c
  FROM payrates WHERE deleted_at IS NULL
  GROUP BY project_id, from_date HAVING c > 1;

-- ─── Phase 1: purge soft-deleted rows (children before parents) ─────────────
SET FOREIGN_KEY_CHECKS = 0;

DELETE FROM timesheet_edit_requests WHERE deleted_at IS NOT NULL;
DELETE FROM timesheets               WHERE deleted_at IS NOT NULL;
DELETE FROM ledger_entries           WHERE deleted_at IS NOT NULL;
DELETE FROM settlements              WHERE deleted_at IS NOT NULL;
DELETE FROM payrates                 WHERE deleted_at IS NOT NULL;
DELETE FROM project_employees        WHERE deleted_at IS NOT NULL;
DELETE FROM project_users            WHERE deleted_at IS NOT NULL;
DELETE FROM employee_users           WHERE deleted_at IS NOT NULL;
DELETE FROM ad_banners               WHERE deleted_at IS NOT NULL;
DELETE FROM projects                 WHERE deleted_at IS NOT NULL;
DELETE FROM transactions             WHERE deleted_at IS NOT NULL;
DELETE FROM loans                    WHERE deleted_at IS NOT NULL;
DELETE FROM employees                WHERE deleted_at IS NOT NULL;
DELETE FROM accounts                 WHERE deleted_at IS NOT NULL;
DELETE FROM lenders                  WHERE deleted_at IS NOT NULL;
DELETE FROM settings                 WHERE deleted_at IS NOT NULL;
DELETE FROM users                    WHERE deleted_at IS NOT NULL;

-- ─── Phase 2: remove rows orphaned by phase 1 along identity edges ──────────
DELETE FROM timesheet_edit_requests WHERE timesheet_id IS NOT NULL
  AND timesheet_id NOT IN (SELECT id FROM timesheets);
DELETE FROM timesheets WHERE employee_id IS NOT NULL AND employee_id NOT IN (SELECT id FROM employees);
DELETE FROM timesheets WHERE project_id IS NOT NULL AND project_id NOT IN (SELECT id FROM projects);
DELETE FROM timesheets WHERE payrate_id IS NOT NULL AND payrate_id NOT IN (SELECT id FROM payrates);
DELETE FROM timesheets WHERE request_edit_id IS NOT NULL AND request_edit_id NOT IN (SELECT id FROM timesheet_edit_requests);
DELETE FROM ledger_entries WHERE settlement_id IS NOT NULL AND settlement_id NOT IN (SELECT id FROM settlements);
DELETE FROM ledger_entries WHERE transaction_id IS NOT NULL AND transaction_id NOT IN (SELECT id FROM transactions);
DELETE FROM settlements WHERE transaction_id IS NOT NULL AND transaction_id NOT IN (SELECT id FROM transactions);
DELETE FROM payrates WHERE project_id IS NOT NULL AND project_id NOT IN (SELECT id FROM projects);
DELETE FROM project_employees WHERE employee_id IS NOT NULL AND employee_id NOT IN (SELECT id FROM employees);
DELETE FROM project_employees WHERE project_id IS NOT NULL AND project_id NOT IN (SELECT id FROM projects);
DELETE FROM project_users WHERE project_id IS NOT NULL AND project_id NOT IN (SELECT id FROM projects);
DELETE FROM project_users WHERE user_id IS NOT NULL AND user_id NOT IN (SELECT id FROM users);
DELETE FROM employee_users WHERE employee_id IS NOT NULL AND employee_id NOT IN (SELECT id FROM employees);
DELETE FROM employee_users WHERE user_id IS NOT NULL AND user_id NOT IN (SELECT id FROM users);
DELETE FROM transactions WHERE loan_id IS NOT NULL AND loan_id NOT IN (SELECT id FROM loans);
DELETE FROM transactions WHERE reversed_transaction_id IS NOT NULL
  AND reversed_transaction_id NOT IN (SELECT id FROM (SELECT id FROM transactions) t);
DELETE FROM loans WHERE lender_id IS NOT NULL AND lender_id NOT IN (SELECT id FROM lenders);
DELETE FROM employees WHERE user_id IS NOT NULL AND user_id NOT IN (SELECT id FROM users);
DELETE FROM accounts WHERE parent_id IS NOT NULL
  AND parent_id NOT IN (SELECT id FROM (SELECT id FROM accounts) a);

SET FOREIGN_KEY_CHECKS = 1;

-- ─── Phase 3: drop columns, rebuild embedded indexes ────────────────────────
-- MySQL strips a dropped column out of every index and deletes indexes that
-- lose all columns; only renames, generated columns and the payrates unique
-- need explicit DDL.

-- employees: named uniques rebuilt without deleted_at
ALTER TABLE employees
  DROP INDEX unique_email_deleted_at,
  DROP INDEX unique_cccd_deleted_at,
  DROP COLUMN deleted_at,
  ADD UNIQUE KEY unique_email (email),
  ADD UNIQUE KEY unique_cccd (cccd);

-- users: named uniques rebuilt without deleted_at
ALTER TABLE users
  DROP INDEX unique_user_cccd_deleted_at,
  DROP INDEX unique_user_mobile_deleted_at,
  DROP COLUMN deleted_at,
  ADD UNIQUE KEY unique_user_cccd (cccd),
  ADD UNIQUE KEY unique_user_mobile (mobile);

-- payrates: live_from_date is a generated column over deleted_at and is
-- referenced nowhere in code; uq_payrates_project_from_date is the
-- equivalent uniqueness once no soft-deleted rows exist.
ALTER TABLE payrates
  DROP INDEX uq_payrates_live_project_from_date,
  DROP COLUMN live_from_date,
  DROP COLUMN deleted_at,
  ADD UNIQUE KEY uq_payrates_project_from_date (project_id, from_date);

-- settings: active_key is a generated column over deleted_at, referenced
-- nowhere in code.
ALTER TABLE settings
  DROP COLUMN active_key,
  DROP COLUMN deleted_at;

ALTER TABLE accounts                 DROP COLUMN deleted_at;
ALTER TABLE ad_banners               DROP COLUMN deleted_at;
ALTER TABLE employee_users           DROP COLUMN deleted_at;
ALTER TABLE ledger_entries           DROP COLUMN deleted_at;
ALTER TABLE lenders                  DROP COLUMN deleted_at;
ALTER TABLE loans                    DROP COLUMN deleted_at;
ALTER TABLE project_employees        DROP COLUMN deleted_at;
ALTER TABLE project_users            DROP COLUMN deleted_at;
ALTER TABLE projects                 DROP COLUMN deleted_at;
ALTER TABLE settlements              DROP COLUMN deleted_at;
ALTER TABLE timesheet_edit_requests  DROP COLUMN deleted_at;
ALTER TABLE timesheets               DROP COLUMN deleted_at;
ALTER TABLE transactions             DROP COLUMN deleted_at;
