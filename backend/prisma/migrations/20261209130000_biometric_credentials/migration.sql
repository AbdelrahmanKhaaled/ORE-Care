-- Device-bound biometric sign-in (additive: two new tables, nothing existing is changed).
-- Stores only device public keys and one-time challenges; no biometric data and no private keys.
-- CreateTable
CREATE TABLE `biometric_credentials` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `device_id` CHAR(36) NOT NULL,
    `public_key` VARCHAR(512) NOT NULL,
    `algorithm` VARCHAR(16) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `last_used_at` DATETIME(3) NULL,
    `revoked_at` DATETIME(3) NULL,

    UNIQUE INDEX `uq_biometric_credentials_device_id`(`device_id`),
    INDEX `idx_biometric_credentials_user_id`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `biometric_challenges` (
    `id` CHAR(36) NOT NULL,
    `credential_id` CHAR(36) NOT NULL,
    `challenge` VARCHAR(64) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `used_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_biometric_challenges_credential_id`(`credential_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `biometric_credentials` ADD CONSTRAINT `biometric_credentials_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `biometric_challenges` ADD CONSTRAINT `biometric_challenges_credential_id_fkey` FOREIGN KEY (`credential_id`) REFERENCES `biometric_credentials`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

