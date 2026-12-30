-- Phase 03: skin routines. Additive: existing routine rows keep their data and stay without an engine version, which marks
-- them as made before the engine; the API does not show them.

-- AlterTable
ALTER TABLE `routines` ADD COLUMN `active_user_id` CHAR(36) NULL,
    ADD COLUMN `archived_at` DATETIME(3) NULL,
    ADD COLUMN `budget_amount` DECIMAL(12, 2) NULL,
    ADD COLUMN `care_path` VARCHAR(20) NULL,
    ADD COLUMN `complexity` ENUM('BASIC', 'COMPLETE', 'NO_PREFERENCE') NULL,
    ADD COLUMN `currency` CHAR(3) NULL,
    ADD COLUMN `engine_version` VARCHAR(20) NULL,
    ADD COLUMN `estimated_cost` DECIMAL(12, 2) NULL,
    ADD COLUMN `evening_time` VARCHAR(5) NULL,
    ADD COLUMN `idempotency_key` CHAR(36) NULL,
    ADD COLUMN `morning_time` VARCHAR(5) NULL,
    ADD COLUMN `notices` JSON NULL,
    ADD COLUMN `profile_version` INTEGER NULL,
    ADD COLUMN `reminder_revision` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `reminders_enabled` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `replaced_routine_id` CHAR(36) NULL,
    ADD COLUMN `request_hash` CHAR(64) NULL,
    ADD COLUMN `status` ENUM('COMPLETE', 'PARTIAL') NOT NULL DEFAULT 'PARTIAL',
    ADD COLUMN `template_version` INTEGER NULL,
    ADD COLUMN `timezone` VARCHAR(64) NULL,
    ADD COLUMN `version` INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE `routine_steps` ADD COLUMN `application_notes_ar` TEXT NULL,
    ADD COLUMN `application_notes_en` TEXT NULL,
    ADD COLUMN `cautions` JSON NULL,
    ADD COLUMN `instructions_ar` TEXT NULL,
    ADD COLUMN `instructions_en` TEXT NULL,
    ADD COLUMN `intelligence_version` INTEGER NULL,
    ADD COLUMN `is_owned` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `is_required` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `max_uses_per_week` TINYINT NULL,
    ADD COLUMN `name_ar` VARCHAR(100) NULL,
    ADD COLUMN `name_en` VARCHAR(100) NULL,
    ADD COLUMN `reasons` JSON NULL,
    ADD COLUMN `safety_version` INTEGER NULL,
    ADD COLUMN `scheduled_days` JSON NULL,
    ADD COLUMN `status` ENUM('SELECTED', 'UNAVAILABLE') NOT NULL DEFAULT 'SELECTED',
    ADD COLUMN `step_code` VARCHAR(50) NULL,
    ADD COLUMN `unavailable_reason` VARCHAR(50) NULL,
    ADD COLUMN `unit_price` DECIMAL(12, 2) NULL,
    ADD COLUMN `usage_frequency` ENUM('DAILY', 'EVERY_OTHER_DAY', 'WEEKLY_LIMIT', 'AS_NEEDED') NULL,
    ADD COLUMN `warnings_ar` TEXT NULL,
    ADD COLUMN `warnings_en` TEXT NULL,
    MODIFY `product_id` CHAR(36) NULL;

-- AlterTable
ALTER TABLE `product_intelligence` ADD COLUMN `general_care` ENUM('UNKNOWN', 'SUITABLE', 'NOT_SUITABLE') NOT NULL DEFAULT 'UNKNOWN';

-- CreateTable
CREATE TABLE `routine_templates` (
    `version` INTEGER NOT NULL,
    `config` JSON NOT NULL,
    `note` VARCHAR(500) NULL,
    `created_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_routine_templates_created_by`(`created_by`),
    PRIMARY KEY (`version`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `uq_routines_active_user` ON `routines`(`active_user_id`);

-- CreateIndex
CREATE INDEX `idx_routines_user_created` ON `routines`(`user_id`, `created_at`);

-- CreateIndex
CREATE INDEX `idx_routines_replaced` ON `routines`(`replaced_routine_id`);

-- CreateIndex
CREATE UNIQUE INDEX `uq_routines_user_idempotency` ON `routines`(`user_id`, `idempotency_key`);

-- AddForeignKey
ALTER TABLE `routines` ADD CONSTRAINT `routines_replaced_routine_id_fkey` FOREIGN KEY (`replaced_routine_id`) REFERENCES `routines`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `routine_templates` ADD CONSTRAINT `routine_templates_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- The first routine structure. Every later change adds a version; saved routines keep the one they were made with.
INSERT INTO `routine_templates` (`version`, `config`, `note`) VALUES (1, '{"morning":{"titleEn":"Morning routine","titleAr":"الروتين الصباحي","descriptionEn":"Simple steps for the start of the day.","descriptionAr":"خطوات بسيطة لبداية اليوم.","steps":[{"code":"CLEANSER","basic":"REQUIRED","complete":"REQUIRED","generalCare":true,"descriptionEn":"Cleans the face.","descriptionAr":"ينظف الوجه."},{"code":"TONER","basic":"OFF","complete":"OPTIONAL","generalCare":false,"descriptionEn":"Used after cleansing.","descriptionAr":"يُستخدم بعد التنظيف."},{"code":"SERUM","basic":"OFF","complete":"OPTIONAL","generalCare":false,"descriptionEn":"Used before the moisturizer.","descriptionAr":"يُستخدم قبل المرطب."},{"code":"MOISTURIZER","basic":"REQUIRED","complete":"REQUIRED","generalCare":true,"descriptionEn":"Moisturizes the skin.","descriptionAr":"يرطب البشرة."},{"code":"SUNSCREEN","basic":"REQUIRED","complete":"REQUIRED","generalCare":true,"descriptionEn":"The last step of the morning.","descriptionAr":"الخطوة الأخيرة في الصباح."}]},"evening":{"titleEn":"Evening routine","titleAr":"الروتين المسائي","descriptionEn":"Simple steps for the end of the day.","descriptionAr":"خطوات بسيطة لنهاية اليوم.","steps":[{"code":"CLEANSER","basic":"REQUIRED","complete":"REQUIRED","generalCare":true,"descriptionEn":"Cleans the face.","descriptionAr":"ينظف الوجه."},{"code":"TONER","basic":"OFF","complete":"OPTIONAL","generalCare":false,"descriptionEn":"Used after cleansing.","descriptionAr":"يُستخدم بعد التنظيف."},{"code":"SERUM","basic":"OFF","complete":"OPTIONAL","generalCare":false,"descriptionEn":"Used before the moisturizer.","descriptionAr":"يُستخدم قبل المرطب."},{"code":"MOISTURIZER","basic":"REQUIRED","complete":"REQUIRED","generalCare":true,"descriptionEn":"Moisturizes the skin.","descriptionAr":"يرطب البشرة."}]}}', 'Initial structure');
