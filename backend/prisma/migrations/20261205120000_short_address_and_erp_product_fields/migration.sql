-- Saudi short address (SPL) on customer addresses and the order delivery snapshot (nullable: legacy rows have none).
ALTER TABLE `addresses` ADD COLUMN `short_address` VARCHAR(8) NULL;
ALTER TABLE `order_deliveries` ADD COLUMN `short_address` VARCHAR(8) NULL;

-- Raw INBUCO product data that has no dedicated column yet (kept as received; meaning not interpreted).
ALTER TABLE `products`
  ADD COLUMN `erp_on_sale` BOOLEAN NULL,
  ADD COLUMN `erp_tags` JSON NULL,
  ADD COLUMN `erp_images` JSON NULL,
  ADD COLUMN `erp_fields` JSON NULL;

-- INBUCO category descriptions (both languages) next to the existing description/image_url columns.
ALTER TABLE `categories` ADD COLUMN `description_ar` TEXT NULL, ADD COLUMN `description_en` TEXT NULL;
