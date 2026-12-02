-- INBUCO outgoing order.cancelled: cancellation state on the ERP submission. Additive only.

-- AlterTable
ALTER TABLE `erp_order_submissions` ADD COLUMN `cancel_accepted_at` DATETIME(3) NULL,
    ADD COLUMN `cancel_last_error` VARCHAR(500) NULL,
    ADD COLUMN `cancel_status` ENUM('PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'UNKNOWN') NULL;

