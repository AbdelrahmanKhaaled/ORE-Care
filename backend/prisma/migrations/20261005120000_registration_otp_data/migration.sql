-- Password sign-up: the name and password hash wait on the REGISTRATION code until it is verified.

ALTER TABLE `otp_verifications` ADD COLUMN `registration_data` JSON NULL;
