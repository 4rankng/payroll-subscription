-- PAYSUB-50: remove project status ("trạng thái dự án") from the projects table.
--
-- This script must be applied MANUALLY to every already-provisioned
-- environment (dev/staging/production). This repo has no auto migration
-- runner: fresh deployments are provisioned from migrations/schema.sql,
-- which already reflects this change (no project_status column, no
-- idx_projects_status_created_by index).
--
-- Order matters: the index must be dropped before the column it covers.

USE `payroll_db`;

ALTER TABLE projects DROP INDEX idx_projects_status_created_by;
ALTER TABLE projects DROP COLUMN project_status;
