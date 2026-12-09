import type { RequestHandler, Router } from 'express';

import { createAuthMiddleware } from '../../common/middlewares/auth.middleware.js';
import type { PrismaClient } from '../../database/prisma.js';
import { createAuditModule } from '../audit/audit.module.js';
import type { AuditService } from '../audit/audit.service.js';
import { AuthController } from './auth.controller.js';
import { BiometricRateLimiter, OtpRateLimiter } from './auth.rate-limit.js';
import { AuthRepository } from './auth.repository.js';
import { createAuthRoutes } from './auth.routes.js';
import { AuthService } from './auth.service.js';
import type { OtpProviderSettings } from './auth.types.js';
import { BiometricController } from './biometric.controller.js';
import { BiometricRepository } from './biometric.repository.js';
import { createBiometricRoutes } from './biometric.routes.js';
import { BiometricService } from './biometric.service.js';
import type { OtpSender } from './otp-sender.js';

export interface AuthModuleDependencies {
  database: PrismaClient;
  auditService?: AuditService;
  /** Defaults to enabled; only non-production environments may turn it off. Also covers biometric sign-in. */
  otpRateLimitEnabled?: boolean;
  /** Defaults to the validated `OTP_PROVIDER`, `MOCK_OTP_CODE` and `NODE_ENV`. */
  otpProvider?: OtpProviderSettings;
  /** Defaults to the mock sender, which delivers nothing. */
  otpSender?: OtpSender;
  /** Guards the biometric register/revoke routes; defaults to the standard access-token middleware. */
  authMiddleware?: RequestHandler;
}

export interface AuthModule {
  router: Router;
  service: AuthService;
  repository: AuthRepository;
  controller: AuthController;
  biometricService: BiometricService;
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
  authMiddleware,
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

  const biometricService = new BiometricService(
    new BiometricRepository(database),
    service,
    new BiometricRateLimiter({ enabled: otpRateLimitEnabled }),
  );
  router.use(
    '/biometric',
    createBiometricRoutes(
      new BiometricController(biometricService),
      authMiddleware ?? createAuthMiddleware({ prisma: database }),
    ),
  );

  return {
    router,
    service,
    repository,
    controller,
    biometricService,
  };
}
