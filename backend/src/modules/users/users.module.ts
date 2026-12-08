import type { RequestHandler, Router } from 'express';

import { createAuthMiddleware } from '../../common/middlewares/auth.middleware.js';
import type { PrismaClient } from '../../database/prisma.js';
import { UsersController } from './users.controller.js';
import { UsersRepository } from './users.repository.js';
import { createAccountRoutes, createUsersRoutes } from './users.routes.js';
import { UsersService } from './users.service.js';

export interface UsersModuleDependencies {
  database: PrismaClient;
  authMiddleware?: RequestHandler;
}

export interface UsersModule {
  router: Router;
  /** DELETE /me only, for mounting under /auth. */
  accountRouter: Router;
  service: UsersService;
  repository: UsersRepository;
  controller: UsersController;
}

/**
 * Initializes and wires the Users Feature Module.
 */
export function createUsersModule({ database, authMiddleware }: UsersModuleDependencies): UsersModule {
  const repository = new UsersRepository(database);
  const service = new UsersService(repository);
  const controller = new UsersController(service);

  const auth = authMiddleware ?? createAuthMiddleware({ prisma: database });
  const router = createUsersRoutes(controller, auth);
  const accountRouter = createAccountRoutes(controller, auth);

  return {
    router,
    accountRouter,
    service,
    repository,
    controller,
  };
}
