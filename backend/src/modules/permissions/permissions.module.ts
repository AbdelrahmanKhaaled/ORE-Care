import type { RequestHandler } from 'express';

import { createPermissionGuard } from '../../common/middlewares/permission.middleware.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { AuditService } from '../audit/audit.service.js';
import { PermissionsController } from './permissions.controller.js';
import { PermissionsRepository } from './permissions.repository.js';
import { createPermissionsRoutes } from './permissions.routes.js';
import { PermissionsService } from './permissions.service.js';

export interface PermissionsModuleDependencies {
  database: PrismaClient;
  auditService: AuditService;
}

export function createPermissionsModule({ database, auditService }: PermissionsModuleDependencies) {
  const repository = new PermissionsRepository(database);
  const service = new PermissionsService(repository, auditService);
  const controller = new PermissionsController(service);
  const permit = createPermissionGuard(repository);
  const router = createPermissionsRoutes(controller, permit);

  return { repository, service, controller, permit, router };
}
