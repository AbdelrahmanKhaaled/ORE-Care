import type { RequestHandler, Router } from 'express';

import { createAuthMiddleware } from '../../common/middlewares/auth.middleware.js';
import type { PrismaClient } from '../../database/prisma.js';
import { AuditRepository } from '../audit/audit.repository.js';
import { AuditService } from '../audit/audit.service.js';
import { AccountDeletionRepository } from './account-deletion.repository.js';
import { AccountDeletionService } from './account-deletion.service.js';
import { UsersController } from './users.controller.js';
import { UsersRepository } from './users.repository.js';
import { createAccountRoutes, createUsersRoutes } from './users.routes.js';
import { UsersService } from './users.service.js';

export interface UsersModuleDependencies {
  database: PrismaClient;
  authMiddleware?: RequestHandler;
  auditService?: AuditService;
}

export interface UsersModule {
  router: Router;
  /** DELETE /me only, for mounting under /auth. */
  accountRouter: Router;
  service: UsersService;
  repository: UsersRepository;
  controller: UsersController;
  accountDeletion: AccountDeletionService;
}

/**
 * Initializes and wires the Users Feature Module.
 */
export function createUsersModule({ database, authMiddleware, auditService }: UsersModuleDependencies): UsersModule {
  const repository = new UsersRepository(database);
  const service = new UsersService(repository);
  const accountDeletion = new AccountDeletionService(
    new AccountDeletionRepository(database),
    service,
    repository,
    auditService ?? new AuditService(new AuditRepository(database)),
  );
  const controller = new UsersController(service, accountDeletion);

  const auth = authMiddleware ?? createAuthMiddleware({ prisma: database });
  const router = createUsersRoutes(controller, auth);
  const accountRouter = createAccountRoutes(controller, auth);

  return {
    router,
    accountRouter,
    service,
    repository,
    controller,
    accountDeletion,
  };
}
