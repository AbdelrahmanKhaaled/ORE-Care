-- INBUCO notifications (Phase 3): webhook event log, order confirmation/cancellation fields, release movement type,
-- reconciliation run type. Additive only: enum values are appended, no data is changed or removed.

-- AlterTable
ALTER TABLE `inventory_movements` MODIFY `type` ENUM('RESTOCK', 'SALE', 'ORDER_CANCELLED', 'ADJUSTMENT', 'RETURN', 'ERP_CONFIRMED') NOT NULL;

-- AlterTable
ALTER TABLE `erp_order_submissions` ADD COLUMN `erp_cancel_reason` VARCHAR(500) NULL,
    ADD COLUMN `erp_cancelled_at` DATETIME(3) NULL,
    ADD COLUMN `erp_confirmed_at` DATETIME(3) NULL,
    ADD COLUMN `erp_invoice` JSON NULL;

-- AlterTable
ALTER TABLE `erp_sync_runs` MODIFY `type` ENUM('FULL', 'INCREMENTAL', 'STOCK', 'RECONCILIATION') NOT NULL;

-- CreateTable
CREATE TABLE `erp_webhook_events` (
    `id` CHAR(36) NOT NULL,
    `event_type` VARCHAR(40) NOT NULL,
    `store_id` VARCHAR(191) NULL,
    `sent_at` DATETIME(3) NULL,
    `body_hash` CHAR(64) NOT NULL,
    `status` ENUM('RECEIVED', 'PROCESSED', 'FAILED', 'IGNORED') NOT NULL DEFAULT 'RECEIVED',
    `attempts` INTEGER NOT NULL DEFAULT 1,
    `entity_ids` JSON NULL,
    `result` JSON NULL,
    `error` VARCHAR(1000) NULL,
    `received_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `processed_at` DATETIME(3) NULL,

    UNIQUE INDEX `uq_erp_webhook_events_body_hash`(`body_hash`),
    INDEX `idx_erp_webhook_events_type_received`(`event_type`, `received_at`),
    INDEX `idx_erp_webhook_events_status_received`(`status`, `received_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;


