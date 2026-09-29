import type { Router } from 'express';

import type { PrismaClient } from '../../database/prisma.js';
import { AuthController } from './auth.controller.js';
import { AuthRepository } from './auth.repository.js';
import { createAuthRoutes } from './auth.routes.js';
import { AuthService } from './auth.service.js';

export interface AuthModuleDependencies {
  database: PrismaClient;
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
export function createAuthModule({ database }: AuthModuleDependencies): AuthModule {
  const repository = new AuthRepository(database);
  const service = new AuthService(repository);
  const controller = new AuthController(service);
  const router = createAuthRoutes(controller);

  return {
    router,
    service,
    repository,
    controller,
  };
}
