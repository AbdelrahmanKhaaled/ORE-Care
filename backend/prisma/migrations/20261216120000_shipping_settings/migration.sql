-- Admin-editable shipping settings (all regions): orders whose products subtotal is below the threshold pay the
-- shipping fee; at or above it shipping is free.
-- DATA ONLY: no table or column is created, changed or dropped (schema.prisma is unchanged).
-- Idempotent and non-destructive: every row is inserted only when it does not exist yet, so a value an administrator
-- already saved, or permission rows created by `prisma db seed`, are never overwritten.

-- Initial shipping configuration in the existing app_settings key/value store (SAR).
-- Keep equal to DEFAULT_SHIPPING_SETTINGS in src/modules/settings/shipping-settings.types.ts.
INSERT INTO `app_settings` (`key`, `value`, `updated_by`, `updated_at`)
SELECT 'shipping_settings', JSON_OBJECT('shippingFee', 20, 'freeShippingThreshold', 150), NULL, CURRENT_TIMESTAMP(3) FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `app_settings` WHERE `key` = 'shipping_settings');

-- SETTINGS permission module and its permissions (same as PERMISSION_CATALOG), so they can be granted to ADMIN accounts
-- right after `migrate deploy`. SUPER_ADMIN needs no grant.
INSERT INTO `permission_modules` (`id`, `name`, `code`, `description`, `sort_order`, `updated_at`)
SELECT UUID(), 'Settings', 'SETTINGS', 'Store settings such as shipping fees', 120, CURRENT_TIMESTAMP(3) FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `permission_modules` WHERE `code` = 'SETTINGS');

INSERT INTO `permissions` (`id`, `module_id`, `name`, `code`, `description`, `updated_at`)
SELECT UUID(), m.`id`, 'View Settings', 'SETTINGS_VIEW', 'Read store settings such as the shipping fee', CURRENT_TIMESTAMP(3)
FROM `permission_modules` m
WHERE m.`code` = 'SETTINGS' AND NOT EXISTS (SELECT 1 FROM `permissions` WHERE `code` = 'SETTINGS_VIEW');

INSERT INTO `permissions` (`id`, `module_id`, `name`, `code`, `description`, `updated_at`)
SELECT UUID(), m.`id`, 'Update Settings', 'SETTINGS_UPDATE', 'Change store settings such as the shipping fee and free-shipping threshold', CURRENT_TIMESTAMP(3)
FROM `permission_modules` m
WHERE m.`code` = 'SETTINGS' AND NOT EXISTS (SELECT 1 FROM `permissions` WHERE `code` = 'SETTINGS_UPDATE');
