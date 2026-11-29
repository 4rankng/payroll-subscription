-- PAYSUB-52: persist each assignment's "Chu kỳ thanh toán" (payment_schedule).
--
-- This script must be applied MANUALLY to every already-provisioned
-- environment (dev/staging/production). This repo has no auto migration
-- runner: fresh deployments are provisioned from migrations/schema.sql,
-- which already reflects this change (project_employees.payment_schedule).
--
-- Existing rows default to 'weekly', matching the UI default
-- ("Chu kỳ thanh toán mặc định là hàng tuần").

USE `payroll_db`;

ALTER TABLE project_employees
  ADD COLUMN `payment_schedule` varchar(20) NOT NULL DEFAULT 'weekly'
  COMMENT 'Customer salary payment schedule for this assignment: weekly, monthly, flexible'
  AFTER `start_date`;
