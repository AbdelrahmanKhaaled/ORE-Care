-- Extend the existing admin audit log and add the permission catalog.

ALTER TABLE `admin_audit_logs`
    ADD COLUMN `module` VARCHAR(50) NOT NULL DEFAULT 'SYSTEM',
    ADD COLUMN `old_value` JSON NULL,
    ADD COLUMN `new_value` JSON NULL,
    ADD COLUMN `user_agent` VARCHAR(500) NULL,
    MODIFY `entity_type` VARCHAR(50) NULL,
    MODIFY `entity_id` CHAR(36) NULL;

CREATE INDEX `idx_admin_audit_logs_module` ON `admin_audit_logs`(`module`);

CREATE TABLE `permission_modules` (
    `id` CHAR(36) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `code` VARCHAR(50) NOT NULL,
    `description` VARCHAR(255) NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `uq_permission_modules_code`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `permissions` (
    `id` CHAR(36) NOT NULL,
    `module_id` CHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `code` VARCHAR(80) NOT NULL,
    `description` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `uq_permissions_code`(`code`),
    INDEX `idx_permissions_module_id`(`module_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `admin_permissions` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `permission_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_admin_permissions_permission_id`(`permission_id`),
    UNIQUE INDEX `uq_admin_permissions_user_permission`(`user_id`, `permission_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `permissions` ADD CONSTRAINT `permissions_module_id_fkey` FOREIGN KEY (`module_id`) REFERENCES `permission_modules`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `admin_permissions` ADD CONSTRAINT `admin_permissions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `admin_permissions` ADD CONSTRAINT `admin_permissions_permission_id_fkey` FOREIGN KEY (`permission_id`) REFERENCES `permissions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
