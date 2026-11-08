-- AlterTable
ALTER TABLE `shipments` ADD COLUMN `quote_status` ENUM('VALID', 'FAILED') NULL,
    ADD COLUMN `quote_fingerprint` CHAR(64) NULL,
    ADD COLUMN `quote_response` JSON NULL,
    ADD COLUMN `quote_currency` CHAR(3) NULL;

-- Quotes stored before this migration had no verified provider response; they stay unusable.
