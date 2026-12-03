-- Additive, idempotent health tables; also initialized automatically at service startup.

CREATE TABLE IF NOT EXISTS guildsync_service_health (
 collector_id VARCHAR(128) NOT NULL, service VARCHAR(32) NOT NULL, instance_id VARCHAR(128) NOT NULL,
 component VARCHAR(80) NOT NULL, state VARCHAR(16) NOT NULL, observed_at DATETIME(3) NOT NULL,
 sequence BIGINT UNSIGNED NOT NULL, snapshot_json MEDIUMTEXT NOT NULL,
 PRIMARY KEY (collector_id,service,instance_id,component), INDEX idx_health_observed (observed_at)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS guildsync_health_history (
 row_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 event_id CHAR(36) NOT NULL, producer_service VARCHAR(32) NOT NULL, producer_instance VARCHAR(128) NOT NULL,
 collector_id VARCHAR(128) NOT NULL, service VARCHAR(32) NOT NULL, instance_id VARCHAR(128) NOT NULL,
 component VARCHAR(80) NOT NULL, from_state VARCHAR(16) NOT NULL, to_state VARCHAR(16) NOT NULL,
 observed_at DATETIME(3) NOT NULL, received_at DATETIME(3) NOT NULL, snapshot_json MEDIUMTEXT NOT NULL,
 UNIQUE KEY uq_health_event (producer_service,producer_instance,event_id),
 INDEX idx_health_history_time (received_at,row_id), INDEX idx_health_history_service (service,component,received_at,row_id),
 INDEX idx_health_history_instance (instance_id,received_at,row_id)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
