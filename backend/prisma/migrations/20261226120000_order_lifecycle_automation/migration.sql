-- Order lifecycle automation: durable jobs (outbox / scheduler), real-time notification recovery, automatic PREPARING +
-- shipment creation after INBUCO approval, Logestechs webhook + shipment events, 24-hour automatic completion, order event
-- history, policy-based after-sales (partial returns, exchanges, inspection, private evidence).
-- ADDITIVE ONLY: nullable / defaulted columns, four new tables, appended enum member (EXCHANGED, at the end so MySQL keeps
-- existing index values). No column or table is dropped or renamed; no existing row is modified; no backfill is fabricated
-- (historical orders keep NULL lifecycle timestamps and are handled by manual review). Do NOT apply to production before
-- review: `npx prisma migrate deploy` in the release window (docs/order-lifecycle/PRODUCTION_DEPLOYMENT_CHECKLIST.md).
-- AlterTable
ALTER TABLE `orders` ADD COLUMN `auto_complete_due_at` DATETIME(3) NULL,
    ADD COLUMN `completion_source` VARCHAR(30) NULL,
    ADD COLUMN `delivery_event_ref` VARCHAR(191) NULL,
    ADD COLUMN `finalized_at` DATETIME(3) NULL,
    ADD COLUMN `receipt_confirmed_at` DATETIME(3) NULL,
    ADD COLUMN `received_at` DATETIME(3) NULL;

-- AlterTable
ALTER TABLE `shipments` ADD COLUMN `delivered_at` DATETIME(3) NULL,
    ADD COLUMN `exception_at` DATETIME(3) NULL,
    ADD COLUMN `exception_reason` VARCHAR(100) NULL,
    ADD COLUMN `expected_delivery_at` DATETIME(3) NULL,
    ADD COLUMN `expected_delivery_kind` VARCHAR(10) NULL,
    ADD COLUMN `expected_delivery_raw` VARCHAR(100) NULL,
    ADD COLUMN `handed_over_at` DATETIME(3) NULL,
    ADD COLUMN `last_event_at` DATETIME(3) NULL,
    ADD COLUMN `normalized_status` VARCHAR(40) NULL;

-- AlterTable
ALTER TABLE `refund_requests` ADD COLUMN `inspected_at` DATETIME(3) NULL,
    ADD COLUMN `inspected_by` CHAR(36) NULL,
    ADD COLUMN `overridden_by` CHAR(36) NULL,
    ADD COLUMN `override_reason` VARCHAR(500) NULL,
    ADD COLUMN `policy_evaluation` JSON NULL,
    ADD COLUMN `policy_version` VARCHAR(40) NULL,
    ADD COLUMN `price_difference_amount` DECIMAL(12, 2) NULL,
    ADD COLUMN `price_difference_status` VARCHAR(30) NULL,
    ADD COLUMN `refund_due_at` DATETIME(3) NULL,
    ADD COLUMN `request_type` VARCHAR(20) NOT NULL DEFAULT 'REFUND',
    ADD COLUMN `return_received_at` DATETIME(3) NULL,
    ADD COLUMN `review_reasons` JSON NULL,
    ADD COLUMN `review_required` BOOLEAN NOT NULL DEFAULT false,
    MODIFY `status` ENUM('REQUESTED', 'APPROVED', 'REJECTED', 'PROCESSING', 'REFUNDED', 'FAILED', 'UNKNOWN', 'EXCHANGED') NOT NULL DEFAULT 'REQUESTED';

-- AlterTable
ALTER TABLE `refund_request_items` ADD COLUMN `inspection_outcome` VARCHAR(30) NULL,
    ADD COLUMN `received_quantity` SMALLINT NULL,
    ADD COLUMN `replacement_product_id` CHAR(36) NULL,
    ADD COLUMN `replacement_product_name` VARCHAR(200) NULL,
    ADD COLUMN `replacement_unit_price` DECIMAL(12, 2) NULL,
    ADD COLUMN `restock_quantity` SMALLINT NULL;

-- AlterTable
ALTER TABLE `refund_request_history` MODIFY `from_status` ENUM('REQUESTED', 'APPROVED', 'REJECTED', 'PROCESSING', 'REFUNDED', 'FAILED', 'UNKNOWN', 'EXCHANGED') NULL,
    MODIFY `to_status` ENUM('REQUESTED', 'APPROVED', 'REJECTED', 'PROCESSING', 'REFUNDED', 'FAILED', 'UNKNOWN', 'EXCHANGED') NOT NULL;

-- AlterTable
ALTER TABLE `order_status_history` ADD COLUMN `actor_type` VARCHAR(20) NULL,
    ADD COLUMN `correlation_id` VARCHAR(64) NULL,
    ADD COLUMN `customer_visible` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `dedupe_key` VARCHAR(191) NULL,
    ADD COLUMN `event_type` VARCHAR(40) NOT NULL DEFAULT 'STATUS_CHANGED',
    ADD COLUMN `metadata` JSON NULL,
    ADD COLUMN `provider_event_id` VARCHAR(191) NULL,
    ADD COLUMN `reason_code` VARCHAR(40) NULL,
    ADD COLUMN `related_request_id` CHAR(36) NULL,
    ADD COLUMN `source` VARCHAR(20) NULL;

-- CreateTable
CREATE TABLE `background_jobs` (
    `id` CHAR(36) NOT NULL,
    `type` VARCHAR(60) NOT NULL,
    `dedupe_key` VARCHAR(191) NOT NULL,
    `payload` JSON NOT NULL,
    `status` ENUM('PENDING', 'PROCESSING', 'SUCCEEDED', 'DEAD', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `run_at` DATETIME(3) NOT NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `max_attempts` INTEGER NOT NULL DEFAULT 8,
    `locked_by` VARCHAR(64) NULL,
    `locked_until` DATETIME(3) NULL,
    `last_error` VARCHAR(1000) NULL,
    `result` JSON NULL,
    `completed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `uq_background_jobs_dedupe`(`dedupe_key`),
    INDEX `idx_background_jobs_due`(`status`, `run_at`),
    INDEX `idx_background_jobs_type`(`type`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `shipment_events` (
    `id` CHAR(36) NOT NULL,
    `shipment_id` CHAR(36) NOT NULL,
    `order_id` CHAR(36) NOT NULL,
    `source` VARCHAR(20) NOT NULL,
    `raw_status` VARCHAR(100) NULL,
    `normalized_status` VARCHAR(40) NULL,
    `provider_event_id` VARCHAR(191) NULL,
    `webhook_event_id` CHAR(36) NULL,
    `occurred_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_shipment_events_order`(`order_id`, `created_at`),
    INDEX `idx_shipment_events_shipment`(`shipment_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `logestechs_webhook_events` (
    `id` CHAR(36) NOT NULL,
    `body_hash` CHAR(64) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'RECEIVED',
    `attempts` INTEGER NOT NULL DEFAULT 1,
    `identifiers` JSON NULL,
    `raw_status` VARCHAR(100) NULL,
    `shipment_id` CHAR(36) NULL,
    `order_id` CHAR(36) NULL,
    `payload` JSON NULL,
    `error` VARCHAR(1000) NULL,
    `received_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `processed_at` DATETIME(3) NULL,

    UNIQUE INDEX `uq_logestechs_webhook_body_hash`(`body_hash`),
    INDEX `idx_logestechs_webhook_status`(`status`, `received_at`),
    INDEX `idx_logestechs_webhook_order`(`order_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `after_sales_evidence` (
    `id` CHAR(36) NOT NULL,
    `order_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `refund_request_id` CHAR(36) NULL,
    `storage_key` VARCHAR(255) NOT NULL,
    `mime_type` VARCHAR(40) NOT NULL,
    `size_bytes` INTEGER NOT NULL,
    `sha256` CHAR(64) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_after_sales_evidence_order`(`order_id`, `user_id`),
    INDEX `idx_after_sales_evidence_request`(`refund_request_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `idx_orders_auto_complete` ON `orders`(`status`, `auto_complete_due_at`);

-- CreateIndex
CREATE INDEX `idx_refund_requests_review` ON `refund_requests`(`review_required`, `status`);

-- CreateIndex
CREATE UNIQUE INDEX `uq_osh_dedupe_key` ON `order_status_history`(`dedupe_key`);

-- AddForeignKey
ALTER TABLE `shipment_events` ADD CONSTRAINT `shipment_events_shipment_id_fkey` FOREIGN KEY (`shipment_id`) REFERENCES `shipments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `after_sales_evidence` ADD CONSTRAINT `after_sales_evidence_refund_request_id_fkey` FOREIGN KEY (`refund_request_id`) REFERENCES `refund_requests`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
