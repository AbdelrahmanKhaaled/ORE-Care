-- Loyalty points: per-customer balance plus an append-only ledger, and the redemption stored on orders.

ALTER TABLE `orders` ADD COLUMN `loyalty_discount_amount` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN `loyalty_points_redeemed` INTEGER NOT NULL DEFAULT 0,
    ADD CONSTRAINT `chk_orders_loyalty_points_redeemed` CHECK (`loyalty_points_redeemed` >= 0),
    ADD CONSTRAINT `chk_orders_loyalty_discount_amount` CHECK (`loyalty_discount_amount` >= 0);

CREATE TABLE `loyalty_accounts` (
    `user_id` CHAR(36) NOT NULL,
    `balance` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `idx_loyalty_accounts_balance`(`balance`),
    PRIMARY KEY (`user_id`),
    CONSTRAINT `chk_loyalty_accounts_balance_non_negative` CHECK (`balance` >= 0)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `loyalty_transactions` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `order_id` CHAR(36) NULL,
    `type` ENUM('EARN', 'REDEEM', 'REVERSAL') NOT NULL,
    `points_delta` INTEGER NOT NULL,
    `balance_after` INTEGER NOT NULL,
    `monetary_amount` DECIMAL(12, 2) NULL,
    `description` VARCHAR(255) NOT NULL,
    `idempotency_key` VARCHAR(80) NOT NULL,
    `reversed_transaction_id` CHAR(36) NULL,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_loyalty_tx_idempotency_key`(`idempotency_key`),
    UNIQUE INDEX `uq_loyalty_tx_reversed_transaction`(`reversed_transaction_id`),
    INDEX `idx_loyalty_tx_user_created`(`user_id`, `created_at`),
    INDEX `idx_loyalty_tx_type_created`(`type`, `created_at`),
    INDEX `idx_loyalty_tx_order`(`order_id`),
    INDEX `idx_loyalty_tx_created`(`created_at`),
    PRIMARY KEY (`id`),
    CONSTRAINT `chk_loyalty_tx_balance_after_non_negative` CHECK (`balance_after` >= 0),
    CONSTRAINT `chk_loyalty_tx_points_delta_non_zero` CHECK (`points_delta` <> 0)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `loyalty_accounts` ADD CONSTRAINT `loyalty_accounts_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `loyalty_transactions` ADD CONSTRAINT `loyalty_transactions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `loyalty_transactions` ADD CONSTRAINT `loyalty_transactions_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `loyalty_transactions` ADD CONSTRAINT `loyalty_transactions_reversed_transaction_id_fkey` FOREIGN KEY (`reversed_transaction_id`) REFERENCES `loyalty_transactions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `loyalty_transactions` ADD CONSTRAINT `loyalty_transactions_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
