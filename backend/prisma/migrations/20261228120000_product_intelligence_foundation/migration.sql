-- Product intelligence foundation (Phase 01).
-- ADDITIVE ONLY: new tables, new nullable columns and new rows. No existing column, table or row is dropped, renamed or
-- rewritten. ERP-owned columns of `products` are not touched.

-- AlterTable
ALTER TABLE `skin_types` ADD COLUMN `description_ar` VARCHAR(255) NULL,
    ADD COLUMN `description_en` VARCHAR(255) NULL,
    ADD COLUMN `name_ar` VARCHAR(100) NULL,
    ADD COLUMN `name_en` VARCHAR(100) NULL;

-- AlterTable
ALTER TABLE `skin_concerns` ADD COLUMN `canonical_id` CHAR(36) NULL,
    ADD COLUMN `description_ar` VARCHAR(255) NULL,
    ADD COLUMN `description_en` VARCHAR(255) NULL,
    ADD COLUMN `name_ar` VARCHAR(100) NULL,
    ADD COLUMN `name_en` VARCHAR(100) NULL;

-- AlterTable
ALTER TABLE `beauty_goals` ADD COLUMN `name_ar` VARCHAR(100) NULL,
    ADD COLUMN `name_en` VARCHAR(100) NULL;

-- CreateTable
CREATE TABLE `product_intelligence` (
    `product_id` CHAR(36) NOT NULL,
    `care_class` ENUM('UNCLASSIFIED', 'FACE_SKINCARE', 'BODY_CARE', 'HAIR_CARE', 'OTHER') NOT NULL DEFAULT 'UNCLASSIFIED',
    `routine_step_id` CHAR(36) NULL,
    `use_morning` BOOLEAN NULL,
    `use_evening` BOOLEAN NULL,
    `usage_frequency` ENUM('DAILY', 'EVERY_OTHER_DAY', 'WEEKLY_LIMIT', 'AS_NEEDED') NULL,
    `max_uses_per_week` TINYINT NULL,
    `instructions_ar` TEXT NULL,
    `instructions_en` TEXT NULL,
    `application_notes_ar` TEXT NULL,
    `application_notes_en` TEXT NULL,
    `ingredients_declaration` ENUM('NOT_PROVIDED', 'PARTIAL', 'COMPLETE') NOT NULL DEFAULT 'NOT_PROVIDED',
    `ingredients_source` VARCHAR(500) NULL,
    `allergen_declaration` ENUM('NOT_PROVIDED', 'NONE_DECLARED', 'DECLARED') NOT NULL DEFAULT 'NOT_PROVIDED',
    `sensitive_skin` ENUM('UNKNOWN', 'SUITABLE', 'NOT_SUITABLE') NOT NULL DEFAULT 'UNKNOWN',
    `restriction_status` ENUM('NOT_REVIEWED', 'NONE', 'HAS_RESTRICTIONS') NOT NULL DEFAULT 'NOT_REVIEWED',
    `warnings_ar` TEXT NULL,
    `warnings_en` TEXT NULL,
    `routine_enabled` BOOLEAN NOT NULL DEFAULT false,
    `recommendation_enabled` BOOLEAN NOT NULL DEFAULT true,
    `admin_priority` TINYINT NOT NULL DEFAULT 0,
    `review_status` ENUM('DRAFT', 'PENDING_REVIEW', 'APPROVED', 'NEEDS_REVISION') NOT NULL DEFAULT 'DRAFT',
    `version` INTEGER NOT NULL DEFAULT 1,
    `safety_version` INTEGER NOT NULL DEFAULT 1,
    `approved_version` INTEGER NULL,
    `approved_safety_version` INTEGER NULL,
    `routine_completeness` TINYINT NULL,
    `recommendation_completeness` TINYINT NOT NULL DEFAULT 0,
    `missing_fields` VARCHAR(500) NOT NULL DEFAULT '',
    `review_note` VARCHAR(1000) NULL,
    `created_by` CHAR(36) NULL,
    `updated_by` CHAR(36) NULL,
    `reviewed_by` CHAR(36) NULL,
    `reviewed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `idx_product_intelligence_review`(`review_status`, `care_class`),
    INDEX `idx_product_intelligence_step`(`routine_step_id`),
    INDEX `idx_product_intelligence_recommendation`(`recommendation_enabled`),
    INDEX `idx_product_intelligence_created_by`(`created_by`),
    INDEX `idx_product_intelligence_updated_by`(`updated_by`),
    INDEX `idx_product_intelligence_reviewed_by`(`reviewed_by`),
    PRIMARY KEY (`product_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `product_intelligence_events` (
    `id` CHAR(36) NOT NULL,
    `product_id` CHAR(36) NOT NULL,
    `type` ENUM('UPDATED', 'SUBMITTED', 'APPROVED', 'REVISION_REQUESTED', 'INVALIDATED') NOT NULL,
    `version` INTEGER NOT NULL,
    `from_status` ENUM('DRAFT', 'PENDING_REVIEW', 'APPROVED', 'NEEDS_REVISION') NULL,
    `to_status` ENUM('DRAFT', 'PENDING_REVIEW', 'APPROVED', 'NEEDS_REVISION') NOT NULL,
    `changed_fields` JSON NULL,
    `note` VARCHAR(1000) NULL,
    `snapshot` JSON NULL,
    `actor_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_product_intelligence_events_product`(`product_id`, `created_at`),
    INDEX `idx_product_intelligence_events_actor`(`actor_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `routine_step_definitions` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(50) NOT NULL,
    `name_ar` VARCHAR(100) NOT NULL,
    `name_en` VARCHAR(100) NOT NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `default_morning` BOOLEAN NOT NULL DEFAULT true,
    `default_evening` BOOLEAN NOT NULL DEFAULT true,
    `is_core` BOOLEAN NOT NULL DEFAULT false,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `legacy_step_type` ENUM('CLEANSER', 'TONER', 'SERUM', 'MOISTURIZER', 'SUNSCREEN', 'TREATMENT', 'OTHER') NOT NULL DEFAULT 'OTHER',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `uq_routine_step_definitions_code`(`code`),
    INDEX `idx_routine_step_definitions_order`(`is_active`, `sort_order`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ingredients` (
    `id` CHAR(36) NOT NULL,
    `normalized_name` VARCHAR(191) NOT NULL,
    `name_en` VARCHAR(191) NOT NULL,
    `name_ar` VARCHAR(191) NULL,
    `is_allergen` BOOLEAN NOT NULL DEFAULT false,
    `warning_ar` VARCHAR(1000) NULL,
    `warning_en` VARCHAR(1000) NULL,
    `source_reference` VARCHAR(500) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `uq_ingredients_normalized_name`(`normalized_name`),
    INDEX `idx_ingredients_listing`(`is_active`, `name_en`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ingredient_aliases` (
    `id` CHAR(36) NOT NULL,
    `ingredient_id` CHAR(36) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `normalized_name` VARCHAR(191) NOT NULL,

    UNIQUE INDEX `uq_ingredient_aliases_normalized_name`(`normalized_name`),
    INDEX `idx_ingredient_aliases_ingredient`(`ingredient_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ingredient_groups` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(50) NOT NULL,
    `name_ar` VARCHAR(100) NOT NULL,
    `name_en` VARCHAR(100) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `uq_ingredient_groups_code`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ingredient_group_members` (
    `group_id` CHAR(36) NOT NULL,
    `ingredient_id` CHAR(36) NOT NULL,

    INDEX `idx_ingredient_group_members_ingredient`(`ingredient_id`),
    PRIMARY KEY (`group_id`, `ingredient_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `product_ingredients` (
    `product_id` CHAR(36) NOT NULL,
    `ingredient_id` CHAR(36) NOT NULL,
    `is_key` BOOLEAN NOT NULL DEFAULT false,
    `sort_order` INTEGER NOT NULL DEFAULT 0,

    INDEX `idx_product_ingredients_ingredient`(`ingredient_id`),
    PRIMARY KEY (`product_id`, `ingredient_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `product_allergens` (
    `product_id` CHAR(36) NOT NULL,
    `ingredient_id` CHAR(36) NOT NULL,
    `presence` ENUM('CONTAINS', 'MAY_CONTAIN') NOT NULL DEFAULT 'CONTAINS',

    INDEX `idx_product_allergens_ingredient`(`ingredient_id`),
    PRIMARY KEY (`product_id`, `ingredient_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `compatibility_rules` (
    `id` CHAR(36) NOT NULL,
    `scope` ENUM('SAME_ROUTINE', 'SAME_PERIOD', 'SKIN_TYPE') NOT NULL,
    `effect` ENUM('BLOCK', 'WARN', 'ALLOW') NOT NULL,
    `left_ingredient_id` CHAR(36) NULL,
    `left_group_id` CHAR(36) NULL,
    `right_ingredient_id` CHAR(36) NULL,
    `right_group_id` CHAR(36) NULL,
    `skin_type_id` CHAR(36) NULL,
    `pair_key` VARCHAR(160) NOT NULL,
    `reason_ar` VARCHAR(1000) NULL,
    `reason_en` VARCHAR(1000) NOT NULL,
    `source_reference` VARCHAR(500) NULL,
    `status` ENUM('DRAFT', 'APPROVED') NOT NULL DEFAULT 'DRAFT',
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `approved_by` CHAR(36) NULL,
    `approved_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `uq_compatibility_rules_pair`(`pair_key`),
    INDEX `idx_compatibility_rules_active`(`status`, `is_active`),
    INDEX `idx_compatibility_rules_left_ingredient`(`left_ingredient_id`),
    INDEX `idx_compatibility_rules_left_group`(`left_group_id`),
    INDEX `idx_compatibility_rules_right_ingredient`(`right_ingredient_id`),
    INDEX `idx_compatibility_rules_right_group`(`right_group_id`),
    INDEX `idx_compatibility_rules_skin_type`(`skin_type_id`),
    INDEX `idx_compatibility_rules_approved_by`(`approved_by`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `product_relations` (
    `id` CHAR(36) NOT NULL,
    `product_id` CHAR(36) NOT NULL,
    `related_product_id` CHAR(36) NOT NULL,
    `type` ENUM('SIMILAR', 'COMPLEMENTARY') NOT NULL,
    `priority` TINYINT NOT NULL DEFAULT 0,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `pair_key` VARCHAR(100) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `uq_product_relations_pair`(`pair_key`),
    INDEX `idx_product_relations_product`(`product_id`, `type`),
    INDEX `idx_product_relations_related`(`related_product_id`, `type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `intelligence_templates` (
    `id` CHAR(36) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `description` VARCHAR(500) NULL,
    `fields` JSON NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `uq_intelligence_templates_name`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `idx_skin_concerns_canonical` ON `skin_concerns`(`canonical_id`);

-- AddForeignKey
ALTER TABLE `skin_concerns` ADD CONSTRAINT `skin_concerns_canonical_id_fkey` FOREIGN KEY (`canonical_id`) REFERENCES `skin_concerns`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_intelligence` ADD CONSTRAINT `product_intelligence_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_intelligence` ADD CONSTRAINT `product_intelligence_routine_step_id_fkey` FOREIGN KEY (`routine_step_id`) REFERENCES `routine_step_definitions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_intelligence` ADD CONSTRAINT `product_intelligence_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_intelligence` ADD CONSTRAINT `product_intelligence_updated_by_fkey` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_intelligence` ADD CONSTRAINT `product_intelligence_reviewed_by_fkey` FOREIGN KEY (`reviewed_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_intelligence_events` ADD CONSTRAINT `product_intelligence_events_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_intelligence_events` ADD CONSTRAINT `product_intelligence_events_actor_id_fkey` FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ingredient_aliases` ADD CONSTRAINT `ingredient_aliases_ingredient_id_fkey` FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ingredient_group_members` ADD CONSTRAINT `ingredient_group_members_group_id_fkey` FOREIGN KEY (`group_id`) REFERENCES `ingredient_groups`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ingredient_group_members` ADD CONSTRAINT `ingredient_group_members_ingredient_id_fkey` FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_ingredients` ADD CONSTRAINT `product_ingredients_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_ingredients` ADD CONSTRAINT `product_ingredients_ingredient_id_fkey` FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_allergens` ADD CONSTRAINT `product_allergens_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_allergens` ADD CONSTRAINT `product_allergens_ingredient_id_fkey` FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `compatibility_rules` ADD CONSTRAINT `compatibility_rules_left_ingredient_id_fkey` FOREIGN KEY (`left_ingredient_id`) REFERENCES `ingredients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `compatibility_rules` ADD CONSTRAINT `compatibility_rules_left_group_id_fkey` FOREIGN KEY (`left_group_id`) REFERENCES `ingredient_groups`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `compatibility_rules` ADD CONSTRAINT `compatibility_rules_right_ingredient_id_fkey` FOREIGN KEY (`right_ingredient_id`) REFERENCES `ingredients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `compatibility_rules` ADD CONSTRAINT `compatibility_rules_right_group_id_fkey` FOREIGN KEY (`right_group_id`) REFERENCES `ingredient_groups`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `compatibility_rules` ADD CONSTRAINT `compatibility_rules_skin_type_id_fkey` FOREIGN KEY (`skin_type_id`) REFERENCES `skin_types`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `compatibility_rules` ADD CONSTRAINT `compatibility_rules_approved_by_fkey` FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_relations` ADD CONSTRAINT `product_relations_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_relations` ADD CONSTRAINT `product_relations_related_product_id_fkey` FOREIGN KEY (`related_product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- =============================================================================
-- DATA (idempotent: every statement only fills what is still missing)
-- =============================================================================

-- Localized names. `name` and `description` are unchanged, so public API responses stay identical.
-- `updated_at` is deliberately left alone. Unknown codes added by the business keep a NULL Arabic name.
UPDATE `skin_types` SET `name_en` = `name`, `description_en` = `description` WHERE `name_en` IS NULL;
UPDATE `skin_concerns` SET `name_en` = `name`, `description_en` = `description` WHERE `name_en` IS NULL;
UPDATE `beauty_goals` SET `name_en` = `name` WHERE `name_en` IS NULL;

UPDATE `skin_types` SET `name_ar` = CASE `code`
    WHEN 'OILY' THEN 'بشرة دهنية'
    WHEN 'DRY' THEN 'بشرة جافة'
    WHEN 'COMBINATION' THEN 'بشرة مختلطة'
    WHEN 'SENSITIVE' THEN 'بشرة حساسة'
    WHEN 'NORMAL' THEN 'بشرة عادية'
    ELSE `name_ar` END
WHERE `name_ar` IS NULL;

UPDATE `skin_concerns` SET `name_ar` = CASE `code`
    WHEN 'ACNE' THEN 'حب الشباب والشوائب'
    WHEN 'DARK_SPOTS' THEN 'البقع الداكنة وفرط التصبغ'
    WHEN 'DRYNESS' THEN 'الجفاف ونقص الترطيب'
    WHEN 'WRINKLES' THEN 'الخطوط الدقيقة والتجاعيد'
    WHEN 'REDNESS' THEN 'الاحمرار والحساسية'
    WHEN 'UNEVEN_TONE' THEN 'تفاوت لون البشرة والبهتان'
    WHEN 'LARGE_PORES' THEN 'المسام الواسعة وملمس البشرة'
    WHEN 'BARRIER_DAMAGE' THEN 'ضعف حاجز البشرة'
    WHEN 'AGING' THEN 'الشيخوخة المبكرة وفقدان المرونة'
    WHEN 'PIGMENTATION' THEN 'فرط التصبغ والكلف'
    ELSE `name_ar` END
WHERE `name_ar` IS NULL;

UPDATE `beauty_goals` SET `name_ar` = CASE `code`
    WHEN 'HYDRATION' THEN 'ترطيب عميق وامتلاء'
    WHEN 'BRIGHTENING' THEN 'إشراقة ونضارة'
    WHEN 'ANTI_AGING' THEN 'شد البشرة ومرونتها'
    WHEN 'OIL_CONTROL' THEN 'تقليل المسام وتوازن الدهون'
    WHEN 'SKIN_REPAIR' THEN 'ترميم حاجز البشرة وحمايته'
    WHEN 'SOOTHING' THEN 'تهدئة الاحمرار والتهيج'
    WHEN 'CLEAR_SKIN' THEN 'الحد من الشوائب وصفاء البشرة'
    ELSE `name_ar` END
WHERE `name_ar` IS NULL;

-- Overlapping concerns (owner decision D12). The merged row stays active and keeps its id, its answers and its product
-- tags; it only points at the option it belongs to. To undo a merge, set `canonical_id` back to NULL.
--   AGING        (Premature Aging & Loss of Elasticity) -> WRINKLES   (Fine Lines & Wrinkles)
--   PIGMENTATION (Hyperpigmentation & Melasma)          -> DARK_SPOTS (Dark Spots & Hyperpigmentation)
UPDATE `skin_concerns` a JOIN `skin_concerns` c ON c.`code` = 'WRINKLES'
SET a.`canonical_id` = c.`id` WHERE a.`code` = 'AGING' AND a.`canonical_id` IS NULL;
UPDATE `skin_concerns` a JOIN `skin_concerns` c ON c.`code` = 'DARK_SPOTS'
SET a.`canonical_id` = c.`id` WHERE a.`code` = 'PIGMENTATION' AND a.`canonical_id` IS NULL;

-- Products tagged only with a merged concern also get the canonical one; the original tag is kept.
INSERT INTO `product_skin_concerns` (`product_id`, `skin_concern_id`)
SELECT DISTINCT psc.`product_id`, a.`canonical_id`
FROM `product_skin_concerns` psc
JOIN `skin_concerns` a ON a.`id` = psc.`skin_concern_id` AND a.`canonical_id` IS NOT NULL
WHERE NOT EXISTS (
  SELECT 1 FROM (SELECT `product_id`, `skin_concern_id` FROM `product_skin_concerns`) existing
  WHERE existing.`product_id` = psc.`product_id` AND existing.`skin_concern_id` = a.`canonical_id`
);

-- Routine steps. Structure only: no product is assigned to a step here.
INSERT INTO `routine_step_definitions` (`id`, `code`, `name_ar`, `name_en`, `sort_order`, `default_morning`, `default_evening`, `is_core`, `legacy_step_type`, `updated_at`)
SELECT UUID(), 'CLEANSER', 'غسول', 'Cleanser', 10, true, true, true, 'CLEANSER', CURRENT_TIMESTAMP(3) FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `routine_step_definitions` WHERE `code` = 'CLEANSER');
INSERT INTO `routine_step_definitions` (`id`, `code`, `name_ar`, `name_en`, `sort_order`, `default_morning`, `default_evening`, `is_core`, `legacy_step_type`, `updated_at`)
SELECT UUID(), 'TONER', 'تونر', 'Toner', 20, true, true, false, 'TONER', CURRENT_TIMESTAMP(3) FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `routine_step_definitions` WHERE `code` = 'TONER');
INSERT INTO `routine_step_definitions` (`id`, `code`, `name_ar`, `name_en`, `sort_order`, `default_morning`, `default_evening`, `is_core`, `legacy_step_type`, `updated_at`)
SELECT UUID(), 'SERUM', 'سيروم', 'Serum', 30, true, true, false, 'SERUM', CURRENT_TIMESTAMP(3) FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `routine_step_definitions` WHERE `code` = 'SERUM');
INSERT INTO `routine_step_definitions` (`id`, `code`, `name_ar`, `name_en`, `sort_order`, `default_morning`, `default_evening`, `is_core`, `legacy_step_type`, `updated_at`)
SELECT UUID(), 'TREATMENT', 'علاج موضعي', 'Treatment', 40, false, true, false, 'TREATMENT', CURRENT_TIMESTAMP(3) FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `routine_step_definitions` WHERE `code` = 'TREATMENT');
INSERT INTO `routine_step_definitions` (`id`, `code`, `name_ar`, `name_en`, `sort_order`, `default_morning`, `default_evening`, `is_core`, `legacy_step_type`, `updated_at`)
SELECT UUID(), 'MOISTURIZER', 'مرطب', 'Moisturizer', 50, true, true, true, 'MOISTURIZER', CURRENT_TIMESTAMP(3) FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `routine_step_definitions` WHERE `code` = 'MOISTURIZER');
INSERT INTO `routine_step_definitions` (`id`, `code`, `name_ar`, `name_en`, `sort_order`, `default_morning`, `default_evening`, `is_core`, `legacy_step_type`, `updated_at`)
SELECT UUID(), 'SUNSCREEN', 'واقي شمس', 'Sunscreen', 60, true, false, true, 'SUNSCREEN', CURRENT_TIMESTAMP(3) FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `routine_step_definitions` WHERE `code` = 'SUNSCREEN');

-- Approval permission (same as PERMISSION_CATALOG). Nobody is granted it here; SUPER_ADMIN needs no grant.
-- On an empty database the PRODUCTS module does not exist yet and the permission seed creates both.
INSERT INTO `permissions` (`id`, `module_id`, `name`, `code`, `description`, `updated_at`)
SELECT UUID(), m.`id`, 'Approve Product Intelligence', 'PRODUCT_INTELLIGENCE_APPROVE', 'Approve product intelligence and compatibility rules', CURRENT_TIMESTAMP(3)
FROM `permission_modules` m
WHERE m.`code` = 'PRODUCTS' AND NOT EXISTS (SELECT 1 FROM `permissions` WHERE `code` = 'PRODUCT_INTELLIGENCE_APPROVE');
