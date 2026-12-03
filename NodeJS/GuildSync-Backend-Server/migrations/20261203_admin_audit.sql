-- Additive, idempotent audit trail for System Diagnostics. Retained separately
-- from guildsync_system_logs so ordinary log cleanup cannot remove it.

CREATE TABLE IF NOT EXISTS guildsync_admin_audit (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 actor_id VARCHAR(128) NOT NULL,
 action VARCHAR(64) NOT NULL,
 details_json TEXT NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 INDEX idx_admin_audit_created (created_at,id)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;