-- Phase 04: recommendations. Adds four tables, and one index on product_intelligence. No existing column or row changes.
-- The tables start empty. The RECOMMENDATION_REFRESH job fills the totals from completed orders and corrects
-- products.purchase_count, which was never written before.

-- CreateTable
CREATE TABLE `recommendation_events` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NULL,
    `type` ENUM('PRODUCT_VIEW', 'SEARCH_OPEN', 'IMPRESSION', 'CLICK', 'CART_ADD', 'NOT_INTERESTED') NOT NULL,
    `product_id` CHAR(36) NULL,
    `product_ids` JSON NULL,
    `section` VARCHAR(30) NULL,
    `context_id` CHAR(36) NULL,
    `occurred_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_recommendation_events_user`(`user_id`, `type`, `occurred_at`),
    INDEX `idx_recommendation_events_type`(`type`, `occurred_at`),
    INDEX `idx_recommendation_events_occurred`(`occurred_at`),
    INDEX `idx_recommendation_events_product`(`product_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `product_recommendation_stats` (
    `product_id` CHAR(36) NOT NULL,
    `order_count` INTEGER NOT NULL,
    `popularity_score` DECIMAL(6, 5) NOT NULL,
    `computed_at` DATETIME(3) NOT NULL,

    INDEX `idx_product_recommendation_stats_score`(`popularity_score` DESC, `product_id`),
    PRIMARY KEY (`product_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `product_copurchases` (
    `product_id` CHAR(36) NOT NULL,
    `related_product_id` CHAR(36) NOT NULL,
    `order_count` INTEGER NOT NULL,
    `customer_count` INTEGER NOT NULL,
    `confidence` DECIMAL(6, 5) NOT NULL,
    `lift` DECIMAL(12, 4) NOT NULL,
    `computed_at` DATETIME(3) NOT NULL,

    INDEX `idx_product_copurchases_related`(`related_product_id`),
    PRIMARY KEY (`product_id`, `related_product_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recommendation_metrics_daily` (
    `day` DATE NOT NULL,
    `section` VARCHAR(30) NOT NULL,
    `product_id` CHAR(36) NOT NULL,
    `impressions` INTEGER NOT NULL DEFAULT 0,
    `clicks` INTEGER NOT NULL DEFAULT 0,
    `cart_adds` INTEGER NOT NULL DEFAULT 0,
    `purchases` INTEGER NOT NULL DEFAULT 0,

    INDEX `idx_recommendation_metrics_product`(`product_id`),
    PRIMARY KEY (`day`, `section`, `product_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `recommendation_events` ADD CONSTRAINT `recommendation_events_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recommendation_events` ADD CONSTRAINT `recommendation_events_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_recommendation_stats` ADD CONSTRAINT `product_recommendation_stats_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_copurchases` ADD CONSTRAINT `product_copurchases_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_copurchases` ADD CONSTRAINT `product_copurchases_related_product_id_fkey` FOREIGN KEY (`related_product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recommendation_metrics_daily` ADD CONSTRAINT `recommendation_metrics_daily_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX `idx_product_intelligence_priority` ON `product_intelligence`(`admin_priority` DESC, `product_id`);
