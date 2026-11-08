-- AlterTable
ALTER TABLE `categories` ADD COLUMN `erp_external_id` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `products` ADD COLUMN `erp_external_id` VARCHAR(191) NULL,
    ADD COLUMN `erp_updated_at` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `erp_order_submissions` (
    `order_id` CHAR(36) NOT NULL,
    `status` ENUM('PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'UNKNOWN') NOT NULL DEFAULT 'PENDING',
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `last_error` VARCHAR(500) NULL,
    `accepted_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`order_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `shipments` (
    `id` CHAR(36) NOT NULL,
    `order_id` CHAR(36) NOT NULL,
    `provider` VARCHAR(30) NOT NULL DEFAULT 'LOGESTECHS',
    `external_id` VARCHAR(191) NULL,
    `barcode` VARCHAR(191) NULL,
    `invoice` VARCHAR(191) NULL,
    `tracking_url` VARCHAR(500) NULL,
    `provider_status` VARCHAR(100) NULL,
    `operation_status` ENUM('PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'UNKNOWN') NOT NULL DEFAULT 'PENDING',
    `configuration` JSON NULL,
    `cost` DECIMAL(12, 2) NULL,
    `cod` DECIMAL(12, 2) NULL,
    `quoted_at` DATETIME(3) NULL,
    `last_error` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `shipments_order_id_key`(`order_id`),
    UNIQUE INDEX `shipments_provider_external_id_key`(`provider`, `external_id`),
    UNIQUE INDEX `shipments_provider_barcode_key`(`provider`, `barcode`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `return_requests` (
    `id` CHAR(36) NOT NULL,
    `order_id` CHAR(36) NOT NULL,
    `shipment_id` CHAR(36) NOT NULL,
    `status` ENUM('PENDING', 'APPROVED', 'REJECTED', 'RETURN_IN_PROGRESS', 'RETURNED', 'COMPLETED') NOT NULL DEFAULT 'PENDING',
    `reason` VARCHAR(2000) NOT NULL,
    `review_note` VARCHAR(2000) NULL,
    `reviewed_by` CHAR(36) NULL,
    `reviewed_at` DATETIME(3) NULL,
    `operation_status` ENUM('PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'UNKNOWN') NOT NULL DEFAULT 'PENDING',
    `last_error` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `return_requests_order_id_key`(`order_id`),
    UNIQUE INDEX `return_requests_shipment_id_key`(`shipment_id`),
    INDEX `return_requests_status_created_at_idx`(`status`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `categories_erp_external_id_key` ON `categories`(`erp_external_id`);

-- CreateIndex
CREATE UNIQUE INDEX `products_erp_external_id_key` ON `products`(`erp_external_id`);

-- CreateIndex
CREATE INDEX `idx_orders_fulfillment_status` ON `orders`(`fulfillment_type`, `status`, `placed_at`);

-- AddForeignKey
ALTER TABLE `erp_order_submissions` ADD CONSTRAINT `erp_order_submissions_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `shipments` ADD CONSTRAINT `shipments_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `return_requests` ADD CONSTRAINT `return_requests_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `return_requests` ADD CONSTRAINT `return_requests_shipment_id_fkey` FOREIGN KEY (`shipment_id`) REFERENCES `shipments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `return_requests` ADD CONSTRAINT `return_requests_reviewed_by_fkey` FOREIGN KEY (`reviewed_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
