-- INBUCO catalog realignment (Phase 1).
--
-- DESTRUCTIVE STATEMENTS IN THIS MIGRATION (review before applying to any shared/production database):
--   * DELETE FROM cart_items            - carts are transient; line identity changes from variant to product.
--   * DELETE FROM inventory_movements   - reservation audit rows keyed by the removed variant.
--   * DELETE FROM inventory             - rebuilt from INBUCO by the synchronisation (erp_available/reserved_quantity).
--   * DROP TABLE product_variants       - variations are removed; sku, size and price are copied to products first.
--   * order_items.variant_id is dropped - order item snapshots (name, sku, price, ...) are untouched.
-- Legacy (non-ERP) products, categories, brands and branches are NOT deleted here: they are archived/deactivated so they
-- cannot be purchased or shown, and are removed by scripts/cleanup-dummy-catalog.ts (dry-run by default).

DELETE FROM `cart_items`;
DELETE FROM `inventory_movements`;
DELETE FROM `inventory`;
UPDATE `products` SET `status` = 'ARCHIVED' WHERE `erp_external_id` IS NULL;
UPDATE `products` SET `erp_external_id` = CONCAT('LEGACY-', `id`) WHERE `erp_external_id` IS NULL;
UPDATE `categories` SET `is_active` = 0 WHERE `erp_external_id` IS NULL;

-- DropForeignKey
ALTER TABLE `categories` DROP FOREIGN KEY `categories_parent_id_fkey`;

-- DropForeignKey
ALTER TABLE `product_variants` DROP FOREIGN KEY `product_variants_product_id_fkey`;

-- DropForeignKey
ALTER TABLE `inventory` DROP FOREIGN KEY `inventory_variant_id_fkey`;

-- DropForeignKey
ALTER TABLE `inventory_movements` DROP FOREIGN KEY `inventory_movements_variant_id_fkey`;

-- DropForeignKey
ALTER TABLE `cart_items` DROP FOREIGN KEY `cart_items_cart_id_fkey`;

-- DropForeignKey
ALTER TABLE `cart_items` DROP FOREIGN KEY `cart_items_variant_id_fkey`;

-- DropForeignKey
ALTER TABLE `order_items` DROP FOREIGN KEY `order_items_variant_id_fkey`;

-- DropIndex
DROP INDEX `uq_categories_parent_name` ON `categories`;

-- DropIndex
DROP INDEX `idx_inventory_quantity` ON `inventory`;

-- DropIndex
DROP INDEX `idx_inv_mov_variant_created` ON `inventory_movements`;

-- DropIndex
DROP INDEX `idx_cart_items_variant_id` ON `cart_items`;

-- DropIndex
DROP INDEX `uq_cart_items_cart_variant` ON `cart_items`;

-- DropIndex
DROP INDEX `idx_order_items_variant_id` ON `order_items`;

-- AlterTable
ALTER TABLE `branches` ADD COLUMN `city` VARCHAR(120) NULL,
    ADD COLUMN `code` VARCHAR(64) NULL,
    ADD COLUMN `district` VARCHAR(120) NULL,
    ADD COLUMN `erp_external_id` VARCHAR(191) NULL,
    ADD COLUMN `erp_synced_at` DATETIME(3) NULL,
    ADD COLUMN `is_default` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `name_ar` VARCHAR(200) NULL,
    ADD COLUMN `name_en` VARCHAR(200) NULL,
    MODIFY `area_id` CHAR(36) NULL,
    MODIFY `name` VARCHAR(200) NOT NULL,
    MODIFY `address_line` VARCHAR(255) NULL,
    MODIFY `phone` VARCHAR(40) NULL,
    MODIFY `latitude` DECIMAL(10, 7) NULL,
    MODIFY `longitude` DECIMAL(10, 7) NULL;

UPDATE `branches` SET `erp_external_id` = CONCAT('LEGACY-', `id`), `is_active` = 0;
ALTER TABLE `branches` MODIFY `erp_external_id` VARCHAR(191) NOT NULL;

-- AlterTable
ALTER TABLE `categories` ADD COLUMN `erp_code` VARCHAR(64) NULL,
    ADD COLUMN `erp_updated_at` DATETIME(3) NULL,
    ADD COLUMN `name_ar` VARCHAR(200) NULL,
    ADD COLUMN `name_en` VARCHAR(200) NULL,
    MODIFY `name` VARCHAR(200) NOT NULL;

-- AlterTable
ALTER TABLE `brands` ADD COLUMN `normalized_name` VARCHAR(100) NULL;

UPDATE `brands` SET `normalized_name` = LOWER(TRIM(`name`)), `is_active` = 0;

-- AlterTable
ALTER TABLE `products` ADD COLUMN `barcode` VARCHAR(64) NULL,
    ADD COLUMN `compare_at_price` DECIMAL(12, 2) NULL,
    ADD COLUMN `currency` CHAR(3) NOT NULL DEFAULT 'SAR',
    ADD COLUMN `description_ar` TEXT NULL,
    ADD COLUMN `description_en` TEXT NULL,
    ADD COLUMN `erp_price` DECIMAL(12, 2) NULL,
    ADD COLUMN `erp_synced_at` DATETIME(3) NULL,
    ADD COLUMN `name_ar` VARCHAR(200) NULL,
    ADD COLUMN `name_en` VARCHAR(200) NULL,
    ADD COLUMN `prices_include_vat` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `regular_price` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN `sale_price` DECIMAL(12, 2) NULL,
    ADD COLUMN `size_unit` ENUM('ML', 'G', 'OZ', 'PCS') NULL,
    ADD COLUMN `size_value` DECIMAL(8, 2) NULL,
    ADD COLUMN `sku` VARCHAR(64) NULL,
    ADD COLUMN `vat_rate` DECIMAL(5, 2) NULL,
    MODIFY `erp_external_id` VARCHAR(191) NOT NULL,
    MODIFY `brand_id` CHAR(36) NULL,
    MODIFY `status` ENUM('DRAFT', 'ACTIVE', 'ARCHIVED') NOT NULL DEFAULT 'ACTIVE';

-- Copy the primary variant's attributes onto its product before the variants are dropped.
UPDATE `products` p JOIN `product_variants` v ON v.`id` = (
  SELECT v2.`id` FROM `product_variants` v2 WHERE v2.`product_id` = p.`id` ORDER BY v2.`is_active` DESC, v2.`created_at` ASC, v2.`id` ASC LIMIT 1
) SET p.`sku` = v.`sku`, p.`regular_price` = v.`price`, p.`compare_at_price` = v.`compare_at_price`, p.`size_value` = v.`size_value`, p.`size_unit` = v.`size_unit`, p.`name_en` = p.`name`;

-- AlterTable
ALTER TABLE `inventory` DROP PRIMARY KEY,
    DROP COLUMN `quantity_on_hand`,
    DROP COLUMN `variant_id`,
    ADD COLUMN `erp_available` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `erp_synced_at` DATETIME(3) NULL,
    ADD COLUMN `product_id` CHAR(36) NOT NULL,
    ADD COLUMN `reserved_quantity` INTEGER NOT NULL DEFAULT 0,
    ADD PRIMARY KEY (`product_id`);

-- AlterTable
ALTER TABLE `inventory_movements` DROP COLUMN `variant_id`,
    ADD COLUMN `product_id` CHAR(36) NOT NULL;

-- AlterTable
ALTER TABLE `cart_items` DROP COLUMN `variant_id`,
    ADD COLUMN `product_id` CHAR(36) NOT NULL;

-- AlterTable
ALTER TABLE `order_items` DROP COLUMN `variant_id`;

-- DropTable
DROP TABLE `product_variants`;

-- CreateTable
CREATE TABLE `product_branch_stock` (
    `product_id` CHAR(36) NOT NULL,
    `branch_id` CHAR(36) NOT NULL,
    `erp_available` INTEGER NOT NULL DEFAULT 0,
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `idx_pbs_branch`(`branch_id`),
    PRIMARY KEY (`product_id`, `branch_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `erp_store` (
    `erp_external_id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(200) NOT NULL,
    `currency` CHAR(3) NOT NULL,
    `prices_include_vat` BOOLEAN NOT NULL,
    `synced_at` DATETIME(3) NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`erp_external_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `erp_sync_runs` (
    `id` CHAR(36) NOT NULL,
    `type` ENUM('FULL', 'INCREMENTAL', 'STOCK') NOT NULL,
    `status` ENUM('RUNNING', 'SUCCESS', 'FAILED') NOT NULL DEFAULT 'RUNNING',
    `started_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `finished_at` DATETIME(3) NULL,
    `triggered_by` CHAR(36) NULL,
    `summary` JSON NULL,
    `error` VARCHAR(1000) NULL,

    INDEX `idx_erp_sync_runs_started`(`started_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `erp_sync_checkpoints` (
    `resource` VARCHAR(40) NOT NULL,
    `value` VARCHAR(64) NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`resource`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `uq_branches_erp_external_id` ON `branches`(`erp_external_id`);

-- CreateIndex
CREATE UNIQUE INDEX `uq_brands_normalized_name` ON `brands`(`normalized_name`);

-- CreateIndex
CREATE UNIQUE INDEX `uq_products_sku` ON `products`(`sku`);

-- CreateIndex
CREATE INDEX `idx_products_price` ON `products`(`regular_price`);

-- CreateIndex
CREATE INDEX `idx_products_barcode` ON `products`(`barcode`);

-- CreateIndex
CREATE INDEX `idx_inventory_erp_available` ON `inventory`(`erp_available`);

-- CreateIndex
CREATE INDEX `idx_inv_mov_product_created` ON `inventory_movements`(`product_id`, `created_at`);

-- CreateIndex
CREATE INDEX `idx_cart_items_product_id` ON `cart_items`(`product_id`);

-- CreateIndex
CREATE UNIQUE INDEX `uq_cart_items_cart_product` ON `cart_items`(`cart_id`, `product_id`);

-- AddForeignKey
ALTER TABLE `categories` ADD CONSTRAINT `categories_parent_id_fkey` FOREIGN KEY (`parent_id`) REFERENCES `categories`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inventory` ADD CONSTRAINT `inventory_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_branch_stock` ADD CONSTRAINT `product_branch_stock_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_branch_stock` ADD CONSTRAINT `product_branch_stock_branch_id_fkey` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inventory_movements` ADD CONSTRAINT `inventory_movements_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cart_items` ADD CONSTRAINT `cart_items_cart_id_fkey` FOREIGN KEY (`cart_id`) REFERENCES `carts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cart_items` ADD CONSTRAINT `cart_items_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

