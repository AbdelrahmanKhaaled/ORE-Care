import type { PrismaClient } from '../../database/prisma.js';
import type { AuditService } from '../audit/audit.service.js';
import { AdminCouponsController } from './coupons.controller.js';
import { CouponsRepository } from './coupons.repository.js';
import { CouponsService } from './coupons.service.js';

export interface CouponsModuleDependencies {
  database: PrismaClient;
  auditService?: AuditService;
}

export interface CouponsModule {
  service: CouponsService;
  repository: CouponsRepository;
  adminController: AdminCouponsController;
}

/** Customer coupon endpoints live on the cart router; admin endpoints on the admin router. */
export function createCouponsModule({ database, auditService }: CouponsModuleDependencies): CouponsModule {
  const repository = new CouponsRepository(database);
  const service = new CouponsService(repository, auditService);
  const adminController = new AdminCouponsController(service);
  return { service, repository, adminController };
}
