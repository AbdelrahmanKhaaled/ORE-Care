import type { Router } from 'express';

import type { PrismaClient } from '../../database/prisma.js';
import { createAuditModule } from '../audit/audit.module.js';
import type { AuditService } from '../audit/audit.service.js';
import { AuthController } from './auth.controller.js';
import { OtpRateLimiter } from './auth.rate-limit.js';
import { AuthRepository } from './auth.repository.js';
import { createAuthRoutes } from './auth.routes.js';
import { AuthService } from './auth.service.js';
import type { OtpProviderSettings } from './auth.types.js';
import type { OtpSender } from './otp-sender.js';

export interface AuthModuleDependencies {
  database: PrismaClient;
  auditService?: AuditService;
  /** Defaults to enabled; only non-production environments may turn it off. */
  otpRateLimitEnabled?: boolean;
  /** Defaults to the validated `OTP_PROVIDER`, `MOCK_OTP_CODE` and `NODE_ENV`. */
  otpProvider?: OtpProviderSettings;
  /** Defaults to the mock sender, which delivers nothing. */
  otpSender?: OtpSender;
}

export interface AuthModule {
  router: Router;
  service: AuthService;
  repository: AuthRepository;
  controller: AuthController;
}

/**
 * Initializes and wires the Authentication Feature Module.
 */
export function createAuthModule({
  database,
  auditService,
  otpRateLimitEnabled = true,
  otpProvider,
  otpSender,
}: AuthModuleDependencies): AuthModule {
  const repository = new AuthRepository(database);
  const service = new AuthService(
    repository,
    auditService ?? createAuditModule(database).service,
    new OtpRateLimiter({ enabled: otpRateLimitEnabled }),
    otpProvider,
    otpSender,
  );
  const controller = new AuthController(service);
  const router = createAuthRoutes(controller);

  return {
    router,
    service,
    repository,
    controller,
  };
}
