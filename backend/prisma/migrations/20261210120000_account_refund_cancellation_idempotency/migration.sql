-- Phase 2 database preparation for: account-deletion requests, order Idempotency-Key replay protection, cancellation
-- reason codes, policy-based returns with status history, and refund tracking.
-- ADDITIVE ONLY: no column or table is dropped, renamed or rewritten. Every new column on an existing table is NULLable
-- or has a constant default (instant ALTER on MySQL 8). The only changed column definition is return_requests.status,
-- whose ENUM gains two members APPENDED at the end (in-place, existing values keep their meaning).
-- Nothing here changes application behaviour: the API / business flows are separate phases.

-- AlterTable
ALTER TABLE `orders` ADD COLUMN `cancel_reason_code` VARCHAR(40) NULL;

-- AlterTable
ALTER TABLE `return_requests` ADD COLUMN `delivered_at` DATETIME(3) NULL,
    ADD COLUMN `policy_flags` JSON NULL,
    ADD COLUMN `reason_code` ENUM('CHANGE_OF_MIND', 'DEFECTIVE', 'DAMAGED', 'WRONG_ITEM') NULL,
    ADD COLUMN `resolution` ENUM('REFUND', 'REPLACEMENT') NOT NULL DEFAULT 'REFUND',
    ADD COLUMN `restock_recorded_at` DATETIME(3) NULL,
    ADD COLUMN `restock_requested` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `returned_at` DATETIME(3) NULL,
    ADD COLUMN `shipping_bearer` ENUM('CUSTOMER', 'STORE') NULL,
    MODIFY `status` ENUM('PENDING', 'APPROVED', 'REJECTED', 'RETURN_IN_PROGRESS', 'RETURNED', 'COMPLETED', 'REFUND_PENDING', 'REFUNDED') NOT NULL DEFAULT 'PENDING';

-- CreateTable
CREATE TABLE `return_status_history` (
    `id` CHAR(36) NOT NULL,
    `return_request_id` CHAR(36) NOT NULL,
    `from_status` ENUM('PENDING', 'APPROVED', 'REJECTED', 'RETURN_IN_PROGRESS', 'RETURNED', 'COMPLETED', 'REFUND_PENDING', 'REFUNDED') NULL,
    `to_status` ENUM('PENDING', 'APPROVED', 'REJECTED', 'RETURN_IN_PROGRESS', 'RETURNED', 'COMPLETED', 'REFUND_PENDING', 'REFUNDED') NOT NULL,
    `note` VARCHAR(500) NULL,
    `changed_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_return_history_request`(`return_request_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `refunds` (
    `id` CHAR(36) NOT NULL,
    `order_id` CHAR(36) NOT NULL,
    `source` ENUM('CANCELLATION', 'RETURN') NOT NULL,
    `return_request_id` CHAR(36) NULL,
    `payment_id` CHAR(36) NULL,
    `method` ENUM('CASH_ON_DELIVERY') NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `currency` CHAR(3) NOT NULL,
    `status` ENUM('AWAITING_PAYOUT_DETAILS', 'PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'UNKNOWN') NOT NULL,
    `reason` VARCHAR(255) NOT NULL,
    `payout_method` ENUM('IBAN', 'EWALLET') NULL,
    `payout_destination` VARCHAR(255) NULL,
    `payout_mask` VARCHAR(40) NULL,
    `provider` VARCHAR(50) NULL,
    `provider_reference` VARCHAR(191) NULL,
    `payout_reference` VARCHAR(191) NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `last_error` VARCHAR(500) NULL,
    `requested_by` CHAR(36) NULL,
    `processed_by` CHAR(36) NULL,
    `processed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `uq_refunds_order_id`(`order_id`),
    UNIQUE INDEX `uq_refunds_return_request_id`(`return_request_id`),
    INDEX `idx_refunds_status`(`status`, `created_at`),
    INDEX `idx_refunds_payment_id`(`payment_id`),
    UNIQUE INDEX `uq_refunds_provider_ref`(`provider`, `provider_reference`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `account_deletion_requests` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `status` ENUM('PENDING', 'BLOCKED_BY_ACTIVE_ORDERS', 'APPROVED', 'CANCELLED', 'COMPLETED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
    `open_user_id` CHAR(36) NULL,
    `blocking_orders` JSON NULL,
    `blocking_order_count` INTEGER NOT NULL DEFAULT 0,
    `last_evaluated_at` DATETIME(3) NULL,
    `requested_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `requested_ip` VARCHAR(45) NULL,
    `approved_at` DATETIME(3) NULL,
    `approved_by` CHAR(36) NULL,
    `resolved_at` DATETIME(3) NULL,
    `resolved_by` CHAR(36) NULL,
    `resolution_reason` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `uq_account_deletion_open_user`(`open_user_id`),
    INDEX `idx_account_deletion_status`(`status`, `requested_at`),
    INDEX `idx_account_deletion_user`(`user_id`, `requested_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `idempotency_records` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `scope` VARCHAR(40) NOT NULL,
    `key` CHAR(36) NOT NULL,
    `request_hash` CHAR(64) NOT NULL,
    `resource_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_idempotency_created`(`created_at`),
    UNIQUE INDEX `uq_idempotency_user_scope_key`(`user_id`, `scope`, `key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `return_status_history` ADD CONSTRAINT `return_status_history_return_request_id_fkey` FOREIGN KEY (`return_request_id`) REFERENCES `return_requests`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `refunds` ADD CONSTRAINT `refunds_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `refunds` ADD CONSTRAINT `refunds_return_request_id_fkey` FOREIGN KEY (`return_request_id`) REFERENCES `return_requests`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `refunds` ADD CONSTRAINT `refunds_payment_id_fkey` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `account_deletion_requests` ADD CONSTRAINT `account_deletion_requests_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `idempotency_records` ADD CONSTRAINT `idempotency_records_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Integrity guards that Prisma cannot express (ignored by Prisma, enforced by MySQL >= 8.0.16 / MariaDB >= 10.2).
-- An account-deletion request is "open" exactly when open_user_id is set (open_user_id is unique => one open request per
-- customer). open_user_id = user_id is maintained by the application: MySQL forbids CHECKs on columns used by a
-- CASCADE foreign key action (error 3823), and user_id has one.
ALTER TABLE `account_deletion_requests`
    ADD CONSTRAINT `chk_account_deletion_open_flag` CHECK (
        (`status` IN ('PENDING', 'BLOCKED_BY_ACTIVE_ORDERS', 'APPROVED')) = (`open_user_id` IS NOT NULL)
    );

-- A refund is always a positive amount.
ALTER TABLE `refunds` ADD CONSTRAINT `chk_refunds_amount_positive` CHECK (`amount` > 0);
