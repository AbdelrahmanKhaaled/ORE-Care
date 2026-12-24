-- ERP approval gate + post-delivery refund requests.
-- ADDITIVE ONLY: two nullable columns on existing tables and three new tables. No column or table is dropped, renamed
-- or rewritten, and no existing row is touched (instant ALTERs on MySQL 8). Do NOT apply to production before review:
-- run `npx prisma migrate deploy` in the release window (see docs/api/refund-requests.md, "Deployment").

-- AlterTable
ALTER TABLE `erp_order_submissions` ADD COLUMN `erp_approval_branch_id` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `order_status_history` ADD COLUMN `internal_note` VARCHAR(500) NULL;

-- CreateTable
CREATE TABLE `refund_requests` (
    `id` CHAR(36) NOT NULL,
    `order_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `status` ENUM('REQUESTED', 'APPROVED', 'REJECTED', 'PROCESSING', 'REFUNDED', 'FAILED', 'UNKNOWN') NOT NULL DEFAULT 'REQUESTED',
    `reason_code` ENUM('CHANGE_OF_MIND', 'DEFECTIVE', 'DAMAGED', 'WRONG_ITEM') NULL,
    `reason` VARCHAR(1000) NOT NULL,
    `is_full_refund` BOOLEAN NOT NULL,
    `requested_amount` DECIMAL(12, 2) NOT NULL,
    `approved_amount` DECIMAL(12, 2) NULL,
    `currency` CHAR(3) NOT NULL,
    `payment_id` CHAR(36) NULL,
    `method` ENUM('CASH_ON_DELIVERY') NOT NULL,
    `review_note` VARCHAR(500) NULL,
    `reviewed_by` CHAR(36) NULL,
    `reviewed_at` DATETIME(3) NULL,
    `payout_method` ENUM('IBAN', 'EWALLET') NULL,
    `payout_destination` VARCHAR(255) NULL,
    `payout_mask` VARCHAR(40) NULL,
    `payout_reference` VARCHAR(191) NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `last_error` VARCHAR(500) NULL,
    `processed_by` CHAR(36) NULL,
    `processed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `idx_refund_requests_order`(`order_id`, `status`),
    INDEX `idx_refund_requests_user`(`user_id`, `created_at`),
    INDEX `idx_refund_requests_status`(`status`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `refund_request_items` (
    `id` CHAR(36) NOT NULL,
    `refund_request_id` CHAR(36) NOT NULL,
    `order_item_id` CHAR(36) NOT NULL,
    `quantity` SMALLINT NOT NULL,
    `unit_price` DECIMAL(12, 2) NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,

    INDEX `idx_refund_request_items_order_item`(`order_item_id`),
    UNIQUE INDEX `uq_refund_request_items_line`(`refund_request_id`, `order_item_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `refund_request_history` (
    `id` CHAR(36) NOT NULL,
    `refund_request_id` CHAR(36) NOT NULL,
    `from_status` ENUM('REQUESTED', 'APPROVED', 'REJECTED', 'PROCESSING', 'REFUNDED', 'FAILED', 'UNKNOWN') NULL,
    `to_status` ENUM('REQUESTED', 'APPROVED', 'REJECTED', 'PROCESSING', 'REFUNDED', 'FAILED', 'UNKNOWN') NOT NULL,
    `note` VARCHAR(500) NULL,
    `changed_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_refund_request_history`(`refund_request_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `refund_requests` ADD CONSTRAINT `refund_requests_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `refund_requests` ADD CONSTRAINT `refund_requests_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `refund_requests` ADD CONSTRAINT `refund_requests_payment_id_fkey` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `refund_request_items` ADD CONSTRAINT `refund_request_items_refund_request_id_fkey` FOREIGN KEY (`refund_request_id`) REFERENCES `refund_requests`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `refund_request_items` ADD CONSTRAINT `refund_request_items_order_item_id_fkey` FOREIGN KEY (`order_item_id`) REFERENCES `order_items`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `refund_request_history` ADD CONSTRAINT `refund_request_history_refund_request_id_fkey` FOREIGN KEY (`refund_request_id`) REFERENCES `refund_requests`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

