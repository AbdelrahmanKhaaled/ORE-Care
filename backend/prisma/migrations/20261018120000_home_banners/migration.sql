-- Home page slider banners: every content field becomes optional and slides gain a description,
-- a highlights list and a second call to action. Renamed columns keep their data.
ALTER TABLE `banners`
    CHANGE COLUMN `subtitle` `subheading` VARCHAR(120) NULL,
    CHANGE COLUMN `title` `heading` VARCHAR(200) NULL,
    ADD COLUMN `description` VARCHAR(600) NULL AFTER `heading`,
    MODIFY `image_url` VARCHAR(500) NULL,
    ADD COLUMN `highlights` JSON NULL AFTER `image_url`,
    CHANGE COLUMN `link_value` `cta_url` VARCHAR(500) NULL,
    ADD COLUMN `secondary_cta_label` VARCHAR(60) NULL,
    ADD COLUMN `secondary_cta_url` VARCHAR(500) NULL,
    MODIFY `placement` ENUM('HOME_CAROUSEL', 'CATEGORIES', 'BRANDS', 'DEALS') NOT NULL DEFAULT 'HOME_CAROUSEL',
    DROP COLUMN `link_type`;
