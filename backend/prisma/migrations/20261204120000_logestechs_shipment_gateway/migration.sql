-- Logestechs Shipment Gateway: provider create/status/cancel state on the existing shipments row. Additive only.

-- AlterTable
ALTER TABLE `shipments` ADD COLUMN `cancel_last_error` VARCHAR(500) NULL,
    ADD COLUMN `cancel_response` JSON NULL,
    ADD COLUMN `cancel_status` ENUM('PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'UNKNOWN') NULL,
    ADD COLUMN `cancelled_at` DATETIME(3) NULL,
    ADD COLUMN `create_attempts` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `create_request` JSON NULL,
    ADD COLUMN `create_response` JSON NULL,
    ADD COLUMN `provider_created_at` DATETIME(3) NULL,
    ADD COLUMN `status_response` JSON NULL,
    ADD COLUMN `status_synced_at` DATETIME(3) NULL;
