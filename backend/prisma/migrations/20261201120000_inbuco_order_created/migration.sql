-- INBUCO order.created (Phase 2). Additive only: no data is changed or removed.

-- AlterTable
ALTER TABLE `orders` ADD COLUMN `cod_fee` DECIMAL(12, 2) NOT NULL DEFAULT 0.00;

-- AlterTable
ALTER TABLE `erp_order_submissions` ADD COLUMN `last_payload` JSON NULL,
    ADD COLUMN `provider_status` VARCHAR(40) NULL;

-- AlterTable
ALTER TABLE `shipments` ADD COLUMN `reference` VARCHAR(8) NULL;
