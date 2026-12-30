-- Phase 02: skin questionnaire and customer skin profile.
--
-- Additive: no table or column is dropped or renamed and no stored answer, assessment or score is changed.
-- `skin_type_id`, `age_range` and `product_preference` become nullable, because "not sure" and "not answered" are now
-- valid; existing rows keep their values. Both enums only gain a value at the end. A backend from before this migration
-- can run on the new tables, but must not be used once customers have saved questionnaire answers: it expects those three
-- columns to be filled.

-- AlterTable
ALTER TABLE `skin_types` ADD COLUMN `version` INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE `skin_concerns` ADD COLUMN `version` INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE `beauty_goals` ADD COLUMN `version` INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE `skin_questionnaire_responses` ADD COLUMN `allergy_status` ENUM('NONE', 'DECLARED', 'NOT_SURE') NULL,
    ADD COLUMN `budget_currency` CHAR(3) NULL,
    ADD COLUMN `current_routine` ENUM('NONE', 'BASIC', 'REGULAR') NULL,
    ADD COLUMN `evening_time` CHAR(5) NULL,
    ADD COLUMN `fragrance_preference` ENUM('FRAGRANCE_FREE', 'LIGHT_FRAGRANCE', 'NO_PREFERENCE') NULL,
    ADD COLUMN `has_unlisted_allergy` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `morning_time` CHAR(5) NULL,
    ADD COLUMN `no_specific_concerns` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `notice_version` VARCHAR(50) NULL,
    ADD COLUMN `questionnaire_version` INTEGER NULL,
    ADD COLUMN `routine_budget` DECIMAL(12, 2) NULL,
    ADD COLUMN `routine_complexity` ENUM('BASIC', 'COMPLETE', 'NO_PREFERENCE') NULL,
    ADD COLUMN `sensitivity` ENUM('LOW', 'MODERATE', 'HIGH', 'NOT_SURE') NULL,
    ADD COLUMN `skin_type_unknown` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `texture_preferences` JSON NULL,
    ADD COLUMN `timezone` VARCHAR(64) NULL,
    MODIFY `skin_type_id` CHAR(36) NULL,
    MODIFY `age_range` ENUM('AGE_18_25', 'AGE_25_35', 'AGE_35_PLUS', 'UNDER_18') NULL,
    MODIFY `product_preference` ENUM('NATURAL', 'PREMIUM', 'SIMPLE_ROUTINE', 'NO_PREFERENCE') NULL;

-- AlterTable
ALTER TABLE `skin_profiles` ADD COLUMN `version` INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE `routine_step_definitions` ADD COLUMN `version` INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE `ingredients` ADD COLUMN `version` INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE `ingredient_groups` ADD COLUMN `version` INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE `questionnaire_response_allergies` (
    `response_id` CHAR(36) NOT NULL,
    `ingredient_id` CHAR(36) NOT NULL,

    INDEX `idx_qra_ingredient_id`(`ingredient_id`),
    PRIMARY KEY (`response_id`, `ingredient_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `skin_questionnaire_definitions` (
    `id` CHAR(36) NOT NULL,
    `version` INTEGER NULL,
    `draft_slot` TINYINT NULL,
    `config` JSON NOT NULL,
    `revision` INTEGER NOT NULL DEFAULT 1,
    `updated_by` CHAR(36) NULL,
    `published_by` CHAR(36) NULL,
    `published_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `uq_skin_questionnaire_definitions_version`(`version`),
    UNIQUE INDEX `uq_skin_questionnaire_definitions_draft`(`draft_slot`),
    INDEX `idx_skin_questionnaire_definitions_updated_by`(`updated_by`),
    INDEX `idx_skin_questionnaire_definitions_published_by`(`published_by`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `skin_personalization_consents` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `granted` BOOLEAN NOT NULL,
    `notice_version` VARCHAR(50) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_skin_personalization_consents_user`(`user_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `customer_owned_products` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `product_id` CHAR(36) NOT NULL,
    `usage` ENUM('IN_USE', 'NOT_IN_USE') NOT NULL DEFAULT 'IN_USE',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `idx_customer_owned_products_product`(`product_id`),
    UNIQUE INDEX `uq_customer_owned_products_user_product`(`user_id`, `product_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `questionnaire_response_allergies` ADD CONSTRAINT `questionnaire_response_allergies_response_id_fkey` FOREIGN KEY (`response_id`) REFERENCES `skin_questionnaire_responses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `questionnaire_response_allergies` ADD CONSTRAINT `questionnaire_response_allergies_ingredient_id_fkey` FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `skin_questionnaire_definitions` ADD CONSTRAINT `skin_questionnaire_definitions_updated_by_fkey` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `skin_questionnaire_definitions` ADD CONSTRAINT `skin_questionnaire_definitions_published_by_fkey` FOREIGN KEY (`published_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `skin_personalization_consents` ADD CONSTRAINT `skin_personalization_consents_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `customer_owned_products` ADD CONSTRAINT `customer_owned_products_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `customer_owned_products` ADD CONSTRAINT `customer_owned_products_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Version 1 of the questionnaire (same as DEFAULT_CONFIG when this migration was written). Published versions are never
-- edited: later wording changes are published from the dashboard as new versions.
INSERT INTO `skin_questionnaire_definitions` (`id`, `version`, `draft_slot`, `config`, `revision`, `published_at`, `updated_at`)
SELECT UUID(), 1, NULL, '{"screens":[{"key":"skinType","titleEn":"Your skin","titleAr":"بشرتك","descriptionEn":"Choose what describes you best. It is fine not to be sure.","descriptionAr":"اختر الأقرب إليك. لا بأس إن لم تكن متأكدًا.","questions":[{"key":"ageRange","isActive":true,"visibleWhen":null,"titleEn":"Your age range","titleAr":"فئتك العمرية","descriptionEn":"We use it only to keep suggestions suitable for your age.","descriptionAr":"نستخدمها فقط لتكون الاقتراحات مناسبة لعمرك.","options":[{"code":"UNDER_18","isActive":true,"labelEn":"Under 18","labelAr":"أقل من 18"},{"code":"AGE_18_25","isActive":true,"labelEn":"18–25","labelAr":"18–25"},{"code":"AGE_25_35","isActive":true,"labelEn":"25–35","labelAr":"25–35"},{"code":"AGE_35_PLUS","isActive":true,"labelEn":"35 or older","labelAr":"35 أو أكثر"}]},{"key":"skinType","isActive":true,"visibleWhen":null,"titleEn":"How would you describe your skin type?","titleAr":"كيف تصف نوع بشرتك؟","descriptionEn":null,"descriptionAr":null,"options":[{"code":"NOT_SURE","isActive":true,"labelEn":"Not sure","labelAr":"لست متأكدًا"}]}]},{"key":"sensitivity","titleEn":"Skin sensitivity","titleAr":"حساسية البشرة","descriptionEn":null,"descriptionAr":null,"questions":[{"key":"sensitivity","isActive":true,"visibleWhen":null,"titleEn":"How easily does your skin react to products?","titleAr":"إلى أي حد تتأثر بشرتك بالمنتجات؟","descriptionEn":null,"descriptionAr":null,"options":[{"code":"LOW","isActive":true,"labelEn":"Rarely","labelAr":"نادرًا"},{"code":"MODERATE","isActive":true,"labelEn":"Sometimes","labelAr":"أحيانًا"},{"code":"HIGH","isActive":true,"labelEn":"Often","labelAr":"غالبًا"},{"code":"NOT_SURE","isActive":true,"labelEn":"Not sure","labelAr":"لست متأكدًا"}]}]},{"key":"concerns","titleEn":"What would you like help with?","titleAr":"ما الذي ترغب في العناية به؟","descriptionEn":null,"descriptionAr":null,"questions":[{"key":"concerns","isActive":true,"visibleWhen":null,"titleEn":"Skin concerns","titleAr":"اهتمامات البشرة","descriptionEn":"Choose any that matter to you, or none.","descriptionAr":"اختر ما يهمك، أو لا شيء.","options":[{"code":"NONE","isActive":true,"labelEn":"No specific concerns","labelAr":"لا توجد اهتمامات محددة"}]}]},{"key":"goals","titleEn":"Your skincare goals","titleAr":"أهدافك للعناية بالبشرة","descriptionEn":null,"descriptionAr":null,"questions":[{"key":"goals","isActive":true,"visibleWhen":null,"titleEn":"Goals","titleAr":"الأهداف","descriptionEn":"Optional. Choose as many as you like.","descriptionAr":"اختياري. اختر ما تشاء.","options":[]}]},{"key":"allergies","titleEn":"Known allergies","titleAr":"الحساسية المعروفة","descriptionEn":"Tell us only what you already know, for example from your doctor or a product you reacted to.","descriptionAr":"أخبرنا بما تعرفه فقط، مثلًا من طبيبك أو من منتج سبّب لك حساسية.","questions":[{"key":"allergies","isActive":true,"visibleWhen":null,"titleEn":"Are you allergic to any skincare ingredient?","titleAr":"هل لديك حساسية من أي مكوّن في منتجات العناية؟","descriptionEn":null,"descriptionAr":null,"options":[{"code":"NONE","isActive":true,"labelEn":"No known allergies","labelAr":"لا توجد حساسية معروفة"},{"code":"KNOWN","isActive":true,"labelEn":"Yes, I know the ingredient","labelAr":"نعم، أعرف المكوّن"},{"code":"OTHER","isActive":true,"labelEn":"Yes, but it is not in the list","labelAr":"نعم، لكنه غير موجود في القائمة"},{"code":"NOT_SURE","isActive":true,"labelEn":"Not sure","labelAr":"لست متأكدًا"}]}]},{"key":"currentRoutine","titleEn":"Your routine today","titleAr":"روتينك الحالي","descriptionEn":null,"descriptionAr":null,"questions":[{"key":"currentRoutine","isActive":true,"visibleWhen":null,"titleEn":"Do you follow a skincare routine?","titleAr":"هل تتبع روتينًا للعناية بالبشرة؟","descriptionEn":"Optional.","descriptionAr":"اختياري.","options":[{"code":"NONE","isActive":true,"labelEn":"No routine yet","labelAr":"لا يوجد روتين حتى الآن"},{"code":"BASIC","isActive":true,"labelEn":"A basic one","labelAr":"روتين بسيط"},{"code":"REGULAR","isActive":true,"labelEn":"A regular one","labelAr":"روتين منتظم"}]},{"key":"ownedProducts","isActive":true,"visibleWhen":{"question":"currentRoutine","in":["BASIC","REGULAR"]},"titleEn":"Products you already own","titleAr":"منتجات تملكها بالفعل","descriptionEn":"Optional. Add products from our store that you have at home.","descriptionAr":"اختياري. أضف منتجات من متجرنا موجودة لديك.","options":[]}]},{"key":"preferences","titleEn":"Your preferences","titleAr":"تفضيلاتك","descriptionEn":"All optional.","descriptionAr":"جميعها اختيارية.","questions":[{"key":"routineComplexity","isActive":true,"visibleWhen":null,"titleEn":"How simple should a routine be?","titleAr":"ما مدى بساطة الروتين الذي تفضّله؟","descriptionEn":null,"descriptionAr":null,"options":[{"code":"BASIC","isActive":true,"labelEn":"Basic: a few steps","labelAr":"بسيط: خطوات قليلة"},{"code":"COMPLETE","isActive":true,"labelEn":"Complete: more steps","labelAr":"كامل: خطوات أكثر"},{"code":"NO_PREFERENCE","isActive":true,"labelEn":"No preference","labelAr":"لا تفضيل"}]},{"key":"textures","isActive":true,"visibleWhen":null,"titleEn":"Textures you like","titleAr":"القوام الذي تفضّله","descriptionEn":null,"descriptionAr":null,"options":[{"code":"GEL","isActive":true,"labelEn":"Light gel","labelAr":"جل خفيف"},{"code":"LOTION","isActive":true,"labelEn":"Lotion","labelAr":"لوشن"},{"code":"CREAM","isActive":true,"labelEn":"Rich cream","labelAr":"كريم غني"},{"code":"NO_PREFERENCE","isActive":true,"labelEn":"No preference","labelAr":"لا تفضيل"}]},{"key":"fragrance","isActive":true,"visibleWhen":null,"titleEn":"Fragrance","titleAr":"العطر","descriptionEn":null,"descriptionAr":null,"options":[{"code":"FRAGRANCE_FREE","isActive":true,"labelEn":"Fragrance-free","labelAr":"خالٍ من العطور"},{"code":"LIGHT_FRAGRANCE","isActive":true,"labelEn":"A light fragrance","labelAr":"عطر خفيف"},{"code":"NO_PREFERENCE","isActive":true,"labelEn":"No preference","labelAr":"لا تفضيل"}]},{"key":"productPreference","isActive":true,"visibleWhen":null,"titleEn":"Kind of products","titleAr":"نوع المنتجات","descriptionEn":null,"descriptionAr":null,"options":[{"code":"NATURAL","isActive":true,"labelEn":"Natural products","labelAr":"منتجات طبيعية"},{"code":"PREMIUM","isActive":true,"labelEn":"Premium products","labelAr":"منتجات فاخرة"},{"code":"SIMPLE_ROUTINE","isActive":true,"labelEn":"Quick and simple","labelAr":"سريعة وبسيطة"},{"code":"NO_PREFERENCE","isActive":true,"labelEn":"No preference","labelAr":"لا تفضيل"}]}]},{"key":"schedule","titleEn":"Budget and time","titleAr":"الميزانية والوقت","descriptionEn":"All optional.","descriptionAr":"جميعها اختيارية.","questions":[{"key":"budget","isActive":true,"visibleWhen":null,"titleEn":"Total budget for a routine","titleAr":"الميزانية الإجمالية للروتين","descriptionEn":null,"descriptionAr":null,"options":[]},{"key":"morningTime","isActive":true,"visibleWhen":null,"titleEn":"Preferred morning time","titleAr":"الوقت المفضّل صباحًا","descriptionEn":null,"descriptionAr":null,"options":[]},{"key":"eveningTime","isActive":true,"visibleWhen":null,"titleEn":"Preferred evening time","titleAr":"الوقت المفضّل مساءً","descriptionEn":null,"descriptionAr":null,"options":[]},{"key":"timezone","isActive":true,"visibleWhen":null,"titleEn":"Your time zone","titleAr":"منطقتك الزمنية","descriptionEn":null,"descriptionAr":null,"options":[]}]}]}', 1, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3) FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `skin_questionnaire_definitions` WHERE `version` = 1);

-- Permissions (same as PERMISSION_CATALOG). Nobody is granted them here; SUPER_ADMIN needs no grant.
INSERT INTO `permission_modules` (`id`, `name`, `code`, `description`, `sort_order`, `updated_at`)
SELECT UUID(), 'Skin Profiles', 'SKIN_PROFILES', 'Skin questionnaire and customer skin profiles', 35, CURRENT_TIMESTAMP(3) FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `permission_modules` WHERE `code` = 'SKIN_PROFILES');
INSERT INTO `permissions` (`id`, `module_id`, `name`, `code`, `description`, `updated_at`)
SELECT UUID(), m.`id`, 'Manage Skin Questionnaire', 'SKIN_QUESTIONNAIRE_MANAGE', 'Edit and publish the skin questionnaire', CURRENT_TIMESTAMP(3)
FROM `permission_modules` m
WHERE m.`code` = 'SKIN_PROFILES' AND NOT EXISTS (SELECT 1 FROM `permissions` WHERE `code` = 'SKIN_QUESTIONNAIRE_MANAGE');
INSERT INTO `permissions` (`id`, `module_id`, `name`, `code`, `description`, `updated_at`)
SELECT UUID(), m.`id`, 'View Customer Skin Profiles', 'SKIN_PROFILES_VIEW', 'Read the sensitive skin profile of a customer; every view is audited', CURRENT_TIMESTAMP(3)
FROM `permission_modules` m
WHERE m.`code` = 'SKIN_PROFILES' AND NOT EXISTS (SELECT 1 FROM `permissions` WHERE `code` = 'SKIN_PROFILES_VIEW');
