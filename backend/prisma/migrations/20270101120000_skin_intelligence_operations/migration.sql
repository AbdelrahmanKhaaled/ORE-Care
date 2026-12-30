-- Phase 05: management and analytics of skin intelligence. Adds two tables without customer data, two nullable columns and
-- four indexes. No existing column is changed or removed.

-- AlterTable
ALTER TABLE `product_intelligence` ADD COLUMN `approval_withdrawn_by` ENUM('ERP_IDENTITY', 'SHARED_DATA', 'PRODUCT_EDIT') NULL;

-- AlterTable
ALTER TABLE `recommendation_events` ADD COLUMN `personal` BOOLEAN NULL;

-- CreateTable
CREATE TABLE `recommendation_sections_daily` (
    `day` DATE NOT NULL,
    `section` VARCHAR(30) NOT NULL,
    `audience` VARCHAR(10) NOT NULL,
    `views` INTEGER NOT NULL DEFAULT 0,
    `clicked_views` INTEGER NOT NULL DEFAULT 0,
    `clicks` INTEGER NOT NULL DEFAULT 0,
    `product_impressions` INTEGER NOT NULL DEFAULT 0,
    `cart_adds` INTEGER NOT NULL DEFAULT 0,
    `orders` INTEGER NOT NULL DEFAULT 0,
    `items` INTEGER NOT NULL DEFAULT 0,
    `units` INTEGER NOT NULL DEFAULT 0,
    `revenue` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    `computed_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`day`, `section`, `audience`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `skin_intelligence_counters_daily` (
    `day` DATE NOT NULL,
    `metric` VARCHAR(40) NOT NULL,
    `label` VARCHAR(80) NOT NULL,
    `total` INTEGER NOT NULL DEFAULT 0,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`day`, `metric`, `label`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `idx_product_intelligence_candidates` ON `product_intelligence`(`routine_step_id`, `review_status`, `admin_priority` DESC, `product_id`);

-- CreateIndex
CREATE INDEX `idx_product_intelligence_withdrawn` ON `product_intelligence`(`approval_withdrawn_by`);

-- CreateIndex
CREATE INDEX `idx_routines_created` ON `routines`(`created_at`);

-- CreateIndex
CREATE INDEX `idx_sqr_submitted` ON `skin_questionnaire_responses`(`submitted_at`);


-- Why an approval was withdrawn, for products that wait for a new one. Read from the recorded history: the last step away
-- from APPROVED. A revision that a reviewer asked for is not a withdrawal and stays empty.
UPDATE `product_intelligence` pi
JOIN (
  SELECT e.`product_id`, e.`type`, e.`to_status`, e.`actor_id`, e.`note`,
    ROW_NUMBER() OVER (PARTITION BY e.`product_id` ORDER BY e.`created_at` DESC, e.`id` DESC) AS `position`
  FROM `product_intelligence_events` e WHERE e.`from_status` = 'APPROVED' AND e.`to_status` <> 'APPROVED'
) last ON last.`product_id` = pi.`product_id` AND last.`position` = 1
SET pi.`approval_withdrawn_by` = CASE
    WHEN last.`to_status` = 'DRAFT' THEN 'PRODUCT_EDIT'
    WHEN last.`actor_id` IS NULL AND last.`note` LIKE 'The ERP changed %' THEN 'ERP_IDENTITY'
    ELSE 'SHARED_DATA'
  END
WHERE pi.`review_status` <> 'APPROVED' AND last.`type` = 'INVALIDATED';

-- Two narrow permissions (same as PERMISSION_CATALOG). Nobody is granted them here: whoever could publish a routine
-- structure or refresh the totals before still can, with the permission they already have.
-- On an empty database the module does not exist yet and the permission seed creates everything.
INSERT INTO `permissions` (`id`, `module_id`, `name`, `code`, `description`, `updated_at`)
SELECT UUID(), m.`id`, 'Publish Routine Template', 'ROUTINE_TEMPLATE_PUBLISH', 'Put a new routine structure into force for every customer', CURRENT_TIMESTAMP(3)
FROM `permission_modules` m
WHERE m.`code` = 'SKIN_PROFILES' AND NOT EXISTS (SELECT 1 FROM `permissions` WHERE `code` = 'ROUTINE_TEMPLATE_PUBLISH');
INSERT INTO `permissions` (`id`, `module_id`, `name`, `code`, `description`, `updated_at`)
SELECT UUID(), m.`id`, 'Run Skin Intelligence Jobs', 'SKIN_OPERATIONS_MANAGE', 'Refresh recommendation totals and retry failed background jobs', CURRENT_TIMESTAMP(3)
FROM `permission_modules` m
WHERE m.`code` = 'SKIN_PROFILES' AND NOT EXISTS (SELECT 1 FROM `permissions` WHERE `code` = 'SKIN_OPERATIONS_MANAGE');
