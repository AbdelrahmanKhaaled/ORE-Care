-- Notification language per user ("en" or "ar"). Existing profiles get "en", the backend's fallback language,
-- so every current user stays valid and keeps receiving English notifications until they choose Arabic.
-- AlterTable
ALTER TABLE `user_profiles` ADD COLUMN `preferred_language` VARCHAR(5) NOT NULL DEFAULT 'en';
