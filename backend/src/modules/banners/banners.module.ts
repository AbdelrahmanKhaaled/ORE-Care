import type { Router } from 'express';

import type { PrismaClient } from '../../database/prisma.js';
import type { AuditService } from '../audit/audit.service.js';
import { BannersController } from './banners.controller.js';
import { BannersRepository } from './banners.repository.js';
import { createBannersRoutes } from './banners.routes.js';
import { BannersService } from './banners.service.js';

export interface BannersModuleDependencies {
  database: PrismaClient;
  auditService?: AuditService;
}

export interface BannersModule {
  router: Router;
  service: BannersService;
}

/** Public storefront endpoint; the admin endpoints are mounted by the admin module with the same service. */
export function createBannersModule({ database, auditService }: BannersModuleDependencies): BannersModule {
  const service = new BannersService(new BannersRepository(database), auditService);
  return { router: createBannersRoutes(new BannersController(service)), service };
}
