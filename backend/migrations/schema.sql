-- MySQL dump 10.13  Distrib 8.0.46, for Linux (x86_64)
--
-- Host: localhost    Database: payroll_db
-- ------------------------------------------------------
-- Server version	8.0.46

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!50503 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;

--
-- Table structure for table `accounts`
--

DROP TABLE IF EXISTS `accounts`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `accounts` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(20) NOT NULL COMMENT 'Account code (e.g., 1000, 1100)',
  `name` varchar(100) NOT NULL COMMENT 'Account name',
  `type` enum('asset','liability','equity','revenue','expense') NOT NULL COMMENT 'Account type for classification',
  `parent_id` bigint unsigned DEFAULT NULL COMMENT 'Parent account for hierarchy',
  `deleted_at` timestamp(3) NULL DEFAULT NULL,
  `created_at` timestamp(3) NULL DEFAULT NULL,
  `updated_at` timestamp(3) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_accounts_code` (`code`),
  KEY `idx_accounts_deleted_at` (`deleted_at`),
  KEY `idx_accounts_type` (`type`),
  KEY `fk_accounts_children` (`parent_id`),
  CONSTRAINT `fk_accounts_children` FOREIGN KEY (`parent_id`) REFERENCES `accounts` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB AUTO_INCREMENT=8 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='Chart of accounts for proper account classification';
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `ad_banner_cta_clicks`
--

DROP TABLE IF EXISTS `ad_banner_cta_clicks`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ad_banner_cta_clicks` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `banner_id` bigint unsigned NOT NULL,
  `employee_id` bigint unsigned NOT NULL,
  `cta_index` tinyint unsigned NOT NULL,
  `clicked_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_ad_banner_cta_click` (`banner_id`,`employee_id`,`cta_index`),
  KEY `idx_ad_banner_cta_clicks_banner` (`banner_id`),
  KEY `fk_ad_banner_click_employee` (`employee_id`),
  CONSTRAINT `fk_ad_banner_click_banner` FOREIGN KEY (`banner_id`) REFERENCES `ad_banners` (`id`),
  CONSTRAINT `fk_ad_banner_click_employee` FOREIGN KEY (`employee_id`) REFERENCES `employees` (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=124 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `ad_banners`
--

DROP TABLE IF EXISTS `ad_banners`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ad_banners` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `title` varchar(255) NOT NULL,
  `body` text,
  `bullets` json DEFAULT NULL COMMENT 'JSON string array, max 6 items',
  `ctas` json DEFAULT NULL COMMENT 'JSON array of {label, type: phone|url, value}, max 3 items',
  `footer` varchar(255) DEFAULT NULL,
  `target_project_ids` json DEFAULT NULL COMMENT 'JSON uint array; NULL or empty = every project',
  `priority` int NOT NULL DEFAULT '0',
  `starts_at` datetime(3) NOT NULL,
  `ends_at` datetime(3) NOT NULL COMMENT 'Mandatory campaign end; bounded lifetime',
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  `deleted_at` datetime(3) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_ad_banners_active_window` (`is_active`,`starts_at`,`ends_at`),
  KEY `idx_ad_banners_deleted_at` (`deleted_at`),
  KEY `fk_ad_banners_creator` (`created_by`),
  CONSTRAINT `fk_ad_banners_creator` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `advance_payment_requests`
--

DROP TABLE IF EXISTS `advance_payment_requests`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `advance_payment_requests` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `adv_pay_id` bigint unsigned NOT NULL,
  `project_id` bigint unsigned NOT NULL COMMENT 'Denormalized for query performance',
  `employee_id` bigint unsigned NOT NULL COMMENT 'Denormalized for query performance',
  `request_amount` bigint unsigned NOT NULL,
  `fee` bigint unsigned NOT NULL COMMENT 'Fee = MAX(10000, 2% * request_amount)',
  `provider_fee` bigint unsigned NOT NULL DEFAULT '0',
  `net_amount` bigint unsigned NOT NULL COMMENT 'Net = request_amount - fee',
  `status` enum('PENDING','CANCELLED','COMPLETED','APPROVED','FAILED') NOT NULL DEFAULT 'PENDING',
  `payment_reference` varchar(255) DEFAULT NULL COMMENT 'Bank transaction reference',
  `paid_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `receivable_settled_at` timestamp NULL DEFAULT NULL,
  `settlement_transaction_id` bigint unsigned DEFAULT NULL COMMENT 'Links to transaction for tracing settlement from settlement file to ledger entries',
  PRIMARY KEY (`id`),
  KEY `idx_apr_adv_pay` (`adv_pay_id`),
  KEY `idx_apr_employee_status` (`employee_id`,`status`),
  KEY `idx_apr_status_created` (`status`,`created_at`),
  KEY `fk_apr_project` (`project_id`),
  KEY `idx_apr_settlement_txn` (`settlement_transaction_id`),
  CONSTRAINT `fk_apr_adv_pay` FOREIGN KEY (`adv_pay_id`) REFERENCES `advance_payments` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_apr_employee` FOREIGN KEY (`employee_id`) REFERENCES `employees` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_apr_project` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_apr_settlement_txn` FOREIGN KEY (`settlement_transaction_id`) REFERENCES `transactions` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB AUTO_INCREMENT=1119 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `advance_payments`
--

DROP TABLE IF EXISTS `advance_payments`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `advance_payments` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `employee_id` bigint unsigned NOT NULL,
  `for_month` varchar(7) NOT NULL COMMENT 'Month in YYYY-MM format',
  `upload_date` varchar(10) NOT NULL COMMENT 'Upload date in YYYY-MM-DD format',
  `max_adv_amount` bigint unsigned NOT NULL COMMENT 'Maximum advance = salary * percentage',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `last_applied_asset_id` bigint unsigned DEFAULT NULL COMMENT 'FK to <assets.id> of the most recent flexpay import that updated this row',
  `salary` bigint unsigned NOT NULL DEFAULT '0' COMMENT 'Total earned salary from check-in/out (100%); max_adv_amount = floor(salary * 70 / 100)',
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_adv_pay_unique` (`employee_id`,`project_id`,`for_month`,`upload_date`),
  KEY `idx_adv_pay_employee` (`employee_id`),
  KEY `idx_adv_pay_month` (`for_month`),
  KEY `idx_adv_pay_project_month` (`project_id`,`for_month`),
  KEY `idx_advance_payments_last_applied_asset` (`last_applied_asset_id`),
  CONSTRAINT `fk_adv_pay_employee` FOREIGN KEY (`employee_id`) REFERENCES `employees` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_adv_pay_project` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_advance_payments_last_applied_asset` FOREIGN KEY (`last_applied_asset_id`) REFERENCES `assets` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB AUTO_INCREMENT=2820 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `api_endpoints`
--

DROP TABLE IF EXISTS `api_endpoints`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `api_endpoints` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `method` varchar(10) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL,
  `path` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL,
  `created_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_method_path` (`method`,`path`)
) ENGINE=InnoDB AUTO_INCREMENT=772 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `api_keys`
--

DROP TABLE IF EXISTS `api_keys`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `api_keys` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(100) NOT NULL,
  `scope` varchar(32) NOT NULL DEFAULT 'chatbot' COMMENT 'chatbot | timesheet_read',
  `key_prefix` varchar(20) NOT NULL,
  `key_hash` char(64) NOT NULL COMMENT 'sha256 hex of the plaintext key',
  `created_by` bigint unsigned NOT NULL,
  `last_used_at` datetime(3) DEFAULT NULL,
  `revoked_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_api_keys_key_hash` (`key_hash`),
  KEY `idx_api_keys_revoked_at` (`revoked_at`),
  KEY `fk_api_keys_creator` (`created_by`),
  KEY `idx_api_keys_scope` (`scope`),
  CONSTRAINT `fk_api_keys_creator` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=4 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `api_metrics`
--

DROP TABLE IF EXISTS `api_metrics`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `api_metrics` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `endpoint_id` bigint unsigned NOT NULL,
  `status_code` bigint NOT NULL,
  `user_id` bigint unsigned DEFAULT NULL,
  `duration_ms` bigint NOT NULL,
  `called_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_api_metrics_user_id` (`user_id`),
  KEY `idx_api_metrics_endpoint_id` (`endpoint_id`),
  KEY `idx_api_metrics_called_at` (`called_at`),
  CONSTRAINT `fk_api_metrics_endpoint` FOREIGN KEY (`endpoint_id`) REFERENCES `api_endpoints` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=938617 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `approval_requests`
--

DROP TABLE IF EXISTS `approval_requests`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `approval_requests` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `request_type` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'send_sao_ke_email | send_payroll_email | send_reminder | void_timesheet',
  `status` enum('pending','approved','executed','rejected','rescheduled','escalated','expired','cancelled') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'pending' COMMENT 'guarded lifecycle state',
  `payload` json NOT NULL COMMENT 'server-derived request payload; never free-form client input',
  `idempotency_key` varchar(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'unique per (type, cycle) â€” see domain.BuildApprovalIdempotencyKey',
  `requester_id` bigint unsigned NOT NULL COMMENT 'user who filed the request',
  `approver_id` bigint unsigned DEFAULT NULL COMMENT 'user who made the latest decision (approve or reject)',
  `decision_note` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT 'reject guidance / decision comment',
  `outcome` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT 'recorded execution outcome',
  `retry_count` int unsigned NOT NULL DEFAULT '0' COMMENT 'consumed retry attempts (max 3, then escalated)',
  `scheduled_at` datetime(3) DEFAULT NULL COMMENT 'next automatic retry time (08:00 ICT + stagger offset in queue)',
  `executed_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) DEFAULT NULL,
  `updated_at` datetime(3) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_approval_requests_idempotency_key` (`idempotency_key`),
  KEY `idx_approval_requests_status` (`status`),
  KEY `idx_approval_requests_request_type` (`request_type`),
  KEY `idx_approval_requests_requester_id` (`requester_id`),
  KEY `idx_approval_requests_scheduled_at` (`scheduled_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `assets`
--

DROP TABLE IF EXISTS `assets`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `assets` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `filename` varchar(255) NOT NULL,
  `file_path` varchar(500) NOT NULL,
  `upload_type` varchar(50) NOT NULL DEFAULT 'general',
  `checksum` varchar(64) DEFAULT NULL,
  `uploaded_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) DEFAULT NULL,
  `updated_at` datetime(3) DEFAULT NULL,
  `metadata` json DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_assets_checksum` (`checksum`),
  KEY `fk_assets_uploader` (`uploaded_by`),
  CONSTRAINT `fk_assets_uploader` FOREIGN KEY (`uploaded_by`) REFERENCES `users` (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=868 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `attendance_failed_attempts`
--

DROP TABLE IF EXISTS `attendance_failed_attempts`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `attendance_failed_attempts` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employee_id` bigint unsigned NOT NULL,
  `attempt_type` varchar(16) NOT NULL COMMENT 'check_in or check_out',
  `reason_category` varchar(48) NOT NULL COMMENT 'classified error code',
  `project_id` bigint unsigned NOT NULL DEFAULT '0',
  `lat` decimal(10,7) DEFAULT NULL,
  `lng` decimal(10,7) DEFAULT NULL,
  `error_message` varchar(500) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `accuracy` float DEFAULT NULL COMMENT 'GPS accuracy meters; null when device had no fix',
  `gps_at` datetime(3) DEFAULT NULL COMMENT 'device GPS fix timestamp; null when no fix',
  `resolved_at` datetime(3) DEFAULT NULL,
  `resolved_by` bigint unsigned DEFAULT NULL,
  `resolved_reason` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_failed_attempts_created` (`created_at`),
  KEY `idx_failed_attempts_type_category` (`attempt_type`,`reason_category`,`created_at`)
) ENGINE=InnoDB AUTO_INCREMENT=219 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `attendances`
--

DROP TABLE IF EXISTS `attendances`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `attendances` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employee_id` bigint unsigned NOT NULL,
  `project_id` bigint unsigned NOT NULL,
  `date` date NOT NULL,
  `check_in_time` datetime(3) NOT NULL,
  `check_out_time` datetime(3) DEFAULT NULL,
  `check_in_lat` decimal(10,7) NOT NULL,
  `check_in_lng` decimal(10,7) NOT NULL,
  `check_out_lat` decimal(10,7) DEFAULT NULL,
  `check_out_lng` decimal(10,7) DEFAULT NULL,
  `check_in_gate` varchar(50) NOT NULL,
  `check_out_gate` varchar(50) DEFAULT NULL,
  `earning_amount` bigint DEFAULT '0',
  `salary_reject_reason` text,
  `quota_credited_at` datetime(3) DEFAULT NULL COMMENT 'when this attendance earning was banked into the advance-payment quota pool; NULL while held/pending',
  `quota_credit_eligible_at` datetime(3) DEFAULT NULL COMMENT 'immutable self-check-out quota-credit deadline',
  `created_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  `check_in_accuracy` float DEFAULT NULL COMMENT 'GPS accuracy in meters (device-reported HDoP)',
  `check_in_gps_at` datetime(3) DEFAULT NULL COMMENT 'device GPS fix timestamp (epoch â†’ UTC instant)',
  `check_out_accuracy` float DEFAULT NULL,
  `check_out_gps_at` datetime(3) DEFAULT NULL,
  `open_key` date GENERATED ALWAYS AS ((case when ((`check_out_time` is null) and (`salary_reject_reason` is null)) then `date` else NULL end)) STORED,
  `review_action` varchar(16) DEFAULT NULL COMMENT 'approved | rejected (manual admin review)',
  `review_note` text COMMENT 'admin note / reject reason for the review',
  `reviewed_by` bigint unsigned DEFAULT NULL COMMENT 'admin user id',
  `reviewed_at` datetime(3) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_attendances_employee_open` (`employee_id`,`open_key`),
  KEY `idx_project_date` (`project_id`,`date`),
  KEY `idx_attendances_employee_date` (`employee_id`,`date`),
  KEY `idx_attendances_review` (`review_action`),
  KEY `idx_attendances_quota_credited` (`quota_credited_at`,`check_out_time`),
  KEY `idx_attendances_quota_credit_eligible` (`quota_credited_at`,`quota_credit_eligible_at`),
  CONSTRAINT `fk_attendances_employee` FOREIGN KEY (`employee_id`) REFERENCES `employees` (`id`),
  CONSTRAINT `fk_attendances_project` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=259 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `audit_logs`
--

DROP TABLE IF EXISTS `audit_logs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `audit_logs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint unsigned NOT NULL,
  `message` text CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `action` varchar(50) NOT NULL,
  `entity_type` varchar(50) NOT NULL,
  `entity_id` bigint unsigned DEFAULT NULL,
  `ip_address` varchar(45) DEFAULT NULL,
  `metadata` json DEFAULT NULL,
  `browser` varchar(100) DEFAULT NULL,
  `platform` varchar(100) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_audit_logs_user_id` (`user_id`),
  KEY `idx_audit_logs_created_at` (`created_at`),
  KEY `idx_action_entity` (`action`,`entity_type`),
  KEY `idx_audit_logs_entity_id` (`entity_id`,`created_at`)
) ENGINE=InnoDB AUTO_INCREMENT=23457 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `banks`
--

DROP TABLE IF EXISTS `banks`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `banks` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `branch_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL,
  `bin` varchar(6) DEFAULT NULL,
  `bank_code` varchar(10) NOT NULL DEFAULT '',
  `swift_code` varchar(11) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_banks_branch_name` (`branch_name`)
) ENGINE=InnoDB AUTO_INCREMENT=4576 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `billing_report_lines`
--

DROP TABLE IF EXISTS `billing_report_lines`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `billing_report_lines` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `report_id` bigint unsigned NOT NULL,
  `cycle` tinyint unsigned NOT NULL,
  `distinct_count` int NOT NULL DEFAULT '0',
  `amount_vnd` bigint NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_billing_report_line` (`report_id`,`cycle`),
  CONSTRAINT `fk_billing_report_lines_report` FOREIGN KEY (`report_id`) REFERENCES `billing_reports` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=12 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `billing_reports`
--

DROP TABLE IF EXISTS `billing_reports`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `billing_reports` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `work_month` char(7) NOT NULL,
  `fee_per_employee_per_ky_vnd` int NOT NULL COMMENT 'Fee snapshot at generation time (FR-4)',
  `total_distinct` int NOT NULL DEFAULT '0',
  `total_vnd` bigint NOT NULL DEFAULT '0',
  `excel_path` varchar(500) DEFAULT NULL,
  `asset_id` bigint unsigned DEFAULT NULL,
  `generated_by` bigint unsigned NOT NULL,
  `generated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_billing_reports_work_month` (`work_month`),
  KEY `fk_billing_reports_generator` (`generated_by`),
  CONSTRAINT `fk_billing_reports_generator` FOREIGN KEY (`generated_by`) REFERENCES `users` (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=13 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `blacklisted_tokens`
--

DROP TABLE IF EXISTS `blacklisted_tokens`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `blacklisted_tokens` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `token_jti` varchar(255) NOT NULL COMMENT '''JWT ID''',
  `user_id` bigint unsigned NOT NULL,
  `expires_at` datetime(3) NOT NULL,
  `blacklisted_at` datetime(3) DEFAULT NULL,
  `reason` enum('logout','security','expired','admin_revoke') DEFAULT 'logout',
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_blacklisted_tokens_token_jti` (`token_jti`),
  KEY `fk_blacklisted_tokens_user` (`user_id`),
  KEY `idx_blacklisted_tokens_jti_expires` (`token_jti`,`expires_at`),
  KEY `idx_blacklisted_tokens_expires` (`expires_at`),
  KEY `idx_blacklisted_tokens_reason_date` (`reason`,`blacklisted_at`),
  KEY `idx_blacklisted_tokens_user_expires` (`user_id`,`expires_at`),
  CONSTRAINT `fk_blacklisted_tokens_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=292 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `bulk_transfer_batches`
--

DROP TABLE IF EXISTS `bulk_transfer_batches`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `bulk_transfer_batches` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `filename` varchar(255) NOT NULL,
  `content_hash` char(64) NOT NULL,
  `source` varchar(16) NOT NULL DEFAULT 'wallet_upload',
  `status` varchar(32) NOT NULL DEFAULT 'pending',
  `enqueue_state` varchar(16) NOT NULL DEFAULT 'pending',
  `total_count` int NOT NULL DEFAULT '0',
  `success_count` int NOT NULL DEFAULT '0',
  `failed_count` int NOT NULL DEFAULT '0',
  `transfer_amount` bigint NOT NULL DEFAULT '0',
  `total_fee` bigint NOT NULL DEFAULT '0',
  `ledger_txn_id` bigint unsigned DEFAULT NULL,
  `fee_booked_at` datetime(3) DEFAULT NULL,
  `data` json NOT NULL,
  `asset_id` bigint unsigned DEFAULT NULL,
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  `completed_at` datetime(3) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_bulk_transfer_batches_content_hash` (`content_hash`),
  KEY `idx_bulk_transfer_batches_status` (`status`),
  KEY `idx_bulk_transfer_batches_enqueue_state` (`enqueue_state`),
  KEY `idx_bulk_transfer_batches_ledger_txn_id` (`ledger_txn_id`),
  KEY `idx_bulk_transfer_batches_created_by` (`created_by`)
) ENGINE=InnoDB AUTO_INCREMENT=21 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `bulk_transfer_files`
--

DROP TABLE IF EXISTS `bulk_transfer_files`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `bulk_transfer_files` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `filename` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL,
  `cycle` enum('weekly','monthly','flexible') DEFAULT NULL,
  `created_by` bigint unsigned NOT NULL,
  `from_date` date DEFAULT NULL,
  `to_date` date DEFAULT NULL,
  `for_month` char(7) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL,
  `transactions_count` bigint NOT NULL DEFAULT '0',
  `completed_count` int NOT NULL DEFAULT '0',
  `failed_count` int NOT NULL DEFAULT '0',
  `transfer_amount` bigint unsigned NOT NULL DEFAULT '0',
  `data` json NOT NULL,
  `asset_id` bigint unsigned DEFAULT NULL,
  `created_at` datetime(3) DEFAULT NULL,
  `updated_at` datetime(3) DEFAULT NULL,
  `source` varchar(16) NOT NULL DEFAULT 'manual',
  `status` varchar(16) NOT NULL DEFAULT 'exported',
  `uploaded_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_created_by` (`created_by`),
  KEY `idx_cycle` (`cycle`),
  KEY `idx_from_date` (`from_date`),
  KEY `idx_to_date` (`to_date`),
  KEY `idx_for_month` (`for_month`),
  KEY `idx_created_at` (`created_at`),
  KEY `idx_transfer_result` (`asset_id`),
  KEY `idx_asset_id` (`asset_id`),
  CONSTRAINT `fk_bulk_transfer_files_asset` FOREIGN KEY (`asset_id`) REFERENCES `assets` (`id`),
  CONSTRAINT `fk_bulk_transfer_files_created_by` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_bulk_transfer_files_creator` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_bulk_transfer_files_result_asset` FOREIGN KEY (`asset_id`) REFERENCES `assets` (`id`),
  CONSTRAINT `fk_bulk_transfer_files_transfer_result` FOREIGN KEY (`asset_id`) REFERENCES `assets` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB AUTO_INCREMENT=179 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `cash_forecast_outcome_items`
--

DROP TABLE IF EXISTS `cash_forecast_outcome_items`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `cash_forecast_outcome_items` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `target_from_date` date NOT NULL,
  `target_to_date` date NOT NULL,
  `timesheet_id` bigint unsigned NOT NULL,
  `amount` bigint NOT NULL,
  `outcome_source` varchar(64) NOT NULL,
  `created_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_cash_forecast_outcome_item` (`target_from_date`,`target_to_date`,`timesheet_id`),
  KEY `idx_cash_forecast_outcome_range` (`target_from_date`,`target_to_date`)
) ENGINE=InnoDB AUTO_INCREMENT=48429 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `cash_forecast_snapshots`
--

DROP TABLE IF EXISTS `cash_forecast_snapshots`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `cash_forecast_snapshots` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `scope_key` varchar(64) NOT NULL,
  `cycle_key` varchar(32) NOT NULL,
  `cycle_day` smallint NOT NULL,
  `model_version` varchar(64) NOT NULL,
  `target_from_date` date NOT NULL,
  `target_to_date` date NOT NULL,
  `horizon_days` smallint NOT NULL,
  `observed_approved_amount` bigint NOT NULL DEFAULT '0',
  `pending_amount` bigint NOT NULL DEFAULT '0',
  `expected_pending_amount` bigint NOT NULL DEFAULT '0',
  `expected_future_amount` bigint NOT NULL DEFAULT '0',
  `expected_payout_amount` bigint NOT NULL DEFAULT '0',
  `recommended_reserve_amount` bigint NOT NULL DEFAULT '0',
  `interval_lower_amount` bigint NOT NULL DEFAULT '0',
  `interval_upper_amount` bigint NOT NULL DEFAULT '0',
  `generated_at` datetime(3) NOT NULL,
  `actual_payout_amount` bigint DEFAULT NULL,
  `outcome_source` varchar(64) DEFAULT NULL,
  `resolved_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL,
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_cash_forecast_snapshot_identity` (`scope_key`,`cycle_key`,`cycle_day`,`model_version`),
  KEY `idx_cash_forecast_resolved_horizon` (`scope_key`,`model_version`,`horizon_days`,`resolved_at`),
  KEY `idx_cash_forecast_target_range` (`scope_key`,`target_from_date`,`target_to_date`)
) ENGINE=InnoDB AUTO_INCREMENT=127 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `cron_job_status`
--

DROP TABLE IF EXISTS `cron_job_status`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `cron_job_status` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `job_name` varchar(100) NOT NULL,
  `cron` varchar(50) NOT NULL DEFAULT '',
  `is_enabled` tinyint(1) NOT NULL DEFAULT '1',
  `status` varchar(20) NOT NULL DEFAULT 'success',
  `last_run_at` datetime(3) DEFAULT NULL,
  `duration_ms` bigint DEFAULT NULL,
  `last_error` text,
  `updated_at` datetime(3) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_job_name` (`job_name`)
) ENGINE=InnoDB AUTO_INCREMENT=10900 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `dashboard_bank_usage_summaries`
--

DROP TABLE IF EXISTS `dashboard_bank_usage_summaries`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `dashboard_bank_usage_summaries` (
  `project_id` bigint unsigned NOT NULL DEFAULT '0',
  `bank_name` varchar(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `employee_count` int unsigned NOT NULL DEFAULT '0',
  `total_paid` decimal(20,2) NOT NULL DEFAULT '0.00',
  `transfer_count` int unsigned NOT NULL DEFAULT '0',
  `computed_at_millis` bigint NOT NULL DEFAULT '0',
  PRIMARY KEY (`project_id`,`bank_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `employee_pay_cycles`
--

DROP TABLE IF EXISTS `employee_pay_cycles`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employee_pay_cycles` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `cycle` tinyint unsigned NOT NULL,
  `work_month` char(7) NOT NULL,
  `employee_id` bigint unsigned NOT NULL,
  `project_id` bigint unsigned NOT NULL,
  `timesheet_id` bigint unsigned NOT NULL,
  `source_upload_id` bigint unsigned NOT NULL,
  `paid_amount` bigint NOT NULL DEFAULT '0',
  `created_at` datetime(3) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_employee_pay_cycle` (`employee_id`,`cycle`,`work_month`),
  KEY `idx_employee_pay_cycles_month_cycle` (`work_month`,`cycle`),
  KEY `fk_employee_pay_cycles_project` (`project_id`),
  KEY `fk_employee_pay_cycles_timesheet` (`timesheet_id`),
  KEY `fk_employee_pay_cycles_upload` (`source_upload_id`),
  CONSTRAINT `fk_employee_pay_cycles_employee` FOREIGN KEY (`employee_id`) REFERENCES `employees` (`id`),
  CONSTRAINT `fk_employee_pay_cycles_project` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`),
  CONSTRAINT `fk_employee_pay_cycles_timesheet` FOREIGN KEY (`timesheet_id`) REFERENCES `timesheets` (`id`),
  CONSTRAINT `fk_employee_pay_cycles_upload` FOREIGN KEY (`source_upload_id`) REFERENCES `transfer_uploads` (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=41 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `employee_users`
--

DROP TABLE IF EXISTS `employee_users`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employee_users` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employee_id` bigint unsigned NOT NULL,
  `user_id` bigint unsigned NOT NULL,
  `granted_by` bigint unsigned NOT NULL,
  `deleted_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) DEFAULT NULL,
  `updated_at` datetime(3) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_employee_user` (`employee_id`,`user_id`,`deleted_at`),
  KEY `idx_employee_users_employee_id` (`employee_id`),
  KEY `idx_employee_users_user_id` (`user_id`),
  KEY `idx_employee_users_deleted_at` (`deleted_at`),
  KEY `fk_employee_users_granted_by_user` (`granted_by`),
  KEY `idx_employee_users_partner_access` (`employee_id`,`user_id`,`deleted_at`),
  CONSTRAINT `fk_employee_users_employee` FOREIGN KEY (`employee_id`) REFERENCES `employees` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_employee_users_granted_by` FOREIGN KEY (`granted_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_employee_users_granted_by_user` FOREIGN KEY (`granted_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_employee_users_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=713 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `employee_view_hidden`
--

DROP TABLE IF EXISTS `employee_view_hidden`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employee_view_hidden` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint unsigned NOT NULL,
  `employee_id` bigint unsigned NOT NULL,
  `created_at` datetime(3) DEFAULT NULL,
  `deleted_at` datetime(3) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_employee_view_hidden` (`user_id`,`employee_id`,`deleted_at`),
  KEY `idx_employee_view_hidden_user` (`user_id`,`deleted_at`),
  KEY `idx_employee_view_hidden_employee` (`employee_id`),
  CONSTRAINT `fk_employee_view_hidden_employee` FOREIGN KEY (`employee_id`) REFERENCES `employees` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_employee_view_hidden_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=689 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `employees`
--

DROP TABLE IF EXISTS `employees`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employees` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `fullname` varchar(255) NOT NULL,
  `email` varchar(255) DEFAULT NULL,
  `cccd` varchar(255) NOT NULL COMMENT '''Citizen ID - Can cong cong dan (12 digits)''',
  `address` text,
  `mobile` varchar(15) DEFAULT NULL,
  `bank_id` bigint unsigned DEFAULT NULL,
  `bank_account_number` varchar(30) DEFAULT NULL,
  `bank_account_name` varchar(255) DEFAULT NULL,
  `date_of_birth` date DEFAULT NULL,
  `deleted_at` datetime(3) DEFAULT NULL,
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) DEFAULT NULL,
  `updated_at` datetime(3) DEFAULT NULL,
  `search_normalized` varchar(1000) GENERATED ALWAYS AS (lower(concat(coalesce(`fullname`,_utf8mb4''),_utf8mb4' ',coalesce(`email`,_utf8mb4''),_utf8mb4' ',coalesce(`cccd`,_utf8mb4''),_utf8mb4' ',coalesce(`mobile`,_utf8mb4'')))) VIRTUAL,
  `user_id` bigint unsigned DEFAULT NULL,
  `bank_account_status` varchar(20) NOT NULL DEFAULT 'valid' COMMENT 'valid|invalid|unverified â€” outcome of OnePay account check',
  `bank_account_invalid_reason` varchar(500) DEFAULT NULL COMMENT 'Vietnamese human-readable reason when status=invalid',
  `bank_account_validated_at` datetime DEFAULT NULL COMMENT 'When the last OnePay validation was performed',
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_email_deleted_at` (`email`,`deleted_at`),
  UNIQUE KEY `unique_cccd_deleted_at` (`cccd`,`deleted_at`),
  KEY `idx_employees_deleted_at` (`deleted_at`),
  KEY `fk_employees_creator` (`created_by`),
  KEY `fk_employees_bank` (`bank_id`),
  KEY `idx_employees_user_id` (`user_id`),
  KEY `idx_employees_created_at` (`created_at`),
  KEY `idx_employees_access_control` (`id`,`deleted_at`,`created_by`),
  KEY `idx_employees_complex_access` (`deleted_at`,`created_by`,`id`,`updated_at` DESC),
  KEY `idx_employees_search` (`fullname`,`cccd`),
  KEY `idx_employees_mobile` (`mobile`),
  KEY `idx_employees_search_normalized` (`search_normalized`(255)),
  CONSTRAINT `fk_employees_bank` FOREIGN KEY (`bank_id`) REFERENCES `banks` (`id`),
  CONSTRAINT `fk_employees_creator` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_employees_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_employees_user_id` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB AUTO_INCREMENT=1887 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `flexpay_salary_notifications`
--

DROP TABLE IF EXISTS `flexpay_salary_notifications`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `flexpay_salary_notifications` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `asset_id` bigint unsigned NOT NULL,
  `project_id` bigint unsigned NOT NULL,
  `employee_id` bigint unsigned NOT NULL,
  `template_id` varchar(32) NOT NULL,
  `phone` varchar(32) NOT NULL,
  `customer_name` varchar(30) NOT NULL,
  `max_amount` bigint NOT NULL,
  `expiry_date` date NOT NULL,
  `status` varchar(16) NOT NULL DEFAULT 'pending',
  `attempt` int unsigned NOT NULL DEFAULT '0',
  `lease_expires_at` datetime DEFAULT NULL,
  `enqueued_at` datetime DEFAULT NULL,
  `sent_at` datetime DEFAULT NULL,
  `provider_msg_id` varchar(128) NOT NULL DEFAULT '',
  `provider_code` int NOT NULL DEFAULT '0',
  `last_error` varchar(512) NOT NULL DEFAULT '',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_flexpay_salary_notification_delivery` (`asset_id`,`project_id`,`employee_id`,`template_id`),
  KEY `idx_flexpay_salary_notification_recovery` (`status`,`lease_expires_at`)
) ENGINE=InnoDB AUTO_INCREMENT=1665 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `ledger_entries`
--

DROP TABLE IF EXISTS `ledger_entries`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ledger_entries` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `date` date NOT NULL,
  `account` varchar(255) NOT NULL,
  `party` varchar(255) NOT NULL COMMENT '''Who you paid or received from''',
  `debit` bigint NOT NULL DEFAULT '0' COMMENT '''Money out (VND)''',
  `credit` bigint NOT NULL DEFAULT '0' COMMENT '''Money in (VND)''',
  `balance` bigint NOT NULL DEFAULT '0' COMMENT '''Running balance (VND)''',
  `asset_id` bigint unsigned DEFAULT NULL COMMENT '''Reference to asset table for evidence files''',
  `transaction_id` bigint unsigned DEFAULT NULL COMMENT '''Reference to transaction table for user-facing transactions''',
  `reversal_of_entry_id` bigint unsigned DEFAULT NULL COMMENT 'Entry this row reverses (mirror), NULL for originals',
  `reversal_reason` varchar(255) DEFAULT NULL COMMENT 'Operator-supplied reason for the reversal',
  `deleted_at` datetime(3) DEFAULT NULL,
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) DEFAULT NULL,
  `updated_at` datetime(3) DEFAULT NULL,
  `settlement_id` bigint unsigned DEFAULT NULL COMMENT '''Reference to settlement table for payment clearing entries''',
  PRIMARY KEY (`id`),
  KEY `idx_ledger_entries_deleted_at` (`deleted_at`),
  KEY `fk_ledger_entries_creator` (`created_by`),
  KEY `idx_transaction_id` (`transaction_id`),
  KEY `idx_ledger_entries_settlement_id` (`settlement_id`),
  KEY `idx_ledger_entries_date_account` (`date`,`account`,`deleted_at`),
  KEY `idx_ledger_entries_equity_owner` (`account`,`created_by`,`date`,`deleted_at`),
  KEY `idx_ledger_entries_asset` (`asset_id`),
  KEY `idx_ledger_entries_reversal_of` (`reversal_of_entry_id`),
  CONSTRAINT `fk_ledger_entries_asset` FOREIGN KEY (`asset_id`) REFERENCES `assets` (`id`),
  CONSTRAINT `fk_ledger_entries_creator` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_ledger_entries_settlement` FOREIGN KEY (`settlement_id`) REFERENCES `settlements` (`id`),
  CONSTRAINT `fk_transactions_ledger_entries` FOREIGN KEY (`transaction_id`) REFERENCES `transactions` (`id`),
  CONSTRAINT `ledger_entries_ibfk_1` FOREIGN KEY (`transaction_id`) REFERENCES `transactions` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB AUTO_INCREMENT=1934 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `lenders`
--

DROP TABLE IF EXISTS `lenders`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `lenders` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL,
  `cccd` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL,
  `email` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL,
  `mobile` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL,
  `notes` text CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci,
  `deleted_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) DEFAULT NULL,
  `updated_at` datetime(3) DEFAULT NULL,
  `bank_id` bigint unsigned DEFAULT NULL,
  `bank_account_number` varchar(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL,
  `bank_account_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_lenders_name` (`name`),
  KEY `idx_lenders_deleted_at` (`deleted_at`),
  KEY `fk_lenders_bank` (`bank_id`),
  CONSTRAINT `fk_lenders_bank` FOREIGN KEY (`bank_id`) REFERENCES `banks` (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=6 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `loan_repayment_schedules`
--

DROP TABLE IF EXISTS `loan_repayment_schedules`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `loan_repayment_schedules` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `loan_id` bigint unsigned NOT NULL,
  `period` bigint NOT NULL,
  `due_date` date NOT NULL,
  `amount` bigint NOT NULL,
  `principal_amount` bigint NOT NULL DEFAULT '0',
  `interest_amount` bigint NOT NULL DEFAULT '0',
  `status` enum('pending','paid') NOT NULL DEFAULT 'pending',
  `paid_at` datetime(3) DEFAULT NULL,
  `payment_ref` varchar(255) DEFAULT NULL,
  `created_at` datetime(3) DEFAULT NULL,
  `updated_at` datetime(3) DEFAULT NULL,
  `transaction_id` bigint unsigned DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_loan_repayment_schedules_loan_id` (`loan_id`),
  KEY `idx_loan_repayment_schedules_transaction` (`transaction_id`),
  CONSTRAINT `fk_loan_repayment_schedules_transaction` FOREIGN KEY (`transaction_id`) REFERENCES `transactions` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB AUTO_INCREMENT=61 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `loans`
--

DROP TABLE IF EXISTS `loans`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `loans` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `lender_id` bigint unsigned NOT NULL,
  `loan_code` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL,
  `principal_amount` bigint NOT NULL DEFAULT '0',
  `interest_rate_bps` bigint NOT NULL,
  `term_months` bigint NOT NULL,
  `start_date` date NOT NULL,
  `end_date` date NOT NULL,
  `payment_day_of_month` tinyint unsigned NOT NULL DEFAULT '1',
  `status` enum('active','closed') CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL DEFAULT 'active',
  `description` text CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci,
  `disbursed_at` datetime(3) DEFAULT NULL,
  `outstanding_principal` bigint NOT NULL DEFAULT '0',
  `total_interest_paid` bigint NOT NULL DEFAULT '0',
  `deleted_at` datetime(3) DEFAULT NULL,
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) DEFAULT NULL,
  `updated_at` datetime(3) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_loans_loan_code` (`loan_code`),
  KEY `idx_loans_lender_id` (`lender_id`),
  KEY `idx_loans_status` (`status`),
  KEY `idx_loans_dates` (`start_date`,`end_date`),
  KEY `idx_loans_payment_day` (`payment_day_of_month`),
  KEY `idx_loans_created_by` (`created_by`),
  KEY `idx_loans_deleted_at` (`deleted_at`),
  CONSTRAINT `fk_loans_creator` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_loans_lender` FOREIGN KEY (`lender_id`) REFERENCES `lenders` (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=47 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `mcp_api_keys`
--

DROP TABLE IF EXISTS `mcp_api_keys`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `mcp_api_keys` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(100) NOT NULL,
  `scope` varchar(16) NOT NULL COMMENT 'read_only | full',
  `key_prefix` varchar(20) NOT NULL,
  `key_hash` char(64) NOT NULL,
  `created_by` bigint unsigned NOT NULL,
  `last_used_at` datetime(3) DEFAULT NULL,
  `revoked_at` datetime(3) DEFAULT NULL,
  `scope_updated_at` datetime(3) DEFAULT NULL COMMENT 'last admin scope toggle (read_only <-> full)',
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_mcp_api_keys_key_hash` (`key_hash`),
  KEY `idx_mcp_api_keys_revoked_at` (`revoked_at`),
  KEY `fk_mcp_api_keys_creator` (`created_by`),
  CONSTRAINT `fk_mcp_api_keys_creator` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `notifications`
--

DROP TABLE IF EXISTS `notifications`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `notifications` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `sender_id` bigint unsigned NOT NULL COMMENT '''User who initiated/sent the notification''',
  `recipient_id` bigint unsigned DEFAULT NULL COMMENT '''User who receives the notification (null for emails to external recipients)''',
  `type` varchar(50) NOT NULL,
  `channel` varchar(20) NOT NULL DEFAULT 'push',
  `title` varchar(255) NOT NULL,
  `message` text NOT NULL,
  `content_type` varchar(20) NOT NULL DEFAULT 'plain_text',
  `email_recipients` text COMMENT '''JSON array of email recipients for email notifications''',
  `resend_message_id` varchar(255) DEFAULT NULL COMMENT '''Resend email message ID for tracking''',
  `read_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) DEFAULT NULL,
  `metadata` text COMMENT '''JSON object with metadata for payroll emails''',
  PRIMARY KEY (`id`),
  KEY `idx_notifications_channel` (`channel`),
  KEY `idx_sender_id` (`sender_id`),
  KEY `idx_recipient_id` (`recipient_id`),
  KEY `idx_notifications_content_type` (`content_type`),
  KEY `idx_notifications_sender_id` (`sender_id`),
  KEY `idx_notifications_recipient_id` (`recipient_id`),
  CONSTRAINT `fk_notifications_recipient` FOREIGN KEY (`recipient_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_notifications_sender` FOREIGN KEY (`sender_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=8108 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `ops_api_keys`
--

DROP TABLE IF EXISTS `ops_api_keys`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ops_api_keys` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(100) NOT NULL COMMENT 'agent identity (audit attribution)',
  `scope` varchar(16) NOT NULL COMMENT 'read_only | read_write',
  `key_prefix` varchar(20) NOT NULL,
  `key_hash` char(64) NOT NULL,
  `created_by` bigint unsigned NOT NULL,
  `last_used_at` datetime(3) DEFAULT NULL,
  `revoked_at` datetime(3) DEFAULT NULL,
  `write_window_expires_at` datetime(3) DEFAULT NULL COMMENT 'read_write auto-reverts to read_only after this instant',
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_ops_api_keys_key_hash` (`key_hash`),
  KEY `idx_ops_api_keys_revoked_at` (`revoked_at`),
  KEY `idx_ops_api_keys_write_window` (`write_window_expires_at`),
  KEY `fk_ops_api_keys_creator` (`created_by`),
  CONSTRAINT `fk_ops_api_keys_creator` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `outbox_event_handlers`
--

DROP TABLE IF EXISTS `outbox_event_handlers`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `outbox_event_handlers` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `outbox_event_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL,
  `handler_type` varchar(100) NOT NULL,
  `status` enum('pending','processing','completed','failed') NOT NULL DEFAULT 'pending',
  `retry_count` int NOT NULL DEFAULT '0',
  `max_retries` int NOT NULL DEFAULT '5',
  `last_error` text,
  `started_at` datetime(3) DEFAULT NULL,
  `completed_at` datetime(3) DEFAULT NULL,
  `next_retry_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_outbox_event_id` (`outbox_event_id`),
  KEY `idx_handler_type` (`handler_type`),
  KEY `idx_status` (`status`),
  KEY `idx_next_retry_at` (`next_retry_at`),
  KEY `idx_outbox_event_handler` (`outbox_event_id`,`handler_type`),
  CONSTRAINT `fk_outbox_event_handlers_outbox_event_id` FOREIGN KEY (`outbox_event_id`) REFERENCES `outbox_events` (`event_id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=69 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `outbox_events`
--

DROP TABLE IF EXISTS `outbox_events`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `outbox_events` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `event_id` varchar(36) NOT NULL COMMENT 'UUID of the event for idempotency',
  `event_type` varchar(100) NOT NULL COMMENT 'Type of event (e.g., TransactionCreated, SettlementCreated)',
  `aggregate_type` varchar(50) NOT NULL COMMENT 'Type of aggregate (transaction, settlement, ledger_entry)',
  `aggregate_id` bigint unsigned NOT NULL COMMENT 'ID of the aggregate',
  `payload` json NOT NULL COMMENT 'Event payload as JSON',
  `status` varchar(20) NOT NULL DEFAULT 'pending' COMMENT 'pending, published, failed',
  `retry_count` int NOT NULL DEFAULT '0' COMMENT 'Number of retry attempts',
  `max_retries` int NOT NULL DEFAULT '5' COMMENT 'Maximum number of retries',
  `last_error` text COMMENT 'Last error message if failed',
  `published_at` timestamp NULL DEFAULT NULL COMMENT 'When the event was successfully published',
  `next_retry_at` timestamp NULL DEFAULT NULL COMMENT 'When to retry next (exponential backoff)',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_event_id` (`event_id`),
  KEY `idx_status` (`status`),
  KEY `idx_aggregate` (`aggregate_type`,`aggregate_id`),
  KEY `idx_next_retry` (`status`,`next_retry_at`),
  KEY `idx_created_at` (`created_at`)
) ENGINE=InnoDB AUTO_INCREMENT=204 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='Transactional outbox for reliable event publishing';
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `payrates`
--

DROP TABLE IF EXISTS `payrates`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `payrates` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `payrate_json` json NOT NULL COMMENT '''custom format per project in format paytype: vnd_per_hour e.g. {"normal": 10000, "overtime": 15000, "weekend": 20000, "holiday": 25000}''',
  `from_date` date NOT NULL,
  `deleted_at` datetime(3) DEFAULT NULL,
  `created_by` bigint unsigned NOT NULL COMMENT '''User who created the payrate''',
  `created_at` datetime(3) DEFAULT NULL,
  `updated_at` datetime(3) DEFAULT NULL,
  `live_from_date` date GENERATED ALWAYS AS ((case when (`deleted_at` is null) then `from_date` else NULL end)) STORED,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_payrates_live_project_from_date` (`project_id`,`live_from_date`),
  KEY `idx_payrates_deleted_at` (`deleted_at`),
  KEY `fk_payrates_project` (`project_id`),
  KEY `fk_payrates_created_user` (`created_by`),
  CONSTRAINT `fk_payrates_created_user` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_payrates_project` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=106 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `project_employees`
--

DROP TABLE IF EXISTS `project_employees`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_employees` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `employee_id` bigint unsigned NOT NULL,
  `employee_name` varchar(255) NOT NULL,
  `employee_cccd` varchar(255) NOT NULL COMMENT '''Citizen ID - Can cong cong dan (12 digits)''',
  `employee_code` varchar(255) DEFAULT NULL COMMENT '''Factory-assigned code, optional''',
  `position` varchar(100) NOT NULL DEFAULT 'phổ thông' COMMENT '''Employee position for payrate calculation''',
  `start_date` date NOT NULL,
  `last_date` date DEFAULT NULL COMMENT '''NULL means currently active''',
  `deleted_at` datetime(3) DEFAULT NULL,
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) DEFAULT NULL,
  `updated_at` datetime(3) DEFAULT NULL,
  `payment_schedule` varchar(10) NOT NULL DEFAULT 'weekly' COMMENT '''Current payment schedule: weekly or monthly''',
  `pending_payment_schedule` varchar(10) DEFAULT NULL COMMENT '''Pending payment schedule change''',
  `schedule_effective_from` date DEFAULT NULL COMMENT '''Date when pending schedule change becomes effective''',
  `check_in_enabled` tinyint(1) NOT NULL DEFAULT '0',
  `pending_check_in_enabled` tinyint(1) DEFAULT NULL COMMENT 'Pending check-in enable awaiting activation',
  `check_in_effective_from` date DEFAULT NULL COMMENT 'Date when the pending check-in enable becomes effective',
  `advance_request_enabled` tinyint(1) NOT NULL DEFAULT '1' COMMENT 'Advance request kill switch: 0 = new advance requests blocked for this employee',
  `check_in_start_date` date DEFAULT NULL COMMENT 'Day the self check-in service started (day 1 of the chosen month)',
  PRIMARY KEY (`id`),
  KEY `idx_project_employees_deleted_at` (`deleted_at`),
  KEY `fk_project_employees_creator` (`created_by`),
  KEY `fk_project_employees_project` (`project_id`),
  KEY `fk_project_employees_employee` (`employee_id`),
  KEY `idx_project_employees_active` (`last_date`,`deleted_at`,`start_date`),
  KEY `idx_project_employees_employee_last_date` (`employee_id`,`last_date`),
  KEY `idx_project_employees_project_schedule_active` (`project_id`,`payment_schedule`,`last_date`,`deleted_at`),
  KEY `idx_project_employees_project_active` (`project_id`,`last_date`,`deleted_at`),
  KEY `idx_project_employees_employee_access` (`employee_id`,`created_by`,`deleted_at`),
  KEY `idx_project_employees_project_created_by` (`project_id`,`created_by`,`deleted_at`),
  KEY `idx_project_employees_partner_access` (`employee_id`,`created_by`,`deleted_at`),
  KEY `idx_project_employees_active_count` (`project_id`,`last_date`,`payment_schedule`,`deleted_at`),
  KEY `idx_project_employees_employee_created` (`employee_id`,`created_at` DESC,`deleted_at`),
  CONSTRAINT `fk_project_employees_creator` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_project_employees_employee` FOREIGN KEY (`employee_id`) REFERENCES `employees` (`id`),
  CONSTRAINT `fk_project_employees_project` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2172 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `project_users`
--

DROP TABLE IF EXISTS `project_users`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_users` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `user_id` bigint unsigned NOT NULL,
  `granted_by` bigint unsigned NOT NULL,
  `deleted_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) DEFAULT NULL,
  `updated_at` datetime(3) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_project_user_unique` (`project_id`,`user_id`,`deleted_at`),
  KEY `idx_project_users_user` (`user_id`),
  KEY `idx_project_users_granted_by` (`granted_by`),
  KEY `idx_project_users_deleted_at` (`deleted_at`),
  KEY `idx_project_users_user_access` (`user_id`,`project_id`,`deleted_at`),
  KEY `idx_project_users_access_lookup` (`user_id`,`project_id`,`deleted_at`),
  KEY `idx_project_users_access` (`project_id`,`user_id`,`deleted_at`),
  CONSTRAINT `fk_project_users_granted_by` FOREIGN KEY (`granted_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_project_users_granted_by_user` FOREIGN KEY (`granted_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_project_users_project` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`),
  CONSTRAINT `fk_project_users_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=549 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `projects`
--

DROP TABLE IF EXISTS `projects`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `projects` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `client_name` varchar(255) DEFAULT NULL COMMENT '''e.g. Nha may san xuat hoa my pham VERICO''',
  `name` varchar(255) NOT NULL COMMENT '''e.g. San xuat xa phong''',
  `code` varchar(255) DEFAULT NULL COMMENT '''Initials of client_name and YYMM of created_at date or manually input by users''',
  `description` text COMMENT '''Rich text format supported''',
  `total_payout_vnd` decimal(15,2) NOT NULL DEFAULT '0.00' COMMENT '''Total paid to employees to date''',
  `pending_payable_vnd` decimal(15,2) NOT NULL DEFAULT '0.00' COMMENT '''Pending payment to employees to date''',
  `pending_receivable_vnd` decimal(15,2) NOT NULL DEFAULT '0.00' COMMENT '''Pending payment from the partner (staffing company) to date''',
  `total_received_vnd` decimal(15,2) NOT NULL DEFAULT '0.00' COMMENT '''Total received from the partner to date''',
  `deleted_at` datetime(3) DEFAULT NULL,
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) DEFAULT NULL,
  `updated_at` datetime(3) DEFAULT NULL,
  `salary_period_from` bigint DEFAULT NULL COMMENT '''Day of previous month payroll period starts (0 or NULL = 1st)''',
  `salary_period_to` bigint DEFAULT NULL COMMENT '''Day of current month payroll period ends (0 or NULL = last day)''',
  `off_days` tinyint unsigned NOT NULL DEFAULT '0' COMMENT '''Bitmask of weekly off days: bit0=Sun,bit1=Mon,...,bit6=Sat. Default 0 = no fixed off days''',
  `is_flexible` tinyint(1) NOT NULL DEFAULT '0',
  `geofence_gates` json DEFAULT NULL COMMENT 'Array of {"name":"...","lat":0,"lng":0}',
  `geofence_radius_meters` int unsigned DEFAULT '100' COMMENT 'Project-wide geofence radius in meters',
  `shift_names` json DEFAULT NULL,
  `owner_revoked_at` datetime(3) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_projects_code` (`code`),
  KEY `fk_projects_creator` (`created_by`),
  KEY `idx_projects_created_at` (`created_at`),
  KEY `idx_projects_search_name` (`name`),
  KEY `idx_projects_search_code` (`code`),
  KEY `idx_projects_search_client` (`client_name`),
  KEY `idx_projects_created_by_dates` (`created_by`,`created_at`,`updated_at`),
  KEY `idx_projects_deleted_at` (`deleted_at`),
  KEY `idx_projects_access_user_lookup` (`deleted_at`,`created_by`,`created_at` DESC),
  CONSTRAINT `fk_projects_creator` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`),
  CONSTRAINT `chk_salary_period_from_range` CHECK (((`salary_period_from` >= 0) and (`salary_period_from` <= 31))),
  CONSTRAINT `chk_salary_period_to_range` CHECK (((`salary_period_to` >= 0) and (`salary_period_to` <= 31)))
) ENGINE=InnoDB AUTO_INCREMENT=85 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `push_subscriptions`
--

DROP TABLE IF EXISTS `push_subscriptions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `push_subscriptions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint unsigned NOT NULL,
  `endpoint` varchar(500) NOT NULL,
  `p256dh` varchar(200) NOT NULL,
  `auth` varchar(100) NOT NULL,
  `device_type` varchar(20) NOT NULL DEFAULT 'web',
  `created_at` datetime(3) DEFAULT NULL,
  `updated_at` datetime(3) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_push_sub_user_endpoint` (`user_id`,`endpoint`(191)),
  KEY `idx_push_sub_user_id` (`user_id`)
) ENGINE=InnoDB AUTO_INCREMENT=3991 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `schema_migrations`
--

DROP TABLE IF EXISTS `schema_migrations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `schema_migrations` (
  `version` bigint NOT NULL,
  `dirty` tinyint(1) NOT NULL DEFAULT '0',
  `applied_at` datetime(3) DEFAULT NULL,
  PRIMARY KEY (`version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `settings`
--

DROP TABLE IF EXISTS `settings`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `settings` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `key` varchar(100) NOT NULL,
  `value` text,
  `value_type` enum('string','number','boolean','json') DEFAULT 'string',
  `deleted_at` datetime(3) DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `active_key` varchar(100) GENERATED ALWAYS AS (if((`deleted_at` is null),`key`,NULL)) STORED,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_settings_active_key` (`active_key`),
  KEY `idx_settings_deleted_at` (`deleted_at`)
) ENGINE=InnoDB AUTO_INCREMENT=39 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `settlement_uploads`
--

DROP TABLE IF EXISTS `settlement_uploads`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `settlement_uploads` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `file_hash` char(64) NOT NULL,
  `uploaded_at` datetime(3) NOT NULL,
  `request_ids_json` json DEFAULT NULL,
  `settled_count` bigint NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_settlement_uploads_file_hash` (`file_hash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `settlements`
--

DROP TABLE IF EXISTS `settlements`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `settlements` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `transaction_id` bigint unsigned NOT NULL,
  `amount` bigint NOT NULL,
  `settlement_date` date NOT NULL,
  `proof_url` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL,
  `proof_asset_id` bigint unsigned DEFAULT NULL,
  `payment_method` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT 'cash',
  `notes` text CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci,
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) DEFAULT NULL,
  `updated_at` datetime(3) DEFAULT NULL,
  `deleted_at` datetime(3) DEFAULT NULL,
  `settlement_uuid` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '''Idempotency key for async processing''',
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_settlements_settlement_uuid` (`settlement_uuid`),
  KEY `idx_transaction_id` (`transaction_id`),
  KEY `idx_settlement_date` (`settlement_date`),
  KEY `idx_deleted_at` (`deleted_at`),
  KEY `idx_created_by` (`created_by`),
  KEY `fk_settlements_proof_asset` (`proof_asset_id`),
  KEY `idx_settlements_deleted_at` (`deleted_at`),
  CONSTRAINT `fk_settlements_creator` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_settlements_proof_asset` FOREIGN KEY (`proof_asset_id`) REFERENCES `assets` (`id`),
  CONSTRAINT `fk_transactions_settlements` FOREIGN KEY (`transaction_id`) REFERENCES `transactions` (`id`),
  CONSTRAINT `settlements_ibfk_1` FOREIGN KEY (`transaction_id`) REFERENCES `transactions` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `settlements_ibfk_2` FOREIGN KEY (`proof_asset_id`) REFERENCES `assets` (`id`) ON DELETE SET NULL,
  CONSTRAINT `settlements_ibfk_3` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB AUTO_INCREMENT=337 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `timesheet_edit_requests`
--

DROP TABLE IF EXISTS `timesheet_edit_requests`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `timesheet_edit_requests` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `timesheet_id` bigint unsigned NOT NULL COMMENT '''Foreign key to timesheets table''',
  `status` enum('pending','approved','rejected') CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL DEFAULT 'pending' COMMENT '''Request status''',
  `requested_by` bigint unsigned NOT NULL COMMENT '''User ID who requested the edit''',
  `approved_by` bigint unsigned DEFAULT NULL COMMENT '''Admin user ID who approved the request''',
  `rejected_by` bigint unsigned DEFAULT NULL COMMENT '''Admin user ID who rejected the request''',
  `deleted_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) DEFAULT NULL,
  `updated_at` datetime(3) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_ter_timesheet_id` (`timesheet_id`),
  KEY `idx_ter_status` (`status`),
  KEY `idx_ter_requested_by` (`requested_by`),
  KEY `idx_ter_created_at` (`created_at` DESC),
  KEY `idx_ter_deleted_at` (`deleted_at`),
  KEY `fk_timesheet_edit_requests_rejected_user` (`rejected_by`),
  KEY `fk_timesheet_edit_requests_approved_user` (`approved_by`),
  KEY `idx_timesheet_edit_requests_deleted_at` (`deleted_at`),
  CONSTRAINT `fk_ter_approved_by` FOREIGN KEY (`approved_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_ter_rejected_by` FOREIGN KEY (`rejected_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_ter_requested_by` FOREIGN KEY (`requested_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_ter_timesheet` FOREIGN KEY (`timesheet_id`) REFERENCES `timesheets` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_timesheet_edit_requests_approved_user` FOREIGN KEY (`approved_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_timesheet_edit_requests_rejected_user` FOREIGN KEY (`rejected_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_timesheet_edit_requests_requested_user` FOREIGN KEY (`requested_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_timesheet_edit_requests_timesheet` FOREIGN KEY (`timesheet_id`) REFERENCES `timesheets` (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=13 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='Tracks requests to edit approved timesheets';
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `timesheet_import_jobs`
--

DROP TABLE IF EXISTS `timesheet_import_jobs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `timesheet_import_jobs` (
  `asset_id` bigint unsigned NOT NULL,
  `project_id` bigint unsigned NOT NULL,
  `for_month` char(7) NOT NULL,
  `uploaded_by` bigint unsigned NOT NULL,
  `uploader_role` varchar(32) NOT NULL,
  `include_flexible_employees` tinyint(1) NOT NULL DEFAULT '0',
  `add_on_top` tinyint(1) NOT NULL DEFAULT '0',
  `status` enum('pending','processing','completed','failed') NOT NULL DEFAULT 'pending',
  `idempotency_key` varchar(128) NOT NULL,
  `request_fingerprint` char(64) NOT NULL,
  `active_scope_key` varchar(64) DEFAULT NULL,
  `attempt` int unsigned NOT NULL DEFAULT '0',
  `lease_expires_at` datetime(3) DEFAULT NULL,
  `started_at` datetime(3) DEFAULT NULL,
  `processed_at` datetime(3) DEFAULT NULL,
  `audit_logged_at` datetime(3) DEFAULT NULL,
  `last_error` text,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`asset_id`),
  UNIQUE KEY `uq_timesheet_import_idempotency` (`uploaded_by`,`idempotency_key`),
  UNIQUE KEY `uq_timesheet_import_active_scope` (`active_scope_key`),
  KEY `idx_timesheet_import_recovery` (`status`,`lease_expires_at`),
  KEY `fk_timesheet_import_project` (`project_id`),
  CONSTRAINT `fk_timesheet_import_asset` FOREIGN KEY (`asset_id`) REFERENCES `assets` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_timesheet_import_project` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`),
  CONSTRAINT `fk_timesheet_import_uploader` FOREIGN KEY (`uploaded_by`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `timesheets`
--

DROP TABLE IF EXISTS `timesheets`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `timesheets` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `employee_id` bigint unsigned NOT NULL,
  `payrate_id` bigint unsigned NOT NULL COMMENT '''Reference to payrate config used''',
  `date` date NOT NULL,
  `hours_worked` decimal(4,2) NOT NULL DEFAULT '0.00' COMMENT '''Hours worked (0.00-99.99)''',
  `paytype` varchar(100) NOT NULL COMMENT '''Flexible paytype from payrate config''',
  `payrate` bigint NOT NULL COMMENT '''VND amount from payrates config''',
  `amount` bigint NOT NULL DEFAULT '0',
  `timesheet_status` enum('pending_approval','approved','rejected') NOT NULL DEFAULT 'pending_approval',
  `payment_status` enum('pending','paid','failed','cancelled') NOT NULL DEFAULT 'pending',
  `allowed_edit` tinyint(1) NOT NULL DEFAULT '0' COMMENT '''Flag indicating if timesheet is allowed to be edited after approval''',
  `request_edit_id` bigint unsigned DEFAULT NULL COMMENT '''Pending edit request id''',
  `payment_reference` varchar(255) DEFAULT NULL COMMENT '''Bank transaction reference''',
  `payment_date` date DEFAULT NULL,
  `paid_amount` bigint DEFAULT '0' COMMENT '''Total amount paid for this timesheet''',
  `paid_at` datetime(3) DEFAULT NULL,
  `deleted_at` datetime(3) DEFAULT NULL,
  `created_by` bigint unsigned NOT NULL,
  `approved_by` bigint unsigned DEFAULT NULL COMMENT '''Admin who approved the timesheet''',
  `approved_at` datetime(3) DEFAULT NULL,
  `rejection_reason` text,
  `created_at` datetime(3) DEFAULT NULL,
  `updated_at` datetime(3) DEFAULT NULL,
  `force_payroll` tinyint(1) NOT NULL DEFAULT '0',
  `revenue_receivable` bigint unsigned DEFAULT '0' COMMENT '''Revenue to receive from client for advance cash service fee''',
  `revenue_paid` tinyint(1) DEFAULT '0' COMMENT '''Whether revenue has been received from client''',
  `transaction_id` bigint unsigned DEFAULT NULL COMMENT '''Linked revenue transaction for this timesheet''',
  PRIMARY KEY (`id`),
  KEY `idx_timesheets_deleted_at` (`deleted_at`),
  KEY `fk_timesheets_payrate` (`payrate_id`),
  KEY `idx_timesheets_project_employee_date` (`project_id`,`employee_id`,`date`),
  KEY `idx_timesheets_created_by` (`created_by`),
  KEY `idx_timesheets_approved_by` (`approved_by`),
  KEY `idx_timesheets_force_payroll` (`force_payroll`),
  KEY `idx_timesheets_request_edit_id` (`request_edit_id`),
  KEY `idx_timesheets_transaction_id` (`transaction_id`),
  KEY `idx_timesheets_project_created` (`project_id`,`created_at`),
  KEY `idx_timesheets_payment_paid_at` (`payment_status`,`paid_at`),
  KEY `idx_timesheets_employee_payment_paid` (`employee_id`,`payment_status`,`paid_at`),
  KEY `idx_timesheets_employee_date_deleted` (`employee_id`,`date`,`deleted_at`),
  KEY `idx_timesheets_access_control_edit` (`deleted_at`,`allowed_edit`,`request_edit_id`,`updated_at` DESC),
  KEY `idx_timesheets_date_status` (`deleted_at`,`date`,`timesheet_status`,`payment_status`),
  KEY `idx_timesheets_updated_at_filter` (`deleted_at`,`updated_at` DESC,`allowed_edit`,`request_edit_id`),
  KEY `idx_timesheets_access_complex` (`deleted_at`,`employee_id`,`created_by`,`date`,`timesheet_status`,`payment_status`,`updated_at` DESC),
  KEY `idx_timesheets_date_access_control` (`date`,`deleted_at`,`employee_id`,`created_by`,`timesheet_status`,`payment_status`),
  KEY `idx_timesheets_payment_history` (`payment_status`,`deleted_at`,`paid_at`,`project_id`,`employee_id`),
  KEY `idx_timesheets_employee_project_date` (`employee_id`,`project_id`,`date`,`deleted_at`),
  KEY `idx_timesheets_employee_date_status` (`employee_id`,`date`,`deleted_at`,`timesheet_status`),
  KEY `idx_timesheets_created_by_date_status` (`created_by`,`date`,`payment_status`,`deleted_at`),
  KEY `idx_timesheets_employee_payment_date` (`employee_id`,`payment_status`,`payment_date`,`deleted_at`),
  KEY `idx_timesheets_payment_status_paid_at` (`payment_status`,`paid_at`,`deleted_at`),
  KEY `idx_timesheets_project_id_date_deleted` (`project_id`,`date`,`deleted_at`),
  KEY `idx_timesheets_paid_date_cover` (`payment_status`,`deleted_at`,`date`,`employee_id`,`paid_amount`),
  CONSTRAINT `fk_timesheets_approved_user` FOREIGN KEY (`approved_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_timesheets_created_user` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_timesheets_employee` FOREIGN KEY (`employee_id`) REFERENCES `employees` (`id`),
  CONSTRAINT `fk_timesheets_payrate` FOREIGN KEY (`payrate_id`) REFERENCES `payrates` (`id`),
  CONSTRAINT `fk_timesheets_project` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`),
  CONSTRAINT `fk_timesheets_request_edit_id` FOREIGN KEY (`request_edit_id`) REFERENCES `timesheet_edit_requests` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB AUTO_INCREMENT=99187 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `transaction_codes`
--

DROP TABLE IF EXISTS `transaction_codes`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `transaction_codes` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(255) NOT NULL COMMENT 'Unique code VFIC-{uuid}',
  `data` json NOT NULL COMMENT '{"adv_pay_requests": [1, 2, 3]}',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_code` (`code`)
) ENGINE=InnoDB AUTO_INCREMENT=9666 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `transactions`
--

DROP TABLE IF EXISTS `transactions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `transactions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `description` text CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL,
  `transaction_type` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL,
  `amount` bigint NOT NULL,
  `loan_principal_amount` bigint NOT NULL DEFAULT '0',
  `loan_interest_amount` bigint NOT NULL DEFAULT '0',
  `party` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL,
  `loan_id` bigint unsigned DEFAULT NULL,
  `status` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL DEFAULT 'pending',
  `url` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL,
  `asset_id` bigint unsigned DEFAULT NULL,
  `user_id` bigint unsigned DEFAULT NULL,
  `reversed_transaction_id` bigint unsigned DEFAULT NULL,
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) DEFAULT NULL,
  `updated_at` datetime(3) DEFAULT NULL,
  `deleted_at` datetime(3) DEFAULT NULL,
  `settled_amount` bigint NOT NULL DEFAULT '0',
  `transaction_code` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_status` (`status`),
  KEY `idx_transaction_type` (`transaction_type`),
  KEY `idx_created_by` (`created_by`),
  KEY `idx_party` (`party`),
  KEY `idx_created_at` (`created_at`),
  KEY `idx_deleted_at` (`deleted_at`),
  KEY `idx_settled_amount` (`settled_amount`),
  KEY `fk_transactions_user` (`user_id`),
  KEY `idx_transactions_loan_id` (`loan_id`),
  KEY `fk_transactions_asset` (`asset_id`),
  KEY `fk_transactions_reversed_by_transaction` (`reversed_transaction_id`),
  KEY `idx_transactions_deleted_at` (`deleted_at`),
  KEY `idx_transactions_reversed_txn_id` (`reversed_transaction_id`),
  KEY `idx_transactions_status_created` (`status`,`created_at`),
  CONSTRAINT `fk_transactions_asset` FOREIGN KEY (`asset_id`) REFERENCES `assets` (`id`),
  CONSTRAINT `fk_transactions_creator` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_transactions_loan` FOREIGN KEY (`loan_id`) REFERENCES `loans` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_transactions_reversed_by_transaction` FOREIGN KEY (`reversed_transaction_id`) REFERENCES `transactions` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_transactions_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `transactions_ibfk_2` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `transactions_ibfk_3` FOREIGN KEY (`asset_id`) REFERENCES `assets` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB AUTO_INCREMENT=405 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `transfer_uploads`
--

DROP TABLE IF EXISTS `transfer_uploads`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `transfer_uploads` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `cycle` tinyint unsigned NOT NULL COMMENT 'Pay cycle 1..4 (clock.TimesheetKyCount)',
  `work_month` char(7) NOT NULL COMMENT 'YYYY-MM the Ky belongs to',
  `file_hash` char(64) NOT NULL COMMENT 'SHA-256 of the upload; idempotency key (settlement_uploads pattern)',
  `original_filename` varchar(255) NOT NULL,
  `asset_id` bigint unsigned DEFAULT NULL COMMENT 'Stored file (assets)',
  `uploaded_by` bigint unsigned NOT NULL,
  `status` enum('pending','verified','rejected') NOT NULL DEFAULT 'pending',
  `parsed_rows` int NOT NULL DEFAULT '0' COMMENT 'rows parsed from the file (dashboard recon block)',
  `matched_rows` int NOT NULL DEFAULT '0' COMMENT 'rows matched to approved timesheets (dashboard recon block)',
  `reject_reason` varchar(500) DEFAULT NULL,
  `verified_at` datetime(3) DEFAULT NULL,
  `verified_by` bigint unsigned DEFAULT NULL,
  `created_at` datetime(3) DEFAULT NULL,
  `updated_at` datetime(3) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_transfer_uploads_file_hash` (`file_hash`),
  KEY `idx_transfer_uploads_cycle_month` (`cycle`,`work_month`,`status`),
  KEY `fk_transfer_uploads_asset` (`asset_id`),
  KEY `fk_transfer_uploads_uploader` (`uploaded_by`),
  CONSTRAINT `fk_transfer_uploads_asset` FOREIGN KEY (`asset_id`) REFERENCES `assets` (`id`),
  CONSTRAINT `fk_transfer_uploads_uploader` FOREIGN KEY (`uploaded_by`) REFERENCES `users` (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=4 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `users`
--

DROP TABLE IF EXISTS `users`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `users` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `username` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL,
  `email` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL,
  `password` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL,
  `fullname` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL,
  `role` enum('admin','quanly','ketoan','giamdoc','nhanvien') NOT NULL DEFAULT 'nhanvien',
  `deleted_at` datetime(3) DEFAULT NULL,
  `last_login` datetime(3) DEFAULT NULL,
  `tokens_invalid_before` datetime(3) DEFAULT NULL COMMENT 'when set, any JWT issued before this instant is rejected on validate; used by RevokeUserTokens',
  `created_at` datetime(3) DEFAULT NULL,
  `updated_at` datetime(3) DEFAULT NULL,
  `cccd` varchar(20) DEFAULT NULL COMMENT '''Citizen ID for admin/partner login''',
  `mobile` varchar(15) DEFAULT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_users_username` (`username`),
  UNIQUE KEY `unique_user_cccd_deleted_at` (`cccd`,`deleted_at`),
  UNIQUE KEY `unique_user_mobile_deleted_at` (`mobile`,`deleted_at`),
  KEY `idx_users_deleted_at` (`deleted_at`),
  KEY `idx_users_role` (`role`,`deleted_at`),
  KEY `idx_users_email_nonunique` (`email`),
  KEY `idx_users_email` (`email`),
  KEY `idx_users_last_login` (`last_login`)
) ENGINE=InnoDB AUTO_INCREMENT=2039 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `wallet_balance_alert_states`
--

DROP TABLE IF EXISTS `wallet_balance_alert_states`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `wallet_balance_alert_states` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `is_below` tinyint(1) NOT NULL DEFAULT '0',
  `last_notified_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `wallet_ipn`
--

DROP TABLE IF EXISTS `wallet_ipn`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `wallet_ipn` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `provider` varchar(32) NOT NULL DEFAULT '9pay',
  `invoice_no` varchar(128) NOT NULL DEFAULT '',
  `request_id` varchar(64) NOT NULL DEFAULT '',
  `status` varchar(32) NOT NULL,
  `amount` bigint NOT NULL DEFAULT '0',
  `raw_error_code` varchar(32) NOT NULL DEFAULT '',
  `failure_reason` text,
  `raw_payload` json DEFAULT NULL,
  `processing_status` varchar(32) NOT NULL DEFAULT 'pending',
  `processing_error` text,
  `wallet_payment_id` bigint unsigned DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `processed_at` datetime(3) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_wi_invoice_no` (`invoice_no`),
  KEY `idx_wi_request_id` (`request_id`),
  KEY `idx_wi_status_created` (`processing_status`,`created_at`),
  KEY `idx_wi_wallet_payment_id` (`wallet_payment_id`)
) ENGINE=InnoDB AUTO_INCREMENT=1439 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `wallet_payments`
--

DROP TABLE IF EXISTS `wallet_payments`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `wallet_payments` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `txn_id` char(36) NOT NULL,
  `request_id` varchar(64) NOT NULL,
  `invoice_no` varchar(128) DEFAULT NULL,
  `provider` varchar(16) NOT NULL DEFAULT '9pay',
  `requested_amount` bigint NOT NULL,
  `fee` bigint NOT NULL DEFAULT '0',
  `recipient_name` varchar(255) NOT NULL DEFAULT '',
  `recipient_account_no` varchar(64) NOT NULL DEFAULT '',
  `recipient_bank` varchar(64) NOT NULL DEFAULT '',
  `description` text,
  `status` varchar(32) NOT NULL DEFAULT 'pending',
  `error_code` varchar(32) DEFAULT NULL,
  `error_message` text,
  `entity_id` bigint unsigned DEFAULT NULL,
  `created_by` bigint unsigned DEFAULT NULL,
  `version` bigint NOT NULL DEFAULT '0',
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  `settled_at` datetime(3) DEFAULT NULL,
  `reconciled_at` datetime(3) DEFAULT NULL,
  `resolution_source` varchar(32) DEFAULT NULL COMMENT 'ipn, status_inquiry, manual, or reconciliation',
  `batch_id` varchar(64) DEFAULT NULL,
  `bulk_transfer_batch_id` bigint unsigned DEFAULT NULL,
  `bulk_transfer_order` int unsigned DEFAULT NULL,
  `vfic_code` varchar(32) DEFAULT NULL,
  `enqueue_state` varchar(16) DEFAULT 'enqueued',
  `sweeper_retry_count` int unsigned NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_wp_txn_id` (`txn_id`),
  UNIQUE KEY `idx_wp_request_id` (`request_id`),
  UNIQUE KEY `uk_wp_provider_invoice_no` (`provider`,`invoice_no`),
  KEY `idx_wp_invoice_no` (`invoice_no`),
  KEY `idx_wp_status_created` (`status`,`created_at`),
  KEY `idx_wp_entity_id` (`entity_id`),
  KEY `idx_wp_created_by` (`created_by`),
  KEY `idx_wp_reconciled` (`reconciled_at`),
  KEY `idx_wallet_payments_batch_id` (`batch_id`),
  KEY `idx_wp_provider_status` (`provider`,`status`,`created_at`),
  KEY `idx_wp_provider_status_updated` (`provider`,`status`,`updated_at`),
  KEY `idx_wp_bulk_batch` (`bulk_transfer_batch_id`),
  KEY `idx_wp_vfic_code` (`vfic_code`)
) ENGINE=InnoDB AUTO_INCREMENT=1594 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `wallet_topups`
--

DROP TABLE IF EXISTS `wallet_topups`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `wallet_topups` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `provider` varchar(16) NOT NULL DEFAULT '9pay',
  `amount` bigint NOT NULL,
  `bank_ref` varchar(128) NOT NULL,
  `occurred_at` datetime(3) NOT NULL,
  `note` text,
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  `version` bigint NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_wt_bank_ref` (`bank_ref`),
  KEY `idx_wt_occurred_at` (`occurred_at`),
  KEY `idx_wt_created_by` (`created_by`),
  KEY `idx_wt_provider_created` (`provider`,`created_at`)
) ENGINE=InnoDB AUTO_INCREMENT=428 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `zns_messages`
--

DROP TABLE IF EXISTS `zns_messages`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `zns_messages` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `feature` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  `template_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  `phone` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  `provider_msg_id` varchar(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  `provider_code` int NOT NULL DEFAULT '0',
  `error_msg` varchar(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  `duration_ms` int unsigned NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  KEY `idx_zns_messages_created_at` (`created_at`),
  KEY `idx_zns_messages_feature` (`feature`),
  KEY `idx_zns_messages_status` (`status`),
  KEY `idx_zns_messages_phone` (`phone`)
) ENGINE=InnoDB AUTO_INCREMENT=2610 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;

-- Dump completed on 2026-11-30  5:08:10
