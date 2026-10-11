-- AlterTable
ALTER TABLE `product_variants`
    ADD COLUMN `discount_type` ENUM('PERCENTAGE', 'FIXED_AMOUNT', 'FREE_DELIVERY') NULL,
    ADD COLUMN `discount_value` DECIMAL(12, 2) NULL,
    ADD COLUMN `discount_start_date` DATETIME(3) NULL,
    ADD COLUMN `discount_end_date` DATETIME(3) NULL;
