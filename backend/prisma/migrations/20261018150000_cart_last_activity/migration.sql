-- Last product addition per cart (UTC, like every Prisma DATETIME), used for abandoned carts.
ALTER TABLE `carts` ADD COLUMN `last_activity_at` DATETIME(3) NULL;

CREATE INDEX `idx_carts_last_activity` ON `carts`(`last_activity_at`);

-- Backfill: the history of additions was never recorded, so the latest change to a cart line that is
-- still in the cart is used. That moment is at or after the real last addition (it may be a later
-- quantity edit), so a cart is never reported abandoned earlier than it really was. Carts without
-- lines stay NULL; they can never be abandoned, and their next addition sets the value.
UPDATE `carts` AS c
INNER JOIN (
    SELECT `cart_id`, MAX(`updated_at`) AS `last_line_change`
    FROM `cart_items`
    GROUP BY `cart_id`
) AS line_changes ON line_changes.`cart_id` = c.`id`
SET c.`last_activity_at` = line_changes.`last_line_change`;
